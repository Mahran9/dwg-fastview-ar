import type { DrawingDocument, DrawingPoint } from "./drawingDocument.ts";
import { draftArc } from "./draftPicking.ts";
import { isDrawingCoordinate, isEngineeringUnit, stageToEngineering } from "./engineeringCoordinates.ts";

type ComparedEntity = {
  id: string;
  type: "line" | "circle" | "rect" | "arc" | "polyline";
  path?: { vertices: DrawingPoint[]; closed: boolean; lengthMm: number };
  arc?: { start: number; sweep: number; radius: number };
  points: readonly [DrawingPoint, DrawingPoint];
  color: string;
  layer: { id: string; name: string; visible: boolean };
};

type ComparisonFailure = "complexity" | "reference" | "units" | "tolerance" | "unsupported" | "geometry";

function readEntities(document: DrawingDocument): Map<string, ComparedEntity> | ComparisonFailure {
  const layers = new Map(document.layers.map(layer => [layer.id, layer]));
  const lines = new Map<string, ComparedEntity>();
  for (const entity of document.entities) {
    if (entity.type !== "line" && entity.type !== "circle" && entity.type !== "rect" && entity.type !== "arc" && entity.type !== "polyline") return "unsupported";
    const layer = layers.get(entity.layerId);
    if (!layer || lines.has(entity.id) || (entity.type === "polyline" ? entity.points.length < 2 : entity.points.length !== (entity.type === "arc" ? 3 : 2))) return "geometry";
    const toMillimeters = (point: DrawingPoint) => stageToEngineering({ x: point.x, y: -point.y }, "mm");
    const start = toMillimeters(entity.points[0]);
    const end = toMillimeters(entity.points[1]);
    if (!isDrawingCoordinate(start, "mm") || !isDrawingCoordinate(end, "mm")
        || (start.x === end.x && start.y === end.y)) return "geometry";
    if (entity.type === "rect" && (start.x === end.x || start.y === end.y)) return "geometry";
    let path: ComparedEntity["path"];
    if (entity.type === "polyline") {
      const vertices = entity.points.map(toMillimeters);
      let lengthMm = 0;
      for (let i = 1; i < vertices.length; i++) {
        const segment = distance(vertices[i - 1], vertices[i]);
        if (!isDrawingCoordinate(vertices[i], "mm") || !segment) return "geometry";
        lengthMm += segment;
      }
      const closed = distance(start, vertices[vertices.length - 1]) === 0;
      if (closed) {
        vertices.pop();
        if (vertices.length < 3) return "geometry";
      }
      path = { vertices, closed, lengthMm };
    }
    let arc: ComparedEntity["arc"];
    if (entity.type === "arc") {
      const direction = toMillimeters(entity.points[2]);
      if (!isDrawingCoordinate(direction, "mm") || distance(start, direction) === 0) return "geometry";
      // draftArc uses screen axes. Reflect Y to recover the native counterclockwise sweep.
      const reflect = (p: DrawingPoint) => ({ x: p.x, y: -p.y });
      const curve = draftArc(reflect(start), reflect(end), reflect(direction), 1);
      if (!(curve.sweep > 0)) return "geometry";
      arc = { radius: curve.radius, start: (-curve.angle + 2 * Math.PI) % (2 * Math.PI), sweep: curve.sweep };
    }
    lines.set(entity.id, {
      arc, path,
      id: entity.id,
      type: entity.type,
      points: entity.type === "rect" ? [
        { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
        { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) },
      ] : [start, end],
      color: entity.color,
      layer: { id: layer.id, name: layer.name, visible: layer.visible !== false },
    });
  }
  return lines;
}

function distance(a: DrawingPoint, b: DrawingPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Minimize the largest vertex shift without changing adjacency or inventing matches.
function vertexShift(a: DrawingPoint[], b: DrawingPoint[], cyclic: boolean, budget: { remaining: number }) {
  if (a.length !== b.length) return null;
  const n = a.length;
  let best = Infinity;
  for (const step of [1, -1]) {
    for (let offset = 0; offset < (cyclic ? n : 1); offset++) {
      let worst = 0;
      const start = step === 1 ? offset : n - 1 - offset;
      for (let i = 0; i < n; i++) {
        if (--budget.remaining < 0) return undefined;
        worst = Math.max(worst, distance(a[i], b[(start + step * i + n) % n]));
        if (worst >= best) break;
      }
      best = Math.min(best, worst);
      if (!best) return 0;
    }
  }
  return best;
}

type GeometryChange =
  | { kind: "polyline"; closureChanged: boolean; lengthDeltaMm: number; vertexDeltaMm: number | null }
  | { kind: "arc"; centerDeltaMm: number; radiusDeltaMm: number; startDelta: number; sweepDelta: number; angularDistanceMm: number }
  | { kind: "rect"; cornerDeltaMm: number; widthDeltaMm: number; heightDeltaMm: number }
  | { kind: "line"; endpointDeltaMm: number }
  | { kind: "circle"; centerDeltaMm: number; radiusDeltaMm: number }
  | { kind: "type" };

function geometryChange(before: ComparedEntity, after: ComparedEntity, budget: { remaining: number }): GeometryChange | undefined {
  if (before.type !== after.type) return { kind: "type" };
  const [a, b] = before.points;
  const [c, d] = after.points;
  if (before.path && after.path) {
    const left = before.path, right = after.path;
    const closureChanged = left.closed !== right.closed;
    const vertexDeltaMm = vertexShift(left.vertices, right.vertices, left.closed || right.closed, budget);
    if (vertexDeltaMm === undefined) return undefined;
    return { kind: "polyline", closureChanged, vertexDeltaMm, lengthDeltaMm: right.lengthMm - left.lengthMm };
  }
  if (before.arc && after.arc) {
    const rotation = after.arc.start - before.arc.start;
    const startDelta = Math.atan2(Math.sin(rotation), Math.cos(rotation));
    const sweepDelta = after.arc.sweep - before.arc.sweep;
    const radius = Math.max(before.arc.radius, after.arc.radius);
    const angularDistanceMm = radius * Math.max(Math.abs(startDelta), Math.abs(sweepDelta), Math.abs(startDelta + sweepDelta));
    return { kind: "arc", centerDeltaMm: distance(a, c), radiusDeltaMm: after.arc.radius - before.arc.radius,
      startDelta, sweepDelta, angularDistanceMm };
  }
  if (before.type === "rect") {
    const dx = Math.max(Math.abs(c.x - a.x), Math.abs(d.x - b.x));
    const dy = Math.max(Math.abs(c.y - a.y), Math.abs(d.y - b.y));
    return {
      kind: "rect",
      cornerDeltaMm: Math.hypot(dx, dy),
      widthDeltaMm: (d.x - b.x) - (c.x - a.x),
      heightDeltaMm: (d.y - b.y) - (c.y - a.y),
    };
  }
  if (before.type === "circle") {
    return { kind: "circle", centerDeltaMm: distance(a, c), radiusDeltaMm: distance(c, d) - distance(a, b) };
  }
  return { kind: "line", endpointDeltaMm: Math.min(
    Math.max(distance(a, c), distance(b, d)),
    Math.max(distance(a, d), distance(b, c)),
  ) };
}

/** Compare two revisions of one native model in its shared coordinate system. */
export function compareDrawingRevisions(before: DrawingDocument, after: DrawingDocument, toleranceMm: number) {
  const fail = (reason: ComparisonFailure) => ({ ok: false, reason } as const);
  if (!before.id || before.id !== after.id) return fail("reference");
  if (!isEngineeringUnit(before.units) || !isEngineeringUnit(after.units)) return fail("units");
  if (!Number.isFinite(toleranceMm) || toleranceMm <= 0) return fail("tolerance");

  // The native model stores the same physical geometry when only the displayed unit changes.
  const base = readEntities(before);
  if (typeof base === "string") return fail(base);
  const revised = readEntities(after);
  if (typeof revised === "string") return fail(revised);

  const added: ComparedEntity[] = [];
  const removed: ComparedEntity[] = [];
  const modified: ({ before: ComparedEntity; after: ComparedEntity; propertiesChanged: boolean } & GeometryChange)[] = [];
  const budget = { remaining: 5_000_000 };
  let unchanged = 0;
  for (const [id, original] of base) {
    const next = revised.get(id);
    if (!next) {
      removed.push(original);
      continue;
    }
    const geometry = geometryChange(original, next, budget);
    if (!geometry) return fail("complexity");
    const exceedsTolerance = geometry.kind === "type"
      || (geometry.kind === "polyline" && (geometry.closureChanged || geometry.vertexDeltaMm === null
        || geometry.vertexDeltaMm > toleranceMm || Math.abs(geometry.lengthDeltaMm) > toleranceMm))
      || (geometry.kind === "arc" && Math.max(geometry.centerDeltaMm, Math.abs(geometry.radiusDeltaMm), geometry.angularDistanceMm) > toleranceMm)
      || (geometry.kind === "line" && geometry.endpointDeltaMm > toleranceMm)
      || (geometry.kind === "circle" && Math.max(geometry.centerDeltaMm, Math.abs(geometry.radiusDeltaMm)) > toleranceMm)
      || (geometry.kind === "rect" && Math.max(geometry.cornerDeltaMm, Math.abs(geometry.widthDeltaMm), Math.abs(geometry.heightDeltaMm)) > toleranceMm);
    const propertiesChanged = original.color.toLowerCase() !== next.color.toLowerCase()
      || original.layer.id !== next.layer.id || original.layer.name !== next.layer.name
      || original.layer.visible !== next.layer.visible;
    if (exceedsTolerance || propertiesChanged) {
      modified.push({ before: original, after: next, ...geometry, propertiesChanged });
    } else {
      unchanged++;
    }
  }
  for (const [id, line] of revised) {
    if (!base.has(id)) added.push(line);
  }
  return { ok: true, toleranceMm, added, removed, modified, unchanged } as const;
}

import type { DrawingDocument, DrawingPoint } from "./drawingDocument.ts";
import { isDrawingCoordinate, isEngineeringUnit, stageToEngineering } from "./engineeringCoordinates.ts";

type ComparedLine = {
  id: string;
  points: readonly [DrawingPoint, DrawingPoint];
  color: string;
  layer: { id: string; name: string; visible: boolean };
};

type ComparisonFailure = "reference" | "units" | "tolerance" | "unsupported" | "geometry";

function readLines(document: DrawingDocument): Map<string, ComparedLine> | ComparisonFailure {
  const layers = new Map(document.layers.map(layer => [layer.id, layer]));
  const lines = new Map<string, ComparedLine>();
  for (const entity of document.entities) {
    if (entity.type !== "line") return "unsupported";
    const layer = layers.get(entity.layerId);
    if (!layer || lines.has(entity.id) || entity.points.length !== 2) return "geometry";
    const toMillimeters = (point: DrawingPoint) => stageToEngineering({ x: point.x, y: -point.y }, "mm");
    const start = toMillimeters(entity.points[0]);
    const end = toMillimeters(entity.points[1]);
    if (!isDrawingCoordinate(start, "mm") || !isDrawingCoordinate(end, "mm")
        || (start.x === end.x && start.y === end.y)) return "geometry";
    lines.set(entity.id, {
      id: entity.id,
      points: [start, end],
      color: entity.color,
      layer: { id: layer.id, name: layer.name, visible: layer.visible !== false },
    });
  }
  return lines;
}

function distance(a: DrawingPoint, b: DrawingPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Compare line entities from two revisions of one native model in its shared coordinate system. */
export function compareDrawingLines(before: DrawingDocument, after: DrawingDocument, toleranceMm: number) {
  const fail = (reason: ComparisonFailure) => ({ ok: false, reason } as const);
  if (!before.id || before.id !== after.id) return fail("reference");
  if (!isEngineeringUnit(before.units) || !isEngineeringUnit(after.units)) return fail("units");
  if (!Number.isFinite(toleranceMm) || toleranceMm <= 0) return fail("tolerance");

  // The native model stores the same physical geometry when only the displayed unit changes.
  const base = readLines(before);
  if (typeof base === "string") return fail(base);
  const revised = readLines(after);
  if (typeof revised === "string") return fail(revised);

  const added: ComparedLine[] = [];
  const removed: ComparedLine[] = [];
  const modified: { before: ComparedLine; after: ComparedLine; endpointDeltaMm: number; propertiesChanged: boolean }[] = [];
  let unchanged = 0;
  for (const [id, original] of base) {
    const next = revised.get(id);
    if (!next) {
      removed.push(original);
      continue;
    }
    const [a, b] = original.points;
    const [c, d] = next.points;
    const endpointDeltaMm = Math.min(
      Math.max(distance(a, c), distance(b, d)),
      Math.max(distance(a, d), distance(b, c)),
    );
    const propertiesChanged = original.color.toLowerCase() !== next.color.toLowerCase()
      || original.layer.id !== next.layer.id || original.layer.name !== next.layer.name
      || original.layer.visible !== next.layer.visible;
    if (endpointDeltaMm > toleranceMm || propertiesChanged) {
      modified.push({ before: original, after: next, endpointDeltaMm, propertiesChanged });
    } else {
      unchanged++;
    }
  }
  for (const [id, line] of revised) {
    if (!base.has(id)) added.push(line);
  }
  return { ok: true, toleranceMm, added, removed, modified, unchanged } as const;
}

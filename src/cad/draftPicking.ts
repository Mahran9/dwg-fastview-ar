import type { DrawingPoint, DrawnElement } from "./drawingDocument";
import { ellipseAxes, ellipsePrincipalAxes } from "./ellipseGeometry.ts";

type SnapKind = "end" | "mid" | "center" | "intersection";
type Snap = { p: DrawingPoint; kind: SnapKind };
type Shape = {
  index: number;
  vertices: DrawingPoint[];
  segments: [DrawingPoint, DrawingPoint][];
  circle?: { center: DrawingPoint; radius: number };
  arc?: ReturnType<typeof draftArc>;
  ellipse?: { center: DrawingPoint; major: number; minor: number; theta: number; extentX: number; extentY: number };
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

const TURN = 2 * Math.PI;
const angleDelta = (from: number, to: number) => (from - to + TURN) % TURN;
const polarPoint = (center: DrawingPoint, radius: number, angle: number) => ({
  x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle),
});

export function draftArc(center: DrawingPoint, start: DrawingPoint, end: DrawingPoint, yFactor: number) {
  const angleAt = (p: DrawingPoint) => Math.atan2((p.y - center.y) * yFactor, p.x - center.x);
  const angle = angleAt(start), endAngle = angleAt(end);
  const sweep = angleDelta(angle, endAngle);
  const radius = Math.hypot(start.x - center.x, (start.y - center.y) * yFactor);
  return {
    center, radius, angle, sweep,
    start: polarPoint(center, radius, angle), end: polarPoint(center, radius, endAngle),
    mid: polarPoint(center, radius, angle - sweep / 2),
  };
}

export function buildDraftPicking(elements: readonly DrawnElement[], hidden: ReadonlySet<string>, width: number, height: number, physical: boolean) {
  const snaps: Snap[] = [];
  const shapes: Shape[] = [];
  elements.forEach((element, index) => {
    if (hidden.has(element.layerId ?? "0")) return;
    const vertices = element.points.map(({ x, y }) => ({ x: x * width, y: y * height }));
    const [a, b, c] = vertices;
    if (!a) return;
    const segments: Shape["segments"] = [];
    let circle: Shape["circle"];
    let arc: Shape["arc"];
    let ellipse: Shape["ellipse"];
    if (element.type === "circle" && b) {
      const radius = Math.hypot(b.x - a.x, (b.y - a.y) * (physical ? 1 : width / height));
      circle = { center: a, radius };
      snaps.push({ p: a, kind: "center" });
    } else if (element.type === "arc" && b && c) {
      arc = draftArc(a, b, c, physical ? 1 : width / height);
      const { angle, sweep, radius, start, end, mid } = arc;
      vertices.splice(0, vertices.length, start, end);
      for (const quadrant of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        if (angleDelta(angle, quadrant) <= sweep) vertices.push(polarPoint(a, radius, quadrant));
      }
      snaps.push({ p: a, kind: "center" }, { p: start, kind: "end" }, { p: end, kind: "end" }, { p: mid, kind: "mid" });
    } else if (element.type === "ellipse" && b && c) {
      const { u, v } = ellipseAxes(vertices, element.oriented);
      ellipse = { center: a, ...ellipsePrincipalAxes(u, v), extentX: Math.hypot(u.x, v.x), extentY: Math.hypot(u.y, v.y) };
      snaps.push({ p: a, kind: "center" });
    } else {
      if (element.type === "rect" && b) vertices.splice(1, 1, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a);
      if (["line", "rect", "polyline", "leader"].includes(element.type)) {
        for (let i = 1; i < vertices.length; i++) {
          const first = vertices[i - 1], second = vertices[i];
          segments.push([first, second]);
          snaps.push({ p: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }, kind: "mid" });
        }
        vertices.forEach((p) => snaps.push({ p, kind: "end" }));
      }
    }
    const bounds = { minX: vertices[0].x, minY: vertices[0].y, maxX: vertices[0].x, maxY: vertices[0].y };
    for (const { x, y } of vertices) {
      bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
    }
    if (circle) Object.assign(bounds, { minX: a.x - circle.radius, maxX: a.x + circle.radius, minY: a.y - circle.radius, maxY: a.y + circle.radius });
    if (ellipse) Object.assign(bounds, { minX: a.x - ellipse.extentX, maxX: a.x + ellipse.extentX, minY: a.y - ellipse.extentY, maxY: a.y + ellipse.extentY });
    shapes.push({ index, vertices, segments, circle, arc, ellipse, bounds });
  });
  return { snaps, shapes };
}

type Segment = Shape["segments"][number];

function distanceSquared([a, b]: Segment, at: DrawingPoint): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx ** 2 + dy ** 2 || 1)));
  return (at.x - a.x - t * dx) ** 2 + (at.y - a.y - t * dy) ** 2;
}

function segmentIntersection([a, b]: Segment, [c, d]: Segment): DrawingPoint | null {
  const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y;
  const denominator = ux * vy - uy * vx;
  if (Math.abs(denominator) <= Number.EPSILON * Math.hypot(ux, uy) * Math.hypot(vx, vy)) return null;
  const dx = c.x - a.x, dy = c.y - a.y;
  const t = (dx * vy - dy * vx) / denominator;
  const s = (dx * uy - dy * ux) / denominator;
  return t >= 0 && t <= 1 && s >= 0 && s <= 1 ? { x: a.x + t * ux, y: a.y + t * uy } : null;
}

export function snapDraft({ snaps, shapes }: ReturnType<typeof buildDraftPicking>, at: DrawingPoint, tolerance: number, modes: Partial<Record<SnapKind, boolean>>) {
  let best: Snap | null = null, distance = tolerance ** 2;
  for (const hit of snaps) {
    if (!modes[hit.kind]) continue;
    const d = (at.x - hit.p.x) ** 2 + (at.y - hit.p.y) ** 2;
    if (d < distance) { best = hit; distance = d; }
  }
  if (modes.intersection && distance > 0) {
    const segments: Segment[] = [];
    for (const { segments: edges, bounds } of shapes) {
      if (at.x < bounds.minX - tolerance || at.x > bounds.maxX + tolerance || at.y < bounds.minY - tolerance || at.y > bounds.maxY + tolerance) continue;
      for (const edge of edges) if (distanceSquared(edge, at) < distance) segments.push(edge);
    }
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const p = segmentIntersection(segments[i], segments[j]);
        if (!p) continue;
        const d = (at.x - p.x) ** 2 + (at.y - p.y) ** 2;
        if (d < distance) { best = { p, kind: "intersection" }; distance = d; }
        if (distance === 0) return best;
      }
    }
  }
  return best;
}

export function pickDraft({ shapes }: ReturnType<typeof buildDraftPicking>, at: DrawingPoint, tolerance: number): number {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const { index, segments, circle, arc, ellipse, vertices, bounds } = shapes[i];
    if (at.x < bounds.minX - tolerance || at.x > bounds.maxX + tolerance || at.y < bounds.minY - tolerance || at.y > bounds.maxY + tolerance) continue;
    if (circle) {
      if (Math.abs(Math.hypot(at.x - circle.center.x, at.y - circle.center.y) - circle.radius) <= tolerance) return index;
      continue;
    }
    if (arc) {
      const x = at.x - arc.center.x, y = at.y - arc.center.y;
      if (Math.abs(Math.hypot(x, y) - arc.radius) <= tolerance && angleDelta(arc.angle, Math.atan2(y, x)) <= arc.sweep) return index;
    }
    if (ellipse && ellipse.major && ellipse.minor) {
      const { center, major, minor, theta } = ellipse;
      const dx = at.x - center.x, dy = at.y - center.y;
      const co = Math.cos(theta), si = Math.sin(theta);
      const x = dx * co + dy * si, y = -dx * si + dy * co;
      const angle = Math.atan2(y * major, x * minor);
      if (Math.hypot(x - major * Math.cos(angle), y - minor * Math.sin(angle)) <= tolerance) return index;
      continue;
    }
    if (segments.some((segment) => distanceSquared(segment, at) <= tolerance ** 2)) return index;
    if (!segments.length && vertices.some(({ x, y }) => (at.x - x) ** 2 + (at.y - y) ** 2 <= tolerance ** 2)) return index;
  }
  return -1;
}

export function windowDraft({ shapes }: ReturnType<typeof buildDraftPicking>, a: DrawingPoint, b: DrawingPoint): number[] {
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
  return shapes.filter(({ bounds }) => bounds.minX >= minX && bounds.maxX <= maxX && bounds.minY >= minY && bounds.maxY <= maxY)
    .map(({ index }) => index);
}

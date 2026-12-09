import type { DrawingPoint, DrawnElement } from "./drawingDocument";

type SnapKind = "end" | "mid" | "center";
type Snap = { p: DrawingPoint; kind: SnapKind };
type Shape = {
  index: number;
  vertices: DrawingPoint[];
  segments: [DrawingPoint, DrawingPoint][];
  circle?: { center: DrawingPoint; radius: number };
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

export function buildDraftPicking(elements: readonly DrawnElement[], hidden: ReadonlySet<string>, width: number, height: number, physical: boolean) {
  const snaps: Snap[] = [];
  const shapes: Shape[] = [];
  elements.forEach((element, index) => {
    if (hidden.has(element.layerId ?? "0")) return;
    const vertices = element.points.map(({ x, y }) => ({ x: x * width, y: y * height }));
    const [a, b] = vertices;
    if (!a) return;
    const segments: Shape["segments"] = [];
    let circle: Shape["circle"];
    if (element.type === "circle" && b) {
      const radius = Math.hypot(b.x - a.x, (b.y - a.y) * (physical ? 1 : width / height));
      circle = { center: a, radius };
      snaps.push({ p: a, kind: "center" });
    } else if (element.type === "arc" || element.type === "ellipse") {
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
    const bounds = { minX: a.x, minY: a.y, maxX: a.x, maxY: a.y };
    for (const { x, y } of vertices) {
      bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
    }
    if (circle) Object.assign(bounds, { minX: a.x - circle.radius, maxX: a.x + circle.radius, minY: a.y - circle.radius, maxY: a.y + circle.radius });
    shapes.push({ index, vertices, segments, circle, bounds });
  });
  return { snaps, shapes };
}

export function snapDraft({ snaps }: ReturnType<typeof buildDraftPicking>, at: DrawingPoint, tolerance: number, modes: Record<SnapKind, boolean>) {
  let best: Snap | null = null, distance = tolerance ** 2;
  for (const hit of snaps) {
    if (!modes[hit.kind]) continue;
    const d = (at.x - hit.p.x) ** 2 + (at.y - hit.p.y) ** 2;
    if (d < distance) { best = hit; distance = d; }
  }
  return best;
}

export function pickDraft({ shapes }: ReturnType<typeof buildDraftPicking>, at: DrawingPoint, tolerance: number): number {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const { index, segments, circle, vertices, bounds } = shapes[i];
    if (at.x < bounds.minX - tolerance || at.x > bounds.maxX + tolerance || at.y < bounds.minY - tolerance || at.y > bounds.maxY + tolerance) continue;
    if (circle) {
      if (Math.abs(Math.hypot(at.x - circle.center.x, at.y - circle.center.y) - circle.radius) <= tolerance) return index;
      continue;
    }
    for (const [a, b] of segments) {
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx ** 2 + dy ** 2 || 1)));
      if ((at.x - a.x - t * dx) ** 2 + (at.y - a.y - t * dy) ** 2 <= tolerance ** 2) return index;
    }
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

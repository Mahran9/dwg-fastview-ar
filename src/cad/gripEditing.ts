import type { DrawingPoint, DrawnElement } from "./drawingDocument";

const same = (a: DrawingPoint, b: DrawingPoint) => a.x === b.x && a.y === b.y;
const distance = (a: DrawingPoint, b: DrawingPoint) => Math.hypot(a.x - b.x, a.y - b.y);

export function moveGrip(type: DrawnElement["type"], points: readonly DrawingPoint[], index: number, target: DrawingPoint): DrawingPoint[] | null {
  const current = points[index];
  if (!current || same(current, target) || !["line", "rect", "circle", "arc", "polyline"].includes(type)) return null;
  const result = [...points];
  result[index] = target;
  if (type === "rect" && (same(result[0], result[1]) || result[0].x === result[1].x || result[0].y === result[1].y)) return null;
  if (type === "circle" || type === "arc") {
    if (index === 0) {
      return points.map((p) => ({ x: target.x + (p.x - current.x), y: target.y + (p.y - current.y) }));
    }
    const center = points[0];
    const radius = distance(center, index === 1 ? target : points[1]);
    if (!radius || same(center, target)) return null;
    if (type === "arc") {
      const direction = index === 1 ? points[2] : target;
      const length = distance(center, direction);
      if (!length) return null;
      result[2] = { x: center.x + (direction.x - center.x) * radius / length, y: center.y + (direction.y - center.y) * radius / length };
      const [a, b] = [result[1], result[2]].map((p) => Math.atan2(p.y - center.y, p.x - center.x));
      if (Math.abs(Math.sin((a - b) / 2)) < 1e-12) return null;
    }
  }
  if (type === "polyline" && points.length > 3 && same(points[0], points.at(-1)!)) {
    if (index === 0) result[result.length - 1] = target;
    else if (index === result.length - 1) result[0] = target;
  }
  return result.slice(1).some((p, i) => same(result[i], p)) ? null : result;
}

export function polarPoint(at: DrawingPoint, start: DrawingPoint, increment: number, aperture = 5): DrawingPoint | null {
  const dx = at.x - start.x, dy = at.y - start.y;
  if ((!dx && !dy) || !Number.isFinite(increment) || increment <= 0) return null;
  const angle = Math.atan2(dy, dx) * 180 / Math.PI;
  const nearest = Math.round(angle / increment) * increment;
  if (Math.abs(nearest - angle) > aperture) return null;
  const radians = nearest * Math.PI / 180;
  const length = Math.hypot(dx, dy);
  const clean = (n: number) => Math.abs(n) < 1e-14 ? 0 : n;
  return { x: start.x + length * clean(Math.cos(radians)), y: start.y + length * clean(Math.sin(radians)) };
}

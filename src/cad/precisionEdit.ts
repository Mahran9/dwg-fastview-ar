import type { DrawingPoint } from "./drawingDocument";

export type BoundaryOperation = "trim" | "extend";
export type CornerOperation = "fillet" | "chamfer";
export type ConnectionOperation = CornerOperation | "break" | "join";
export type ConnectionEdit =
  | { type: CornerOperation; firstId: string; secondId: string; firstPick: DrawingPoint; secondPick: DrawingPoint; size: number }
  | { type: "break"; targetId: string; pick: DrawingPoint }
  | { type: "join"; firstId: string; secondId: string };
export type PrecisionEdit =
  | { type: BoundaryOperation; boundaryId: string; targetId: string; pick: DrawingPoint }
  | { type: "offset"; targetId: string; distance: number }
  | { type: "grip"; targetId: string; index: number; pick: DrawingPoint }
  | ConnectionEdit;

const cross = (a: DrawingPoint, b: DrawingPoint) => a.x * b.y - a.y * b.x;
const difference = (a: DrawingPoint, b: DrawingPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const at = (a: DrawingPoint, v: DrawingPoint, t: number) => ({ x: a.x + t * v.x, y: a.y + t * v.y });

export function editLineAtBoundary(
  type: BoundaryOperation, [a, b]: readonly DrawingPoint[], [c, d]: readonly DrawingPoint[], pick: DrawingPoint,
): DrawingPoint[] | null {
  const u = difference(b, a), v = difference(d, c);
  const denominator = cross(u, v);
  if (Math.abs(denominator) <= Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) * 1e-12) return null;
  const delta = difference(c, a);
  const t = cross(delta, v) / denominator, s = cross(delta, u) / denominator;
  const eps = 1e-10;
  if (s < -eps || s > 1 + eps) return null;
  const cursor = difference(pick, a);
  const picked = (cursor.x * u.x + cursor.y * u.y) / (u.x ** 2 + u.y ** 2);
  const hit = at(c, v, Math.max(0, Math.min(1, s)));
  if (type === "trim") {
    if (t <= eps || t >= 1 - eps || Math.abs(picked - t) <= eps) return null;
    return picked < t ? [hit, b] : [a, hit];
  }
  if (picked < 0.5 && t < -eps) return [hit, b];
  if (picked >= 0.5 && t > 1 + eps) return [a, hit];
  return null;
}

export function offsetGeometry(type: "line" | "circle" | "arc", points: readonly DrawingPoint[], distance: number): DrawingPoint[] | null {
  if (!Number.isFinite(distance) || distance === 0) return null;
  const [a, b] = points, v = difference(b, a);
  const length = Math.hypot(v.x, v.y);
  if (!length) return null;
  if (type === "line") {
    const left = { x: -v.y / length, y: v.x / length };
    return [at(a, left, distance), at(b, left, distance)];
  }
  const radius = length + distance;
  if (radius <= 0 || radius === length) return null;
  const result = [a, at(a, v, radius / length)];
  if (type === "arc") {
    const end = difference(points[2], a);
    const endLength = Math.hypot(end.x, end.y);
    if (!endLength) return null;
    result.push(at(a, end, radius / endLength));
  }
  return result;
}

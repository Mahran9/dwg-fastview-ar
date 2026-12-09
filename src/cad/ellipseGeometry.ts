import type { DrawingPoint } from "./drawingDocument";
import { ENGINEERING_STAGE_WIDTH, ENGINEERING_STAGE_HEIGHT } from "./engineeringCoordinates.ts";

export function validOrientedEllipse(points: readonly DrawingPoint[]): boolean {
  if (points.length !== 3) return false;
  const { u, v } = ellipseAxes(points.map(({ x, y }) => ({ x: x * ENGINEERING_STAGE_WIDTH, y: y * ENGINEERING_STAGE_HEIGHT })), true);
  const a = Math.hypot(u.x, u.y), b = Math.hypot(v.x, v.y);
  return !!a && !!b && Number.isFinite(a + b) && Math.abs(u.x / a * (v.x / b) + u.y / a * (v.y / b)) <= 1e-7;
}

export function ellipseAxes([center, first, second]: readonly DrawingPoint[], oriented?: true) {
  return {
    center,
    u: { x: first.x - center.x, y: oriented ? first.y - center.y : 0 },
    v: { x: oriented ? second.x - center.x : 0, y: second.y - center.y },
  };
}

export function ellipsePrincipalAxes(u: DrawingPoint, v: DrawingPoint) {
  const xx = u.x ** 2 + v.x ** 2, yy = u.y ** 2 + v.y ** 2;
  const xy = u.x * u.y + v.x * v.y;
  const theta = Math.atan2(2 * xy, xx - yy) / 2;
  const major = Math.sqrt((xx + yy + Math.hypot(xx - yy, 2 * xy)) / 2);
  const minor = major ? Math.abs(u.x * v.y - u.y * v.x) / major : 0;
  return { major, minor, theta };
}

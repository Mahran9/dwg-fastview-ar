import type { DrawingPoint } from "./drawingDocument";
import { isDrawingCoordinate, parseDrawingNumber, parseDrawingPoint, type EngineeringUnit } from "./engineeringCoordinates.ts";

export type DrawingTransformMode = "move" | "copy" | "rotate" | "scale" | "mirror" | "erase";
export type DrawingTransform =
  | { type: "move" | "copy"; delta: DrawingPoint }
  | { type: "rotate" | "scale"; pivot: DrawingPoint; amount: number }
  | { type: "mirror"; start: DrawingPoint; end: DrawingPoint }
  | { type: "erase" };

export function parseDrawingTransform(type: DrawingTransformMode, first: string, second: string, unit: EngineeringUnit): DrawingTransform | null {
  if (type === "erase") return { type };
  if (type === "move" || type === "copy") {
    const delta = parseDrawingPoint(first);
    return delta && isDrawingCoordinate(delta, unit) && (type === "copy" || delta.x !== 0 || delta.y !== 0) ? { type, delta } : null;
  }
  const point = parseDrawingPoint(first);
  if (!point || !isDrawingCoordinate(point, unit)) return null;
  if (type === "mirror") {
    const end = parseDrawingPoint(second, point);
    return end && isDrawingCoordinate(end, unit) && (end.x !== point.x || end.y !== point.y) ? { type, start: point, end } : null;
  }
  const amount = parseDrawingNumber(second);
  if (amount === null || (type === "scale" ? amount <= 0 || amount === 1 : amount % 360 === 0)) return null;
  return { type, pivot: point, amount };
}

export function drawingTransformMatrix(command: Exclude<DrawingTransform, { type: "erase" }>) {
  if ("delta" in command) return { a: 1, b: 0, c: 0, d: 1, origin: { x: 0, y: 0 }, offset: command.delta };
  if ("start" in command) {
    const dx = command.end.x - command.start.x, dy = command.end.y - command.start.y;
    const length = Math.hypot(dx, dy);
    if (!length || !Number.isFinite(length)) return null;
    const ux = dx / length, uy = dy / length;
    const a = 2 * ux * ux - 1, b = 2 * ux * uy;
    return { a, b, c: b, d: -a, origin: command.start, offset: command.start };
  }
  const angle = (command.amount % 360) * Math.PI / 180;
  const snapAxis = (value: number) => Math.abs(value) < 1e-15 ? 0 : value;
  const a = command.type === "scale" ? command.amount : snapAxis(Math.cos(angle));
  const b = command.type === "scale" ? 0 : snapAxis(Math.sin(angle));
  return { a, b, c: -b, d: a, origin: command.pivot, offset: command.pivot };
}

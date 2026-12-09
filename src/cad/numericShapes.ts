import type { DrawnElement, DrawingPoint } from "./drawingDocument";
import { engineeringToStage, isDrawingCoordinate, parseDrawingNumber, parseDrawingPoint, type EngineeringUnit } from "./engineeringCoordinates.ts";
import { validOrientedEllipse } from "./ellipseGeometry.ts";

export type NumericShape = "rect" | "circle" | "polyline" | "arc" | "ellipse";

export function parseNumericShape(type: NumericShape, inputs: readonly string[], unit: EngineeringUnit, closed = false): DrawnElement | null {
  const [first = "", second = "", third = ""] = inputs;
  let points: DrawingPoint[] = [];
  if (type === "polyline") {
    const rows = first.trim().split(/[\n;؛]+/);
    if (rows.length < (closed ? 3 : 2) || rows.length > 1000) return null;
    for (const row of rows) {
      const previous = points.at(-1);
      const point = parseDrawingPoint(row, previous);
      if (!point || (previous && point.x === previous.x && point.y === previous.y)) return null;
      points.push(point);
    }
    if (closed) {
      const last = points.at(-1)!;
      if (last.x !== points[0].x || last.y !== points[0].y) points.push(points[0]);
      if (points.length < 4) return null;
    }
  } else {
    const center = parseDrawingPoint(first);
    if (!center) return null;
    if (type === "rect" || type === "ellipse") {
      const point = parseDrawingPoint(second, center);
      if (!point) return null;
      const dx = point.x - center.x, dy = point.y - center.y;
      if (type === "rect") {
        if (!dx || !dy) return null;
        points = [center, point];
      } else {
        const minor = parseDrawingNumber(third), major = Math.hypot(dx, dy);
        if (!major || minor === null || minor <= 0 || minor > major) return null;
        points = [center, point, { x: center.x - dy / major * minor, y: center.y + dx / major * minor }];
      }
    } else {
      const radius = parseDrawingNumber(second);
      if (radius === null || radius <= 0) return null;
      if (type === "circle") points = [center, { x: center.x + radius, y: center.y }];
      else {
        const angles = parseDrawingPoint(third);
        if (!angles || angles.y <= 0 || angles.y >= 360) return null;
        const start = angles.x % 360 * Math.PI / 180;
        const end = start + angles.y * Math.PI / 180;
        const at = (angle: number) => ({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
        points = [center, at(start), at(end)];
      }
    }
  }
  if (!points.every((point) => isDrawingCoordinate(point, unit))) return null;
  const stage = points.map((point) => engineeringToStage(point, unit));
  if (stage.slice(1).some((point, index) => point.x === stage[index].x && point.y === stage[index].y)) return null;
  if (type === "rect" && (stage[0].x === stage[1].x || stage[0].y === stage[1].y)) return null;
  if ((type === "arc" || type === "ellipse") && stage[0].x === stage[2].x && stage[0].y === stage[2].y) return null;
  if (type === "ellipse" && !validOrientedEllipse(stage)) return null;
  return { type, points: stage, color: "#0d9488", ...(type === "ellipse" ? { oriented: true } : {}) };
}

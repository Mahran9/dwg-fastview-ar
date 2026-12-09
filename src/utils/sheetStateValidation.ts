import type { BlueprintSheet, MeasurementPin, SheetMarkup } from "../types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isMeasurementPin(value: unknown): value is MeasurementPin {
  if (!isRecord(value)) return false;
  const isPoint = (point: unknown) => isRecord(point)
    && typeof point.x === "number" && Number.isFinite(point.x)
    && typeof point.y === "number" && Number.isFinite(point.y);
  const validCoordinates = value.coordinates === undefined
    || (isRecord(value.coordinates) && isPoint(value.coordinates) && typeof value.coordinates.unit === "string");
  return typeof value.id === "string" && typeof value.sheetId === "string"
    && ["count", "length", "area", "angle", "radius", "point"].includes(String(value.type))
    && typeof value.label === "string" && typeof value.calculatedValue === "number"
    && Number.isFinite(value.calculatedValue) && typeof value.color === "string"
    && typeof value.unit === "string" && Array.isArray(value.points) && value.points.every(isPoint)
    && validCoordinates;
}

export function isMarkup(value: unknown): value is SheetMarkup {
  if (!isRecord(value)) return false;
  const validPoint = (point: unknown) => isRecord(point)
    && typeof point.x === "number" && Number.isFinite(point.x)
    && typeof point.y === "number" && Number.isFinite(point.y);
  return typeof value.id === "string" && typeof value.color === "string"
    && ["cloud", "rect", "line", "arrow", "ellipse", "pen", "text"].includes(String(value.kind))
    && Array.isArray(value.points) && value.points.every(validPoint);
}

export function isCalibration(value: unknown): value is NonNullable<BlueprintSheet["calibration"]> {
  if (!isRecord(value)) return false;
  const validPoint = (point: unknown) => isRecord(point)
    && typeof point.x === "number" && Number.isFinite(point.x)
    && typeof point.y === "number" && Number.isFinite(point.y);
  return typeof value.metersPerPixel === "number" && Number.isFinite(value.metersPerPixel) && value.metersPerPixel > 0
    && typeof value.referenceMeters === "number" && Number.isFinite(value.referenceMeters) && value.referenceMeters > 0
    && validPoint(value.p1) && validPoint(value.p2) && typeof value.calibratedAt === "string";
}

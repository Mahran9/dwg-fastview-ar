export const ENGINEERING_UNITS = { mm: 1, cm: 10, m: 1000 } as const;
export type EngineeringUnit = keyof typeof ENGINEERING_UNITS;
export type DrawingUnit = "unitless" | EngineeringUnit;
export const ENGINEERING_STAGE_WIDTH = 1000;
export const ENGINEERING_STAGE_HEIGHT = 700;
const LIMIT_MM = 1e9;
type Point = Readonly<{ x: number; y: number }>;

export function isEngineeringUnit(value: unknown): value is EngineeringUnit {
  return typeof value === "string" && Object.hasOwn(ENGINEERING_UNITS, value);
}

export function stageToEngineering({ x, y }: Point, unit: EngineeringUnit): Point {
  const scale = ENGINEERING_UNITS[unit];
  return { x: (x - 0.5) * ENGINEERING_STAGE_WIDTH / scale, y: (0.5 - y) * ENGINEERING_STAGE_HEIGHT / scale };
}

export function engineeringToStage({ x, y }: Point, unit: EngineeringUnit): Point {
  const scale = ENGINEERING_UNITS[unit];
  return { x: 0.5 + x * scale / ENGINEERING_STAGE_WIDTH, y: 0.5 - y * scale / ENGINEERING_STAGE_HEIGHT };
}

function normalizeNumbers(text: string): string {
  return text.trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, ".").replace(/،/g, ",").replace(/−/g, "-");
}

export function parseDrawingNumber(text: string): number | null {
  const value = normalizeNumbers(text);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function parseDrawingPoint(text: string, origin?: Point): Point | null {
  let value = normalizeNumbers(text);
  const relative = value.startsWith("@");
  if (relative && !origin) return null;
  if (relative) value = value.slice(1).trim();
  const parts = value.split(",");
  if (parts.length !== 2) return null;
  const [x, y] = parts.map(parseDrawingNumber);
  if (x === null || y === null) return null;
  return relative && origin ? { x: origin.x + x, y: origin.y + y } : { x, y };
}

export function isDrawingCoordinate({ x, y }: Point, unit: EngineeringUnit): boolean {
  const limit = LIMIT_MM / ENGINEERING_UNITS[unit];
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= limit && Math.abs(y) <= limit;
}

export function orthogonalPoint(at: Point, start: Point): Point {
  return Math.abs(at.x - start.x) >= Math.abs(at.y - start.y) ? { x: at.x, y: start.y } : { x: start.x, y: at.y };
}

export function parseEngineeringLine(startText: string, endText: string, unit: EngineeringUnit):
  { start: Point; end: Point; length: number } | null {
  const start = parseDrawingPoint(startText);
  const end = start ? parseDrawingPoint(endText, start) : null;
  if (!start || !end || !isDrawingCoordinate(start, unit) || !isDrawingCoordinate(end, unit)) return null;
  const a = engineeringToStage(start, unit), b = engineeringToStage(end, unit);
  if (a.x === b.x && a.y === b.y) return null;
  return { start: a, end: b, length: Math.hypot(end.x - start.x, end.y - start.y) };
}

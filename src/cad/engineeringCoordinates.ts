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

function engineeringToStage({ x, y }: Point, unit: EngineeringUnit): Point {
  const scale = ENGINEERING_UNITS[unit];
  return { x: 0.5 + x * scale / ENGINEERING_STAGE_WIDTH, y: 0.5 - y * scale / ENGINEERING_STAGE_HEIGHT };
}

function parsePoint(text: string, origin?: Point): Point | null {
  let value = text.trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, ".").replace(/،/g, ",").replace(/−/g, "-");
  const relative = value.startsWith("@");
  if (relative && !origin) return null;
  if (relative) value = value.slice(1).trim();
  const parts = value.split(",").map((part) => part.trim());
  if (parts.length !== 2 || parts.some((part) => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(part))) return null;
  const [x, y] = parts.map(Number);
  return relative && origin ? { x: origin.x + x, y: origin.y + y } : { x, y };
}

export function parseEngineeringLine(startText: string, endText: string, unit: EngineeringUnit):
  { start: Point; end: Point; length: number } | null {
  const start = parsePoint(startText);
  const end = start ? parsePoint(endText, start) : null;
  const limit = LIMIT_MM / ENGINEERING_UNITS[unit];
  if (!start || !end || [start.x, start.y, end.x, end.y].some((n) => !Number.isFinite(n) || Math.abs(n) > limit)) return null;
  const a = engineeringToStage(start, unit), b = engineeringToStage(end, unit);
  if (a.x === b.x && a.y === b.y) return null;
  return { start: a, end: b, length: Math.hypot(end.x - start.x, end.y - start.y) };
}

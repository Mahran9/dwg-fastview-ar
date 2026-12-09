import type { DrawingPoint } from "./drawingDocument";
import type { CornerOperation } from "./precisionEdit";

const sub = (a: DrawingPoint, b: DrawingPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: DrawingPoint, b: DrawingPoint) => a.x * b.x + a.y * b.y;
const cross = (a: DrawingPoint, b: DrawingPoint) => a.x * b.y - a.y * b.x;
const along = (a: DrawingPoint, v: DrawingPoint, t: number) => ({ x: a.x + v.x * t, y: a.y + v.y * t });
const EPS = 1e-10;

export function breakLine([a, b]: readonly DrawingPoint[], pick: DrawingPoint) {
  const d = sub(b, a);
  const t = dot(sub(pick, a), d) / dot(d, d);
  return t > EPS && t < 1 - EPS ? along(a, d, t) : null;
}

export function joinPaths(a: readonly DrawingPoint[], b: readonly DrawingPoint[], tolerance: number): DrawingPoint[] | null {
  const close = (p: DrawingPoint, q: DrawingPoint) => Math.hypot(p.x - q.x, p.y - q.y) <= tolerance;
  if (close(a[0], a.at(-1)!) || close(b[0], b.at(-1)!)) return null;
  const matches = ([false, true] as const).flatMap((reverseA) => ([false, true] as const)
    .filter((reverseB) => close(a[reverseA ? 0 : a.length - 1], b[reverseB ? b.length - 1 : 0]))
    .map((reverseB) => ({ reverseA, reverseB })));
  if (matches.length !== 1) return null;
  const [{ reverseA, reverseB }] = matches;
  const start = reverseA ? [...a].reverse() : [...a];
  const end = reverseB ? [...b].reverse() : b;
  const joint = start.at(-1)!;
  const back = sub(start.at(-2)!, joint), forward = sub(end[1], joint);
  // Reject retracing the same segment from the joint.
  if (dot(back, forward) > 0 && Math.abs(cross(back, forward)) <= EPS * Math.hypot(back.x, back.y) * Math.hypot(forward.x, forward.y)) return null;
  return start.concat(end.slice(1));
}

export function connectCorner(
  type: CornerOperation, first: readonly DrawingPoint[], second: readonly DrawingPoint[],
  picks: readonly [DrawingPoint, DrawingPoint], size: number,
) {
  if (!Number.isFinite(size) || size <= 0) return null;
  const [a, b] = first, [c, d] = second;
  const ab = sub(b, a), cd = sub(d, c);
  const den = cross(ab, cd);
  if (Math.abs(den) <= EPS * Math.hypot(ab.x, ab.y) * Math.hypot(cd.x, cd.y)) return null;
  const delta = sub(c, a);
  const t = cross(delta, cd) / den, s = cross(delta, ab) / den;
  if (t < -EPS || t > 1 + EPS || s < -EPS || s > 1 + EPS) return null;
  const vertex = along(a, ab, Math.max(0, Math.min(1, t)));
  const branch = (line: readonly DrawingPoint[], pick: DrawingPoint, dir: DrawingPoint) => {
    const hit = dot(sub(pick, vertex), dir);
    if (Math.abs(hit) <= EPS * dot(dir, dir)) return null;
    const index = hit < 0 ? 0 : 1;
    const vector = sub(line[index], vertex);
    const length = Math.hypot(vector.x, vector.y);
    return length ? { index, length, direction: { x: vector.x / length, y: vector.y / length } } : null;
  };
  const left = branch(first, picks[0], ab), right = branch(second, picks[1], cd);
  if (!left || !right) return null;
  const u = left.direction, v = right.direction;
  const angle = Math.atan2(Math.abs(cross(u, v)), dot(u, v));
  const setback = type === "fillet" ? size / Math.tan(angle / 2) : size;
  if (!(setback < left.length * (1 - EPS) && setback < right.length * (1 - EPS))) return null;
  const p = along(vertex, u, setback), q = along(vertex, v, setback);
  const firstLine = left.index === 0 ? [a, p] : [p, b];
  const secondLine = right.index === 0 ? [c, q] : [q, d];
  if (type === "chamfer") return { firstLine, secondLine, connector: [p, q] };
  const turn = cross(u, v);
  const normal = { x: -u.y * Math.sign(turn), y: u.x * Math.sign(turn) };
  const center = along(p, normal, size);
  const connector = cross(sub(p, center), sub(q, center)) > 0 ? [center, p, q] : [center, q, p];
  return { firstLine, secondLine, connector };
}

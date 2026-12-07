/**
 * Geometry of a DIMENSION drawn from its definition points, for dimensions that have no block (made in this app,
 * or a file whose dimension block is missing). Points in drawing units; text value formatted with digits 0-9.
 */
import type { XY } from "./curves";
import { arcPoints } from "./curves";

export interface DimDraw {
  lines: XY[][];
  arrows: XY[][];
  text: { x: number; y: number; rot: number; value: string } | null;
}

const sub = (a: XY, b: XY) => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: XY, b: XY) => ({ x: a.x + b.x, y: a.y + b.y });
const mulS = (a: XY, k: number) => ({ x: a.x * k, y: a.y * k });
const len = (a: XY) => Math.hypot(a.x, a.y);
const unit = (a: XY) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
const dot = (a: XY, b: XY) => a.x * b.x + a.y * b.y;

export function formatDimValue(v: number, decimals = 2): string {
  if (!Number.isFinite(v)) return "";
  return Number(v.toFixed(decimals)).toLocaleString("en-US", { maximumFractionDigits: decimals, useGrouping: false });
}

function arrow(tip: XY, dir: XY, size: number): XY[] {
  const d = unit(dir), n = { x: -d.y, y: d.x };
  const back = sub(tip, mulS(d, size));
  return [tip, add(back, mulS(n, size / 6)), sub(back, mulS(n, size / 6))];
}

/** dimensionType & 7: 0 rotated/linear, 1 aligned, 2 angular, 3 diameter, 4 radius, 5 angular 3-point. */
export function dimensionGeometry(e: any, textHeight?: number): DimDraw | null {
  const kind = (Number(e?.dimensionType) || 0) & 7;
  const p1: XY | undefined = e.linearOrAngularPoint1, p2: XY | undefined = e.linearOrAngularPoint2;
  const def: XY | undefined = e.anchorPoint;
  const out: DimDraw = { lines: [], arrows: [], text: null };
  if ((kind === 0 || kind === 1) && p1 && p2 && def) {
    // Direction of the dimension line: aligned follows p1→p2, rotated uses its angle.
    const dir = kind === 1 ? unit(sub(p2, p1)) : { x: Math.cos(((Number(e.angle) || 0) * Math.PI) / 180), y: Math.sin(((Number(e.angle) || 0) * Math.PI) / 180) };
    const nrm = { x: -dir.y, y: dir.x };
    const proj = (p: XY) => add(def, mulS(dir, dot(sub(p, def), dir)));
    const d1 = proj(p1), d2 = proj(p2);
    const measured = Math.abs(dot(sub(p2, p1), dir));
    const h = textHeight || Math.max(measured / 25, 1e-6);
    const ext = h * 0.6;
    const sgn1 = Math.sign(dot(sub(d1, p1), nrm)) || 1, sgn2 = Math.sign(dot(sub(d2, p2), nrm)) || 1;
    out.lines.push([add(p1, mulS(nrm, sgn1 * h * 0.3)), add(d1, mulS(nrm, sgn1 * ext))]);
    out.lines.push([add(p2, mulS(nrm, sgn2 * h * 0.3)), add(d2, mulS(nrm, sgn2 * ext))]);
    out.lines.push([d1, d2]);
    const along = unit(sub(d2, d1));
    out.arrows.push(arrow(d1, mulS(along, -1), h), arrow(d2, along, h));
    const mid = mulS(add(d1, d2), 0.5);
    let rot = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
    if (rot > 90.0001 || rot <= -90) rot += 180;
    const r = (rot * Math.PI) / 180;
    const up = { x: -Math.sin(r), y: Math.cos(r) };
    const value = e.text && e.text !== "<>" ? String(e.text).replace("<>", formatDimValue(measured)) : formatDimValue(e.actualMeasurement ?? measured);
    out.text = { ...add(mid, mulS(up, h * 0.4)), rot, value };
    return out;
  }
  if ((kind === 3 || kind === 4) && def) {
    // radius: 10 = centre, 15 = point on the curve; diameter: 10 and 15 are opposite points on the curve.
    const q: XY | undefined = e.diameterOrRadiusPoint;
    if (!q) return null;
    const center = kind === 4 ? def : mulS(add(def, q), 0.5);
    const r = len(sub(q, center));
    const h = textHeight || Math.max(r / 8, 1e-6);
    const dir = unit(sub(q, center));
    const startPt = kind === 4 ? center : def;
    out.lines.push([startPt, q]);
    out.arrows.push(arrow(q, dir, h));
    if (kind === 3) out.arrows.push(arrow(def, mulS(dir, -1), h));
    let rot = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
    if (rot > 90.0001 || rot <= -90) rot += 180;
    const mid = mulS(add(startPt, q), 0.5);
    const prefix = kind === 4 ? "R" : "Ø";
    const val = e.actualMeasurement ?? (kind === 4 ? r : 2 * r);
    out.text = { ...add(mid, mulS({ x: -Math.sin((rot * Math.PI) / 180), y: Math.cos((rot * Math.PI) / 180) }, h * 0.4)), rot, value: e.text && e.text !== "<>" ? String(e.text) : `${prefix}${formatDimValue(val)}` };
    return out;
  }
  if (kind === 2 || kind === 5) {
    // 3-point angular: 15 = vertex, 13 / 14 = points on the two legs, 16 = arc position.
    const vtx: XY | undefined = kind === 5 ? e.diameterOrRadiusPoint : e.arcPoint;
    if (!vtx || !p1 || !p2) return null;
    const a0 = Math.atan2(p1.y - vtx.y, p1.x - vtx.x), a1 = Math.atan2(p2.y - vtx.y, p2.x - vtx.x);
    const arcAt: XY = (kind === 5 ? e.anchorPoint : e.arcPoint) || p1;
    const r = Math.max(len(sub(arcAt, vtx)), 1e-9);
    let s = a0, f = a1;
    let sweep = f - s; while (sweep < 0) sweep += Math.PI * 2;
    if (sweep > Math.PI) { const t = s; s = f; f = t; sweep = Math.PI * 2 - sweep; }
    const pts = arcPoints(vtx, r, s, s + sweep, 48);
    out.lines.push(pts);
    out.lines.push([vtx, add(vtx, mulS(unit(sub(p1, vtx)), r))]);
    out.lines.push([vtx, add(vtx, mulS(unit(sub(p2, vtx)), r))]);
    const h = textHeight || r / 8;
    const midA = s + sweep / 2;
    const deg = (sweep * 180) / Math.PI;
    let rot = (midA * 180) / Math.PI - 90;
    if (rot > 90.0001 || rot <= -90) rot += 180;
    out.text = { x: vtx.x + (r + h * 0.6) * Math.cos(midA), y: vtx.y + (r + h * 0.6) * Math.sin(midA), rot, value: e.text && e.text !== "<>" ? String(e.text) : `${formatDimValue(e.actualMeasurement !== undefined && e.actualMeasurement > Math.PI * 2 + 0.01 ? e.actualMeasurement : deg, 1)}°` };
    return out;
  }
  return null;
}

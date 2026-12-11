/**
 * Draws a display list on a canvas like a CAD program: colours (ACI / true colour / ByLayer / ByBlock), linetypes
 * scaled by LTSCALE, lineweights, solid and pattern hatches, aligned single- and multi-line text.
 * Geometry is batched per layer and style into Path2D objects built once per display list; a frame only sets the
 * transform and strokes the batches that are on screen, so panning a large drawing stays smooth.
 */
import type { DisplayList, DPrim, DPattern, DText } from "./displayList";
import { aciToHex, isContinuous, STANDARD_LINETYPES, trueColorToHex } from "./cadStyle";
import { onPaperColor } from "../paperColor";
import { drawCanvasText, type CanvasTextRun } from "./canvasText";

export interface LayerStyle { color: string; ltype: string; lw: number }

export interface CadRenderStyle {
  dark: boolean;
  /** Layers switched off / frozen by the person (false = hidden). */
  layerVisibility: Record<string, boolean>;
  /** Raw layer table of the drawing (name → record with colorIndex / trueColor / lineType / lineweight). */
  layerTable: Record<string, any>;
  lineTypes: Record<string, any>;
  ltScale: number;
  showLineweight: boolean;
  highlightLayer?: string;
  /** Handles drawn highlighted (selection). */
  selected?: Set<string>;
  collectText?: (run: CanvasTextRun) => void;
}

/** Stage placement: stage px = offset + (world − min) × scale, y flipped (stage height H). */
export interface StageFit { scale: number; offsetX: number; offsetY: number; minX: number; minY: number; H: number }

export const DARK_BG = "#1b1f24";

/** Colours authored for a black screen stay; ones too dark to see on it are lifted (black becomes white). */
export function onDarkColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || "").trim());
  if (!m) return "#e5e7eb";
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum >= 0.3) return `#${m[1]}`;
  if (Math.max(r, g, b) - Math.min(r, g, b) < 30) return "#e5e7eb";
  const k = 0.3 / Math.max(lum, 0.02);
  const c = (v: number) => Math.min(255, Math.round(v * k + 40)).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** A layer's raw colour, linetype and lineweight from the layer table (defaults when the layer is not defined). */
export function layerStyle(table: Record<string, any>, name: string): LayerStyle {
  const l = table?.[name];
  if (!l) return { color: "#ffffff", ltype: "CONTINUOUS", lw: -3 };
  const color = typeof l.trueColor === "number" && l.trueColor >= 0 ? trueColorToHex(l.trueColor)
    : typeof l.colorIndex === "number" ? aciToHex(l.colorIndex)
    : typeof l.color === "string" && /^#/.test(l.color) ? l.color
    : typeof l.color === "number" ? aciToHex(Math.abs(l.color)) : "#ffffff";
  return { color, ltype: String(l.lineType || "CONTINUOUS"), lw: typeof l.lineweight === "number" ? l.lineweight : -3 };
}

interface Chunk { path: Path2D; minX: number; minY: number; maxX: number; maxY: number; evenOdd?: boolean }
interface Batch { opacity?: number; layer: string; color: string; ltype: string; lw: number; ltScale: number; width: number; kind: DPrim["kind"]; chunks: Chunk[] }
interface Prepared { ox: number; oy: number; batches: Batch[]; patternPaths: Map<DPattern, Path2D>; texts: DText[] }

const prepared = new WeakMap<DisplayList, Prepared>();
const CHUNK = 4000;

function prepare(list: DisplayList): Prepared {
  const hit = prepared.get(list);
  if (hit) return hit;
  const ox = list.bounds?.minX ?? 0, oy = list.bounds?.minY ?? 0;
  const byKey = new Map<string, { b: Batch; cur: Chunk | null; n: number }>();
  const groups = new Map<string, DPrim[]>();
  for (const p of list.prims) {
    if (p.kind === "region") continue;
    const grp = (p as any).group as string | undefined;
    if (grp) { const a = groups.get(grp) || []; a.push(p); groups.set(grp, a); continue; }
    const key = `${p.kind}|${p.layer}|${p.color}|${p.ltype}|${p.lw}|${p.width}|${Math.round(p.ltScale * 1000)}`;
    let s = byKey.get(key);
    if (!s) {
      s = { b: { layer: p.layer, color: p.color, ltype: p.ltype, lw: p.lw, ltScale: p.ltScale, width: p.width, kind: p.kind, chunks: [] }, cur: null, n: 0 };
      byKey.set(key, s);
    }
    if (!s.cur || s.n >= CHUNK) {
      s.cur = { path: new Path2D(), minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      s.b.chunks.push(s.cur);
      s.n = 0;
    }
    const c = s.cur;
    const pts = p.pts;
    c.path.moveTo(pts[0] - ox, pts[1] - oy);
    for (let i = 2; i < pts.length; i += 2) c.path.lineTo(pts[i] - ox, pts[i + 1] - oy);
    if (p.closed) c.path.closePath();
    if (p.minX < c.minX) c.minX = p.minX; if (p.maxX > c.maxX) c.maxX = p.maxX;
    if (p.minY < c.minY) c.minY = p.minY; if (p.maxY > c.maxY) c.maxY = p.maxY;
    s.n++;
  }
  const batches = [...byKey.values()].map((s) => s.b);
  // Multi-loop solid hatches: one even-odd path each, so their holes stay open.
  for (const ps of groups.values()) {
    const p0 = ps[0];
    const path = new Path2D();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of ps) {
      path.moveTo(p.pts[0] - ox, p.pts[1] - oy);
      for (let i = 2; i < p.pts.length; i += 2) path.lineTo(p.pts[i] - ox, p.pts[i + 1] - oy);
      path.closePath();
      minX = Math.min(minX, p.minX); minY = Math.min(minY, p.minY); maxX = Math.max(maxX, p.maxX); maxY = Math.max(maxY, p.maxY);
    }
    batches.push({ opacity:p0.opacity, layer: p0.layer, color: p0.color, ltype: "L", lw: p0.lw, ltScale: 1, width: 0, kind: "fill", chunks: [{ path, minX, minY, maxX, maxY, evenOdd: true }] });
  }
  // fills first, then strokes (CAD draws solid fills beneath the linework they are hatched between)
  batches.sort((a, b) => (a.kind === "fill" ? 0 : 1) - (b.kind === "fill" ? 0 : 1));
  const patternPaths = new Map<DPattern, Path2D>();
  for (const pt of list.patterns) {
    const path = new Path2D();
    for (const lp of pt.loops) {
      path.moveTo(lp[0] - ox, lp[1] - oy);
      for (let i = 2; i < lp.length; i += 2) path.lineTo(lp[i] - ox, lp[i + 1] - oy);
      path.closePath();
    }
    patternPaths.set(pt, path);
  }
  const out: Prepared = { ox, oy, batches, patternPaths, texts: list.texts };
  prepared.set(list, out);
  return out;
}

/** CAD dash pattern (negative = gap, 0 = dot) → canvas dash array in drawing units. */
function dashArray(pattern: number[], scale: number, dotLen: number): number[] | null {
  if (!pattern?.length) return null;
  const segs: number[] = [];
  let lastIsDash: boolean | null = null;
  for (const raw of pattern) {
    const v = Number(raw) || 0;
    const dash = v >= 0;
    const len = v === 0 ? dotLen : Math.abs(v) * scale;
    if (lastIsDash === dash) segs[segs.length - 1] += len;
    else { if (segs.length === 0 && !dash) segs.push(0); segs.push(len); lastIsDash = dash; }
  }
  if (segs.length % 2 === 1) segs.push(segs.length === 1 ? segs[0] : 0);
  const total = segs.reduce((s, v) => s + v, 0);
  return total > 0 ? segs : null;
}

function findLinetype(name: string, table: Record<string, any>): number[] | null {
  if (isContinuous(name)) return null;
  const direct = table?.[name] ?? Object.values(table || {}).find((l: any) => String(l?.name).toUpperCase() === name.toUpperCase());
  const pat = (direct as any)?.pattern;
  if (Array.isArray(pat) && pat.length) return pat;
  return STANDARD_LINETYPES[name.toUpperCase()] ?? null;
}

/**
 * Draws the list. `ctx` must already carry the stage → device transform; `fit` places the drawing in the stage.
 * `pxPerStage` is device-independent screen px per stage unit (the zoom), `visStage` the visible stage rectangle.
 */
export function renderDisplayList(
  ctx: CanvasRenderingContext2D,
  list: DisplayList,
  fit: StageFit,
  style: CadRenderStyle,
  pxPerStage: number,
  visStage: { x0: number; y0: number; x1: number; y1: number },
) {
  const P = prepare(list);
  const k = fit.scale * pxPerStage; // screen px per drawing unit
  if (!(k > 0) || !Number.isFinite(k)) return;
  // visible world rectangle
  const wx0 = fit.minX + (visStage.x0 - fit.offsetX) / fit.scale;
  const wx1 = fit.minX + (visStage.x1 - fit.offsetX) / fit.scale;
  const wy0 = fit.minY + (fit.H - visStage.y1 - fit.offsetY) / fit.scale;
  const wy1 = fit.minY + (fit.H - visStage.y0 - fit.offsetY) / fit.scale;
  const onScreen = (b: { minX: number; minY: number; maxX: number; maxY: number }) => !(b.maxX < wx0 || b.minX > wx1 || b.maxY < wy0 || b.minY > wy1);

  const colorCache = new Map<string, string>();
  const adapt = (hex: string) => {
    let c = colorCache.get(hex);
    if (!c) { c = style.dark ? onDarkColor(hex) : onPaperColor(hex); colorCache.set(hex, c); }
    return c;
  };
  const lsCache = new Map<string, LayerStyle>();
  const lay = (name: string) => { let s = lsCache.get(name); if (!s) { s = layerStyle(style.layerTable, name); lsCache.set(name, s); } return s; };
  const hl = style.highlightLayer ? style.highlightLayer.trim().toUpperCase() : "";
  const hlColour = style.dark ? "#5eead4" : "#0b8a7e";
  const resolveColor = (layer: string, color: string) => adapt(color === "L" || color === "B" ? lay(layer).color : color);
  const ltScale = style.ltScale > 0 ? style.ltScale : 1;

  ctx.save();
  // drawing units (relative to the list origin) → stage
  ctx.transform(fit.scale, 0, 0, -fit.scale, fit.offsetX + (P.ox - fit.minX) * fit.scale, fit.H - fit.offsetY - (P.oy - fit.minY) * fit.scale);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const b of P.batches) {
    if (style.layerVisibility[b.layer] === false) continue;
    const isHl = !!hl && b.layer.trim().toUpperCase() === hl;
    ctx.globalAlpha = (hl && !isHl ? 0.2 : 1) * (b.opacity ?? 1);
    const colour = isHl ? hlColour : resolveColor(b.layer, b.color);
    if (b.kind === "fill") {
      ctx.fillStyle = colour;
      for (const c of b.chunks) if (onScreen(c)) ctx.fill(c.path, c.evenOdd ? "evenodd" : "nonzero");
      continue;
    }
    const lw = b.lw >= 0 ? b.lw : b.lw === -1 || b.lw === -2 ? lay(b.layer).lw : -3;
    const px = b.width > 0 ? Math.max(1, b.width * k) : style.showLineweight ? Math.min(8, Math.max(1, (lw >= 0 ? lw : 25) / 25)) : 1;
    ctx.lineWidth = (isHl ? Math.max(px, 2.5) : px) / k;
    ctx.strokeStyle = colour;
    const ltName = b.ltype === "L" || b.ltype === "B" ? lay(b.layer).ltype : b.ltype;
    const pat = findLinetype(ltName, style.lineTypes);
    let dash: number[] | null = null;
    if (pat) {
      const scale = ltScale * b.ltScale;
      const total = pat.reduce((s, v) => s + Math.abs(Number(v) || 0), 0) * scale;
      if (total * k >= 3) dash = dashArray(pat, scale, 0.5 / k);
    }
    ctx.setLineDash(dash || []);
    for (const c of b.chunks) if (onScreen(c)) ctx.stroke(c.path);
  }
  ctx.setLineDash([]);

  // Pattern hatches: parallel line families clipped by the boundary.
  let patternBudget = 3000;
  for (const pt of list.patterns) {
    if (style.layerVisibility[pt.layer] === false || !onScreen(pt)) continue;
    if (patternBudget-- <= 0) break;
    const path = P.patternPaths.get(pt);
    if (!path) continue;
    const isHl = !!hl && pt.layer.trim().toUpperCase() === hl;
    ctx.globalAlpha = (hl && !isHl ? 0.2 : 1) * (pt.opacity ?? 1);
    const colour = isHl ? hlColour : resolveColor(pt.layer, pt.color);
    const rx0 = Math.max(pt.minX, wx0), rx1 = Math.min(pt.maxX, wx1), ry0 = Math.max(pt.minY, wy0), ry1 = Math.min(pt.maxY, wy1);
    if (rx1 <= rx0 || ry1 <= ry0) continue;
    ctx.save();
    ctx.clip(path, "evenodd");
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1 / k;
    for (const L of pt.lines) {
      const a = (L.angle * Math.PI) / 180;
      const d = { x: Math.cos(a), y: Math.sin(a) }, n = { x: -d.y, y: d.x };
      const spacing = Math.abs(L.offset.x * n.x + L.offset.y * n.y);
      if (!(spacing > 0) || spacing * k < 2.5) {
        // too dense to read on screen: a light tint instead of a smear of lines
        ctx.globalAlpha = (hl && !isHl ? 0.2 : 1) * 0.22 * (pt.opacity ?? 1);
        ctx.fillStyle = colour;
        ctx.fill(path, "evenodd");
        ctx.globalAlpha = hl && !isHl ? 0.2 : 1;
        break;
      }
      const corners = [[rx0, ry0], [rx1, ry0], [rx0, ry1], [rx1, ry1]].map(([x, y]) => ({ x: x - P.ox, y: y - P.oy }));
      const bx = L.base.x - P.ox, by = L.base.y - P.oy;
      const projN = corners.map((c) => (c.x - bx) * n.x + (c.y - by) * n.y);
      const projD = corners.map((c) => (c.x - bx) * d.x + (c.y - by) * d.y);
      const offN = L.offset.x * n.x + L.offset.y * n.y, offD = L.offset.x * d.x + L.offset.y * d.y;
      const k0 = Math.ceil(Math.min(...projN) / offN), k1 = Math.floor(Math.max(...projN) / offN);
      const kLo = Math.min(k0, k1), kHi = Math.max(k0, k1);
      if (kHi - kLo > 1500) continue;
      const tMin = Math.min(...projD), tMax = Math.max(...projD);
      const dashes = L.dashes.length ? dashArray(L.dashes, 1, 0.5 / k) : null;
      const plen = dashes ? dashes.reduce((s, v) => s + v, 0) : 0;
      ctx.setLineDash(dashes && plen * k >= 3 ? dashes : []);
      for (let i = kLo; i <= kHi; i++) {
        const ox = bx + i * L.offset.x, oy = by + i * L.offset.y;
        // start of the drawn piece, measured along the line from this line's own origin
        const t0 = tMin - i * offD - 1;
        const t1 = tMax - i * offD + 1;
        if (dashes && plen > 0) ctx.lineDashOffset = ((t0 % plen) + plen) % plen;
        ctx.beginPath();
        ctx.moveTo(ox + d.x * t0, oy + d.y * t0);
        ctx.lineTo(ox + d.x * t1, oy + d.y * t1);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.restore();
  }
  ctx.restore();

  // Selection highlight (drawn over everything, constant screen width).
  if (style.selected && style.selected.size) {
    ctx.save();
    ctx.transform(fit.scale, 0, 0, -fit.scale, fit.offsetX + (P.ox - fit.minX) * fit.scale, fit.H - fit.offsetY - (P.oy - fit.minY) * fit.scale);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = style.dark ? "#38bdf8" : "#0369a1";
    ctx.lineWidth = 2.2 / k;
    ctx.setLineDash([6 / k, 4 / k]);
    for (const p of list.prims) {
      if (!style.selected.has(p.src) || !onScreen(p)) continue;
      ctx.beginPath();
      ctx.moveTo(p.pts[0] - P.ox, p.pts[1] - P.oy);
      for (let i = 2; i < p.pts.length; i += 2) ctx.lineTo(p.pts[i] - P.ox, p.pts[i + 1] - P.oy);
      if (p.closed) ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Texts in stage space (sharp at every zoom), aligned as the file says, skipped when too small to read.
  const tx = (x: number) => fit.offsetX + (x - fit.minX) * fit.scale;
  const ty = (y: number) => fit.H - (fit.offsetY + (y - fit.minY) * fit.scale);
  let budget = 6000;
  ctx.save();
  ctx.direction = "ltr";
  for (const t of P.texts) {
    if (style.layerVisibility[t.layer] === false) continue;
    const hStage = t.h * fit.scale;
    const hPx = hStage * pxPerStage;
    if (hPx < 4) continue;
    const sx = tx(t.x), sy = ty(t.y);
    const reach = Math.max(hStage * 40, (t.wrap || 0) * fit.scale) + 20 / pxPerStage;
    if (sx < visStage.x0 - reach || sx > visStage.x1 + reach || sy < visStage.y0 - reach || sy > visStage.y1 + reach) continue;
    if (budget-- <= 0) break;
    const isHl = !!hl && t.layer.trim().toUpperCase() === hl;
    const selected = !!style.selected?.has(t.src);
    ctx.globalAlpha = hl && !isHl ? 0.2 : 1;
    ctx.fillStyle = selected ? (style.dark ? "#38bdf8" : "#0369a1") : isHl ? hlColour : resolveColor(t.layer, t.color);
    drawText(ctx, t, sx, sy, hStage, style.collectText);
  }
  ctx.restore();
}

function drawText(ctx: CanvasRenderingContext2D, t: DText, sx: number, sy: number, hStage: number, collect?: (run: CanvasTextRun) => void) {
  const em = hStage * 1.4;
  ctx.font = `${em}px "Segoe UI", Tahoma, Arial, sans-serif`;
  ctx.save();
  ctx.translate(sx, sy);
  if (t.rot) ctx.rotate(-(t.rot * Math.PI) / 180);
  if (t.widthFactor !== 1) ctx.scale(t.widthFactor, 1);
  // Arabic from a keyboard-mapped CAD font runs leftward from its point.
  const left = t.rtl ? t.hAlign === 0 ? "right" : t.hAlign === 2 ? "left" : "center" : t.hAlign === 1 ? "center" : t.hAlign === 2 ? "right" : "left";
  ctx.textAlign = left as CanvasTextAlign;
  ctx.direction = t.direction;
  let lines = t.text.split("\n");
  if (t.mtext && t.wrap > 0) {
    const maxW = (t.wrap * hStage) / Math.max(t.h, 1e-12) / Math.max(t.widthFactor, 0.01);
    const wrapped: string[] = [];
    for (const line of lines) {
      if (ctx.measureText(line).width <= maxW * 1.02) { wrapped.push(line); continue; }
      let cur = "";
      for (const w of line.split(" ")) {
        const next = cur ? `${cur} ${w}` : w;
        if (cur && ctx.measureText(next).width > maxW) { wrapped.push(cur); cur = w; } else cur = next;
      }
      if (cur) wrapped.push(cur);
    }
    lines = wrapped;
  }
  lines = lines.slice(0, 200);
  const adv = hStage * 1.667 * (t.lineSpacing || 1);
  if (!t.mtext) {
    ctx.textBaseline = t.vAlign === 3 ? "top" : t.vAlign === 2 ? "middle" : t.vAlign === 1 ? "bottom" : "alphabetic";
    drawCanvasText(ctx, lines.join(" ").slice(0, 400), 0, 0, collect);
  } else {
    // MTEXT: attachment point top / middle / bottom of the whole block.
    ctx.textBaseline = "alphabetic";
    const blockH = hStage + adv * (lines.length - 1);
    const firstBase = t.vAlign === 3 ? hStage : t.vAlign === 2 ? hStage - blockH / 2 : hStage - blockH;
    lines.forEach((ln, i) => drawCanvasText(ctx, ln.slice(0, 400), 0, firstBase + i * adv, collect));
  }
  ctx.restore();
}

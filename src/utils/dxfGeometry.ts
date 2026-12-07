/**
 * DXF/DWG drawings for the viewer's takeoff tools (utils/smartTakeoff): every model-space entity, with block inserts
 * expanded, as lines in the same page-fraction geometry a PDF sheet keeps, plus the written texts and the block
 * inserts themselves (counted by block name). The fit matches renderDxfToCanvas on the 1000 × 700 stage, so a tap
 * on the canvas lands on the same place. "Same colour" for a DXF means the same layer and colour.
 */
import type { PageGeometry } from "./sheetGeometry";
import { F_CLOSED, F_FILLED, F_STROKED, F_DASHED } from "./sheetGeometry";
import type { TextToken } from "./smartTakeoff";
import { buildDisplayList } from "./cad/displayList";
import { isContinuous } from "./cad/cadStyle";

export const DXF_STAGE_W = 1000, DXF_STAGE_H = 700, DXF_PADDING = 40;
/** The stage is treated as an A3-like sheet so the tools' symbol sizes and tolerances read as on a printed page. */
const PAGE_W = 1190, PAGE_H = (1190 * DXF_STAGE_H) / DXF_STAGE_W;

type XY = { x: number; y: number };
export interface DxfPrim {
  pts: XY[];
  closed: boolean;
  filled: boolean;
  dashed: boolean;
  layer: string;
  color: string;
  entityType: string;
  lineType: string;
  lineWeight?: number;
  handle?: string;
  blockName?: string;
  vertexCount?: number;
}
export interface DxfText {
  text: string;
  x: number;
  y: number;
  /** Height and angle (degrees) in drawing units, through any block insert. */
  h: number;
  rot: number;
  layer: string;
  /** 0 = written in model space; 1+ = inside a block. */
  depth: number;
  /** The text as written in the file (formatting codes kept), for the renderer's own cleaner. */
  raw: string;
  /** Runs leftward from its point (Arabic from a keyboard-mapped CAD font). */
  rtl?: boolean;
}
export interface DxfInsert { name: string; x: number; y: number }

/**
 * A text's angle (degrees) and run direction once its mirror flags are applied: upside down (4) adds a half turn and,
 * like backward (2), reverses the way the text runs from its point. Both together leave a plain half turn.
 */
export function textPose(e: any): { rot: number; rtl: boolean } {
  const gf = Number(e.generationFlag) || 0;
  const back = (gf & 2) !== 0, down = (gf & 4) !== 0;
  return { rot: (Number(e.rotation) || 0) + (down ? 180 : 0), rtl: (e.rtl === true) !== back !== down };
}

/**
 * Model-space primitives, texts and top-level block inserts, in drawing units: the same display list the viewer
 * draws (blocks, dimensions, hatches, splines, ellipses, solids, leaders), so the takeoff tools see what is drawn.
 */
export function explodeDxf(parsed: any, hiddenLayers: Set<string> = new Set()): { prims: DxfPrim[]; texts: DxfText[]; inserts: DxfInsert[] } {
  const list = buildDisplayList(parsed, hiddenLayers);
  const layerTable = parsed?.tables?.layer?.layers || {};
  const prims: DxfPrim[] = [];
  for (const p of list.prims) {
    const pts: XY[] = [];
    for (let i = 0; i < p.pts.length; i += 2) pts.push({ x: p.pts[i], y: p.pts[i + 1] });
    const lt = p.ltype === "L" || p.ltype === "B" ? String(layerTable[p.layer]?.lineType || "Continuous") : p.ltype;
    prims.push({
      pts,
      closed: p.closed,
      filled: p.kind !== "stroke",
      dashed: !isContinuous(lt),
      layer: p.layer,
      color: p.color === "L" || p.color === "B" ? "" : p.color,
      entityType: p.entityType,
      lineType: p.ltype === "L" ? "ByLayer" : p.ltype === "B" ? "ByBlock" : p.ltype,
      lineWeight: p.lw,
      handle: p.src,
      blockName: p.blockName,
      vertexCount: p.entityType === "LINE" ? 2 : pts.length,
    });
  }
  const texts: DxfText[] = list.texts.map((t) => ({ text: t.text.split("\n").join(" "), x: t.x, y: t.y, h: t.h, rot: t.rot, layer: t.layer, depth: t.depth, raw: t.raw, rtl: t.rtl }));
  const inserts: DxfInsert[] = list.inserts.map((i) => ({ name: i.name, x: i.x, y: i.y }));
  return { prims, texts, inserts };
}

function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

export interface DxfToolData {
  geom: PageGeometry;
  tokens: TextToken[];
  /** Every text, those inside blocks included (for finding text). */
  searchTokens: TextToken[];
  inserts: { name: string; x: number; y: number }[];
  /** Per drawn line: its layer and whether it came from a block (by block name). */
  primLayer: string[];
  /** Source CAD properties retained for each rendered primitive. */
  primProperties: Pick<DxfPrim, "entityType" | "lineType" | "lineWeight" | "handle" | "blockName" | "vertexCount">[];
  /** Counts of original visible top-level entities, keyed by their actual DXF type. */
  entityCounts: Record<string, number>;
  layerNames: string[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** Stage px → drawing coordinates (file units), for the coordinates read-out. */
  toWorld: (stageX: number, stageY: number) => { x: number; y: number };
}

/**
 * The drawing fitted like renderDxfToCanvas (bounds, 40 px padding, y up → down) and expressed as fractions of the
 * 1000 × 700 stage. Lengths in the returned geometry are "page points" of an A3-wide stage: metres per point =
 * metres per stage pixel × 1000 / 1190.
 */
export function buildDxfToolData(summary: { bounds: any; viewBounds?: any; parsedData: any }, hiddenLayers?: Set<string>): DxfToolData | null {
  const bnd = summary.viewBounds || summary.bounds;
  if (!bnd || !summary.parsedData) return null;
  const { minX, minY, maxX, maxY } = bnd;
  const dw = maxX - minX || 1, dh = maxY - minY || 1;
  const drawW = DXF_STAGE_W - DXF_PADDING * 2, drawH = DXF_STAGE_H - DXF_PADDING * 2;
  const scale = Math.min(drawW / dw, drawH / dh);
  const ox = DXF_PADDING + (drawW - dw * scale) / 2, oy = DXF_PADDING + (drawH - dh * scale) / 2;
  const fx = (x: number) => (ox + (x - minX) * scale) / DXF_STAGE_W;
  const fy = (y: number) => (DXF_STAGE_H - (oy + (y - minY) * scale)) / DXF_STAGE_H;
  const { prims, texts, inserts } = explodeDxf(summary.parsedData, hiddenLayers);
  const entityCounts: Record<string, number> = {};
  const layerNames = new Set<string>();
  for (const entity of summary.parsedData.entities || []) {
    if (entity?.inPaperSpace === true) continue;
    const layer = String(entity?.layer || "0");
    if (hiddenLayers?.has(layer)) continue;
    const type = String(entity?.type || "UNKNOWN");
    entityCounts[type] = (entityCounts[type] || 0) + 1;
    layerNames.add(layer);
  }
  let total = 0;
  for (const p of prims) total += p.pts.length;
  const coords = new Float32Array(total * 2), starts = new Uint32Array(prims.length + 1);
  const color = new Uint32Array(prims.length), width = new Float32Array(prims.length), flags = new Uint8Array(prims.length);
  let k = 0;
  prims.forEach((p, i) => {
    starts[i] = k;
    for (const q of p.pts) { coords[k * 2] = fx(q.x); coords[k * 2 + 1] = fy(q.y); k++; }
    color[i] = hash32(`${p.layer}|${p.color}`);
    width[i] = 0;
    flags[i] = (p.filled ? F_FILLED : F_STROKED) | (p.dashed ? F_DASHED : 0) | (p.closed ? F_CLOSED : 0);
  });
  starts[prims.length] = k;
  const geom: PageGeometry = { key: "dxf", vpW: PAGE_W, vpH: PAGE_H, coords, starts, color, width, flags };
  const toToken = (t: DxfText): TextToken => {
    const hh = Math.max(4, t.h * scale) / DXF_STAGE_H, ww = Math.max(8, t.text.length * t.h * scale * 0.6) / DXF_STAGE_W;
    return { text: t.text, x: fx(t.x) - (t.rtl ? ww : 0), y: fy(t.y) - hh, w: ww, h: hh };
  };
  // Found text is shown with its true size and angle (the tap box above is padded for fingers).
  const trueBox = (t: DxfText): TextToken => {
    const h = Math.max(0.3, t.h * scale), w = Math.max(h, t.text.length * t.h * scale * 0.6);
    const a = (t.rot * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a);
    const d = t.rtl ? -w : w; // run direction along the baseline
    const xs = [0, d * c, -h * n, d * c - h * n], ys = [0, -d * n, -h * c, -(d * n + h * c)];
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    return { text: t.text, x: fx(t.x) + x0 / DXF_STAGE_W, y: fy(t.y) + y0 / DXF_STAGE_H, w: (Math.max(...xs) - x0) / DXF_STAGE_W, h: (Math.max(...ys) - y0) / DXF_STAGE_H };
  };
  const tokens = texts.filter((t) => t.depth === 0).map(toToken);
  const searchTokens = texts.map(trueBox);
  const toWorld = (sx: number, sy: number) => ({ x: minX + (sx - ox) / scale, y: minY + (DXF_STAGE_H - sy - oy) / scale });
  return {
    geom,
    tokens,
    searchTokens,
    inserts: inserts.map((s) => ({ name: s.name, x: fx(s.x), y: fy(s.y) })),
    primLayer: prims.map((p) => p.layer),
    primProperties: prims.map(({ entityType, lineType, lineWeight, handle, blockName, vertexCount }) => ({ entityType, lineType, lineWeight, handle, blockName, vertexCount })),
    entityCounts,
    layerNames: [...layerNames],
    bounds: { minX, minY, maxX, maxY },
    toWorld,
  };
}

/** The block insert nearest the tap (within `tolFrac` of the stage width) and every insert of the same block. */
export function sameBlockInserts(inserts: { name: string; x: number; y: number }[], tapFrac: XY, tolFrac: number) {
  let pick: { name: string; x: number; y: number } | null = null, best = tolFrac;
  for (const s of inserts) {
    const d = Math.hypot((s.x - tapFrac.x) * DXF_STAGE_W, (s.y - tapFrac.y) * DXF_STAGE_H) / DXF_STAGE_W;
    if (d <= best) { best = d; pick = s; }
  }
  if (!pick) return null;
  const name = pick.name;
  return { name, hits: inserts.filter((s) => s.name === name) };
}

/**
 * The drawn line under a tap (within `tolPt` page points): its index, length and, for a closed one, its area, in
 * page points (see buildDxfToolData for metres).
 */
export function pickPrim(g: PageGeometry, tapFrac: XY, tolPt: number): { index: number; lengthPt: number; areaPt2: number; closed: boolean } | null {
  const tx = tapFrac.x * g.vpW, ty = tapFrac.y * g.vpH;
  let best = tolPt, pick = -1;
  const n = g.starts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = g.starts[i], b = g.starts[i + 1];
    const closed = (g.flags[i] & F_CLOSED) !== 0;
    const last = closed ? b : b - 1;
    for (let k = a; k < last; k++) {
      const k2 = k + 1 < b ? k + 1 : a;
      const x1 = g.coords[k * 2] * g.vpW, y1 = g.coords[k * 2 + 1] * g.vpH, x2 = g.coords[k2 * 2] * g.vpW, y2 = g.coords[k2 * 2 + 1] * g.vpH;
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((tx - x1) * dx + (ty - y1) * dy) / L2)) : 0;
      const d = Math.hypot(x1 + t * dx - tx, y1 + t * dy - ty);
      if (d < best) { best = d; pick = i; }
    }
  }
  if (pick < 0) return null;
  const a = g.starts[pick], b = g.starts[pick + 1], closed = (g.flags[pick] & F_CLOSED) !== 0;
  let len = 0, area = 0;
  for (let k = a; k < b; k++) {
    const k2 = k + 1 < b ? k + 1 : a;
    if (k2 === a && !closed) break;
    const x1 = g.coords[k * 2] * g.vpW, y1 = g.coords[k * 2 + 1] * g.vpH, x2 = g.coords[k2 * 2] * g.vpW, y2 = g.coords[k2 * 2 + 1] * g.vpH;
    len += Math.hypot(x2 - x1, y2 - y1);
    area += x1 * y2 - x2 * y1;
  }
  return { index: pick, lengthPt: len, areaPt2: closed ? Math.abs(area) / 2 : 0, closed };
}

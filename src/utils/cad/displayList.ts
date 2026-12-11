/**
 * The drawing as display primitives in drawing units: every model-space entity tessellated once, with block inserts
 * (nested, MINSERT arrays, attributes), dimensions (their block, or geometry from the definition points), hatches
 * (solid fills and pattern lines), splines, ellipses, solids and leaders.
 *
 * Style stays symbolic (ByLayer / ByBlock resolved through inserts) so a layer's colour, linetype or visibility can
 * change without rebuilding. Results are cached per entity object: an edit replaces the edited entity object only,
 * so only that entity is rebuilt.
 *
 * Every entity is built inside try/catch: a broken one is counted in `failed` and the rest of the drawing still shows.
 */
import { arcPoints, bulgePolyline, ellipsePoints, hatchPathPoints, splinePoints, type XY } from "./curves";
import { aciToHex, trueColorToHex } from "./cadStyle";
import { dimensionGeometry } from "./dimGeometry";
import { cadTextDirection, type CadTextDirection } from "./cadTextDirection";

/** Colour: "#rrggbb", or "L" (by layer), or "B" (by block, before an insert resolves it). */
export type CadColor = string;

export interface DPrim {
  opacity?: number;
  /** x0,y0,x1,y1… */
  pts: number[];
  closed: boolean;
  /** stroke = a line; fill = a solid area (hatch, SOLID); region = a pattern hatch outline (not stroked). */
  kind: "stroke" | "fill" | "region";
  layer: string;
  color: CadColor;
  /** Linetype name, "L" by layer, "B" by block. */
  ltype: string;
  /** Linetype scale of the entity (× insert scale). */
  ltScale: number;
  /** Lineweight (hundredths of mm), -1 by layer, -2 by block, -3 default. */
  lw: number;
  /** Constant width in drawing units (wide polylines), 0 = thin. */
  width: number;
  entityType: string;
  /** Handle of the top-level entity this comes from (the thing a person selects). */
  src: string;
  blockName?: string;
  depth: number;
  minX: number; minY: number; maxX: number; maxY: number;
}

export interface DText {
  text: string;
  x: number; y: number;
  /** Height and rotation (degrees) in drawing units. */
  h: number; rot: number;
  /** 0 left, 1 centre, 2 right; 0 baseline, 1 bottom, 2 middle, 3 top. */
  hAlign: number; vAlign: number;
  widthFactor: number;
  /** Wrap width (MTEXT), 0 = none. */
  wrap: number;
  lineSpacing: number;
  mtext: boolean;
  rtl: boolean;
  direction: CadTextDirection;
  layer: string; color: CadColor;
  src: string; depth: number;
  raw: string;
}

export interface DPattern {
  opacity?: number;
  /** Closed boundary loops. */
  loops: number[][];
  /** Families of parallel lines: angle (deg), base, offset, dashes, all in drawing units. */
  lines: { angle: number; base: XY; offset: XY; dashes: number[] }[];
  layer: string; color: CadColor; src: string;
  minX: number; minY: number; maxX: number; maxY: number;
}

export interface DInsert { name: string; x: number; y: number; src: string }

export interface EntityGeom { prims: DPrim[]; texts: DText[]; patterns: DPattern[]; inserts: DInsert[] }

export interface DisplayList extends EntityGeom {
  failed: Record<string, number>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
const apX = (m: M, x: number, y: number) => m[0] * x + m[2] * y + m[4];
const apY = (m: M, x: number, y: number) => m[1] * x + m[3] * y + m[5];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

const MAX_DEPTH = 8;
const MAX_ARRAY = 2500;

/** An entity's own colour, symbolic. */
export function entityColor(e: any): CadColor {
  if (typeof e?.trueColor === "number" && Number.isFinite(e.trueColor) && e.trueColor >= 0) return trueColorToHex(e.trueColor);
  const ci = typeof e?.colorIndex === "number" ? e.colorIndex : typeof e?.color === "number" && e.color <= 256 && e.color >= 0 && !Number.isInteger(e.colorIndex) ? e.color : 256;
  if (ci === 256 || ci === undefined) return "L";
  if (ci === 0) return "B";
  return aciToHex(ci);
}
const entityLtype = (e: any): string => {
  const n = String(e?.lineType ?? e?.lineTypeName ?? "").trim();
  if (!n || /^bylayer$/i.test(n)) return "L";
  if (/^byblock$/i.test(n)) return "B";
  return n;
};
const entityLw = (e: any): number => (typeof e?.lineweight === "number" ? e.lineweight : -1);

/** Raw text as shown: MTEXT formatting removed, %%c / \U+ codes decoded. */
export function cleanCadText(raw: string): string {
  return String(raw ?? "").split(/(\\[\\{}])/g).map((part, index) => index % 2 ? part.slice(1) : part
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\M\+[0-9A-Fa-f]{5}/g, "")
    .replace(/%%[cC]/g, "Ø").replace(/%%[dD]/g, "°").replace(/%%[pP]/g, "±").replace(/%%[uUoOkK]/g, "")
    .replace(/%%(\d{3})/g, (_m, d) => String.fromCharCode(Number(d)))
    .replace(/\\[Pp]/g, "\n")
    .replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, "$1/$2")
    .replace(/\\[ACFHQTWfhqtwcp][^;]*;/g, "")
    .replace(/\\[LlOoKkNn~]/g, (m) => (m === "\\~" ? " " : ""))
    .replace(/[{}]/g, "")
    .replace(/[ \t]+/g, " "))
    .join("")
    .trim();
}

interface Ctx {
  blocks: Record<string, any>;
  src: string;
  failed: Record<string, number>;
  stack: string[];
}

function bboxOf(pts: number[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function flat(m: M, pts: XY[]): number[] {
  const out: number[] = new Array(pts.length * 2);
  let k = 0;
  for (const p of pts) {
    const x = apX(m, p.x, p.y), y = apY(m, p.x, p.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out[k++] = x; out[k++] = y;
  }
  out.length = k;
  return out;
}

function pushPrim(g: EntityGeom, e: any, ctx: Ctx, depth: number, m: M, pts: XY[], closed: boolean, kind: DPrim["kind"], blockName?: string, width = 0) {
  const f = flat(m, pts);
  if (f.length < 4) return;
  const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  g.prims.push({
    pts: f, closed, kind, layer: String(e.layer ?? "0"), color: entityColor(e), ltype: entityLtype(e),
    ltScale: (Number(e.lineTypeScale) > 0 ? Number(e.lineTypeScale) : 1) * k, lw: entityLw(e), width: width * k,
    entityType: String(e.type), src: ctx.src, blockName, depth, ...bboxOf(f),
  });
}

/** Text alignment of TEXT/ATTRIB: the point used and its anchor. */
function textAnchor(e: any): { p: XY; h: number; v: number } {
  const h = Number(e.halign) || 0, v = Number(e.valign) || 0;
  const usesAlign = (h !== 0 || v !== 0) && e.endPoint && (e.endPoint.x || e.endPoint.y);
  const p = usesAlign ? e.endPoint : e.startPoint || e.position || { x: 0, y: 0 };
  // halign 3 aligned / 5 fit: between the two points (drawn centred); 4 middle: centred both ways.
  const hAlign = h === 1 || h === 3 || h === 4 || h === 5 ? 1 : h === 2 ? 2 : 0;
  const vAlign = h === 4 ? 2 : v;
  if ((h === 3 || h === 5) && e.startPoint && e.endPoint) {
    return { p: { x: (e.startPoint.x + e.endPoint.x) / 2, y: (e.startPoint.y + e.endPoint.y) / 2 }, h: 1, v: vAlign };
  }
  return { p, h: hAlign, v: vAlign };
}

function pushText(g: EntityGeom, e: any, ctx: Ctx, depth: number, m: M, raw: string, p: XY, height: number, rotDeg: number, hAlign: number, vAlign: number, mtext: boolean, wrap = 0) {
  const text = !mtext && e.styleName === "CAD_STUDIO_TEXT" ? raw : cleanCadText(raw);
  if (!text) return;
  const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  const mirrored = m[0] * m[3] - m[1] * m[2] < 0;
  // Angle from the text's "up" direction, which a mirrored block keeps; a mirror reverses the run instead.
  const gf = Number(e.generationFlag) || 0;
  const back = (gf & 2) !== 0, down = (gf & 4) !== 0;
  const r0 = ((rotDeg + (down ? 180 : 0)) * Math.PI) / 180;
  const ux = -Math.sin(r0), uy = Math.cos(r0);
  const up = { x: m[0] * ux + m[2] * uy, y: m[1] * ux + m[3] * uy };
  const rot = (Math.atan2(up.y, up.x) * 180) / Math.PI - 90;
  const rtl = (e.rtl === true) !== back !== down !== mirrored;
  const direction = e.rtl === true || back || down || mirrored ? (rtl ? "rtl" : "ltr") : cadTextDirection(text);
  const x = apX(m, p.x, p.y), y = apY(m, p.x, p.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  g.texts.push({
    text, x, y, h: Math.max(0, Number(height) || 0) * k, rot, hAlign, vAlign,
    widthFactor: Number(e.xScale) > 0 ? Number(e.xScale) : 1, wrap: wrap * k, lineSpacing: Number(e.lineSpacing) > 0 ? Number(e.lineSpacing) : 1,
    mtext, rtl, direction, layer: String(e.layer ?? "0"), color: entityColor(e), src: ctx.src, depth, raw: String(raw),
  });
}

/** Pattern line families of a hatch (DXF/DWG definition lines, or a 45° default for a named pattern without them). */
function patternLines(e: any, m: M): DPattern["lines"] {
  const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  const rotM = Math.atan2(m[1], m[0]) * (180 / Math.PI);
  const defs: any[] = Array.isArray(e.definitionLines) && e.definitionLines.length ? e.definitionLines : [];
  const lin = (v: XY) => ({ x: (m[0] * v.x + m[2] * v.y), y: (m[1] * v.x + m[3] * v.y) });
  if (defs.length) {
    return defs.slice(0, 12).map((d) => ({
      angle: (Number(d.angle) || 0) + rotM,
      base: { x: apX(m, d.base?.x || 0, d.base?.y || 0), y: apY(m, d.base?.x || 0, d.base?.y || 0) },
      offset: lin({ x: Number(d.offset?.x) || 0, y: Number(d.offset?.y) || 0 }),
      dashes: (d.dashLengths || []).map((v: number) => Number(v) * k),
    }));
  }
  const sc = (Number(e.patternScale) > 0 ? Number(e.patternScale) : 1) * k;
  const ang = (Number(e.patternAngle) || 0) + rotM + 45;
  const r = (ang * Math.PI) / 180;
  const sp = 3.175 * sc;
  return [{ angle: ang, base: { x: 0, y: 0 }, offset: { x: -Math.sin(r) * sp, y: Math.cos(r) * sp }, dashes: [] }];
}

function buildEntity(e: any, ctx: Ctx, m: M, depth: number, g: EntityGeom, blockName?: string) {
  if (!e || e.invisible === true) return;
  const t = String(e.type || "");
  switch (t) {
    case "LINE": {
      const a = e.vertices?.[0] ?? { x: e.x1, y: e.y1 }, b = e.vertices?.[1] ?? { x: e.x2, y: e.y2 };
      pushPrim(g, e, ctx, depth, m, [a, b], false, "stroke", blockName);
      return;
    }
    case "LWPOLYLINE":
    case "POLYLINE": {
      const vs = e.vertices || [];
      if (vs.length < 2) return;
      const closed = Boolean(e.shape || e.closed || ((e.flags || 0) & 1));
      pushPrim(g, e, ctx, depth, m, bulgePolyline(vs, closed), closed, "stroke", blockName, Number(e.width) || 0);
      return;
    }
    case "CIRCLE": {
      const pts = arcPoints(e.center, Number(e.radius) || 0, 0, Math.PI * 2, 72);
      pts.pop();
      pushPrim(g, e, ctx, depth, m, pts, true, "stroke", blockName);
      return;
    }
    case "ARC": {
      let a0 = Number(e.startAngle) || 0, a1 = Number(e.endAngle) || 0;
      if (Math.abs(a0) > Math.PI * 2 + 0.01 || Math.abs(a1) > Math.PI * 2 + 0.01) { a0 = (a0 * Math.PI) / 180; a1 = (a1 * Math.PI) / 180; }
      pushPrim(g, e, ctx, depth, m, arcPoints(e.center, Number(e.radius) || 0, a0, a1, 72), false, "stroke", blockName);
      return;
    }
    case "ELLIPSE": {
      const s = Number(e.startAngle) || 0, f = e.endAngle === undefined ? Math.PI * 2 : Number(e.endAngle);
      const full = Math.abs(f - s) < 1e-9 || Math.abs(Math.abs(f - s) - Math.PI * 2) < 1e-6;
      const pts = ellipsePoints(e.center, e.majorAxisEndPoint, Number(e.axisRatio) || 1, full ? 0 : s, full ? Math.PI * 2 : f, 96);
      if (full) pts.pop();
      pushPrim(g, e, ctx, depth, m, pts, full, "stroke", blockName);
      return;
    }
    case "SPLINE": {
      const pts = splinePoints(e.controlPoints || [], e.degreeOfSplineCurve ?? e.degree, e.knotValues || e.knots || [], e.weights, e.fitPoints, !!e.closed);
      pushPrim(g, e, ctx, depth, m, pts, false, "stroke", blockName);
      return;
    }
    case "SOLID":
    case "TRACE": {
      const ps = e.points || [];
      if (ps.length < 3) return;
      const quad = ps.length >= 4 ? [ps[0], ps[1], ps[3], ps[2]] : ps;
      pushPrim(g, e, ctx, depth, m, quad, true, "fill", blockName);
      return;
    }
    case "3DFACE": {
      const ps = e.points || [];
      if (ps.length >= 3) pushPrim(g, e, ctx, depth, m, ps, true, "stroke", blockName);
      return;
    }
    case "LEADER": {
      const vs = (e.vertices || []) as XY[];
      if (vs.length < 2) return;
      pushPrim(g, e, ctx, depth, m, vs, false, "stroke", blockName);
      if (e.arrowhead !== false) {
        const a = vs[0], b = vs[1];
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        if (L > 0) {
          const size = Math.min(L * 0.3, Number(e.arrowSize) > 0 ? Number(e.arrowSize) : L * 0.15);
          const d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = { x: -d.y, y: d.x };
          const back = { x: a.x + d.x * size, y: a.y + d.y * size };
          pushPrim(g, e, ctx, depth, m, [a, { x: back.x + n.x * size / 6, y: back.y + n.y * size / 6 }, { x: back.x - n.x * size / 6, y: back.y - n.y * size / 6 }], true, "fill", blockName);
        }
      }
      return;
    }
    case "HATCH": {
      const loops: XY[][] = [];
      for (const bp of e.boundaryPaths || e.boundaries || []) {
        try {
          const pts = hatchPathPoints(bp);
          if (pts.length >= 3) loops.push(pts);
        } catch { /* one bad loop */ }
      }
      if (!loops.length) return;
      const solid = Number(e.solidFill) === 1 || /^SOLID$/i.test(String(e.patternName || ""));
      if (solid) {
        // all loops of a solid hatch go in one prim set; even-odd filling makes holes
        for (const lp of loops) pushPrim(g, e, ctx, depth, m, lp, true, "fill", blockName);
        if (loops.length > 1 || e.opacity !== undefined) {
          const start = g.prims.length - loops.length;
          for (let i = start; i < g.prims.length; i++) {
            (g.prims[i] as any).group = `${ctx.src}:${start}`;
            g.prims[i].opacity=e.opacity;
          }
        }
      } else {
        const flats = loops.map((lp) => flat(m, lp)).filter((f) => f.length >= 6);
        if (!flats.length) return;
        for (const f of flats) {
          g.prims.push({ pts: f, closed: true, kind: "region", layer: String(e.layer ?? "0"), color: entityColor(e), ltype: "L", ltScale: 1, lw: entityLw(e), width: 0, entityType: "HATCH", src: ctx.src, blockName, depth, ...bboxOf(f) });
        }
        const all = flats.flat();
        g.patterns.push({ opacity:e.opacity, loops: flats, lines: patternLines(e, m), layer: String(e.layer ?? "0"), color: entityColor(e), src: ctx.src, ...bboxOf(all) });
      }
      return;
    }
    case "TEXT":
    case "ATTRIB":
    case "ATTDEF": {
      if (t === "ATTDEF" && depth > 0) return; // attribute definitions show as their ATTRIB values
      const a = textAnchor(e);
      pushText(g, e, ctx, depth, m, t === "ATTDEF" ? String(e.tag || e.text || "") : String(e.text ?? e.string ?? ""), a.p, Number(e.textHeight ?? e.height) || 0, Number(e.rotation) || 0, a.h, a.v, false);
      return;
    }
    case "MTEXT": {
      const ap = Number(e.attachmentPoint) || 1;
      const hA = (ap - 1) % 3, row = Math.floor((ap - 1) / 3);
      pushText(g, e, ctx, depth, m, String(e.text ?? ""), e.position || e.insertionPoint || { x: 0, y: 0 }, Number(e.textHeight ?? e.height) || 0, Number(e.rotation) || 0, hA, row === 0 ? 3 : row === 1 ? 2 : 1, true, Number(e.width) || 0);
      return;
    }
    case "DIMENSION": {
      const blk = e.block ? ctx.blocks[e.block] : null;
      if (blk?.entities?.length) {
        expandBlock(blk, e, ctx, m, depth, g, 0, 0);
        return;
      }
      const d = dimensionGeometry(e, Number(e.textHeight) || undefined);
      if (!d) return;
      for (const l of d.lines) pushPrim(g, e, ctx, depth, m, l, false, "stroke", blockName);
      for (const a of d.arrows) pushPrim(g, e, ctx, depth, m, a, true, "fill", blockName);
      if (d.text) {
        const h = Number(e.textHeight) > 0 ? Number(e.textHeight) : Math.max(1e-6, (Math.hypot((e.linearOrAngularPoint2?.x ?? 0) - (e.linearOrAngularPoint1?.x ?? 0), (e.linearOrAngularPoint2?.y ?? 0) - (e.linearOrAngularPoint1?.y ?? 0)) || 1) / 25);
        pushText(g, { ...e, xScale: 1, generationFlag: 0 }, ctx, depth, m, d.text.value, d.text, h, d.text.rot, 1, 1, false);
      }
      return;
    }
    case "INSERT": {
      if (depth === 0) g.inserts.push({ name: String(e.name), x: apX(m, e.position?.x || 0, e.position?.y || 0), y: apY(m, e.position?.x || 0, e.position?.y || 0), src: ctx.src });
      const blk = ctx.blocks[e.name];
      if (blk && !blk.xref && blk.entities?.length && depth < MAX_DEPTH && !ctx.stack.includes(String(e.name))) {
        const rows = Math.max(1, Math.floor(Number(e.rowCount) || 1)), cols = Math.max(1, Math.floor(Number(e.columnCount) || 1));
        const n = Math.min(rows * cols, MAX_ARRAY);
        for (let i = 0; i < n; i++) {
          const r = Math.floor(i / cols), c = i % cols;
          expandBlock(blk, e, ctx, m, depth, g, c * (Number(e.columnSpacing) || 0), r * (Number(e.rowSpacing) || 0));
        }
      } else if (blk && ctx.stack.includes(String(e.name))) {
        ctx.failed["INSERT (circular block)"] = (ctx.failed["INSERT (circular block)"] || 0) + 1;
      }
      for (const a of e.attribs || []) {
        if (a?.invisible) continue;
        try { buildEntity({ ...a, type: "ATTRIB", layer: a.layer && a.layer !== "0" ? a.layer : e.layer }, ctx, m, depth, g, blockName); } catch { /* skip */ }
      }
      return;
    }
    default:
      return;
  }
}

/** Expands a block definition into `g`, with ByLayer on layer 0 / ByBlock taken from the insert. */
function expandBlock(blk: any, ins: any, ctx: Ctx, m: M, depth: number, g: EntityGeom, ox: number, oy: number) {
  const pos = ins.position || ins.insertionPoint || { x: 0, y: 0 };
  const bp = blk.position || { x: 0, y: 0 };
  const isDim = ins.type === "DIMENSION";
  const rot = isDim ? 0 : ((Number(ins.rotation) || 0) * Math.PI) / 180;
  const sx = isDim ? 1 : Number(ins.xScale ?? 1) || 1, sy = isDim ? 1 : Number(ins.yScale ?? 1) || 1;
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const px = isDim ? 0 : pos.x || 0, py = isDim ? 0 : pos.y || 0;
  // position · rotation · array offset · scale · (− base point)
  const local: M = mul([cs, sn, -sn, cs, px, py], mul([1, 0, 0, 1, ox, oy], mul([sx, 0, 0, sy, 0, 0], [1, 0, 0, 1, -(bp.x || 0), -(bp.y || 0)])));
  const mm = mul(m, local);
  const sub: EntityGeom = { prims: [], texts: [], patterns: [], inserts: [] };
  ctx.stack.push(String(blk.name || ins.name || ins.block || ""));
  for (const be of blk.entities) {
    try { buildEntity(be, ctx, mm, depth + 1, sub, String(blk.name || "")); }
    catch { const k = String(be?.type || "?"); ctx.failed[k] = (ctx.failed[k] || 0) + 1; }
  }
  ctx.stack.pop();
  // Inherit layer / colour / linetype / lineweight from the insert.
  const insLayer = String(ins.layer ?? "0");
  const insColor = entityColor(ins), insLt = entityLtype(ins), insLw = entityLw(ins);
  const fix = (o: { layer: string; color: CadColor }) => {
    if (o.layer === "0") o.layer = insLayer;
    if (o.color === "B") o.color = insColor;
  };
  for (const p of sub.prims) {
    fix(p);
    if (p.ltype === "B") p.ltype = insLt;
    if (p.lw === -2) p.lw = insLw;
    g.prims.push(p);
  }
  for (const t of sub.texts) { fix(t); g.texts.push(t); }
  for (const pt of sub.patterns) { fix(pt); g.patterns.push(pt); }
}

/** Per-entity cache: an unchanged entity object is never rebuilt (edits replace the entity object). */
const cache = new WeakMap<object, { blocks: object; geom: EntityGeom }>();

export function entityGeometry(e: any, blocks: Record<string, any>, failed: Record<string, number> = {}): EntityGeom {
  const hit = cache.get(e);
  if (hit && hit.blocks === blocks) return hit.geom;
  const geom: EntityGeom = { prims: [], texts: [], patterns: [], inserts: [] };
  const ctx: Ctx = { blocks, src: String(e.handle ?? ""), failed, stack: [] };
  try { buildEntity(e, ctx, ID, 0, geom); }
  catch { const k = String(e?.type || "?"); failed[k] = (failed[k] || 0) + 1; }
  cache.set(e, { blocks, geom });
  return geom;
}

const listCache = new WeakMap<object, { hidden: string; list: DisplayList }>();

/**
 * Display list of the model space. `hiddenLayers` leaves those layers out entirely (for the takeoff tools); the
 * renderer passes none and hides layers itself, so toggling a layer does not rebuild anything.
 */
export function buildDisplayList(parsed: any, hiddenLayers?: Set<string>): DisplayList {
  const entities: any[] = parsed?.entities || [];
  const key = hiddenLayers && hiddenLayers.size ? [...hiddenLayers].sort().join("\u0001") : "";
  const hit = listCache.get(entities);
  if (hit && hit.hidden === key) return hit.list;
  const blocks = parsed?.blocks || {};
  const failed: Record<string, number> = {};
  const list: DisplayList = { prims: [], texts: [], patterns: [], inserts: [], failed, bounds: null };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const e of entities) {
    if (!e || e.inPaperSpace === true) continue;
    const g = entityGeometry(e, blocks, failed);
    for (const p of g.prims) {
      if (key && hiddenLayers!.has(p.layer)) continue;
      list.prims.push(p);
      if (p.minX < minX) minX = p.minX; if (p.maxX > maxX) maxX = p.maxX;
      if (p.minY < minY) minY = p.minY; if (p.maxY > maxY) maxY = p.maxY;
    }
    for (const t of g.texts) if (!key || !hiddenLayers!.has(t.layer)) list.texts.push(t);
    for (const p of g.patterns) if (!key || !hiddenLayers!.has(p.layer)) list.patterns.push(p);
    for (const i of g.inserts) list.inserts.push(i);
  }
  if (Number.isFinite(minX)) list.bounds = { minX, minY, maxX, maxY };
  listCache.set(entities, { hidden: key, list });
  return list;
}


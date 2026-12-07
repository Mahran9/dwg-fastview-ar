/**
 * Converts a LibreDWG (libredwg-web) database into the drawing object the whole app reads (the dxf-parser layout:
 * header, tables, blocks, entities), so DWG and DXF files go through the same renderer, tools and analyzer.
 *
 * Each entity is converted on its own: one that cannot be read is counted and left out, the rest still loads.
 * Kept per entity: colour (ACI index and true colour), linetype, lineweight (DWG index → hundredths of mm),
 * linetype scale and visibility. Paper-space entities are marked so model space is not polluted by layouts.
 */

import { t as tr } from "../i18n";
import { fixArabicCadTexts } from "./arabicCadFont";
import { dwgLineweightToDxf } from "./cad/cadStyle";
import type { CadReadReport } from "./cad/dxfReader";

type P = { x: number; y: number; z?: number };

const num = (v: any, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const pt = (v: any): P | undefined =>
  v && (typeof v.x === "number" || typeof v[0] === "number")
    ? { x: num(v.x ?? v[0]), y: num(v.y ?? v[1]), z: num(v.z ?? v[2]) }
    : undefined;
const deg = (rad: number) => (rad * 180) / Math.PI;

const layerOf = (e: any): string => String(e?.layer ?? e?.layerName ?? "0");

function toRadiansMaybe(a: number, b: number): [number, number] {
  // Angles from DWG are radians; accept degrees if a value clearly exceeds 2π.
  const big = Math.abs(a) > Math.PI * 2 + 0.01 || Math.abs(b) > Math.PI * 2 + 0.01;
  return big ? [(a * Math.PI) / 180, (b * Math.PI) / 180] : [a, b];
}

/** TEXT-like fields (TEXT, ATTRIB, ATTDEF); angles to degrees as dxf-parser gives them. */
function textFields(src: any, base: any): any | null {
  const text = String(src?.text ?? src?.string ?? "");
  const p = pt(src?.startPoint ?? src?.insertionPoint ?? src?.position);
  if (!text || !p) return null;
  const out: any = { ...base, text, startPoint: p, position: p };
  const h = num(src.textHeight ?? src.height);
  if (h > 0) out.textHeight = h;
  const rot = deg(num(src.rotation));
  if (Math.abs(rot) > 1e-9) out.rotation = rot;
  if (src.styleName) out.styleName = String(src.styleName);
  const halign = num(src.halign), valign = num(src.valign);
  if (halign || valign) {
    out.halign = halign; out.valign = valign;
    const al = pt(src.endPoint ?? src.alignmentPoint);
    if (al && (al.x || al.y)) out.endPoint = al;
  }
  const xs = num(src.xScale, 1);
  if (xs > 0 && xs !== 1) out.xScale = xs;
  // 2 = backward, 4 = upside down (mirrored text)
  const gf = num(src.generationFlag) & 6;
  if (gf) out.generationFlag = gf;
  return out;
}

export function convertDwgEntity(e: any): any | null {
  if (!e || typeof e !== "object") return null;
  const type = String(e.type ?? e.entityType ?? "").toUpperCase();
  const base: any = { type, layer: layerOf(e), handle: e.handle };
  if (e.isInPaperSpace === true || e.inPaperSpace === true || e.isPaperSpace === true) base.inPaperSpace = true;
  if (e.isVisible === false) base.invisible = true;
  if (typeof e.colorIndex === "number") base.colorIndex = e.colorIndex;
  if (typeof e.color === "number" && Number.isFinite(e.color)) base.trueColor = e.color;
  if (e.lineType) base.lineType = String(e.lineType);
  if (typeof e.lineweight === "number") base.lineweight = dwgLineweightToDxf(e.lineweight);
  if (typeof e.lineTypeScale === "number" && e.lineTypeScale > 0 && e.lineTypeScale !== 1) base.lineTypeScale = e.lineTypeScale;
  if (e.ownerBlockRecordSoftId !== undefined) base.ownerHandle = String(e.ownerBlockRecordSoftId);

  switch (type) {
    case "LINE": {
      const a = pt(e.startPoint ?? e.start ?? e.vertices?.[0]);
      const b = pt(e.endPoint ?? e.end ?? e.vertices?.[1]);
      if (!a || !b) return null;
      return { ...base, vertices: [a, b] };
    }
    case "LWPOLYLINE":
    case "POLYLINE":
    case "POLYLINE2D":
    case "POLYLINE3D": {
      const flag = num(e.flag ?? e.flags);
      // Polyface / polygon meshes are 3D surfaces (POLYLINE only: LWPOLYLINE flag bits mean other things in DWG).
      if (type !== "LWPOLYLINE" && flag & (16 | 64)) return { ...base, type: "POLYFACE/MESH" };
      const vs = (e.vertices || e.points || [])
        .filter((v: any) => !(num(v?.flag) & 16)) // spline frame control points are not on the curve
        .map((v: any) => {
          const p = pt(v.position ?? v);
          return p ? { x: p.x, y: p.y, bulge: num(v.bulge) } : null;
        })
        .filter(Boolean);
      if (vs.length < 2) return null;
      // DWG LWPOLYLINE: bit 512 = closed; POLYLINE: bit 1 = closed.
      const closed = Boolean(e.closed ?? e.shape ?? (type === "LWPOLYLINE" ? (flag & 512) === 512 : (flag & 1) === 1));
      const out: any = { ...base, type: type === "LWPOLYLINE" ? "LWPOLYLINE" : "POLYLINE", vertices: vs, shape: closed };
      if (num(e.constantWidth) > 0) out.width = num(e.constantWidth);
      return out;
    }
    case "CIRCLE": {
      const c = pt(e.center);
      if (!c || !(num(e.radius) > 0)) return null;
      return { ...base, center: c, radius: num(e.radius) };
    }
    case "ARC": {
      const c = pt(e.center);
      if (!c || !(num(e.radius) > 0)) return null;
      const [s, en] = toRadiansMaybe(num(e.startAngle), num(e.endAngle));
      return { ...base, center: c, radius: num(e.radius), startAngle: s, endAngle: en };
    }
    case "ELLIPSE": {
      const c = pt(e.center);
      const m = pt(e.majorAxisEndPoint ?? e.majorAxis);
      if (!c || !m) return null;
      return {
        ...base,
        center: c,
        majorAxisEndPoint: m,
        axisRatio: num(e.axisRatio ?? e.minorToMajorRatio, 1),
        startAngle: num(e.startAngle, 0),
        endAngle: num(e.endAngle, Math.PI * 2),
      };
    }
    case "SPLINE": {
      const controlPoints = (e.controlPoints || []).map(pt).filter(Boolean);
      const fitPoints = (e.fitPoints || []).map(pt).filter(Boolean);
      if (controlPoints.length < 2 && fitPoints.length < 2) return null;
      return {
        ...base,
        controlPoints,
        fitPoints,
        knotValues: Array.isArray(e.knots) ? e.knots.map((k: any) => num(k)) : [],
        weights: Array.isArray(e.weights) ? e.weights.map((k: any) => num(k, 1)) : undefined,
        degreeOfSplineCurve: num(e.degree, 3),
        closed: Boolean(e.closed ?? (num(e.flag) & 1)),
      };
    }
    case "TEXT":
      return textFields(e, base);
    case "ATTDEF": {
      // An attribute definition shows its tag when it has no default value.
      return textFields({ ...e, text: e.text || e.tag || e.prompt || "" }, base);
    }
    case "MTEXT": {
      const p = pt(e.insertionPoint ?? e.startPoint ?? e.position);
      const text = String(e.text ?? e.string ?? "");
      if (!text || !p) return null;
      const h = num(e.textHeight ?? e.height);
      const d = pt(e.direction);
      const rot = d && (d.x || d.y) ? deg(Math.atan2(d.y, d.x)) : deg(num(e.rotation));
      const out: any = { ...base, text, position: p, attachmentPoint: num(e.attachmentPoint, 1) || 1 };
      if (e.styleName) out.styleName = String(e.styleName);
      if (h > 0) out.textHeight = h;
      if (Math.abs(rot) > 1e-9) out.rotation = rot;
      if (num(e.rectWidth) > 0) out.width = num(e.rectWidth);
      if (num(e.lineSpacing) > 0) out.lineSpacing = num(e.lineSpacing);
      return out;
    }
    case "INSERT": {
      const p = pt(e.insertionPoint ?? e.position);
      if (!e.name || !p) return null;
      const attribs = (Array.isArray(e.attribs) ? e.attribs : [])
        .map((a: any) => {
          if (!a || (num(a.flags) & 1)) return null; // invisible attribute
          const src = a.text && typeof a.text === "object" ? { ...a.text } : a;
          const t = textFields(src, { type: "ATTRIB", layer: layerOf(a), handle: a.handle, colorIndex: a.colorIndex, trueColor: typeof a.color === "number" ? a.color : undefined });
          if (t) t.tag = String(a.tag ?? "");
          return t;
        })
        .filter(Boolean);
      const out: any = {
        ...base,
        name: String(e.name),
        position: p,
        xScale: num(e.xScale, 1) || 1,
        yScale: num(e.yScale, 1) || 1,
        rotation: deg(num(e.rotation)),
        rowCount: Math.max(1, num(e.rowCount, 1)),
        columnCount: Math.max(1, num(e.columnCount, 1)),
        rowSpacing: num(e.rowSpacing),
        columnSpacing: num(e.columnSpacing),
      };
      if (attribs.length) out.attribs = attribs;
      return out;
    }
    case "ACAD_TABLE":
    case "TABLE": {
      const p = pt(e.startPoint ?? e.insertionPoint ?? e.position) || { x: 0, y: 0, z: 0 };
      if (!e.name) return null;
      return { ...base, type: "INSERT", isTable: true, name: String(e.name), position: p, xScale: 1, yScale: 1, rotation: 0 };
    }
    case "HATCH": {
      const paths = (e.boundaryPaths ?? e.paths ?? []).map((bp: any) => {
        if (Array.isArray(bp?.vertices) && !Array.isArray(bp?.edges)) {
          return { boundaryPathTypeFlag: num(bp.boundaryPathTypeFlag), isClosed: bp.isClosed !== false, vertices: bp.vertices.map((v: any) => ({ x: num(v.x), y: num(v.y), bulge: num(v.bulge) })) };
        }
        return { boundaryPathTypeFlag: num(bp?.boundaryPathTypeFlag), edges: Array.isArray(bp?.edges) ? bp.edges : [] };
      });
      const out: any = { ...base, boundaryPaths: paths, patternName: String(e.patternName || ""), solidFill: num(e.solidFill) };
      // DWG keeps pattern angles in radians; the app keeps degrees (as DXF writes them).
      if (typeof e.patternAngle === "number") out.patternAngle = deg(e.patternAngle);
      if (typeof e.patternScale === "number") out.patternScale = e.patternScale;
      if (Array.isArray(e.definitionLines) && e.definitionLines.length) {
        out.definitionLines = e.definitionLines.map((l: any) => ({
          angle: deg(num(l.angle)),
          base: pt(l.base) || { x: 0, y: 0 },
          offset: pt(l.offset) || { x: 0, y: 0 },
          dashLengths: Array.isArray(l.dashLengths) ? l.dashLengths.map((d: any) => num(d)) : [],
        }));
      }
      return out;
    }
    case "DIMENSION": {
      const out: any = {
        ...base,
        block: e.name ? String(e.name) : undefined,
        anchorPoint: pt(e.definitionPoint),
        middleOfText: pt(e.textPoint),
        insertionPoint: pt(e.insertionPoint),
        linearOrAngularPoint1: pt(e.subDefinitionPoint1),
        linearOrAngularPoint2: pt(e.subDefinitionPoint2),
        diameterOrRadiusPoint: pt(e.centerPoint),
        arcPoint: pt(e.arcPoint),
        dimensionType: num(e.dimensionType),
        attachmentPoint: num(e.attachmentPoint, 5),
        text: e.text ? String(e.text) : "",
        angle: deg(num(e.rotationAngle)),
        textRotation: deg(num(e.textRotation)),
        styleName: e.styleName ? String(e.styleName) : "",
      };
      if (typeof e.measurement === "number") out.actualMeasurement = e.measurement;
      return out;
    }
    case "SOLID":
    case "TRACE":
    case "3DFACE": {
      const ps = [pt(e.corner1), pt(e.corner2), pt(e.corner3), pt(e.corner4)].filter(Boolean);
      if (ps.length < 3) return null;
      return { ...base, points: ps };
    }
    case "LEADER": {
      const vs = (e.vertices || []).map(pt).filter(Boolean);
      if (vs.length < 2) return null;
      return { ...base, vertices: vs, arrowhead: e.isArrowheadEnabled !== false };
    }
    case "POINT": {
      const p = pt(e.position ?? e.point ?? e);
      return p ? { ...base, position: p } : null;
    }
    default:
      return { ...base };
  }
}

export interface DwgConversionStats {
  total: number;
  converted: number;
  skippedTypes: Record<string, number>;
  /** Texts written with a keyboard-mapped Arabic font, turned into Arabic letters. */
  arabicTexts?: number;
}

/** Types the app reads and draws; anything else read from a DWG is reported as not supported. */
const DRAWN = new Set(["LINE", "LWPOLYLINE", "POLYLINE", "CIRCLE", "ARC", "ELLIPSE", "SPLINE", "TEXT", "MTEXT", "ATTDEF", "INSERT", "HATCH", "DIMENSION", "SOLID", "TRACE", "3DFACE", "LEADER", "POINT"]);
const QUIET = new Set(["VIEWPORT", "SEQEND", "VERTEX", "VERTEX_2D", "VERTEX_3D", "BLOCK", "ENDBLK"]);

export function dwgDatabaseToDxfObject(db: any, report?: CadReadReport): { parsed: any; stats: DwgConversionStats } {
  const stats: DwgConversionStats = { total: 0, converted: 0, skippedTypes: {} };
  const brs: any[] = db?.tables?.BLOCK_RECORD?.entries ?? [];
  const modelHandle = String(brs.find((b) => /^\*model_space$/i.test(String(b?.name)))?.handle ?? "");
  const paperHandles = new Set(brs.filter((b) => /^\*paper_space/i.test(String(b?.name))).map((b) => String(b.handle)));

  const run = (list: any[], topLevel: boolean): any[] => {
    const out: any[] = [];
    for (const raw of list || []) {
      stats.total++;
      let c: any = null;
      try { c = convertDwgEntity(raw); } catch { c = null; }
      const t = String(raw?.type ?? tr("؟")).toUpperCase();
      if (!c) {
        stats.skippedTypes[t] = (stats.skippedTypes[t] || 0) + 1;
        if (report) report.skipped[t] = (report.skipped[t] || 0) + 1;
        continue;
      }
      if (QUIET.has(c.type)) continue;
      if (!DRAWN.has(c.type)) {
        if (report) report.unsupported[c.type] = (report.unsupported[c.type] || 0) + 1;
        continue;
      }
      // Entities of a layout (paper space) are not part of the model drawing.
      if (topLevel && c.ownerHandle && (paperHandles.has(c.ownerHandle) || (modelHandle !== "" && c.ownerHandle !== modelHandle))) {
        c.inPaperSpace = true;
      }
      out.push(c);
      stats.converted++;
    }
    return out;
  };

  // layers
  const layers: Record<string, any> = {};
  const layerEntries = db?.tables?.LAYER?.entries ?? db?.tables?.layer?.entries ?? [];
  for (const l of layerEntries) {
    const name = String(l?.name ?? "0");
    const ci = num(l?.colorIndex, 7);
    layers[name] = {
      name,
      colorIndex: Math.abs(ci) || 7,
      frozen: Boolean(l?.frozen ?? (num(l?.standardFlag) & 1) === 1),
      visible: !(l?.off === true || ci < 0),
      locked: l?.locked === true,
      lineType: l?.lineType ? String(l.lineType) : "Continuous",
      lineweight: dwgLineweightToDxf(l?.lineweight),
      plot: l?.plotFlag !== 0,
    };
  }

  // linetypes
  const lineTypes: Record<string, any> = {};
  for (const lt of db?.tables?.LTYPE?.entries ?? []) {
    const name = String(lt?.name ?? "");
    if (!name) continue;
    lineTypes[name] = {
      name,
      description: String(lt?.description ?? ""),
      pattern: Array.isArray(lt?.pattern) ? lt.pattern.map((p: any) => num(p?.elementLength)) : [],
      patternLength: num(lt?.totalPatternLength),
    };
  }

  // blocks (skip model/paper space pseudo-blocks)
  const blocks: Record<string, any> = {};
  for (const br of brs) {
    const name = String(br?.name ?? "");
    if (!name || /^\*(model_space|paper_space)/i.test(name)) continue;
    blocks[name] = { name, position: pt(br?.basePoint) || { x: 0, y: 0, z: 0 }, entities: run(br?.entities || [], false) };
  }

  const entities = run(db?.entities || [], true);

  const insunits = num(db?.header?.INSUNITS ?? db?.header?.$INSUNITS, 0);
  const parsed = {
    header: { $INSUNITS: insunits, $LTSCALE: num(db?.header?.LTSCALE, 1) || 1, $ACADVER: db?.header?.ACADVER },
    tables: { layer: { layers }, lineType: { lineTypes }, style: { styles: {} as Record<string, any> } },
    blocks,
    entities,
  };
  // Arabic typed with keyboard-mapped CAD fonts (sosa.shx…): decoded by each text's style font.
  const styleFonts = new Map<string, string>();
  for (const st of db?.tables?.STYLE?.entries ?? db?.tables?.style?.entries ?? []) {
    if (st?.name) {
      const font = String(st.font ?? st.fontFile ?? st.primaryFontFile ?? "");
      styleFonts.set(String(st.name).toLowerCase(), font);
      parsed.tables.style.styles[String(st.name)] = { name: String(st.name), font };
    }
  }
  stats.arabicTexts = fixArabicCadTexts(parsed, styleFonts);
  if (report) report.entityCount = entities.length;
  return { parsed, stats };
}

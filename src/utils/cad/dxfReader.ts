/**
 * Tolerant ASCII DXF reader. Produces the same object shape the rest of the app reads (the dxf-parser layout:
 * header, tables.layer.layers, blocks, entities), but:
 *  - every entity is read on its own: a broken or unknown entity is skipped and counted, the rest still loads;
 *  - a truncated file (no EOF, cut mid-section) keeps everything read so far;
 *  - HATCH (polyline and edge boundaries, pattern lines), LEADER, ATTRIB, SOLID/TRACE/3DFACE, ACAD_TABLE and
 *    DIMENSION definition points are read (dxf-parser dropped HATCH entirely);
 *  - the text is scanned line by line without splitting the whole file, so large files do not double in memory.
 * Angles of ARC / hatch arcs are returned in radians, TEXT / INSERT / MTEXT rotations in degrees (as dxf-parser).
 */

export interface CadReadReport {
  /** Entities that could not be read, by type. */
  skipped: Record<string, number>;
  /** Entity types this app does not draw (kept out of the drawing), by type. */
  unsupported: Record<string, number>;
  /** Short English notes about repairs (resynchronised lines, missing EOF, …). */
  repairs: string[];
  truncated: boolean;
  version?: string;
  /** Entities read (model and paper space, blocks excluded). */
  entityCount: number;
}

export const emptyReport = (): CadReadReport => ({
  skipped: Object.create(null), unsupported: Object.create(null), repairs: [], truncated: false, entityCount: 0,
});

type G = [number, string];

/** Entity types drawn or analysed by the app. Anything else is counted as unsupported. */
const KNOWN = new Set([
  "LINE", "LWPOLYLINE", "POLYLINE", "CIRCLE", "ARC", "ELLIPSE", "SPLINE", "TEXT", "MTEXT", "ATTRIB", "ATTDEF",
  "INSERT", "HATCH", "DIMENSION", "SOLID", "TRACE", "3DFACE", "LEADER", "POINT", "ACAD_TABLE",
]);
/** Types quietly ignored (not drawn by CAD viewers either, or view-only objects). */
const QUIET = new Set(["VIEWPORT", "SEQEND", "VERTEX", "ENDBLK", "BLOCK"]);

const num = (s: string | undefined, d = 0) => {
  if (s === undefined) return d;
  const v = Number(s.trim());
  return Number.isFinite(v) ? v : d;
};
const int = (s: string | undefined, d = 0) => Math.trunc(num(s, d));

class Scanner {
  private pos = 0;
  private peeked: G | null = null;
  lineNo = 0;
  repairs = 0;
  constructor(private text: string) {}
  private line(): string | null {
    if (this.pos >= this.text.length) return null;
    let end = this.text.indexOf("\n", this.pos);
    if (end < 0) end = this.text.length;
    let s = this.text.slice(this.pos, end);
    if (s.endsWith("\r")) s = s.slice(0, -1);
    this.pos = end + 1;
    this.lineNo++;
    return s;
  }
  next(): G | null {
    if (this.peeked) { const p = this.peeked; this.peeked = null; return p; }
    for (;;) {
      const c = this.line();
      if (c === null) return null;
      const t = c.trim();
      if (!/^-?\d{1,4}$/.test(t)) {
        // Out of step (a stray or broken line): skip it and look for the next group code.
        if (t !== "") this.repairs++;
        continue;
      }
      const v = this.line();
      if (v === null) return null;
      return [Number(t), v];
    }
  }
  peek(): G | null {
    if (!this.peeked) this.peeked = this.next();
    return this.peeked;
  }
}

/** Groups of one object: everything up to the next group code 0. */
function readObject(sc: Scanner): G[] {
  const out: G[] = [];
  for (;;) {
    const g = sc.peek();
    if (!g || g[0] === 0) return out;
    out.push(sc.next()!);
  }
}

const first = (gs: G[], code: number) => { for (const g of gs) if (g[0] === code) return g[1]; return undefined; };
const pt = (gs: G[], code: number) => {
  const x = first(gs, code), y = first(gs, code + 10);
  if (x === undefined || y === undefined) return undefined;
  return { x: num(x), y: num(y), z: num(first(gs, code + 20)) };
};

function common(type: string, gs: G[]): any {
  const e: any = { type };
  for (const [c, v] of gs) {
    switch (c) {
      case 5: e.handle = v.trim(); break;
      case 8: e.layer = v.trim(); break;
      case 6: e.lineType = v.trim(); break;
      case 62: e.colorIndex = int(v); break;
      case 420: e.trueColor = int(v); break;
      case 370: e.lineweight = int(v); break;
      case 48: e.lineTypeScale = num(v, 1); break;
      case 60: if (int(v) === 1) e.invisible = true; break;
      case 67: if (int(v) === 1) e.inPaperSpace = true; break;
      case 330: if (e.ownerHandle === undefined) e.ownerHandle = v.trim(); break;
    }
  }
  if (e.layer === undefined) e.layer = "0";
  return e;
}

function textOf(gs: G[]): string {
  let s = "";
  for (const [c, v] of gs) if (c === 3) s += v;
  const one = first(gs, 1);
  return s + (one ?? "");
}

function readLwPolyline(e: any, gs: G[]) {
  const vs: any[] = [];
  let cur: any = null;
  for (const [c, v] of gs) {
    if (c === 10) { cur = { x: num(v), y: 0 }; vs.push(cur); }
    else if (c === 20 && cur) cur.y = num(v);
    else if (c === 42 && cur) cur.bulge = num(v);
    else if (c === 40 && cur) cur.startWidth = num(v);
    else if (c === 41 && cur) cur.endWidth = num(v);
  }
  const flags = int(first(gs, 70));
  e.vertices = vs;
  e.shape = (flags & 1) === 1;
  const w = first(gs, 43);
  if (w !== undefined) e.width = num(w);
  return vs.length >= 2 ? e : null;
}

/** HATCH: boundary paths, then style and pattern definition lines. */
function readHatch(e: any, gs: G[]) {
  e.patternName = (first(gs, 2) || "").trim();
  e.solidFill = int(first(gs, 70));
  const alpha=int(first(gs,440));
  if((alpha>>>24)===2) e.opacity=(alpha&255)/255;
  const start = gs.findIndex((g) => g[0] === 91);
  const paths: any[] = [];
  let i = start + 1;
  const at = (code: number) => (i < gs.length && gs[i][0] === code ? gs[i++][1] : undefined);
  const skipTo = (codes: number[]) => { while (i < gs.length && !codes.includes(gs[i][0])) i++; };
  const nPaths = start >= 0 ? int(gs[start][1]) : 0;
  for (let p = 0; p < nPaths && i < gs.length; p++) {
    skipTo([92]);
    const flag = int(at(92));
    if (flag & 2) {
      at(72); const closed = at(73);
      skipTo([93]);
      const nv = int(at(93));
      const vertices: any[] = [];
      for (let k = 0; k < nv && i < gs.length; k++) {
        skipTo([10]);
        const x = num(at(10)), y = num(at(20));
        const b = at(42);
        vertices.push({ x, y, bulge: b !== undefined ? num(b) : 0 });
      }
      paths.push({ boundaryPathTypeFlag: flag, isClosed: closed === undefined ? true : int(closed) !== 0, vertices });
    } else {
      skipTo([93]);
      const ne = int(at(93));
      const edges: any[] = [];
      for (let k = 0; k < ne && i < gs.length; k++) {
        skipTo([72]);
        const t = int(at(72));
        if (t === 1) {
          edges.push({ type: 1, start: { x: num(at(10)), y: num(at(20)) }, end: { x: num(at(11)), y: num(at(21)) } });
        } else if (t === 2) {
          const center = { x: num(at(10)), y: num(at(20)) };
          const radius = num(at(40));
          const sa = num(at(50)), ea = num(at(51));
          const ccw = at(73);
          edges.push({ type: 2, center, radius, startAngle: (sa * Math.PI) / 180, endAngle: (ea * Math.PI) / 180, isCCW: ccw === undefined ? true : int(ccw) !== 0 });
        } else if (t === 3) {
          const center = { x: num(at(10)), y: num(at(20)) };
          const end = { x: num(at(11)), y: num(at(21)) };
          const ratio = num(at(40), 1);
          const sa = num(at(50)), ea = num(at(51));
          const ccw = at(73);
          edges.push({ type: 3, center, end, axisRatio: ratio, startAngle: (sa * Math.PI) / 180, endAngle: (ea * Math.PI) / 180, isCCW: ccw === undefined ? true : int(ccw) !== 0 });
        } else if (t === 4) {
          const degree = int(at(94), 3);
          at(73); at(74);
          const nk = int(at(95)), nc = int(at(96));
          const knots: number[] = [];
          for (let q = 0; q < nk && i < gs.length; q++) { skipTo([40]); knots.push(num(at(40))); }
          const controlPoints: any[] = [];
          for (let q = 0; q < nc && i < gs.length; q++) {
            skipTo([10]);
            const c: any = { x: num(at(10)), y: num(at(20)) };
            const w = at(42);
            if (w !== undefined) c.weight = num(w, 1);
            controlPoints.push(c);
          }
          const fitDatum: any[] = [];
          const nf = i < gs.length && gs[i][0] === 97 ? int(at(97)) : 0;
          for (let q = 0; q < nf && i < gs.length; q++) { skipTo([11]); fitDatum.push({ x: num(at(11)), y: num(at(21)) }); }
          edges.push({ type: 4, degree, knots, controlPoints, fitDatum });
        } else {
          break; // unknown edge type: the rest of this path cannot be trusted
        }
      }
      paths.push({ boundaryPathTypeFlag: flag, edges });
    }
    // source boundary object references
    if (i < gs.length && gs[i][0] === 97) {
      const ns = int(at(97));
      for (let q = 0; q < ns && i < gs.length && gs[i][0] === 330; q++) i++;
    }
  }
  e.boundaryPaths = paths;
  // Pattern: angle (52), scale (41), definition lines (78 × [53, 43, 44, 45, 46, 79, 49…])
  const rest = gs.slice(i);
  const ang = first(rest, 52), sc = first(rest, 41);
  if (ang !== undefined) e.patternAngle = num(ang);
  if (sc !== undefined) e.patternScale = num(sc, 1);
  const lines: any[] = [];
  let k = rest.findIndex((g) => g[0] === 78);
  if (k >= 0) {
    const n = int(rest[k][1]);
    k++;
    for (let d = 0; d < n && k < rest.length; d++) {
      while (k < rest.length && rest[k][0] !== 53) k++;
      if (k >= rest.length) break;
      const L: any = { angle: num(rest[k++][1]) };
      const take = (code: number) => (k < rest.length && rest[k][0] === code ? num(rest[k++][1]) : 0);
      L.base = { x: take(43), y: take(44) };
      L.offset = { x: take(45), y: take(46) };
      const nd = k < rest.length && rest[k][0] === 79 ? int(rest[k++][1]) : 0;
      L.dashLengths = [];
      for (let q = 0; q < nd && k < rest.length && rest[k][0] === 49; q++) L.dashLengths.push(num(rest[k++][1]));
      lines.push(L);
    }
  }
  if (lines.length) e.definitionLines = lines;
  return e;
}

function buildEntity(type: string, gs: G[]): any | null {
  const e = common(type, gs);
  switch (type) {
    case "LINE": {
      const a = pt(gs, 10), b = pt(gs, 11);
      if (!a || !b) return null;
      e.vertices = [a, b];
      return e;
    }
    case "LWPOLYLINE": return readLwPolyline(e, gs);
    case "CIRCLE": {
      e.center = pt(gs, 10); e.radius = num(first(gs, 40));
      return e.center && e.radius > 0 ? e : null;
    }
    case "ARC": {
      e.center = pt(gs, 10); e.radius = num(first(gs, 40));
      e.startAngle = (num(first(gs, 50)) * Math.PI) / 180;
      e.endAngle = (num(first(gs, 51)) * Math.PI) / 180;
      return e.center && e.radius > 0 ? e : null;
    }
    case "ELLIPSE": {
      e.center = pt(gs, 10); e.majorAxisEndPoint = pt(gs, 11);
      e.axisRatio = num(first(gs, 40), 1);
      e.startAngle = num(first(gs, 41), 0);
      e.endAngle = num(first(gs, 42), Math.PI * 2);
      return e.center && e.majorAxisEndPoint ? e : null;
    }
    case "SPLINE": {
      const flags = int(first(gs, 70));
      e.closed = (flags & 1) === 1;
      e.degreeOfSplineCurve = int(first(gs, 71), 3);
      e.knotValues = gs.filter((g) => g[0] === 40).map((g) => num(g[1]));
      e.weights = gs.filter((g) => g[0] === 41).map((g) => num(g[1], 1));
      const ctrl: any[] = [], fit: any[] = [];
      let c: any = null, f: any = null;
      for (const [code, v] of gs) {
        if (code === 10) { c = { x: num(v), y: 0 }; ctrl.push(c); }
        else if (code === 20 && c) c.y = num(v);
        else if (code === 11) { f = { x: num(v), y: 0 }; fit.push(f); }
        else if (code === 21 && f) f.y = num(v);
      }
      e.controlPoints = ctrl; e.fitPoints = fit;
      return ctrl.length >= 2 || fit.length >= 2 ? e : null;
    }
    case "TEXT":
    case "ATTRIB":
    case "ATTDEF": {
      e.text = first(gs, 1) ?? "";
      e.startPoint = pt(gs, 10);
      const al = pt(gs, 11);
      if (al) e.endPoint = al;
      e.textHeight = num(first(gs, 40));
      e.rotation = num(first(gs, 50));
      e.xScale = num(first(gs, 41), 1);
      e.styleName = (first(gs, 7) || "STANDARD").trim();
      e.generationFlag = int(first(gs, 71));
      e.halign = int(first(gs, 72));
      e.valign = int(first(gs, type === "TEXT" ? 73 : 74));
      if (type !== "TEXT") { e.tag = (first(gs, 2) || "").trim(); if (int(first(gs, 70)) & 1) e.invisible = true; }
      return e.startPoint ? e : null;
    }
    case "MTEXT": {
      e.text = textOf(gs);
      e.position = pt(gs, 10);
      e.textHeight = num(first(gs, 40));
      e.width = num(first(gs, 41));
      e.attachmentPoint = int(first(gs, 71), 1);
      e.drawingDirection = int(first(gs, 72), 1);
      e.lineSpacing = num(first(gs, 44), 1);
      e.styleName = (first(gs, 7) || "STANDARD").trim();
      const dir = pt(gs, 11);
      const rot = first(gs, 50);
      if (dir && (dir.x || dir.y)) e.rotation = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
      else if (rot !== undefined) e.rotation = num(rot);
      return e.position ? e : null;
    }
    case "INSERT": {
      e.name = (first(gs, 2) || "").trim();
      e.position = pt(gs, 10) || { x: 0, y: 0, z: 0 };
      e.xScale = num(first(gs, 41), 1);
      e.yScale = num(first(gs, 42), 1);
      e.rotation = num(first(gs, 50));
      e.columnCount = int(first(gs, 70), 1) || 1;
      e.rowCount = int(first(gs, 71), 1) || 1;
      e.columnSpacing = num(first(gs, 44));
      e.rowSpacing = num(first(gs, 45));
      return e.name ? e : null;
    }
    case "ACAD_TABLE": {
      // A table is drawn by its anonymous block, like an insert.
      e.type = "INSERT";
      e.isTable = true;
      e.name = (first(gs, 2) || "").trim();
      e.position = pt(gs, 10) || { x: 0, y: 0, z: 0 };
      e.xScale = 1; e.yScale = 1; e.rotation = 0;
      return e.name ? e : null;
    }
    case "HATCH": return readHatch(e, gs);
    case "DIMENSION": {
      e.block = (first(gs, 2) || "").trim();
      e.anchorPoint = pt(gs, 10);
      e.middleOfText = pt(gs, 11);
      e.insertionPoint = pt(gs, 12);
      e.linearOrAngularPoint1 = pt(gs, 13);
      e.linearOrAngularPoint2 = pt(gs, 14);
      e.diameterOrRadiusPoint = pt(gs, 15);
      e.arcPoint = pt(gs, 16);
      e.dimensionType = int(first(gs, 70));
      e.attachmentPoint = int(first(gs, 71), 5);
      const m = first(gs, 42);
      // QCAD writes -1 for an uncached result. The display computes it from the definition points.
      const measurement = m?.trim() ? Number(m) : NaN;
      if (Number.isFinite(measurement) && measurement >= 0) e.actualMeasurement = measurement;
      e.text = first(gs, 1) ?? "";
      e.angle = num(first(gs, 50));
      e.textRotation = num(first(gs, 53));
      e.styleName = (first(gs, 3) || "").trim();
      return e;
    }
    case "SOLID":
    case "TRACE":
    case "3DFACE": {
      const ps = [pt(gs, 10), pt(gs, 11), pt(gs, 12), pt(gs, 13)].filter(Boolean);
      if (ps.length < 3) return null;
      e.points = ps;
      return e;
    }
    case "LEADER": {
      const vs: any[] = [];
      let cur: any = null;
      for (const [c, v] of gs) {
        if (c === 10) { cur = { x: num(v), y: 0 }; vs.push(cur); }
        else if (c === 20 && cur) cur.y = num(v);
      }
      e.vertices = vs;
      e.arrowhead = int(first(gs, 71), 1) === 1;
      return vs.length >= 2 ? e : null;
    }
    case "POINT": {
      e.position = pt(gs, 10);
      return e.position ? e : null;
    }
    default:
      return e;
  }
}

/** Reads entities until ENDSEC / ENDBLK (or the end of the file). POLYLINE+VERTEX and INSERT+ATTRIB are joined. */
function readEntities(sc: Scanner, rep: CadReadReport, stopAt: string, counter: { n: number }): any[] {
  const out: any[] = [];
  for (;;) {
    const g = sc.next();
    if (!g) { rep.truncated = true; return out; }
    if (g[0] !== 0) continue;
    const type = g[1].trim().toUpperCase();
    if (type === stopAt || type === "ENDSEC" || type === "EOF") {
      if (type !== stopAt) rep.repairs.push(`missing ${stopAt}`);
      return out;
    }
    const gs = readObject(sc);
    try {
      if (type === "POLYLINE") {
        const e = common("POLYLINE", gs);
        const flags = int(first(gs, 70));
        const vs: any[] = [];
        let faces = 0;
        for (;;) {
          const p = sc.peek();
          if (!p || p[0] !== 0) break;
          const t = p[1].trim().toUpperCase();
          if (t !== "VERTEX" && t !== "SEQEND") break;
          sc.next();
          const vg = readObject(sc);
          if (t === "SEQEND") break;
          const vf = int(first(vg, 70));
          if (vf & 128 && !(vf & 64)) { faces++; continue; } // polyface face record
          if (vf & 16) continue; // spline frame control point
          const p0 = pt(vg, 10);
          if (p0) vs.push({ x: p0.x, y: p0.y, bulge: num(first(vg, 42)) });
        }
        if (flags & (16 | 64)) { rep.unsupported["POLYFACE/MESH"] = (rep.unsupported["POLYFACE/MESH"] || 0) + 1; continue; }
        e.vertices = vs; e.shape = (flags & 1) === 1; e.flags = flags;
        if (faces) e.faceCount = faces;
        if (vs.length >= 2) { e.handle ||= `R${++counter.n}`; out.push(e); }
        else rep.skipped.POLYLINE = (rep.skipped.POLYLINE || 0) + 1;
        continue;
      }
      if (type === "INSERT") {
        const e = buildEntity(type, gs);
        if (int(first(gs, 66)) === 1) {
          const attribs: any[] = [];
          for (;;) {
            const p = sc.peek();
            if (!p || p[0] !== 0) break;
            const t = p[1].trim().toUpperCase();
            if (t !== "ATTRIB" && t !== "SEQEND") break;
            sc.next();
            const ag = readObject(sc);
            if (t === "SEQEND") break;
            const a = buildEntity("ATTRIB", ag);
            if (a && !a.invisible) attribs.push(a);
          }
          if (e) e.attribs = attribs;
        }
        if (e) { e.handle ||= `R${++counter.n}`; out.push(e); }
        else rep.skipped.INSERT = (rep.skipped.INSERT || 0) + 1;
        continue;
      }
      if (QUIET.has(type)) continue;
      if (!KNOWN.has(type)) { rep.unsupported[type] = (rep.unsupported[type] || 0) + 1; continue; }
      const e = buildEntity(type, gs);
      if (e) { e.handle ||= `R${++counter.n}`; out.push(e); }
      else rep.skipped[type] = (rep.skipped[type] || 0) + 1;
    } catch {
      rep.skipped[type] = (rep.skipped[type] || 0) + 1;
    }
  }
}

function readTables(sc: Scanner, parsed: any, styleFonts: Map<string, string>) {
  for (;;) {
    const g = sc.next();
    if (!g) return;
    if (g[0] !== 0) continue;
    const t = g[1].trim().toUpperCase();
    if (t === "ENDSEC" || t === "EOF") return;
    if (t === "TABLE" || t === "ENDTAB") { readObject(sc); continue; }
    const gs = readObject(sc);
    try {
      if (t === "LAYER") {
        const name = (first(gs, 2) || "0").trim();
        const flags = int(first(gs, 70));
        const ci = int(first(gs, 62), 7);
        const tc = first(gs, 420);
        parsed.tables.layer.layers[name] = {
          name, colorIndex: Math.abs(ci) || 7, trueColor: tc !== undefined ? int(tc) : undefined,
          visible: ci >= 0, frozen: (flags & 1) === 1, locked: (flags & 4) === 4,
          lineType: (first(gs, 6) || "Continuous").trim(), lineweight: int(first(gs, 370), -3),
          plot: int(first(gs, 290), 1) !== 0,
        };
      } else if (t === "LTYPE") {
        const name = (first(gs, 2) || "").trim();
        const pattern = gs.filter((q) => q[0] === 49).map((q) => num(q[1]));
        if (name) parsed.tables.lineType.lineTypes[name] = { name, description: first(gs, 3) || "", pattern, patternLength: num(first(gs, 40)) };
      } else if (t === "STYLE") {
        const name = (first(gs, 2) || "").trim();
        if (name) {
          const font = (first(gs, 3) || "").trim();
          parsed.tables.style.styles[name] = { name, font, bigFont: (first(gs, 4) || "").trim(), height: num(first(gs, 40)), widthFactor: num(first(gs, 41), 1) };
          styleFonts.set(name.toLowerCase(), font);
        }
      }
    } catch { /* a broken table record is left out */ }
  }
}

function readHeader(sc: Scanner, parsed: any) {
  let name = "";
  for (;;) {
    const g = sc.next();
    if (!g) return;
    if (g[0] === 0) {
      const t = g[1].trim().toUpperCase();
      if (t === "ENDSEC" || t === "EOF") return;
      continue;
    }
    if (g[0] === 9) { name = g[1].trim().toUpperCase(); continue; }
    const v = g[1];
    switch (name) {
      case "$INSUNITS": if (g[0] === 70) parsed.header.$INSUNITS = int(v); break;
      case "$ACADVER": if (g[0] === 1) parsed.header.$ACADVER = v.trim(); break;
      case "$DWGCODEPAGE": if (g[0] === 3) parsed.header.$DWGCODEPAGE = v.trim(); break;
      case "$LTSCALE": if (g[0] === 40) parsed.header.$LTSCALE = num(v, 1); break;
      case "$MEASUREMENT": if (g[0] === 70) parsed.header.$MEASUREMENT = int(v); break;
      case "$EXTMIN": case "$EXTMAX": {
        const h = (parsed.header[name] ||= { x: 0, y: 0 });
        if (g[0] === 10) h.x = num(v); else if (g[0] === 20) h.y = num(v);
        break;
      }
    }
  }
}

function readBlocks(sc: Scanner, parsed: any, rep: CadReadReport, counter: { n: number }) {
  for (;;) {
    const g = sc.next();
    if (!g) { rep.truncated = true; return; }
    if (g[0] !== 0) continue;
    const t = g[1].trim().toUpperCase();
    if (t === "ENDSEC" || t === "EOF") return;
    if (t !== "BLOCK") { readObject(sc); continue; }
    const gs = readObject(sc);
    const name = (first(gs, 2) || first(gs, 3) || "").trim();
    const flags = int(first(gs, 70));
    const position = pt(gs, 10) || { x: 0, y: 0, z: 0 };
    const sub: CadReadReport = emptyReport();
    const entities = readEntities(sc, sub, "ENDBLK", counter);
    readObject(sc); // ENDBLK's own groups
    for (const [k, v] of Object.entries(sub.skipped)) rep.skipped[k] = (rep.skipped[k] || 0) + v;
    for (const [k, v] of Object.entries(sub.unsupported)) rep.unsupported[k] = (rep.unsupported[k] || 0) + v;
    if (sub.truncated) { rep.truncated = true; }
    if (name) parsed.blocks[name] = { name, position, flags, entities, xref: (flags & 4) === 4 };
    if (sub.truncated) return;
  }
}

/** Reads a whole ASCII DXF text. Never throws for content problems: whatever can be read is returned. */
export function readDxfText(text: string): { parsed: any; report: CadReadReport; styleFonts: Map<string, string> } {
  const rep = emptyReport();
  const styleFonts = new Map<string, string>();
  const parsed: any = {
    header: {},
    tables: { layer: { layers: Object.create(null) }, lineType: { lineTypes: Object.create(null) }, style: { styles: Object.create(null) } },
    blocks: Object.create(null),
    entities: [],
  };
  const sc = new Scanner(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  const counter = { n: 0 };
  let sawEof = false;
  for (;;) {
    const g = sc.next();
    if (!g) break;
    if (g[0] !== 0) continue;
    const t = g[1].trim().toUpperCase();
    if (t === "EOF") { sawEof = true; break; }
    if (t !== "SECTION") continue;
    const nameG = sc.next();
    const section = nameG && nameG[0] === 2 ? nameG[1].trim().toUpperCase() : "";
    try {
      if (section === "HEADER") readHeader(sc, parsed);
      else if (section === "TABLES") readTables(sc, parsed, styleFonts);
      else if (section === "BLOCKS") readBlocks(sc, parsed, rep, counter);
      else if (section === "ENTITIES") {
        for (const entity of readEntities(sc, rep, "ENDSEC", counter)) parsed.entities.push(entity);
      }
      else {
        // CLASSES, OBJECTS, THUMBNAILIMAGE, ACDSDATA: not needed for drawing; skip to their end.
        for (;;) { const q = sc.next(); if (!q || (q[0] === 0 && /^(ENDSEC|EOF)$/i.test(q[1].trim()))) break; }
      }
    } catch {
      rep.repairs.push(`section ${section} could not be read completely`);
    }
  }
  if (!sawEof) rep.truncated = true;
  if (sc.repairs) rep.repairs.push(`${sc.repairs} out-of-step lines skipped`);
  rep.version = parsed.header.$ACADVER;
  rep.entityCount = parsed.entities.length;
  return { parsed, report: rep, styleFonts };
}

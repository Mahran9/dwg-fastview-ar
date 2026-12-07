/**
 * Curve tessellation shared by the renderer, the takeoff tools, the exporters and the editing tools.
 * Angles are radians, counter-clockwise, y up (drawing coordinates).
 */
export type XY = { x: number; y: number };

const TAU = Math.PI * 2;
const finite = (p: any): p is XY => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

/** Points along an arc from a0 to a1 (counter-clockwise), at most `maxSeg` segments. */
export function arcPoints(c: XY, r: number, a0: number, a1: number, maxSeg = 64): XY[] {
  if (!(r > 0) || !finite(c)) return [];
  let sweep = a1 - a0;
  while (sweep <= 1e-12) sweep += TAU;
  if (sweep > TAU) sweep = TAU;
  const n = Math.max(2, Math.min(maxSeg, Math.ceil((sweep / TAU) * maxSeg)));
  const out: XY[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    out.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
  }
  return out;
}

/** Centre, radius and angles of the arc a polyline bulge draws from p to q. */
export function bulgeArc(p: XY, q: XY, bulge: number): { c: XY; r: number; a0: number; a1: number; ccw: boolean } | null {
  const chord = Math.hypot(q.x - p.x, q.y - p.y);
  if (!bulge || chord < 1e-12) return null;
  const theta = 4 * Math.atan(bulge);
  const r = chord / (2 * Math.sin(theta / 2));
  const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  const h = r * Math.cos(theta / 2);
  const nx = -(q.y - p.y) / chord, ny = (q.x - p.x) / chord;
  const c = { x: mid.x + nx * h, y: mid.y + ny * h };
  return { c, r: Math.abs(r), a0: Math.atan2(p.y - c.y, p.x - c.x), a1: Math.atan2(q.y - c.y, q.x - c.x), ccw: bulge > 0 };
}

/** Polyline vertices (with bulges) as plain points; closed polylines get the closing bulge too. */
export function bulgePolyline(vs: { x: number; y: number; bulge?: number }[], closed: boolean): XY[] {
  const out: XY[] = [];
  const n = vs.length;
  for (let i = 0; i < n; i++) {
    const p = { x: Number(vs[i].x) || 0, y: Number(vs[i].y) || 0 };
    out.push(p);
    const b = Number(vs[i].bulge) || 0;
    if (!b || (!closed && i === n - 1)) continue;
    const q = { x: Number(vs[(i + 1) % n].x) || 0, y: Number(vs[(i + 1) % n].y) || 0 };
    const arc = bulgeArc(p, q, b);
    if (!arc) continue;
    const pts = arc.ccw ? arcPoints(arc.c, arc.r, arc.a0, arc.a1, 48) : arcPoints(arc.c, arc.r, arc.a1, arc.a0, 48).reverse();
    out.push(...pts.slice(1, -1));
  }
  return out;
}

/** An ellipse (centre, major-axis end relative to the centre, minor/major ratio) between two parameters. */
export function ellipsePoints(c: XY, major: XY, ratio: number, t0 = 0, t1 = TAU, maxSeg = 72): XY[] {
  const a = Math.hypot(major.x, major.y);
  if (!(a > 0) || !finite(c)) return [];
  const rot = Math.atan2(major.y, major.x);
  const b = a * (Number.isFinite(ratio) && ratio > 0 ? ratio : 1);
  let sweep = t1 - t0;
  while (sweep <= 1e-12) sweep += TAU;
  if (sweep > TAU) sweep = TAU;
  const n = Math.max(4, Math.min(maxSeg, Math.ceil((sweep / TAU) * maxSeg)));
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const out: XY[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + (sweep * i) / n;
    const ex = a * Math.cos(t), ey = b * Math.sin(t);
    out.push({ x: c.x + ex * cr - ey * sr, y: c.y + ex * sr + ey * cr });
  }
  return out;
}

/** A NURBS / B-spline sampled with de Boor; fit points (or the control polygon) when knots are missing. */
export function splinePoints(
  ctrl: XY[], degree: number, knots: number[], weights?: number[], fit?: XY[], closed = false, samplesPerSpan = 12,
): XY[] {
  const cps = (ctrl || []).filter(finite);
  const n = cps.length;
  const p = Math.max(1, Math.floor(Number(degree) || 3));
  if (n >= 2 && Array.isArray(knots) && knots.length === n + p + 1 && n > p) {
    const w = Array.isArray(weights) && weights.length === n ? weights.map((v) => (Number(v) > 0 ? Number(v) : 1)) : null;
    const lo = knots[p], hi = knots[n];
    if (hi > lo) {
      const evalAt = (u: number): XY => {
        let k = p;
        while (k < n - 1 && u >= knots[k + 1]) k++;
        const d: { x: number; y: number; w: number }[] = [];
        for (let j = 0; j <= p; j++) {
          const c = cps[k - p + j], wt = w ? w[k - p + j] : 1;
          d.push({ x: c.x * wt, y: c.y * wt, w: wt });
        }
        for (let r = 1; r <= p; r++) {
          for (let j = p; j >= r; j--) {
            const i = k - p + j;
            const den = knots[i + p - r + 1] - knots[i];
            const al = den === 0 ? 0 : (u - knots[i]) / den;
            d[j] = { x: (1 - al) * d[j - 1].x + al * d[j].x, y: (1 - al) * d[j - 1].y + al * d[j].y, w: (1 - al) * d[j - 1].w + al * d[j].w };
          }
        }
        const q = d[p];
        return q.w ? { x: q.x / q.w, y: q.y / q.w } : { x: q.x, y: q.y };
      };
      const total = Math.min(2000, Math.max(16, (n - p) * samplesPerSpan));
      const out: XY[] = [];
      for (let i = 0; i <= total; i++) {
        const u = i === total ? hi - (hi - lo) * 1e-9 : lo + ((hi - lo) * i) / total;
        const pt = evalAt(u);
        if (finite(pt)) out.push(pt);
      }
      if (out.length >= 2) return out;
    }
  }
  const f = (fit || []).filter(finite);
  if (f.length >= 2) return closed ? [...f, f[0]] : f;
  return closed && n > 2 ? [...cps, cps[0]] : cps;
}

/**
 * A HATCH boundary path as a closed list of points, whatever way the file wrote it: polyline vertices with bulges,
 * or edges (line, circular arc, elliptic arc, spline). Returns [] when it cannot be read.
 */
export function hatchPathPoints(path: any): XY[] {
  if (!path) return [];
  const verts = path.polylineVertices || (Array.isArray(path.vertices) && !path.edges ? path.vertices : null);
  if (Array.isArray(verts) && verts.length >= 2) return bulgePolyline(verts, true);
  const edges: any[] = Array.isArray(path.edges) ? path.edges : [];
  const out: XY[] = [];
  const push = (pts: XY[]) => {
    for (const q of pts) {
      const last = out[out.length - 1];
      if (!last || Math.abs(last.x - q.x) > 1e-12 || Math.abs(last.y - q.y) > 1e-12) out.push(q);
    }
  };
  for (const e of edges) {
    const t = Number(e?.type);
    try {
      if (t === 1 && finite(e.start) && finite(e.end)) push([e.start, e.end]);
      else if (t === 2 && finite(e.center)) {
        // Edge arc angles: radians from DWG; DXF writes degrees (converted by the reader). Clockwise arcs run the
        // other way round, with their angles mirrored.
        const ccw = e.isCCW !== false && e.isCCW !== 0;
        let a0 = Number(e.startAngle) || 0, a1 = Number(e.endAngle) || 0;
        if (!ccw) { a0 = -a0; a1 = -a1; }
        const pts = ccw ? arcPoints(e.center, Number(e.radius) || 0, a0, a1, 48) : arcPoints(e.center, Number(e.radius) || 0, a1, a0, 48).reverse();
        push(pts);
      } else if (t === 3 && finite(e.center)) {
        const major = e.end || e.majorAxisEndPoint || { x: Number(e.radius) || 0, y: 0 };
        const len = Math.hypot(major.x, major.y) || 1;
        const ratio = Number(e.lengthOfMinorAxis ?? e.axisRatio) || 1;
        const r = ratio > 1.0000001 ? ratio / len : ratio; // DWG gives the minor axis length, DXF the ratio
        const ccw = e.isCCW !== false && e.isCCW !== 0;
        let a0 = Number(e.startAngle) || 0, a1 = Number(e.endAngle) || 0;
        if (!ccw) { a0 = -a0; a1 = -a1; }
        const pts = ccw ? ellipsePoints(e.center, major, r, a0, a1, 48) : ellipsePoints(e.center, major, r, a1, a0, 48).reverse();
        push(pts);
      } else if (t === 4) {
        push(splinePoints(e.controlPoints || [], e.degree, e.knots || e.knotValues || [], (e.controlPoints || []).map((c: any) => c?.weight ?? 1), e.fitDatum || e.fitPoints, false, 8));
      }
    } catch { /* one broken edge leaves a gap, not a blank hatch */ }
  }
  return out;
}

/** Signed area (positive = counter-clockwise) of a closed point list. */
export function signedArea(pts: XY[]): number {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Length of an open (or closed) point list. */
export function pathLength(pts: XY[], closed = false): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (closed && pts.length > 2) s += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  return s;
}

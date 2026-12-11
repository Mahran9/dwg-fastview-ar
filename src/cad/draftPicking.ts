import type { DrawingPoint, DrawnElement } from "./drawingDocument";
import {dimensionGeometry,type Endpoint} from "./linkedDimension.ts";
import {hatchGeometry} from "./solidHatch.ts";
import {angularGeometry} from "./angularDimension.ts";
import {radialGeometry} from "./radialDimension.ts";
import { ellipseAxes, ellipsePrincipalAxes } from "./ellipseGeometry.ts";

type SnapKind = "end" | "mid" | "center" | "intersection" | "quadrant";
type Snap = { p: DrawingPoint; kind: SnapKind; endpoint?:Endpoint };
type Shape = {
  fill?:(p:DrawingPoint)=>boolean;
  annotation?: boolean;
  index: number;
  vertices: DrawingPoint[];
  segments: [DrawingPoint, DrawingPoint][];
  circle?: { center: DrawingPoint; radius: number };
  arc?: ReturnType<typeof draftArc>;
  ellipse?: { center: DrawingPoint; major: number; minor: number; theta: number; extentX: number; extentY: number };
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

const TURN = 2 * Math.PI;
const QUADRANTS = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const angleDelta = (from: number, to: number) => (from - to + TURN) % TURN;
const polarPoint = (center: DrawingPoint, radius: number, angle: number) => ({
  x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle),
});

export function draftArc(center: DrawingPoint, start: DrawingPoint, end: DrawingPoint, yFactor: number) {
  const angleAt = (p: DrawingPoint) => Math.atan2((p.y - center.y) * yFactor, p.x - center.x);
  const angle = angleAt(start), endAngle = angleAt(end);
  const sweep = angleDelta(angle, endAngle);
  const radius = Math.hypot(start.x - center.x, (start.y - center.y) * yFactor);
  return {
    center, radius, angle, sweep,
    start: polarPoint(center, radius, angle), end: polarPoint(center, radius, endAngle),
    mid: polarPoint(center, radius, angle - sweep / 2),
  };
}

export function buildDraftPicking(elements: readonly DrawnElement[], hidden: ReadonlySet<string>, width: number, height: number, physical: boolean, blocks?:ReadonlyMap<number,DrawnElement[]>) {
  const snaps: Snap[] = [];
  const shapes: Shape[] = [];
  elements.forEach((element, index) => {
    if (hidden.has(element.layerId ?? "0")) return;
    if(element.hatch){
      const {vertices,inside}=hatchGeometry(element.points,element.hatch,"mm");
      const xs=vertices.map(p=>p.x),ys=vertices.map(p=>p.y);
      shapes.push({index,vertices,fill:inside,segments:[],annotation:true,
        bounds:{minX:Math.min(...xs),maxX:Math.max(...xs),minY:Math.min(...ys),maxY:Math.max(...ys)}});
      return;
    }
    if(element.type==="insert"){
      const parts=buildDraftPicking(blocks?.get(index)??[],hidden,width,height,physical);
      const bounds={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};
      for(const s of parts.shapes){
        bounds.minX=Math.min(bounds.minX,s.bounds.minX);bounds.maxX=Math.max(bounds.maxX,s.bounds.maxX);
        bounds.minY=Math.min(bounds.minY,s.bounds.minY);bounds.maxY=Math.max(bounds.maxY,s.bounds.maxY);
      }
      for(const s of parts.shapes) shapes.push({...s,index,bounds});
      for(const snap of parts.snaps) snaps.push(snap);
      return;
    }
    const vertices = element.points.map(({ x, y }) => ({ x: x * width, y: y * height }));
    const [a, b, c] = vertices;
    if (!a) return;
    const segments: Shape["segments"] = [];
    let circle: Shape["circle"];
    let arc: Shape["arc"];
    let ellipse: Shape["ellipse"];
    if (element.type === "circle" && b) {
      const radius = Math.hypot(b.x - a.x, (b.y - a.y) * (physical ? 1 : width / height));
      circle = { center: a, radius };
      snaps.push({ p: a, kind: "center" });
      if (radius) for (const angle of QUADRANTS) snaps.push({ p: polarPoint(a, radius, angle), kind: "quadrant" });
    } else if (element.type === "arc" && b && c) {
      arc = draftArc(a, b, c, physical ? 1 : width / height);
      const { angle, sweep, radius, start, end, mid } = arc;
      vertices.splice(0, vertices.length, start, end);
      for (const quadrant of QUADRANTS) {
        if (angleDelta(angle, quadrant) <= sweep + 1e-12) {
          const p = polarPoint(a, radius, quadrant);
          vertices.push(p);
          if (radius) snaps.push({ p, kind: "quadrant" });
        }
      }
      snaps.push({ p: a, kind: "center" }, { p: start, kind: "end" }, { p: end, kind: "end" }, { p: mid, kind: "mid" });
    } else if (element.type === "ellipse" && b && c) {
      const { u, v } = ellipseAxes(vertices, element.oriented);
      ellipse = { center: a, ...ellipsePrincipalAxes(u, v), extentX: Math.hypot(u.x, v.x), extentY: Math.hypot(u.y, v.y) };
      snaps.push({ p: a, kind: "center" });
      if (ellipse.major && ellipse.minor) {
        for (const sign of [-1, 1]) {
          snaps.push({ p: polarPoint(a, sign * ellipse.major, ellipse.theta), kind: "quadrant" },
            { p: polarPoint(a, sign * ellipse.minor, ellipse.theta + Math.PI / 2), kind: "quadrant" });
        }
      }
    } else {
      if (element.type === "rect" && b) vertices.splice(1, 1, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a);
      if (["line", "rect", "polyline", "leader"].includes(element.type)) {
        for (let i = 1; i < vertices.length; i++) {
          const first = vertices[i - 1], second = vertices[i];
          segments.push([first, second]);
          snaps.push({ p: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }, kind: "mid" });
        }
        vertices.forEach((p,i) => {
          const last=vertices.at(-1)!;
          const linked=element.id && (element.type==="line" || element.type==="polyline") &&
            (i===0 || i===vertices.length-1) && (a.x!==last.x || a.y!==last.y);
          snaps.push({p,kind:"end",...(linked ? {endpoint:{id:element.id!,end:i===0?0:1}} : {})});
        });
      } else if (element.angular) {
        const g=angularGeometry(element.points,element.angular.precision);
        if(!g) return;
        vertices.splice(0,vertices.length,g.center,g.label,g.textPoint,g.start,g.end);
        segments.push([g.center,g.start],[g.center,g.end]);
        arc=draftArc(g.center,g.end,g.start,1);
        vertices.push(...QUADRANTS.filter(q=>angleDelta(arc!.angle,q)<=arc!.sweep).map(q=>polarPoint(g.center,g.radius,q)));
      } else if (element.radial) {
        const {start,tip,label,landing}=radialGeometry(element,"mm");
        vertices.splice(0,vertices.length,start,tip,label,landing);
        segments.push([start,tip],[tip,label],[label,landing]);
      } else if (element.dimension) {
        const {start,end}=dimensionGeometry(element.points,element.dimension,"mm");
        vertices.push(start,end);
        segments.push([start,end]);
      }
    }
    const bounds = { minX: vertices[0].x, minY: vertices[0].y, maxX: vertices[0].x, maxY: vertices[0].y };
    for (const { x, y } of vertices) {
      bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
    }
    if (circle) Object.assign(bounds, { minX: a.x - circle.radius, maxX: a.x + circle.radius, minY: a.y - circle.radius, maxY: a.y + circle.radius });
    if (ellipse) Object.assign(bounds, { minX: a.x - ellipse.extentX, maxX: a.x + ellipse.extentX, minY: a.y - ellipse.extentY, maxY: a.y + ellipse.extentY });
    shapes.push({ index, vertices, segments, circle, arc, ellipse, bounds, annotation:!!(element.dimension || element.radial || element.angular) });
  });
  return { snaps, shapes };
}

type Segment = Shape["segments"][number];

function distanceSquared([a, b]: Segment, at: DrawingPoint): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx ** 2 + dy ** 2 || 1)));
  return (at.x - a.x - t * dx) ** 2 + (at.y - a.y - t * dy) ** 2;
}

function segmentIntersection([a, b]: Segment, [c, d]: Segment): DrawingPoint | null {
  const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y;
  const denominator = ux * vy - uy * vx;
  if (Math.abs(denominator) <= Number.EPSILON * Math.hypot(ux, uy) * Math.hypot(vx, vy)) return null;
  const dx = c.x - a.x, dy = c.y - a.y;
  const t = (dx * vy - dy * vx) / denominator;
  const s = (dx * uy - dy * ux) / denominator;
  return t >= 0 && t <= 1 && s >= 0 && s <= 1 ? { x: a.x + t * ux, y: a.y + t * uy } : null;
}

type RoundCurve = NonNullable<Shape["circle"] | Shape["arc"]>;

function onSweep(curve: RoundCurve, p: DrawingPoint): boolean {
  if (!("sweep" in curve)) return true;
  const delta = angleDelta(curve.angle, Math.atan2(p.y - curve.center.y, p.x - curve.center.x));
  return delta <= curve.sweep + 1e-10 || TURN - delta < 1e-10;
}

function segmentCurveIntersections([a, b]: Segment, curve: RoundCurve): DrawingPoint[] {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  if (!length) return [];
  const ux = dx / length, uy = dy / length;
  const x = curve.center.x - a.x, y = curve.center.y - a.y;
  const along = x * ux + y * uy, across = Math.abs(x * uy - y * ux);
  const gap = curve.radius - across;
  if (gap < -curve.radius * 1e-12) return [];
  const half = Math.sqrt(Math.max(0, gap * (curve.radius + across)));
  return (half ? [along - half, along + half] : [along])
    .filter((t) => t >= 0 && t <= length)
    .map((t) => ({ x: a.x + ux * t, y: a.y + uy * t }))
    .filter((p) => onSweep(curve, p));
}

function curveIntersections(a: RoundCurve, b: RoundCurve): DrawingPoint[] {
  const dx = b.center.x - a.center.x, dy = b.center.y - a.center.y;
  const distance = Math.hypot(dx, dy);
  if (!distance) return [];
  const eps = Math.max(a.radius, b.radius) * 1e-12;
  if (distance > a.radius + b.radius + eps || distance < Math.abs(a.radius - b.radius) - eps) return [];
  const ux = dx / distance, uy = dy / distance;
  const along = (distance ** 2 + (a.radius - b.radius) * (a.radius + b.radius)) / (2 * distance);
  const height = Math.sqrt(Math.max(0, (a.radius - along) * (a.radius + along)));
  return (height ? [-height, height] : [0])
    .map((h) => ({ x: a.center.x + ux * along - uy * h, y: a.center.y + uy * along + ux * h }))
    .filter((p) => onSweep(a, p) && onSweep(b, p));
}

export function snapDraft({ snaps, shapes }: ReturnType<typeof buildDraftPicking>, at: DrawingPoint, tolerance: number, modes: Partial<Record<SnapKind, boolean>>) {
  let best: Snap | null = null, distance = tolerance ** 2;
  for (const hit of snaps) {
    if (!modes[hit.kind]) continue;
    const d = (at.x - hit.p.x) ** 2 + (at.y - hit.p.y) ** 2;
    if (d < distance) { best = hit; distance = d; }
  }
  if (modes.intersection && distance > 0) {
    const segments: Segment[] = [];
    const curves: RoundCurve[] = [];
    for (const { segments: edges, bounds, circle, arc, annotation } of shapes) {
      if (annotation) continue;
      if (at.x < bounds.minX - tolerance || at.x > bounds.maxX + tolerance || at.y < bounds.minY - tolerance || at.y > bounds.maxY + tolerance) continue;
      for (const edge of edges) if (distanceSquared(edge, at) < distance) segments.push(edge);
      const curve = circle ?? arc;
      if (curve?.radius && Math.abs(Math.hypot(at.x - curve.center.x, at.y - curve.center.y) - curve.radius) < tolerance) curves.push(curve);
    }
    const consider = (p: DrawingPoint) => {
      const d = (at.x - p.x) ** 2 + (at.y - p.y) ** 2;
      if (d < distance) { best = { p, kind: "intersection" }; distance = d; }
    };
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const p = segmentIntersection(segments[i], segments[j]);
        if (!p) continue;
        consider(p);
        if (distance === 0) return best;
      }
    }
    for (let i = 0; i < curves.length; i++) {
      for (const segment of segments) for (const p of segmentCurveIntersections(segment, curves[i])) consider(p);
      for (let j = i + 1; j < curves.length; j++) for (const p of curveIntersections(curves[i], curves[j])) consider(p);
      if (distance === 0) return best;
    }
  }
  return best;
}

export function pickDraft({ shapes }: ReturnType<typeof buildDraftPicking>, at: DrawingPoint, tolerance: number,roundOnly=false, accept?:(index:number)=>boolean): number {
  let fillIndex=-1;
  for (let i = shapes.length - 1; i >= 0; i--) {
    const { index, segments, circle, arc, ellipse, vertices, bounds } = shapes[i];
    if (accept && !accept(index)) continue;
    if (roundOnly && (shapes[i].annotation || !circle && !arc)) continue;

    if (at.x < bounds.minX - tolerance || at.x > bounds.maxX + tolerance || at.y < bounds.minY - tolerance || at.y > bounds.maxY + tolerance) continue;
    if(shapes[i].fill){
      if(fillIndex<0 && shapes[i].fill!(at)) fillIndex=index;
      continue;
    }
    if (circle) {
      if (Math.abs(Math.hypot(at.x - circle.center.x, at.y - circle.center.y) - circle.radius) <= tolerance) return index;
      continue;
    }
    if (arc) {
      const x = at.x - arc.center.x, y = at.y - arc.center.y;
      if (Math.abs(Math.hypot(x, y) - arc.radius) <= tolerance && angleDelta(arc.angle, Math.atan2(y, x)) <= arc.sweep) return index;
    }
    if (ellipse && ellipse.major && ellipse.minor) {
      const { center, major, minor, theta } = ellipse;
      const dx = at.x - center.x, dy = at.y - center.y;
      const co = Math.cos(theta), si = Math.sin(theta);
      const x = dx * co + dy * si, y = -dx * si + dy * co;
      const angle = Math.atan2(y * major, x * minor);
      if (Math.hypot(x - major * Math.cos(angle), y - minor * Math.sin(angle)) <= tolerance) return index;
      continue;
    }
    if (segments.some((segment) => distanceSquared(segment, at) <= tolerance ** 2)) return index;
    if (!segments.length && vertices.some(({ x, y }) => (at.x - x) ** 2 + (at.y - y) ** 2 <= tolerance ** 2)) return index;
  }
  return fillIndex;
}

export function windowDraft({ shapes }: ReturnType<typeof buildDraftPicking>, a: DrawingPoint, b: DrawingPoint): number[] {
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
  return [...new Set(shapes.filter(({ bounds }) => bounds.minX >= minX && bounds.maxX <= maxX && bounds.minY >= minY && bounds.maxY <= maxY)
    .map(({ index }) => index))];
}

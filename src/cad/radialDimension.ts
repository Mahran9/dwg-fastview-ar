import type {DrawingPoint,DrawnElement} from "./drawingDocument.ts";
import {ENGINEERING_UNITS,type EngineeringUnit} from "./engineeringCoordinates.ts";

export type RadialSpec = {
  source:string|null;
  curve:"arc"|"circle";
  position:number;
  precision:number;
  style:"arrows"|"ticks";
};
type Curve=Pick<DrawnElement,"type"|"id"> & {points:readonly DrawingPoint[]};
const turn=2*Math.PI;
const delta=(a:number,b:number)=>(b-a+turn)%turn;
const angle=(center:DrawingPoint,p:DrawingPoint,sign:number)=>
  Math.atan2(sign*(p.y-center.y)*700,(p.x-center.x)*1000);
const distance=(a:DrawingPoint,b:DrawingPoint)=>Math.hypot((a.x-b.x)*1000,(a.y-b.y)*700);

export function validRadial(value:unknown,type:string,points:readonly DrawingPoint[]):value is RadialSpec {
  if (!value || typeof value!=="object" || (type!=="dimRadius" && type!=="dimDiameter") || points.length!==3) return false;
  const {source,curve,position,precision,style}=value as RadialSpec;
  return (source===null || (typeof source==="string" && /^[a-zA-Z0-9][a-zA-Z0-9_:-]{0,127}$/.test(source))) &&
    (curve==="circle" || curve==="arc") && Number.isFinite(position) && position>=0 && position<=1 &&
    Number.isInteger(precision) && precision>=0 && precision<=4 && (style==="arrows" || style==="ticks") &&
    distance(points[0],points[1])>1e-8;
}

// Store a fraction of the actual sweep so the arrow stays on a trimmed arc.
// The document's Y axis points up, while pointer and SVG coordinates point down.
function curveTip(curve:Curve,position:number,sign:number) {
  const [center,start,end]=curve.points;
  const radius=distance(center,start);
  const first=angle(center,start,sign);
  const sweep=curve.type==="arc"?delta(first,angle(center,end,sign)):turn;
  const theta=first+position*sweep;
  return {x:center.x+radius*Math.cos(theta)/1000,y:center.y+sign*radius*Math.sin(theta)/700};
}

export function placeRadial(type:"dimRadius"|"dimDiameter",curve:Curve|undefined,pick:DrawingPoint,
  label:DrawingPoint,precision:number,style:RadialSpec["style"]):DrawnElement|null {
  if (!curve?.id || (curve.type!=="circle" && curve.type!=="arc")) return null;
  const [center,start,end]=curve.points;
  if (!start || distance(center,pick)<1e-8 || (curve.type==="arc" && !end)) return null;
  const first=angle(center,start,-1);
  const sweep=curve.type==="arc"?delta(first,angle(center,end,-1)):turn;
  const offset=delta(first,angle(center,pick,-1));
  if (sweep<1e-10 || offset>sweep+1e-8) return null;
  const position=Math.min(1,offset/sweep);
  const radial={source:curve.id,curve:curve.type,position,precision,style};
  const points=[center,curveTip(curve,position,-1),label];
  return validRadial(radial,type,points) ? {type,points,radial,color:"#0d9488"} : null;
}

export function resolveRadial<T extends Curve & {radial?:RadialSpec;missing?:boolean}>(el:T,byId:ReadonlyMap<string|undefined,T>):T {
  const spec=el.radial;
  if (!spec?.source) return el;
  const curve=byId.get(spec.source);
  if (!curve || curve.type!==spec.curve || distance(curve.points[0],curve.points[1])<1e-8)
    return el.missing?el:{...el,missing:true};
  const center=curve.points[0],tip=curveTip(curve,spec.position,1);
  const [old,previous,label]=el.points;
  if (!el.missing && center.x===old.x && center.y===old.y && tip.x===previous.x && tip.y===previous.y) return el;
  const moved={x:label.x+(center.x-old.x),y:label.y+(center.y-old.y)};
  return {...el,missing:false,points:[center,tip,moved]};
}

export function radialGeometry(el:DrawnElement,unit:EngineeringUnit) {
  const [center,tip,label]=el.points.map(p=>({x:p.x*1000,y:p.y*700}));
  const diameter=el.type==="dimDiameter";
  const start=diameter?{x:2*center.x-tip.x,y:2*center.y-tip.y}:center;
  const length=Math.hypot(tip.x-start.x,tip.y-start.y);
  const side=label.x>=tip.x?1:-1;
  const landing={x:label.x+side*10,y:label.y};
  const value=(length/ENGINEERING_UNITS[unit]).toFixed(el.radial!.precision);
  return {start,tip,label,landing,side,diameter,length,text:(diameter?"Ø":"R")+value+" "+unit};
}

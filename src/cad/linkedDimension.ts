import type { DrawingPoint, DrawnElement } from "./drawingDocument.ts";
import {resolveAngular} from "./angularDimension.ts";
import {resolveRadial} from "./radialDimension.ts";
import { ENGINEERING_UNITS, type EngineeringUnit } from "./engineeringCoordinates.ts";

export type Endpoint = {id:string; end:0|1};
export type DimensionPoint = DrawingPoint & {endpoint?:Endpoint;curveId?:string};
export type DimensionSpec = {
  axis:"x"|"y"|"aligned";
  offset:number;
  precision:number;
  style:"arrows"|"ticks";
  refs:(Endpoint|null)[];
};

export function validDimension(value:unknown,type:string,count:number):value is DimensionSpec {
  if (!value || typeof value!=="object" || count!==2) return false;
  const {axis,offset,precision,style,refs}=value as DimensionSpec;
  return (type==="dimLinear" ? axis==="x" || axis==="y" : type==="dimAligned" && axis==="aligned")
    && Number.isFinite(offset) && Math.abs(offset)<=2e9 && Number.isInteger(precision) && precision>=0 && precision<=4
    && (style==="arrows" || style==="ticks") && Array.isArray(refs) && refs.length===2 &&
    refs.every(ref=>ref===null || (typeof ref==="object" && typeof ref.id==="string" &&
      /^[a-zA-Z0-9][a-zA-Z0-9_:-]{0,127}$/.test(ref.id) && (ref.end===0 || ref.end===1)));
}

export function resolveDimensions<T extends Omit<DrawnElement,"points"> & {points:readonly DrawingPoint[]}>(elements:readonly T[]):readonly T[] {
  if (!elements.some(e=>e.dimension || e.radial || e.angular)) return elements;
  const byId=new Map(elements.map(e=>[e.id,e]));
  return elements.map(el=>{
    if (el.angular) return resolveAngular(el,byId);
    if (el.radial) return resolveRadial(el,byId);
    if (!el.dimension) return el;
    let missing=false;
    const points=el.dimension.refs.map((ref,i)=>{
      if (!ref) return el.points[i];
      const source=byId.get(ref.id);
      if (source && (source.type==="line" || source.type==="polyline")) {
        const first=source.points[0],last=source.points.at(-1)!;
        if (first.x!==last.x || first.y!==last.y) return ref.end ? last : first;
      }
      missing=true;
      return el.points[i];
    });
    if (Boolean(el.missing)===missing && points.every((p,i)=>p.x===el.points[i].x && p.y===el.points[i].y)) return el;
    return {...el,points,missing};
  });
}

const stage=(p:DrawingPoint)=>({x:p.x*1000,y:p.y*700});
function direction(a:DrawingPoint,b:DrawingPoint,axis:DimensionSpec["axis"]) {
  const dx=axis==="y"?0:b.x-a.x, dy=axis==="x"?0:b.y-a.y;
  const length=Math.hypot(dx,dy);
  return {length,ux:length?dx/length:1,uy:length?dy/length:0};
}

export function placeDimension(type:"dimLinear"|"dimAligned",points:DimensionPoint[],at:DrawingPoint,
  precision:number,style:DimensionSpec["style"],axis:"x"|"y"):DrawnElement|null {
  const [a,b]=points.map(stage), p=stage(at);
  const mode=type==="dimAligned"?"aligned":axis;
  const {length,ux,uy}=direction(a,b,mode);
  if (length<1e-8) return null;
  const offset=(p.y-a.y)*ux-(p.x-a.x)*uy;
  const dimension={axis:mode,precision,style,offset,refs:points.map(p=>p.endpoint??null)};
  if (!validDimension(dimension,type,points.length)) return null;
  return {type,points:points.map(({x,y})=>({x,y})),color:"#0d9488",dimension};
}

export function dimensionGeometry(points:readonly DrawingPoint[],spec:DimensionSpec,unit:EngineeringUnit) {
  const [a,b]=points.map(stage);
  const {length,ux,uy}=direction(a,b,spec.axis);
  const start={x:a.x-uy*spec.offset,y:a.y+ux*spec.offset};
  const end={x:start.x+ux*length,y:start.y+uy*length};
  const value=length/ENGINEERING_UNITS[unit];
  return {a,b,start,end,ux,uy,length,label:value.toFixed(spec.precision)+" "+unit};
}

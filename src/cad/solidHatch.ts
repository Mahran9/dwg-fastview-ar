import type {DrawingPoint as P,DrawnElement} from "./drawingDocument.ts";
import {ENGINEERING_UNITS,type EngineeringUnit} from "./engineeringCoordinates.ts";

// Each loop occupies consecutive points. Two represent a center and rim.
// Polygon loops store their closing edge implicitly.
export type HatchLines={angle:number;spacing:number};
export type HatchSpec={loops:number[];opacity:number;lines?:HatchLines};

// Store physical pitch in mm. The first boundary point anchors the pattern.
export function lineSettings(angle:number,spacing:number,unit:EngineeringUnit):HatchLines|null{
  const mm=spacing*ENGINEERING_UNITS[unit];
  if(!Number.isFinite(angle) || !Number.isFinite(mm) || mm<.01 || mm>1e6) return null;
  return {angle:((angle%180)+180)%180,spacing:mm};
}
export function transformLines(lines:HatchLines,a:number,b:number,c:number,d:number){
  const rad=lines.angle*Math.PI/180,x=Math.cos(rad),y=Math.sin(rad);
  return lineSettings(Math.atan2(b*x+d*y,a*x+c*y)*180/Math.PI,lines.spacing*Math.hypot(a,b),"mm");
}
export function displayPitch(spacing:number,zoom:number){
  return spacing*Math.max(1,Math.ceil(3/(spacing*zoom)));
}
type Loop={pts:P[];r:number;area:number};
const eps=1e-7;
const dist=(a:P,b:P)=>Math.hypot(a.x-b.x,a.y-b.y);
const cross=(a:P,b:P,c:P)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const edges=(pts:P[])=>pts.map((a,i)=>[a,pts[(i+1)%pts.length]] as const);
function nearest(p:P,a:P,b:P){
  const x=b.x-a.x,y=b.y-a.y;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y)));
  return Math.hypot(p.x-a.x-t*x,p.y-a.y-t*y);
}
function intersects(a:P,b:P,c:P,d:P){
  if(Math.max(a.x,b.x)+eps<Math.min(c.x,d.x) || Math.max(c.x,d.x)+eps<Math.min(a.x,b.x) ||
    Math.max(a.y,b.y)+eps<Math.min(c.y,d.y) || Math.max(c.y,d.y)+eps<Math.min(a.y,b.y)) return false;
  return (cross(a,b,c)*cross(a,b,d)<0 && cross(c,d,a)*cross(c,d,b)<0) ||
    Math.min(nearest(a,c,d),nearest(b,c,d),nearest(c,a,b),nearest(d,a,b))<=eps;
}
function touch(a:Loop,b:Loop):boolean{
  if(a.r && b.r){
    const d=dist(a.pts[0],b.pts[0]);
    return d<=a.r+b.r+eps && d>=Math.abs(a.r-b.r)-eps;
  }
  if(b.r) return touch(b,a);
  const segments=edges(b.pts);
  if(a.r){
    const o=a.pts[0];
    return segments.some(([c,d])=>nearest(o,c,d)<=a.r+eps && Math.max(dist(o,c),dist(o,d))>=a.r-eps);
  }
  return edges(a.pts).some(([p,q])=>segments.some(([c,d])=>intersects(p,q,c,d)));
}
function contains({pts,r}:Loop,p:P){
  if(r) return dist(pts[0],p)<r;
  let inside=false;
  for(let i=0,j=pts.length-1;i<pts.length;j=i++){
    const a=pts[i],b=pts[j];
    if((a.y>p.y)!==(b.y>p.y) && p.x<a.x+(b.x-a.x)*(p.y-a.y)/(b.y-a.y)) inside=!inside;
  }
  return inside;
}
function rings(points:readonly P[],spec:HatchSpec){
  let offset=0;
  return spec.loops.map(n=>{
    const pts=points.slice(offset,offset+=n).map(p=>({x:p.x*1000,y:p.y*700}));
    const r=n===2?dist(pts[0],pts[1]):0;
    const area=r?Math.PI*r*r:Math.abs(edges(pts).reduce((sum,[a,b])=>sum+cross(pts[0],a,b),0))/2;
    return {pts,r,area};
  });
}
// Use a boundary sample, since the center may lie inside a nested island.
export function hatchDepths(points:readonly P[],spec:HatchSpec){
  const loops=rings(points,spec);
  return loops.map(l=>loops.filter(other=>other!==l && contains(other,l.pts[1])).length);
}
export function validHatch(value:unknown,points:readonly P[]):value is HatchSpec{
  const spec=value as HatchSpec;
  if(!spec || !Array.isArray(spec.loops) || !spec.loops.length || spec.loops.length>64 ||
     !spec.loops.every(n=>Number.isInteger(n)&&n>=2) || points.length>1024 ||
     spec.loops.reduce((a,b)=>a+b,0)!==points.length ||
     !Number.isInteger(spec.opacity) || spec.opacity<1 || spec.opacity>100) return false;
  if(spec.lines!==undefined){
    const s=spec.lines;
    if(!s || !Number.isFinite(s.angle) || s.angle<0 || s.angle>=180 || !Number.isFinite(s.spacing) ||
       s.spacing<.01 || s.spacing>1e6) return false;
  }
  const loops=rings(points,spec);
  for(const [i,l] of loops.entries()){
    if(!Number.isFinite(l.area) || l.area<=eps*eps) return false;
    if(!l.r){
      const segments=edges(l.pts);
      for(const [j,[a,b]] of segments.entries()){
        const c=segments[(j+1)%segments.length][1];
        if(dist(a,b)<=eps || nearest(a,b,c)<=eps || nearest(c,a,b)<=eps) return false;
        for(let k=j+2;k<segments.length;k++){
          if(j===0 && k===segments.length-1) continue;
          if(intersects(a,b,...segments[k])) return false;
        }
      }
    }
    for(let j=0;j<i;j++) if(touch(l,loops[j])) return false;
  }
  return true;
}
export function hatchGeometry(points:readonly P[],spec:HatchSpec,unit:EngineeringUnit){
  const loops=rings(points,spec);
  const inside=(p:P)=>loops.reduce((odd,l)=>odd!==contains(l,p),false);
  let area=0;
  const vertices:P[]=[];
  const path=loops.map(l=>{
    const {pts,r}=l,[a,b]=pts;
    const odd=loops.reduce((v,other)=>other!==l && contains(other,b)?!v:v,false);
    area+=odd?-l.area:l.area;
    if(r){
      vertices.push({x:a.x-r,y:a.y-r},{x:a.x+r,y:a.y+r});
      return `M${a.x-r} ${a.y}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0Z`;
    }
    vertices.push(...pts);
    return "M"+pts.map(p=>p.x+" "+p.y).join("L")+"Z";
  }).join("");
  return {path,inside,vertices,area:area/ENGINEERING_UNITS[unit]**2};
}
export function makeHatch(sources:readonly DrawnElement[],color:string,opacity:number):DrawnElement|null{
  const points:P[]=[],loops:number[]=[];
  if(!/^#[0-9a-f]{6}$/i.test(color)) return null;
  for(const source of sources){
    const [a,b]=source.points;
    let ring:P[];
    if(source.type==="rect") ring=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}];
    else if(source.type==="circle") ring=[a,b];
    else if(source.type==="polyline" && source.points.length>=4 && dist(a,source.points.at(-1)!)<1e-12)
      ring=source.points.slice(0,-1);
    else return null;
    if(points.length+ring.length>1024) return null;
    loops.push(ring.length);
    points.push(...ring);
  }
  const hatch={loops,opacity};
  return validHatch(hatch,points)?{type:"hatch",points,hatch,color}:null;
}

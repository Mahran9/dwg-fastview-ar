import type {DrawingPoint as Point,DrawnElement} from "./drawingDocument.ts";

export type AngularSpec={refs:string[];precision:number;style:"arrows"|"ticks"};
type Source=Pick<DrawnElement,"type"|"id"|"angular"|"missing"> & {points:readonly Point[]};
const turn=2*Math.PI;
const wrap=(a:number)=>(a+turn)%turn;
const sub=(a:Point,b:Point)=>({x:a.x-b.x,y:a.y-b.y});
const cross=(a:Point,b:Point)=>a.x*b.y-a.y*b.x;
const length=(p:Point)=>Math.hypot(p.x,p.y);
const direction=(p:Point)=>wrap(Math.atan2(p.y,p.x));

// Four points encode an arc and a label. Five encode two lines and a label.
// The label chooses one of the sectors between successive rays.
export function angularGeometry(points:readonly Point[],precision:number){
  const [a,b,c,d,e]=points.map(p=>({x:p.x*1000,y:p.y*700}));
  const u=sub(b,a),v=e?sub(d,c):sub(c,a);
  const scale=length(u)*length(v);
  if(length(u)<1e-8 || length(v)<1e-8) return null;
  let center=a;
  const rays=[direction(u),direction(v)];
  if(e){
    if(Math.abs(cross(u,v))<=scale*1e-9) return null;
    const t=cross(sub(c,a),v)/cross(u,v);
    center={x:a.x+t*u.x,y:a.y+t*u.y};
    rays.push(wrap(rays[0]+Math.PI),wrap(rays[1]+Math.PI));
  } else if(Math.abs(cross(u,v))<=scale*1e-9 && u.x*v.x+u.y*v.y>0) return null;
  const label=e??d,offset=sub(label,center),radius=length(offset);
  if(radius<1e-7 || radius>1e10) return null;
  rays.sort((x,y)=>x-y);
  const index=rays.filter(r=>r<=direction(offset)).length-1;
  const first=rays.at(index)!,sweep=rays[index+1]??rays[0];
  const span=wrap(sweep-first);
  const point=(angle:number,r=radius)=>({x:center.x+r*Math.cos(angle),y:center.y+r*Math.sin(angle)});
  const text=(span*180/Math.PI).toFixed(precision)+"°";
  // Leave the horizontal text outside the dimension arc at any bearing.
  const bearing=direction(offset);
  const clearance=5+4*text.length*Math.abs(Math.cos(bearing))+7*Math.abs(Math.sin(bearing));
  const textPoint=point(bearing,radius+clearance);
  return {center,label,radius,first,span,textPoint,start:point(first),end:point(first+span),text};
}

export function validAngular(value:unknown,type:string,points:readonly Point[]):value is AngularSpec{
  if(!value || typeof value!=="object" || type!=="dimAngular") return false;
  const {refs,precision,style}=value as AngularSpec;
  return Array.isArray(refs) && (points.length===4 || points.length===5) &&
    (refs.length===0 || refs.length===points.length-3) && new Set(refs).size===refs.length &&
    refs.every(id=>typeof id==="string" && /^[a-zA-Z0-9][a-zA-Z0-9_:-]{0,127}$/.test(id)) &&
    Number.isInteger(precision) && precision>=0 && precision<=4 && (style==="arrows" || style==="ticks") &&
    !!angularGeometry(points,precision);
}

export function placeAngular(sources:readonly Source[],label:Point,precision:number,style:AngularSpec["style"]):DrawnElement|null{
  if(!sources.every(s=>s.id) || !(sources.length===1 && sources[0].type==="arc" ||
     sources.length===2 && sources.every(s=>s.type==="line"))) return null;
  const points=[...sources.flatMap(s=>s.points),label];
  const angular={refs:sources.map(s=>s.id!),precision,style};
  return validAngular(angular,"dimAngular",points)?{type:"dimAngular",angular,points,color:"#0d9488"}:null;
}

export function resolveAngular<T extends Source>(el:T,byId:ReadonlyMap<string|undefined,T>):T{
  const spec=el.angular!;
  if(!spec.refs.length) return el;
  const sources=spec.refs.map(id=>byId.get(id));
  const missing=()=>el.missing?el:{...el,missing:true};
  if(sources.some(s=>s?.type!==(spec.refs.length===1?"arc":"line"))) return missing();
  const points=sources.flatMap(s=>s!.points);
  if(points.length!==el.points.length-1) return missing();
  if(!el.missing && points.every((p,i)=>p.x===el.points[i].x && p.y===el.points[i].y)) return el;
  const label=el.points.at(-1)!;
  // Keep the label relative to the vertex as the source moves.
  const old=angularGeometry(el.points,0);
  const next=angularGeometry([...points,label],0) ?? angularGeometry([...points,{x:label.x+.01,y:label.y}],0);
  if(!old || !next) return missing();
  points.push({x:label.x+(next.center.x-old.center.x)/1000,y:label.y+(next.center.y-old.center.y)/700});
  return angularGeometry(points,0)?{...el,points,missing:false}:missing();
}

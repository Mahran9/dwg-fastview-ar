import type {DrawingPoint as Point,DrawnElement} from "./drawingDocument.ts";

export type BlockDefinition={name:string;members:DrawnElement[]};
type ElementLike={type:string;points:readonly Point[];block?:string};
const kinds=["line","circle","polyline","arc"];
export const blockKey=(name:string)=>name.trim().normalize("NFC").toLowerCase();
const finite=(v:unknown)=>typeof v==="number" && Number.isFinite(v) && Math.abs(v)<=1e8;

// Definition coordinates are millimetres relative to the base point, Y down.
export function validDefinition(value:unknown):value is BlockDefinition{
  const def=value as BlockDefinition;
  if(!def || typeof def.name!=="string" || !def.name.trim() || def.name!==def.name.trim() ||
    def.name.length>80 || /[\x00-\x1f<>/\\":;?*|=]/.test(def.name) ||
    !Array.isArray(def.members) || !def.members.length || def.members.length>2000) return false;
  let count=0;
  return def.members.every(m=>{
    if(!m || !kinds.includes(m.type) || Object.keys(m).some(k=>!["type","points","color"].includes(k)) ||
      typeof m.color!=="string" || !/^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(m.color) ||
      !Array.isArray(m.points) || (count+=m.points.length)>20000 ||
      (m.type==="polyline"?m.points.length<2:m.points.length!==(m.type==="arc"?3:2)) ||
      !m.points.every(p=>p && finite(p.x) && finite(p.y) && Object.keys(p).length===2)) return false;
    const [a,b,c]=m.points;
    if(m.type==="arc"){
      const u=Math.atan2(b.y-a.y,b.x-a.x),v=Math.atan2(c.y-a.y,c.x-a.x);
      if(Math.abs(u-v)<1e-10 || (c.x===a.x && c.y===a.y)) return false;
    }
    return m.points.some(p=>p.x!==a.x || p.y!==a.y);
  });
}

export function makeBlock(name:string,elements:readonly DrawnElement[],base:Point){
  const members=elements.map(({type,points,color})=>{
    if(type==="rect"){
      const [a,b]=points;
      points=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y},a];
      type="polyline";
    }
    return {type,color,points:points.map(p=>({x:(p.x-base.x)*1000,y:(p.y-base.y)*700}))};
  });
  const def={name:name.trim(),members};
  return validDefinition(def)?def:null;
}

// Two basis vectors allow ordinary drawing transforms (including mirrors)
// to operate on the entire reference without rewriting its definition.
export function blockInstance(block:string,base:Point,scale:number,angle:number):DrawnElement|null{
  if(!Number.isFinite(angle) || !Number.isFinite(scale) || scale<.001 || scale>1000) return null;
  const theta=angle*Math.PI/180,c=Math.cos(theta)*scale,s=Math.sin(theta)*scale;
  return {type:"insert",block,color:"#0d9488",points:[base,
    {x:base.x+c/1000,y:base.y-s/700},{x:base.x+s/1000,y:base.y+c/700}]};
}

export function validInstance(e:ElementLike){
  if(e.type!=="insert") return e.block===undefined;
  if(typeof e.block!=="string" || !e.block || e.points.length!==3) return false;
  const [o,x,y]=e.points;
  const a=(x.x-o.x)*1000,b=(x.y-o.y)*700,c=(y.x-o.x)*1000,d=(y.y-o.y)*700;
  const size=Math.hypot(a,b);
  return size>=.00099999 && size<=1000.00001 && Math.abs(size-Math.hypot(c,d))<size*1e-6 && Math.abs(a*c+b*d)<size*size*1e-6;
}

export function validBlocks(defs:readonly BlockDefinition[],entities:readonly ElementLike[]){
  if(!Array.isArray(defs) || defs.length>256 || !defs.every(validDefinition)) return false;
  const names=new Set(defs.map(d=>blockKey(d.name)));
  if(names.size!==defs.length) return false;
  const costs=new Map(defs.map(d=>[d.name,d.members.reduce((n,m)=>n+m.points.length,0)]));
  let total=0;
  return entities.every(e=>validInstance(e) && (e.type!=="insert" || (total+=costs.get(e.block!)??Infinity)<=100000));
}

export function expandBlock(def:BlockDefinition,instance:ElementLike):DrawnElement[]{
  const [o,x,y]=instance.points;
  const a=x.x-o.x,b=x.y-o.y,c=y.x-o.x,d=y.y-o.y;
  return def.members.map(m=>{
    const points=m.points.map(p=>({x:o.x+a*p.x+c*p.y,y:o.y+b*p.x+d*p.y}));
    if(m.type==="arc" && a*d-b*c<0) [points[1],points[2]]=[points[2],points[1]];
    return {...m,points};
  });
}

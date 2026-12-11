import type {DrawingPoint as Point,DrawnElement} from "./drawingDocument.ts";

export type BlockDefinition={name:string;members:DrawnElement[]};
type ElementLike={type:string;points:readonly Point[];block?:string};
const kinds=["line","circle","polyline","arc","insert"];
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
    if(!m || !kinds.includes(m.type) || Object.keys(m).some(k=>!["type","points","color"].includes(k) && !(m.type==="insert" && k==="block")) ||
      typeof m.color!=="string" || !/^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(m.color) ||
      !Array.isArray(m.points) || (count+=m.points.length)>20000 ||
      (m.type==="polyline"?m.points.length<2:m.points.length!==(m.type==="arc" || m.type==="insert"?3:2)) ||
      !m.points.every(p=>p && finite(p.x) && finite(p.y) && Object.keys(p).length===2)) return false;
    if(m.type==="insert") return validInstance(m,true);
    const [a,b,c]=m.points;
    if(m.type==="arc"){
      const u=Math.atan2(b.y-a.y,b.x-a.x),v=Math.atan2(c.y-a.y,c.x-a.x);
      if(Math.abs(u-v)<1e-10 || (c.x===a.x && c.y===a.y)) return false;
    }
    return m.points.some(p=>p.x!==a.x || p.y!==a.y);
  });
}

export function makeBlock(name:string,elements:readonly DrawnElement[],base:Point){
  const members=elements.map(({type,points,color,block})=>{
    if(type==="rect"){
      const [a,b]=points;
      points=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y},a];
      type="polyline";
    }
    return {type,color,...(type==="insert"?{block}:{}),points:points.map(p=>({x:(p.x-base.x)*1000,y:(p.y-base.y)*700}))};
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

export function validInstance(e:ElementLike,local=false){
  if(e.type!=="insert") return e.block===undefined;
  if(typeof e.block!=="string" || !e.block || e.points.length!==3) return false;
  const [o,x,y]=e.points;
  const w=local?1:1000,h=local?1:700;
  const a=(x.x-o.x)*w,b=(x.y-o.y)*h,c=(y.x-o.x)*w,d=(y.y-o.y)*h;
  const size=Math.hypot(a,b);
  return size>=.00099999 && size<=1000.00001 && Math.abs(size-Math.hypot(c,d))<size*1e-6 && Math.abs(a*c+b*d)<size*size*1e-6;
}

export const MAX_BLOCK_DEPTH=8;
const MAX_EXPANDED_POINTS=100000;
type Budget={depth:number;points:number;minScale:number;maxScale:number};
function scaleOf({points:[o,x]}:ElementLike,local:boolean){
  return Math.hypot((x.x-o.x)*(local?1:1000),(x.y-o.y)*(local?1:700));
}

export function validBlocks(defs:readonly BlockDefinition[],entities:readonly ElementLike[]){
  if(!Array.isArray(defs) || defs.length>256 || !defs.every(validDefinition)) return false;
  const names=new Set(defs.map(d=>blockKey(d.name)));
  if(names.size!==defs.length) return false;
  const library=new Map(defs.map(d=>[d.name,d]));
  const visiting=new Set<string>(),cache=new Map<string,Budget>();
  // Validate even unused definitions. Count each occurrence, but compute each subtree once.
  function visit(name:string):Budget|null{
    const cached=cache.get(name);
    if(cached) return cached;
    const def=library.get(name);
    if(!def || visiting.has(name) || visiting.size>=MAX_BLOCK_DEPTH) return null;
    visiting.add(name);
    const budget={depth:1,points:0,minScale:1,maxScale:1};
    for(const member of def.members){
      if(member.type==="insert"){
        const child=visit(member.block!);
        if(!child) return null;
        const scale=scaleOf(member,true);
        budget.depth=Math.max(budget.depth,child.depth+1);
        budget.points+=child.points;
        budget.minScale=Math.min(budget.minScale,scale*child.minScale);
        budget.maxScale=Math.max(budget.maxScale,scale*child.maxScale);
      } else budget.points+=member.points.length;
      if(budget.depth>MAX_BLOCK_DEPTH || budget.points>MAX_EXPANDED_POINTS) return null;
    }
    visiting.delete(name);
    cache.set(name,budget);
    return budget;
  }
  if(!defs.every(d=>visit(d.name))) return false;
  let total=0;
  return entities.every(e=>{
    if(!validInstance(e)) return false;
    if(e.type!=="insert") return true;
    const budget=cache.get(e.block!);
    if(!budget || (total+=budget.points)>MAX_EXPANDED_POINTS) return false;
    const scale=scaleOf(e,false);
    return scale*budget.minScale>=.00099999 && scale*budget.maxScale<=1000.00001;
  });
}

// Only rendering and picking descend through references. EXPLODE uses expandBlock once.
export function blockGeometry(library:ReadonlyMap<string,BlockDefinition>,instance:ElementLike){
  const leaves:DrawnElement[]=[];
  let remaining=MAX_EXPANDED_POINTS;
  function walk(ref:ElementLike,depth:number):boolean{
    const def=library.get(ref.block!);
    if(!def || depth>MAX_BLOCK_DEPTH) return false;
    for(const member of expandBlock(def,ref)){
      if(member.type==="insert"){
        if(!walk(member,depth+1)) return false;
      } else {
        if((remaining-=member.points.length)<0) return false;
        leaves.push(member);
      }
    }
    return true;
  }
  return walk(instance,1)?leaves:[];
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

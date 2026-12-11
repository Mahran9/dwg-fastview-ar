import {createDrawingDocument,validDrawingLayerName,MAX_DRAWING_LAYERS,MAX_DRAWING_ENTITIES,MAX_DRAWING_POINTS,type DrawingDocument} from "./drawingDocument.ts";
import {engineeringToStage,isDrawingCoordinate,type EngineeringUnit} from "./engineeringCoordinates.ts";
import {aciToHex,trueColorToHex} from "../utils/cad/cadStyle.ts";

type Point={x:number;y:number;z?:number;bulge?:number};
type Entity={type:string;layer?:string;inPaperSpace?:boolean;invisible?:boolean;
  vertices?:Point[];center?:Point;radius?:number;startAngle?:number;endAngle?:number;
  shape?:boolean;colorIndex?:number;trueColor?:number};
type Model=DrawingDocument["entities"][number];

export function editableCad(id:string,source:Entity[],unit:EngineeringUnit,hidden:Record<string,boolean>={},factor=1){
  const doc=createDrawingDocument(id);
  const layers=[...doc.layers], entities:Model[]=[];
  const ids=new Map([["0","0"]]);
  const excluded=new Map<string,number>();
  let count=0;
  const convert=(p:Point)=>({x:p.x*factor,y:p.y*factor});
  const valid=(p:Point)=>p && !p.z && !p.bulge && isDrawingCoordinate(convert(p),unit);
  function geometry(e:Entity):{type:Model["type"];pts:Point[]}|null{
    if(e.inPaperSpace || e.invisible || hidden[e.layer??"0"]===false)return null;
    if(e.type==="LINE"||e.type==="LWPOLYLINE"||e.type==="POLYLINE"){
      const pts=e.vertices?.slice();
      if(!pts || pts.length<2 || !pts.every(valid) || (e.type==="LINE" && pts.length!==2))return null;
      const a=pts[0],b=pts[pts.length-1];
      if(e.type==="LINE" && a.x===b.x && a.y===b.y)return null;
      if(e.shape && (a.x!==b.x || a.y!==b.y))pts.push(a);
      return {type:e.type==="LINE"?"line":"polyline",pts};
    }
    const c=e.center,r=e.radius;
    if(!c || !valid(c) || !r || r<=0 || !Number.isFinite(r))return null;
    const rim=(a:number)=>({x:c.x+r*Math.cos(a),y:c.y+r*Math.sin(a)});
    if(e.type==="CIRCLE")return {type:"circle",pts:[c,rim(0)]};
    if(e.type==="ARC" && Number.isFinite(e.startAngle) && Number.isFinite(e.endAngle) &&
      Math.abs(Math.sin((e.endAngle!-e.startAngle!)/2))>1e-12)
      return {type:"arc",pts:[c,rim(e.startAngle!),rim(e.endAngle!)]};
    return null;
  }
  for(const e of source){
    const g=geometry(e),name=e.layer??"0";
    if(!g || !validDrawingLayerName(name) || !g.pts.every(valid)){
      excluded.set(e.type,(excluded.get(e.type)??0)+1);continue;
    }
    if(!ids.has(name)){
      const key="layer-"+layers.length;
      ids.set(name,key);layers.push({id:key,name});
    }
    count+=g.pts.length;
    if(layers.length>MAX_DRAWING_LAYERS || entities.length>=MAX_DRAWING_ENTITIES || count>MAX_DRAWING_POINTS)throw Error("capacity");
    const points=g.pts.map(p=>{
      const q=engineeringToStage(convert(p),unit);
      return {x:q.x,y:-q.y};
    });
    const color=e.trueColor!==undefined?trueColorToHex(e.trueColor):
      e.colorIndex && e.colorIndex<256 && e.colorIndex!==7?aciToHex(e.colorIndex):"#0d9488";
    entities.push({id:"cad-"+entities.length,layerId:ids.get(name)!,type:g.type,points,color});
  }
  return {document:{...doc,units:unit,layers,entities},excluded:[...excluded].map(([k,n])=>k+" × "+n).join(", ")};
}

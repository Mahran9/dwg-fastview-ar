import type {DrawingLayer,DrawnElement,DrawingPoint} from "./drawingDocument.ts";
import {validBlocks,type BlockDefinition} from "./blocks.ts";
import {ENGINEERING_UNITS,stageToEngineering,type EngineeringUnit} from "./engineeringCoordinates.ts";
import {ellipseAxes,ellipsePrincipalAxes} from "./ellipseGeometry.ts";
import {checkDxfExpansion,checkDxfSize,checkDxfText,DXF_MAX_BYTES} from "../utils/cad/dxfImportPolicy.ts";

// AC1021 stores names as UTF-8. Definition points already have the base subtracted.
export function blockDxf(elements:readonly DrawnElement[],defs:readonly BlockDefinition[],layers:readonly DrawingLayer[],unit:EngineeringUnit){
  if(!validBlocks(defs,elements)) throw Error("blocks");
  const names=new Map(layers.map(l=>[l.id,l.name]));
  const factor=ENGINEERING_UNITS[unit];
  const model="*Model_Space",paper="*Paper_Space";
  const records=new Map<string,string>();
  let next=256;
  const handle=()=>(next++).toString(16).toUpperCase();
  for(const name of [model,paper,...defs.map(d=>d.name)]) records.set(name,handle());
  // Check repeated subtrees before allocating the DXF stream.
  const cost=(m:DrawnElement)=>({type:m.type==="polyline" || m.type==="rect"?"LWPOLYLINE":m.type.toUpperCase(),
    vertices:m.type==="rect"?[{}, {}, {}, {}]:m.points,name:m.block});
  checkDxfExpansion({entities:elements.map(cost),blocks:Object.fromEntries(defs.map(d=>[d.name,{entities:d.members.map(cost)}]))});
  const data:string[]=[];
  let chars=0,groups=0;
  function put(...values:(string|number)[]){
    groups+=values.length/2;
    if(groups>1_000_000) throw Error("budget");
    for(const v of values){
      const s=String(v);
      if(/[\r\n\0]/.test(s) || (chars+=s.length+1)>DXF_MAX_BYTES) throw Error("budget");
      data.push(s);
    }
  }
  const section=(name:string)=>put(0,"SECTION",2,name);
  const finish=()=>put(0,"ENDSEC");
  section("HEADER");
  put(9,"$ACADVER",1,"AC1021",9,"$INSUNITS",70,{mm:4,cm:5,m:6}[unit],9,"$HANDSEED",5,"FFFFFF");
  finish();
  section("TABLES");
  function table(name:string,size:number){
    const id=handle();
    put(0,"TABLE",2,name,5,id,330,0,100,"AcDbSymbolTable",70,size);
    return id;
  }
  const lt=table("LTYPE",1);
  put(0,"LTYPE",5,handle(),330,lt,100,"AcDbSymbolTableRecord",100,"AcDbLinetypeTableRecord",2,"CONTINUOUS",70,0,3,"Solid line",72,65,73,0,40,0,0,"ENDTAB");
  const layerTable=table("LAYER",layers.length);
  for(const l of layers) put(0,"LAYER",5,handle(),330,layerTable,100,"AcDbSymbolTableRecord",100,"AcDbLayerTableRecord",2,l.name,70,0,62,l.visible===false?-7:7,6,"CONTINUOUS");
  put(0,"ENDTAB");
  const tableId=table("BLOCK_RECORD",records.size);
  for(const [name,id] of records) put(0,"BLOCK_RECORD",5,id,330,tableId,100,"AcDbSymbolTableRecord",100,"AcDbBlockTableRecord",2,name,70,{mm:4,cm:5,m:6}[unit],280,1,281,0);
  put(0,"ENDTAB");
  finish();
  const point=(p:DrawingPoint,i=0)=>put(10+i,p.x,20+i,p.y,30+i,0);
  function write(el:DrawnElement,owner:string,local:boolean){
    const layer=local?"0":names.get(el.layerId??"0");
    if(!layer) throw Error("layer");
    const pts=el.points.map(p=>local?{x:p.x/factor,y:-p.y/factor}:stageToEngineering(p,unit));
    const [a,b,c]=pts;
    const angle=(p:DrawingPoint)=>(Math.atan2(p.y-a.y,p.x-a.x)*180/Math.PI+360)%360;
    const begin=(type:string,subclass:string)=>{
      put(0,type,5,handle(),330,owner,100,"AcDbEntity",8,layer);
      const hex=el.color.slice(1);
      if(el.type!=="insert") put(420,parseInt(hex.length<=4?hex.slice(0,3).split("").map(ch=>ch+ch).join(""):hex.slice(0,6),16));
      put(100,"AcDb"+subclass);
    }
    switch(el.type){
      case "insert":{
        // The stored second basis vector points down. DXF local Y points up.
        const x=(b.x-a.x)*factor,y=(b.y-a.y)*factor;
        const scale=Math.hypot(x,y);
        const reflected=x*(c.y-a.y)-y*(c.x-a.x)>0;
        begin("INSERT","BlockReference");
        put(2,el.block!);point(a);
        put(41,scale,42,reflected?-scale:scale,43,1,50,angle(b));
        break;
      }
      case "line":
        begin("LINE","Line");point(a);point(b,1);break;
      case "circle":case "arc":{
        const radius=Math.hypot(b.x-a.x,b.y-a.y);
        if(!radius) throw Error("radius");
        begin(el.type.toUpperCase(),"Circle");point(a);put(40,radius);
        if(el.type==="arc") put(100,"AcDbArc",50,angle(b),51,angle(c));
        break;
      }
      case "rect":case "polyline":{
        const last=pts.at(-1)!;
        const closed=pts.length>3 && a.x===last.x && a.y===last.y;
        const vertices=el.type==="rect"?[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}]:closed?pts.slice(0,-1):pts;
        begin("LWPOLYLINE","Polyline");put(90,vertices.length,70,closed || el.type==="rect"?1:0);
        for(const p of vertices) put(10,p.x,20,p.y);
        break;
      }
      case "ellipse":{
        const {u,v}=ellipseAxes(pts,el.oriented);
        const {major,minor,theta}=ellipsePrincipalAxes(u,v);
        if(!major || !minor) throw Error("ellipse");
        begin("ELLIPSE","Ellipse");point(a);point({x:major*Math.cos(theta),y:major*Math.sin(theta)},1);
        put(40,minor/major,41,0,42,2*Math.PI);break;
      }
      default:throw Error("unsupported");
    }
  }
  section("BLOCKS");
  const library=new Map(defs.map(d=>[d.name,d]));
  for(const [name,id] of records){
    put(0,"BLOCK",5,handle(),330,id,100,"AcDbEntity",8,0,100,"AcDbBlockBegin",2,name,70,0,10,0,20,0,30,0,3,name,1,"");
    for(const member of library.get(name)?.members??[]) write(member,id,true);
    put(0,"ENDBLK",5,handle(),330,id,100,"AcDbEntity",8,0,100,"AcDbBlockEnd");
  }
  finish();
  section("ENTITIES");
  for(const el of elements) write(el,records.get(model)!,false);
  finish();put(0,"EOF");
  const text=data.join("\n")+"\n";
  checkDxfSize(new Blob([text]).size);
  checkDxfText(text);
  return text;
}

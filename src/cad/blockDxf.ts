import {validTextStyle,type DrawingLayer,type DrawnElement,type DrawingPoint} from "./drawingDocument.ts";
import {validHatch,hatchDepths} from "./solidHatch.ts";
import {validBlocks,type BlockDefinition} from "./blocks.ts";
import {ENGINEERING_UNITS,isEngineeringUnit,stageToEngineering,type EngineeringUnit} from "./engineeringCoordinates.ts";
import {ellipseAxes,ellipsePrincipalAxes} from "./ellipseGeometry.ts";
import {dimensionDxf,isDxfDimension} from "./dimensionDxf.ts";
import {resolveDimensions} from "./linkedDimension.ts";
import {checkDxfExpansion,checkDxfSize,checkDxfText,DXF_MAX_BYTES} from "../utils/cad/dxfImportPolicy.ts";

// AC1021 stores names as UTF-8. Definition points already have the base subtracted.
export function blockDxf(elements:readonly DrawnElement[],defs:readonly BlockDefinition[],layers:readonly DrawingLayer[],unit:EngineeringUnit){
  if(!isEngineeringUnit(unit)) throw Error("units");
  if(!validBlocks(defs,elements)) throw Error("blocks");
  const names=new Map(layers.map(l=>[l.id,l.name]));
  const factor=ENGINEERING_UNITS[unit];
  const dimensionArrowSize=6/factor;
  const dimensionTextHeight=12/factor;
  const model="*Model_Space",paper="*Paper_Space";
  const records=new Map<string,string>();
  const dimensions=new Map<DrawnElement,{name:string;plot:ReturnType<typeof dimensionDxf>}>();
  const dimensionStyles=new Map<string,ReturnType<typeof dimensionDxf>>();
  const styleName=(plot:ReturnType<typeof dimensionDxf>)=>`CAD_${plot.kind===5?"ANGLE":unit}_${plot.precision}_${plot.style}`;
  if(elements.some(el=>isDxfDimension(el.type))){
    const canonical=elements.map(el=>({...el,points:el.points.map(p=>({x:p.x,y:-p.y}))}));
    const resolved=resolveDimensions(canonical);
    elements.forEach((el,index)=>{
      if(!isDxfDimension(el.type))return;
      const actual=resolved[index];
      if(actual.missing || canonical[index].points.some((p,i)=>Math.hypot((p.x-actual.points[i].x)*1000,(p.y-actual.points[i].y)*700)>1e-8))throw Error("dxf-dimension");
      const plot=dimensionDxf(el,unit);
      dimensions.set(el,{name:"*D"+(dimensions.size+1),plot});
      dimensionStyles.set(styleName(plot),plot);
    });
  }
  let next=256;
  const handle=()=>(next++).toString(16).toUpperCase();
  for(const name of [model,paper,...defs.map(d=>d.name),...Array.from(dimensions.values(),d=>d.name)]) records.set(name,handle());
  // Check repeated subtrees before allocating the DXF stream.
  const cost=(m:DrawnElement)=>{
    const dim=dimensions.get(m);
    if(dim)return {type:"DIMENSION",block:dim.name};
    if(m.type==="hatch"){
      if(!validHatch(m.hatch,m.points)) throw Error("hatch");
      return {type:"HATCH",boundaryPaths:m.hatch.loops.map(n=>n===2?{edges:[{}]}:{vertices:Array(n).fill({})})};
    }
    return {type:m.type==="polyline" || m.type==="rect"?"LWPOLYLINE":m.type.toUpperCase(),
    vertices:m.type==="rect"?[{}, {}, {}, {}]:m.points,name:m.block};
  };
  const costs=defs.map(d=>[d.name,{entities:d.members.map(cost)}] as const);
  const dimCosts=Array.from(dimensions.values(),({name,plot})=>[name,{entities:[
    ...plot.paths.flatMap(p=>p.slice(1).map(()=>({type:"LINE"}))),
    ...plot.markers.map(()=>({type:"SOLID"})),{type:"TEXT"},...(plot.arc?[{type:"ARC"}]:[]),
  ]}] as const);
  checkDxfExpansion({entities:elements.map(cost),blocks:Object.fromEntries([...costs,...dimCosts])});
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
  // Some CAD readers regenerate the dimension from the drawing defaults.
  // Use the same physical sizes as the named styles and the dimension block.
  if(dimensions.size)put(9,"$DIMASZ",40,dimensionArrowSize,9,"$DIMTXT",40,dimensionTextHeight);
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
  const hasText=elements.some(el=>el.type==="mtext") || dimensions.size>0;
  let fontHandle="";
  if(hasText){
    const styles=table("STYLE",1);
    fontHandle=handle();
    put(0,"STYLE",5,fontHandle,330,styles,100,"AcDbSymbolTableRecord",100,"AcDbTextStyleTableRecord",
      2,"CAD_STUDIO_TEXT",70,0,40,0,41,1,50,0,71,0,42,1,3,"arial.ttf",4,"",0,"ENDTAB");
  }
  if(dimensionStyles.size){
    const styles=handle();
    put(0,"TABLE",2,"DIMSTYLE",5,styles,330,0,100,"AcDbSymbolTable",70,dimensionStyles.size,100,"AcDbDimStyleTable",71,dimensionStyles.size);
    for(const [name,d] of dimensionStyles){
      put(0,"DIMSTYLE",105,handle(),330,styles,100,"AcDbSymbolTableRecord",100,"AcDbDimStyleTableRecord",
        2,name,70,0,3,d.kind===5?"":"<> "+unit,40,1,41,dimensionArrowSize,78,0,140,dimensionTextHeight,
        142,d.style==="ticks"?4/factor:0,144,1,179,d.precision,271,d.precision,277,2,278,46,340,fontHandle);
    }
    put(0,"ENDTAB");
  }
  const tableId=table("BLOCK_RECORD",records.size);
  for(const [name,id] of records) put(0,"BLOCK_RECORD",5,id,330,tableId,100,"AcDbSymbolTableRecord",100,"AcDbBlockTableRecord",2,name,70,{mm:4,cm:5,m:6}[unit],280,1,281,0);
  put(0,"ENDTAB");
  finish();
  const point=(p:DrawingPoint,i=0)=>put(10+i,p.x,20+i,p.y,30+i,0);
  const world=(p:DrawingPoint)=>stageToEngineering({x:p.x/1000,y:p.y/700},unit);
  const dimensionBlocks=new Map(Array.from(dimensions,([el,d])=>[d.name,{el,...d}]));
  function writeDimensionBlock(entry:NonNullable<ReturnType<typeof dimensionBlocks.get>>,owner:string){
    const {plot,el}=entry;
    const begin=(type:string,subclass:string)=>put(0,type,5,handle(),330,owner,100,"AcDbEntity",8,0,
      420,parseInt(el.color.slice(1).length===3?el.color.slice(1).replace(/./g,"$&$&"):el.color.slice(1,7),16),100,"AcDb"+subclass);
    function line(a:DrawingPoint,b:DrawingPoint){
      if(a.x===b.x && a.y===b.y)return;
      begin("LINE","Line");point(world(a));point(world(b),1);
    }
    for(const path of plot.paths)for(let i=1;i<path.length;i++)line(path[i-1],path[i]);
    for(const marker of plot.markers){
      const c=Math.cos(marker.angle),s=Math.sin(marker.angle),p=marker.point;
      const at=(x:number,y:number)=>({x:p.x+x*c-y*s,y:p.y+x*s+y*c});
      if(plot.style==="ticks")line(at(-4,4),at(4,-4));
      else{
        begin("SOLID","Trace");
        point(world(p));point(world(at(marker.size,-1.8)),1);
        const back=world(at(marker.size,1.8));point(back,2);point(back,3);
      }
    }
    if(plot.arc){
      const {center,radius,first,last}=plot.arc;
      begin("ARC","Circle");point(world(center));put(40,radius/factor,100,"AcDbArc",50,(first%360+360)%360,51,(last%360+360)%360);
    }
    const {point:anchor,angle,value,align}=plot.text;
    begin("TEXT","Text");point(world(anchor));
    put(40,dimensionTextHeight,1,value,50,angle,7,"CAD_STUDIO_TEXT",72,align);
    if(align)point(world(anchor),1);
    put(100,"AcDbText",73,0);
  }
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
      if(el.hatch) put(440,0x02000000+Math.round(el.hatch.opacity*255/100));
      put(100,"AcDb"+subclass);
    }
    const dimension=dimensions.get(el);
    if(dimension){
      const {name,plot}=dimension;
      begin("DIMENSION","Dimension");
      put(2,name,3,styleName(plot),70,plot.kind|32|128,1,"<>",42,plot.value,53,plot.text.angle,71,5);
      point(world(plot.text.point),1);
      for(const [group,p] of plot.definition)if(group===0)point(p);
      if(plot.kind<=1)put(100,"AcDbAlignedDimension");
      if(plot.kind===3)put(100,"AcDbDiametricDimension");
      if(plot.kind===4)put(100,"AcDbRadialDimension");
      if(plot.kind===5)put(100,"AcDb3PointAngularDimension");
      for(const [group,p] of plot.definition)if(group!==0)point(p,group);
      if(plot.kind===0)put(50,plot.lineAngle!,100,"AcDbRotatedDimension");
      if(plot.kind===3 || plot.kind===4)put(40,0);
      return;
    }
    switch(el.type){
      case "mtext":{
        if(local || pts.length!==1 || !Number.isFinite(a?.x) || !Number.isFinite(a?.y) ||
          !validTextStyle(el.textStyle,el.type,el.text) ||
          !el.text || /[\u0000-\u0009\u000b-\u001f\u007f^\p{Surrogate}]|%%|%<|\\[UM]\+/u.test(el.text) ||
          !/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(el.color)) throw Error("dxf-text");
        const {height,angle:rotation,align,paragraph}=el.textStyle;
        const justification={left:0,center:1,right:2}[align];
        const h=height/factor;
        if(!paragraph){
          if(new TextEncoder().encode(el.text).length>255) throw Error("dxf-text");
          begin("TEXT","Text");
          point(a);
          put(40,h,1,el.text,50,rotation,7,"CAD_STUDIO_TEXT",72,justification);
          if(justification) point(a,1);
          put(100,"AcDbText",73,0);
          break;
        }
        const radians=rotation*Math.PI/180;
        const cos=Math.cos(radians),sin=Math.sin(radians);
        // CAD Studio stores the left edge at the first baseline. DXF stores
        // the corresponding attachment on the top edge of the reference box.
        const offset=paragraph.width/factor*justification/2;
        begin("MTEXT","MText");
        point({x:a.x+offset*cos-h*sin,y:a.y+offset*sin+h*cos});
        put(40,h,41,paragraph.width/factor,71,1+justification,72,1,7,"CAD_STUDIO_TEXT",
          11,cos,21,sin,31,0,73,2,44,paragraph.spacing*3/5);
        const encoded=el.text.replace(/[\\{}]/g,"\\$&").replace(/\n/g,"\\P");
        const chars=Array.from(encoded);
        for(let i=0;i<chars.length;i+=250) put(i+250<chars.length?3:1,chars.slice(i,i+250).join(""));
        break;
      }
      case "hatch":{
        const spec=el.hatch!;
        const {lines}=spec;
        begin("HATCH","Hatch");
        put(10,0,20,0,30,0,210,0,220,0,230,1,2,lines?"_USER":"SOLID",70,lines?0:1,71,0,91,spec.loops.length);
        let start=0;
        const depths=hatchDepths(el.points,spec);
        const paths=spec.loops.map((count,i)=>({ring:pts.slice(start,start+=count),depth:depths[i]}));
        for(const {ring,depth} of paths.sort((a,b)=>a.depth-b.depth)){
          const flag=depth===0?1:depth===1?16:0;
          if(ring.length===2){
            const [o,r]=ring;
            put(92,flag,93,1,72,2,10,o.x,20,o.y,40,Math.hypot(r.x-o.x,r.y-o.y),50,0,51,360,73,1);
          }else{
            put(92,flag|2,72,0,73,1,93,ring.length);
            for(const p of ring) put(10,p.x,20,p.y);
          }
          put(97,0);
        }
        put(75,0,76,lines?0:1);
        if(lines){
          const pitch=lines.spacing/factor,rad=lines.angle*Math.PI/180;
          put(52,lines.angle,41,pitch,77,0,78,1,53,lines.angle,43,a.x,44,a.y,
            45,-Math.sin(rad)*pitch,46,Math.cos(rad)*pitch,79,0);
        }
        put(98,0);
        break;
      }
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
    const dimension=dimensionBlocks.get(name);
    put(0,"BLOCK",5,handle(),330,id,100,"AcDbEntity",8,0,100,"AcDbBlockBegin",2,name,70,dimension?1:0,10,0,20,0,30,0,3,name,1,"");
    if(dimension)writeDimensionBlock(dimension,id);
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

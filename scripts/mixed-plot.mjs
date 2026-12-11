import {createDrawingDocument,updateDrawingFromStage,defineBlock,setDrawingUnits} from "../src/cad/drawingDocument.ts";
import {makeBlock,blockInstance} from "../src/cad/blocks.ts";
import {encodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";
import {placeDimension} from "../src/cad/linkedDimension.ts";
const p=(x,y)=>({x:x/1000,y:y/700});
const line=(a,b,color)=>({type:"line",points:[a,b],color});
const doc=setDrawingUnits(createDrawingDocument("mixedCAD"),"mm");
const def=makeBlock("frame",[line(p(0,0),p(0,300),"#16a34a")],p(0,0));
const document=updateDrawingFromStage(defineBlock(doc,def),"sample",()=>[
  {type:"hatch",points:[p(100,100),p(900,100),p(900,600),p(100,600)],color:"#2563eb",hatch:{loops:[4],opacity:30}},
  line(p(0,350),p(1000,350),"#dc2626"),
  {type:"mtext",points:[p(280,275)],text:"مخطط",color:"#101a29",textStyle:{height:54,angle:0,align:"left"}},
  {type:"mtext",points:[p(190,190)],text:"مَدْخَل CAD-42",color:"#101a29",textStyle:{height:36,angle:12,align:"left"}},
  {type:"mtext",points:[p(175,525)],text:"مدخل A-12\n\nLevel 02",color:"#101a29",textStyle:{height:24,angle:8,align:"center",paragraph:{width:300,spacing:1.5}}},
  {type:"mtext",points:[p(790,560)],text:"خارج النافذة",color:"#101a29",textStyle:{height:24,angle:0,align:"left",paragraph:{width:240,spacing:1.5}}},
  line(p(200,400),p(860,400),"#9333ea"),
  blockInstance("frame",p(550,200),1,0),
  line(p(100,450),p(970,450),"#f97316")
]);
export const mixed=encodeDrawingSnapshot({document,sheet:{createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]}});
const linked=placeDimension("dimLinear",[
  {...p(0,350),endpoint:{id:document.entities[1].id,end:0}},
  {...p(1000,350),endpoint:{id:document.entities[1].id,end:1}},
],p(0,650),2,"ticks","x");
if(!linked)throw Error("Invalid mixed DXF reference");
const exchange=updateDrawingFromStage({...document,id:"mixedExchange"},"dimension",items=>[...items,linked]);
export const mixedExchange=encodeDrawingSnapshot({document:exchange,sheet:{createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]}});

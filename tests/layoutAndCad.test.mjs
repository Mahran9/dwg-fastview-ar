import assert from "node:assert/strict";
import test from "node:test";
import {createDrawingDocument,updateDrawingFromStage,updatePresets,projectDrawing,undoDrawing,redoDrawing,modifyDrawing} from "../src/cad/drawingDocument.ts";
import {encodeDrawingSnapshot,decodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";
import {editableCad} from "../src/cad/editableCad.ts";
import {blockDxf} from "../src/cad/blockDxf.ts";
import {stageToEngineering} from "../src/cad/engineeringCoordinates.ts";
const sheet={createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]};
const preset={name:"التنفيذ",paper:"A3",landscape:false,margin:12,denominator:50,window:[5,10,80,85],weight:.35,mono:true};
const src=[{type:"LINE",layer:"موقع",vertices:[{x:10,y:20},{x:310,y:420}]},
  {type:"CIRCLE",center:{x:100,y:40},radius:60},{type:"ARC",center:{x:0,y:0},radius:40,startAngle:0,endAngle:Math.PI/2},
  {type:"LWPOLYLINE",vertices:[{x:2,y:3},{x:10,y:20},{x:20,y:0}],shape:true}];
const {document:doc}=editableCad("drawing",src,"cm");
const encode=document=>encodeDrawingSnapshot({document,sheet});
test("v14 carries named layouts without altering entities, history or other drawings",()=>{
  const copy={...preset,name:"تفاصيل",weight:.7};
  const next=updatePresets(doc,[preset,copy]);
  assert.equal(next.entities,doc.entities);
  assert.equal(createDrawingDocument("other").presets,undefined);
  const raw=encode(next);
  assert.equal(JSON.parse(raw).version,14);
  assert.deepEqual(decodeDrawingSnapshot(raw).document.presets,[preset,copy]);
  assert.deepEqual(redoDrawing(undoDrawing(next)).presets,next.presets);
  assert.equal(encode(undoDrawing(next)).includes('"presets"'),false);
  assert.equal(decodeDrawingSnapshot(encode(doc)).document.presets,undefined);
});
test("reject corrupt layouts, duplicate names and unsupported weights without changing state",()=>{
  for(const items of [[preset,preset],[{...preset,weight:5}],[{...preset,window:[0,0,120,1]}],[{...preset,margin:-1}],[{...preset,denominator:0}],[{...preset,paper:"A7"}]]){
    assert.equal(updatePresets(doc,items),doc);
    const raw=JSON.parse(encode(doc));raw.version=14;raw.document.presets=items;
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(raw)));
  }
});
test("CAD model-space copy preserves Cartesian units and layer for native edits and DXF",()=>{
  const d=decodeDrawingSnapshot(encode(doc)).document;
  const edited=modifyDrawing(d,d.revision,new Set(["cad-0"]),{type:"move",delta:{x:2,y:-1}},"move");
  assert.notEqual(edited,d);
  const shapes=projectDrawing(edited);
  assert.equal(shapes[3].points.length,4);
  const a=stageToEngineering(shapes[0].points[0],"cm"),b=stageToEngineering(shapes[0].points[1],"cm");
  assert(Math.abs(Math.hypot(a.x-b.x,a.y-b.y)-500)<1e-8);
  const text=blockDxf(shapes,[],edited.layers,"cm");
  for(const item of ["LINE","CIRCLE","ARC","LWPOLYLINE","موقع"])assert(text.includes("\n"+item+"\n"));
  assert.deepEqual(undoDrawing(edited).entities,d.entities);
  assert.equal(src[0].vertices[0].x,10);
});
test("separate unsupported, hidden, paper-space and curved segments from editable copy",()=>{
  const result=editableCad("check",[...src,{type:"SPLINE"},{...src[1],inPaperSpace:true},
    {...src[3],vertices:[{x:1,y:2,bulge:.1},{x:2,y:4}]}],"mm",{"موقع":false});
  assert.equal(result.document.entities.length,3);
  for(const name of ["LINE","SPLINE","CIRCLE","LWPOLYLINE"])assert(result.excluded.includes(name));
});

test("v14 restores Arabic, hatch pitch and custom window together with no change in geometry",()=>{
  const d=updateDrawingFromStage(doc,"notes",previous=>[...previous,
    {type:"mtext",text:"مِقْطَعٌ عَرَبِيّ (CAD-57) ١٢",points:[{x:.5,y:.5}],color:"#0d9488",textStyle:{height:22,angle:15,align:"right"}},
    {type:"hatch",points:[{x:.1,y:.1},{x:.8,y:.1},{x:.8,y:.8},{x:.1,y:.8}],color:"#2563eb",hatch:{loops:[4],opacity:60,lines:{spacing:10,angle:30}}}
  ]);
  assert.equal(d.entities.length,doc.entities.length+2);
  const restored=decodeDrawingSnapshot(encode(updatePresets(d,[preset]))).document;
  assert.deepEqual(JSON.parse(JSON.stringify(restored.entities)),JSON.parse(JSON.stringify(d.entities)));
  assert.deepEqual(restored.presets,[preset]);
});
test("an inch-based DWG model is converted once to millimetres",()=>{
  const result=editableCad("inch",[src[0]],"mm",{},25.4);
  const [a,b]=projectDrawing(result.document)[0].points.map(p=>stageToEngineering(p,"mm"));
  assert(Math.abs(Math.hypot(b.x-a.x,b.y-a.y)-12700)<1e-8);
});

import test from "node:test";
import assert from "node:assert/strict";
import {createDrawingDocument,projectDrawing,updateDrawingFromStage,setDrawingUnits,modifyDrawing,undoDrawing,redoDrawing,applyPrecisionEdit} from "../src/cad/drawingDocument.ts";
import {placeRadial,radialGeometry} from "../src/cad/radialDimension.ts";
import {encodeDrawingSnapshot,decodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";
import {buildDraftPicking,pickDraft} from "../src/cad/draftPicking.ts";

const p=(x,y)=>({x:x/1000,y:y/700});
const circle={type:"circle",id:"c",points:[p(300,350),p(350,350)],color:"#0d9488"};
const arc={...circle,type:"arc",id:"a",points:[p(700,350),p(760,350),p(700,290)]};
const doc=updateDrawingFromStage(setDrawingUnits(createDrawingDocument("radial"),"cm"),"add",()=>[
  circle,arc,placeRadial("dimRadius",circle,p(250,350),p(170,240),2,"arrows"),
  placeRadial("dimDiameter",arc,p(742,308),p(820,220),1,"ticks")]);
const labels=d=>projectDrawing(d).filter(e=>e.radial).map(e=>e.missing?"missing":radialGeometry(e,d.units).text);
const save=document=>encodeDrawingSnapshot({document,sheet:{createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]}});
const grip=(targetId,index,pick)=>applyPrecisionEdit(doc,doc.revision,{type:"grip",targetId,index,pick},"edit");
const edit=(d,command,ids=["c"])=>modifyDrawing(d,d.revision,new Set(ids),command,"dup");
test("radial values follow units, radius, center, sweep and scale",()=>{
  assert.deepEqual(labels(doc),["R5.00 cm","Ø12.0 cm"]);
  assert.deepEqual(labels(setDrawingUnits(doc,"mm")),["R50.00 mm","Ø120.0 mm"]);
  assert.deepEqual(labels(grip("c",1,p(380,350))),["R8.00 cm","Ø12.0 cm"]);
  const moved=projectDrawing(grip("c",0,p(320,380)));
  assert.deepEqual(moved[2].points[0],moved[0].points[0]);
  assert.ok(Math.abs(moved[2].points[2].x-.19)<1e-9);
  assert.ok(Math.abs(projectDrawing(grip("a",2,p(640,350)))[3].points[1].x-.7)<1e-9);
  assert.deepEqual(labels(edit(doc,{type:"scale",pivot:{x:0,y:0},amount:2})),["R10.00 cm","Ø12.0 cm"]);
});
test("copies follow their own curve and deletion survives reload and undo",()=>{
  const copied=edit(doc,{type:"copy",delta:{x:10,y:0}},doc.entities.map(e=>e.id));
  const erased=edit(copied,{type:"erase"});
  assert.deepEqual(labels(decodeDrawingSnapshot(save(erased)).document),["missing","Ø12.0 cm","R5.00 cm","Ø12.0 cm"]);
  assert.deepEqual(labels(undoDrawing(erased)),labels(copied));
  assert.deepEqual(labels(redoDrawing(undoDrawing(erased))),labels(erased));
});
test("moving a linked annotation alone repositions the label without moving its arrow",()=>{
  const moved=projectDrawing(edit(doc,{type:"move",delta:{x:10,y:0}},[doc.entities[2].id]))[2];
  assert.deepEqual(moved.points.slice(0,2),projectDrawing(doc)[2].points.slice(0,2));
  assert.ok(Math.abs(moved.points[2].x-.27)<1e-9);
});
test("hidden circles and the excluded part of an arc cannot be measured",()=>{
  assert.equal(pickDraft(buildDraftPicking([circle],new Set(["0"]),1000,700,true),{x:350,y:350},8,true),-1);
  assert.equal(placeRadial("dimRadius",arc,p(640,350),p(50,50),2,"ticks"),null);
});
test("v8 rejects invalid radial data and downgrades",()=>{
  for(const bad of [{precision:6},{position:-.1},{source:"add:2"},{curve:"line"}]){
    const obj=JSON.parse(save(doc));
    Object.assign(obj.document.entities[2].radial,bad);
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(obj)));
  }
  assert.throws(()=>decodeDrawingSnapshot(JSON.stringify({...JSON.parse(save(doc)),version:7})));
});

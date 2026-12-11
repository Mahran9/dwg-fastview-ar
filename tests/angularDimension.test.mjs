import test from "node:test";
import assert from "node:assert/strict";
import {createDrawingDocument,projectDrawing,updateDrawingFromStage,setDrawingUnits,modifyDrawing,undoDrawing,redoDrawing,applyPrecisionEdit} from "../src/cad/drawingDocument.ts";
import {placeAngular,angularGeometry} from "../src/cad/angularDimension.ts";
import {encodeDrawingSnapshot,decodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";
import {buildDraftPicking,pickDraft} from "../src/cad/draftPicking.ts";

const p=(x,y)=>({x:.5+x/1000,y:.5-y/700});
const polar=a=>p(100*Math.cos(a*Math.PI/180),100*Math.sin(a*Math.PI/180));
const line=(id,a)=>({type:"line",id,points:[p(0,0),polar(a)],color:"#0d9488"});
const a=line("a",0),b=line("b",45);
const arc={...a,id:"arc",type:"arc",points:[p(0,0),polar(350),polar(10)]};
const place=(sources,angle)=>placeAngular(sources,polar(angle),2,"ticks");
const value=e=>e.missing?"missing":angularGeometry(e.points,e.angular.precision).text;
const doc=updateDrawingFromStage(setDrawingUnits(createDrawingDocument("angles"),"cm"),"add",()=>[
  a,b,arc,place([a,b],20),place([arc],0)]);
const labels=d=>projectDrawing(d).filter(e=>e.angular).map(value);
const save=document=>encodeDrawingSnapshot({document,sheet:{createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]}});
const edit=(d,command,ids=["b"])=>modifyDrawing(d,d.revision,new Set(ids),command,"dup");
test("DAN selects acute, obtuse, right, zero-crossing and reflex sectors",()=>{
  assert.deepEqual(labels(doc),["45.00°","20.00°"]);
  assert.equal(value(place([a,b],120)),"135.00°");
  assert.equal(value(place([a,line("v",90)],45)),"90.00°");
  assert.equal(value(place([arc],180)),"340.00°");
  assert.equal(value(place([b,a],200)),"45.00°");
});
test("reject degenerate input and ignore hidden geometry",()=>{
  for(const sources of [[a,a],[a,line("other",180)],[a,{...b,points:[p(1,1),p(1,1)]}],[{...arc,points:[p(0,0),polar(0),polar(0)]}]]){
    assert.equal(place(sources,20),null);
  }
  assert.equal(placeAngular([a,b],p(0,0),1,"ticks"),null);
  assert.equal(pickDraft(buildDraftPicking([a,b],new Set(["0"]),1000,700,true),{x:560,y:350},8),-1);
});
test("line and arc edits recalculate measurements and restore broken references",()=>{
  const grip=(targetId,index,angle)=>applyPrecisionEdit(doc,doc.revision,{type:"grip",targetId,index,pick:polar(angle)},"edit");
  assert.deepEqual(labels(grip("b",1,90)),["90.00°","20.00°"]);
  assert.deepEqual(labels(grip("arc",2,30)),["45.00°","40.00°"]);
  const parallel=grip("b",1,0);
  assert.deepEqual(labels(parallel),["missing","20.00°"]);
  assert.deepEqual(labels(undoDrawing(parallel)),labels(doc));
});
test("copies, deletion, reload, undo and redo keep associations independent",()=>{
  const copied=edit(doc,{type:"copy",delta:{x:10,y:0}},doc.entities.map(e=>e.id));
  const erased=edit(copied,{type:"erase"},["a","arc"]);
  assert.deepEqual(labels(decodeDrawingSnapshot(save(erased)).document),["missing","missing","45.00°","20.00°"]);
  assert.deepEqual(labels(undoDrawing(erased)),labels(copied));
  assert.deepEqual(labels(redoDrawing(undoDrawing(erased))),labels(erased));
});
test("reject invalid angular archives",()=>{
  for(const bad of [{precision:9},{refs:["a","a"]},{refs:["a"]},{style:"bad"}]){
    const obj=JSON.parse(save(doc));
    Object.assign(obj.document.entities[3].angular,bad);
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(obj)));
  }
  assert.throws(()=>decodeDrawingSnapshot(JSON.stringify({...JSON.parse(save(doc)),version:8})));
});

import test from "node:test";
import assert from "node:assert/strict";
import {createDrawingDocument,projectDrawing,updateDrawingFromStage,setDrawingUnits,modifyDrawing,undoDrawing,redoDrawing,applyPrecisionEdit} from "../src/cad/drawingDocument.ts";
import {placeDimension,dimensionGeometry} from "../src/cad/linkedDimension.ts";
import {encodeDrawingSnapshot,decodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";
import {buildDraftPicking,snapDraft} from "../src/cad/draftPicking.ts";

const points=[{x:.35,y:550/700},{x:.65,y:150/700}];
const source={type:"line",id:"wall",points,color:"#0d9488"};
const picking=buildDraftPicking([source],new Set(),1000,700,true);
const linked=points.map(p=>({...p,endpoint:snapDraft(picking,{x:p.x*1000,y:p.y*700},1,{end:true}).endpoint}));
const place=(axis,pts=linked)=>placeDimension(axis==="aligned"?"dimAligned":"dimLinear",pts,{x:.5,y:.9},2,"arrows",axis);
const doc=updateDrawingFromStage(setDrawingUnits(createDrawingDocument("dims"),"cm"),"insert",()=>[source,place("x"),place("y"),place("aligned")]);
const change=(d,command)=>modifyDrawing(d,d.revision,new Set(["wall"]),command,"modify");
const labels=d=>projectDrawing(d).filter(e=>e.dimension).map(e=>e.missing?"missing":dimensionGeometry(e.points,e.dimension,d.units).label);
const sheet={createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]};
const save=document=>encodeDrawingSnapshot({document,sheet});

test("DLI uses projected length and DAL uses true length with signed placement",()=>{
  assert.deepEqual(labels(doc),["30.00 cm","40.00 cm","50.00 cm"]);
  assert.equal(dimensionGeometry(points,place("x").dimension,"mm").start.y,630);
  assert.equal(place("x",[linked[0],linked[0]]),null);
  assert.deepEqual(labels(setDrawingUnits(doc,"m")),["0.30 m","0.40 m","0.50 m"]);
});
test("endpoint associations follow movement, rotation and grip changes",()=>{
  const moved=change(doc,{type:"move",delta:{x:10,y:5}});
  assert.deepEqual(labels(moved),labels(doc));
  assert.deepEqual(projectDrawing(moved)[1].points,projectDrawing(moved)[0].points);
  const rotated=change(moved,{type:"rotate",pivot:{x:0,y:0},amount:90});
  assert.deepEqual(labels(rotated),["40.00 cm","30.00 cm","50.00 cm"]);
  const edited=applyPrecisionEdit(doc,doc.revision,{type:"grip",targetId:"wall",index:1,pick:{x:.55,y:150/700}},"grip");
  assert.deepEqual(labels(edited),["20.00 cm","40.00 cm","44.72 cm"]);
  assert.deepEqual(labels(decodeDrawingSnapshot(save(edited)).document),labels(edited));
});
test("deleting a source leaves a warning across reload, undo and redo",()=>{
  const erased=change(doc,{type:"erase"});
  assert.deepEqual(labels(decodeDrawingSnapshot(save(erased)).document),["missing","missing","missing"]);
  assert.deepEqual(labels(undoDrawing(erased)),labels(doc));
  assert.deepEqual(labels(redoDrawing(undoDrawing(erased))),labels(erased));
});
test("copied sets reference their own line and preserve the last measured location on deletion",()=>{
  const moved=change(doc,{type:"move",delta:{x:5,y:4}});
  const copied=modifyDrawing(moved,moved.revision,new Set(moved.entities.map(e=>e.id)),{type:"copy",delta:{x:12,y:1}},"dup");
  const erased=change(copied,{type:"erase"});
  assert.deepEqual(labels(erased),["missing","missing","missing","30.00 cm","40.00 cm","50.00 cm"]);
  assert.deepEqual(erased.entities[0].points,moved.entities[0].points);
  assert.deepEqual(projectDrawing(erased).at(-1).points,projectDrawing(erased)[3].points);
});
test("open path endpoints link, interior vertices and hidden paths do not",()=>{
  const path={...source,type:"polyline",points:[points[0],{x:.5,y:.5},points[1]]};
  const lookup=(x,y,hidden=[])=>snapDraft(buildDraftPicking([path],new Set(hidden),1000,700,true),{x,y},1,{end:true});
  assert.deepEqual(lookup(650,150).endpoint,{id:"wall",end:1});
  assert.equal(lookup(500,350).endpoint,undefined);
  assert.equal(lookup(650,150,["0"]),null);
});
test("v7 rejects corrupt precision, style, axis and references",()=>{
  const payload=JSON.parse(save(doc));
  assert.equal(payload.version,7);
  assert.throws(()=>decodeDrawingSnapshot(JSON.stringify({...payload,version:6})));
  for(const patch of [{precision:7},{axis:"aligned"},{style:"unknown"},{refs:[null]},{refs:[{id:"wall",end:3},null]}]){
    const copy=structuredClone(payload);
    Object.assign(copy.document.entities[1].dimension,patch);
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(copy)));
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import {createDrawingDocument, modifyDrawing, updateDrawingFromStage, undoDrawing, redoDrawing} from "../src/cad/drawingDocument.ts";
import {encodeDrawingSnapshot, decodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";

const label = {type:"mtext", text:"مِقْطَعٌ عَرَبِيّ (CAD-57) ١٢", points:[{x:.5,y:.5}], color:"#0d9488"};
const textStyle = {height:22,angle:15,align:"right"};
const sheet = {createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]};
const old = updateDrawingFromStage(createDrawingDocument("labels"),"old",()=>[label]);
const current = updateDrawingFromStage(old,"single",prev=>[...prev,{...label,textStyle}]);
const snapshot = doc => JSON.parse(encodeDrawingSnapshot({document:doc,sheet}));

test("single text opts into v5 without changing old labels or their versions",()=>{
  assert.equal(snapshot(old).version,1);
  const encoded = snapshot(current);
  assert.equal(encoded.version,5);
  const restored = decodeDrawingSnapshot(JSON.stringify(encoded)).document.entities;
  assert.equal(restored[0].textStyle,undefined);
  assert.deepEqual(restored[1].textStyle,textStyle);
  assert.equal(restored[1].text,label.text);
  assert.throws(()=>decodeDrawingSnapshot(JSON.stringify({...encoded,version:4})));
});

test("reject invalid single text before committing or reopening it",()=>{
  for (const patch of [{text:" "},{text:"a\nb"},{type:"line"},{textStyle:null},
    ...[{angle:361},{height:0},{height:1001},{align:"start"}].map(p=>({textStyle:{...textStyle,...p}}))]) {
    const encoded = snapshot(current);
    Object.assign(encoded.document.entities[1],patch);
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(encoded)));
    assert.equal(updateDrawingFromStage(old,"bad",prev=>[...prev,{...label,textStyle,...patch}]),old);
  }
});

test("text rotation and scale follow drawing transforms and undo atomically",()=>{
  const ids = new Set([current.entities[1].id]);
  const apply = (doc,type,amount)=>modifyDrawing(doc,doc.revision,ids,{type,pivot:{x:0,y:0},amount},type);
  const rotated = apply(current,"rotate",30);
  assert.ok(Math.abs(rotated.entities[1].textStyle.angle-45)<1e-8);
  const scaled = apply(rotated,"scale",2);
  assert.equal(scaled.entities[1].textStyle.height,44);
  assert.deepEqual(undoDrawing(scaled).entities,rotated.entities);
  assert.deepEqual(redoDrawing(undoDrawing(scaled)).entities,scaled.entities);
  assert.equal(apply(scaled,"scale",100),scaled);
});

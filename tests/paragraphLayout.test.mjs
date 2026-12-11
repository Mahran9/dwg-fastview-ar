import test from "node:test";
import assert from "node:assert/strict";
import {paragraphRows,deletionRange} from "../src/cad/paragraphLayout.ts";
import {createDrawingDocument,modifyDrawing,updateDrawingFromStage,undoDrawing,redoDrawing} from "../src/cad/drawingDocument.ts";
import {encodeDrawingSnapshot,decodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";

const segmenter=new Intl.Segmenter("ar",{granularity:"grapheme"});
const measure=text=>Array.from(segmenter.segment(text)).length;
test("CAD measurements keep their glue and punctuation under narrow wrapping",()=>{
  for(const glue of ["\u00a0","\u202f","\u2060","\u2011","\ufeff"]) {
    const unit="١٠"+glue+"مم";
    assert.deepEqual(paragraphRows("باب "+unit,3,measure).map(r=>r.value),["باب ",unit]);
  }
  for(const value of ["(مدخل)،","بوابة؟","باب؛","«مدخل»","١٫٥","1.2"]) {
    const rows=paragraphRows(value,2,measure);
    assert.equal(rows.map(r=>r.value).join(""),value);
    assert(rows.every(r=>!/[«(]$/u.test(r.value) && !/^[»)،؟؛٫.]/u.test(r.value)));
  }
});
test("deletion expands partial selections and never strands a combining mark",()=>{
  const text="بِتّ";
  assert.deepEqual(deletionRange(text,2,2,true),[0,2]);
  assert.deepEqual(deletionRange(text,2,2,false),[2,4]);
  assert.deepEqual(deletionRange(text,1,3,false),[0,4]);
  assert.equal(deletionRange(text,0,0,true),null);
  assert.equal(deletionRange(text,4,4,false),null);
  assert.deepEqual(deletionRange("👩‍💻",5,5,true),[0,5]);
});
test("repeated labels reuse measurement for the current layout only",()=>{
  let calls=0;
  const rows=paragraphRows("باب ".repeat(500),8,value=>{calls++;return value.length});
  assert.equal(rows.length,250);
  assert(calls<=4);
});
test("paragraphs keep logical text, explicit empty lines and direction after wrapping",()=>{
  const value="مدخل 1234 باب\n\nRoom مدخل";
  const rows=paragraphRows(value,5,measure);
  assert.deepEqual(rows.map(row=>row.direction),["rtl","rtl","rtl","ltr","ltr","ltr"]);
  assert.equal(rows[1].value,"1234 ");
  assert.equal(rows[3].value,"");
  assert.equal(rows.map(row=>row.value).join(""),value.replaceAll("\n",""));
});
test("narrow MTEXT keeps Arabic combining marks and joined graphemes intact",()=>{
  const rows=paragraphRows("مِقْطَعٌ",.1,measure);
  assert.deepEqual(rows.map(row=>row.value),["مِ","قْ","طَ","عٌ"]);
});
const element={type:"mtext",points:[{x:.4,y:.5}],color:"#0d9488",text:"مدخل\nDoor 02",
  textStyle:{height:14,angle:30,align:"right",paragraph:{width:150,spacing:1.25}}};
const sheet={createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]};
const doc=updateDrawingFromStage(createDrawingDocument("paragraphs"),"text",()=>[element]);
test("v6 paragraphs scale with the box, persist and undo in one revision",()=>{
  const saved=encodeDrawingSnapshot({document:doc,sheet});
  assert.equal(JSON.parse(saved).version,6);
  const restored=decodeDrawingSnapshot(saved).document;
  assert.deepEqual(restored.entities[0].textStyle,element.textStyle);
  const scaled=modifyDrawing(restored,restored.revision,new Set([restored.entities[0].id]),{type:"scale",amount:2,pivot:{x:0,y:0}},"scale");
  assert.equal(scaled.entities[0].textStyle.height,28);
  assert.deepEqual(scaled.entities[0].textStyle.paragraph,{width:300,spacing:1.25});
  assert.deepEqual(undoDrawing(scaled).entities,restored.entities);
  assert.deepEqual(redoDrawing(undoDrawing(scaled)).entities,scaled.entities);
});
test("malformed paragraph settings and unsupported snapshots are rejected",()=>{
  const snapshot=JSON.parse(encodeDrawingSnapshot({document:doc,sheet}));
  assert.throws(()=>decodeDrawingSnapshot(JSON.stringify({...snapshot,version:5})));
  for (const paragraph of [null,{}, {width:-1,spacing:1}, {width:20,spacing:6},{width:20,spacing:"1"}]) {
    snapshot.document.entities[0].textStyle.paragraph=paragraph;
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(snapshot)));
  }
});

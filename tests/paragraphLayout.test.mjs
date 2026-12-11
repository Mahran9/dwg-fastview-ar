import test from "node:test";
import assert from "node:assert/strict";
import {paragraphRows} from "../src/cad/paragraphLayout.ts";
import {createDrawingDocument,modifyDrawing,updateDrawingFromStage,undoDrawing,redoDrawing} from "../src/cad/drawingDocument.ts";
import {encodeDrawingSnapshot,decodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";

const segmenter=new Intl.Segmenter("ar",{granularity:"grapheme"});
const measure=text=>Array.from(segmenter.segment(text)).length;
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

import test from "node:test";
import assert from "node:assert/strict";
import {createDrawingDocument,defineBlock,projectDrawing,updateDrawingFromStage,setDrawingUnits,editDrawingLayers,modifyDrawing,undoDrawing,redoDrawing} from "../src/cad/drawingDocument.ts";
import {makeBlock,blockInstance,expandBlock,validBlocks} from "../src/cad/blocks.ts";
import {encodeDrawingSnapshot,decodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";
import {buildDraftPicking,pickDraft,windowDraft} from "../src/cad/draftPicking.ts";

const p=(x,y)=>({x:x/1000,y:y/700});
const line={type:"line",points:[p(200,200),p(300,200)],color:"#0d9488"};
const rect={...line,type:"rect",points:[p(200,200),p(250,250)]};
const start=updateDrawingFromStage(setDrawingUnits(createDrawingDocument("blocks"),"cm"),"base",()=>[line,rect]);
const def=makeBlock("باب A",projectDrawing(start),p(200,200));
const defined=defineBlock(start,def);
const layer=editDrawingLayers(defined,{type:"add",id:"doors",name:"أبواب"});
const add=(doc,instance)=>updateDrawingFromStage(doc,"ref",prev=>[...prev,instance]);
const doc=add(layer,blockInstance(def.name,p(500,400),2,90));
const save=document=>encodeDrawingSnapshot({document,sheet:{createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]}});
const instance=projectDrawing(doc).at(-1);
const parts=expandBlock(def,instance);
test("definition preserves source, rejects duplicates and unsupported or recursive content",()=>{
  assert.deepEqual(projectDrawing(defined),projectDrawing(start));
  assert.equal(defineBlock(defined,{...def,name:"باب a"}),defined);
  assert.equal(makeBlock("mixed",[line,{...line,type:"mtext"}],p(0,0)),null);
  assert.equal(makeBlock("nested",[instance],p(0,0)),null);
  assert.equal(undoDrawing(defined).blocks.length,0);
  assert.deepEqual(redoDrawing(undoDrawing(defined)).blocks,[def]);
});
test("active layer, base, scale, rotation and picking are shared by all members",()=>{
  assert.equal(instance.layerId,"doors");
  assert.ok(Math.abs(parts[0].points[1].y*700-200)<1e-7);
  assert.equal(parts[1].points.length,5);
  const pick=hidden=>buildDraftPicking([instance],hidden,1000,700,true,new Map([[0,parts]]));
  assert.equal(pickDraft(pick(new Set()),{x:500,y:230},2),0);
  assert.equal(pickDraft(pick(new Set(["doors"])),{x:500,y:230},2),-1);
  assert.deepEqual(windowDraft(pick(new Set()),{x:490,y:190},{x:610,y:410}),[0]);
  assert.deepEqual(windowDraft(pick(new Set()),{x:490,y:190},{x:510,y:410}),[]);
});
test("copy, undo, redo, layer visibility and v10 reopening preserve a shared definition",()=>{
  const copy=modifyDrawing(doc,doc.revision,new Set([instance.id]),{type:"copy",delta:{x:10,y:0}},"dup");
  assert.equal(copy.entities.length,4);
  assert.equal(copy.entities.at(-1).block,def.name);
  assert.deepEqual(undoDrawing(copy).entities,doc.entities);
  assert.deepEqual(redoDrawing(undoDrawing(copy)).entities,copy.entities);
  const hidden=editDrawingLayers(editDrawingLayers(copy,{type:"activate",id:"0"}),{type:"toggle",id:"doors"});
  const loaded=decodeDrawingSnapshot(save(hidden)).document;
  assert.equal(loaded.layers.at(-1).visible,false);
  assert.deepEqual(loaded.blocks,[def]);
  assert.deepEqual(projectDrawing(loaded),projectDrawing(hidden).map(e=>({text:undefined,...e})));
});
test("reject missing references, cycles, malformed transforms, downgrades and excessive expansion",()=>{
  for(const mutate of [
    o=>o.document.entities.at(-1).block="lost",
    o=>o.document.blocks.push(def),
    o=>o.document.blocks[0].members[0]=instance,
    o=>o.document.entities.at(-1).points[1]=o.document.entities.at(-1).points[0],
    o=>o.version=9]){
    const archive=JSON.parse(save(doc));
    assert.equal(archive.version,10);
    mutate(archive);
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(archive)));
  }
  assert.equal(validBlocks([def],Array(15000).fill(instance)),false);
  assert.equal(blockInstance("bad",p(0,0),0,0),null);
  assert.equal(add(layer,{...instance,id:undefined,block:"lost"}),layer);
});
test("round members survive reflected insertion with correct arc direction",()=>{
  const round=makeBlock("منحنى",[{...line,type:"circle"},{...line,type:"arc",points:[...line.points,p(200,100)]}],p(200,200));
  const ref=blockInstance(round.name,p(500,350),1,0);
  ref.points[1]=p(499,350);
  const [circle,arc]=expandBlock(round,ref);
  assert.ok(Math.abs(circle.points[1].x-.4)<1e-8);
  assert.ok(Math.abs(arc.points[2].x-.4)<1e-8);
});

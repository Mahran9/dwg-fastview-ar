import test from "node:test";
import assert from "node:assert/strict";
import {explodeBlocks,createDrawingDocument,defineBlock,projectDrawing,updateDrawingFromStage,setDrawingUnits,editDrawingLayers,modifyDrawing,undoDrawing,redoDrawing} from "../src/cad/drawingDocument.ts";
import {makeBlock,blockInstance,expandBlock,validBlocks,blockGeometry} from "../src/cad/blocks.ts";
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
  assert.equal(defineBlock(start,makeBlock("nested",[instance],p(0,0))),start);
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

const explode=(d,...ids)=>explodeBlocks(d,d.revision,new Set(ids),"split");
const parent=makeBlock("إطار",[instance,line],p(500,400));
const nested=add(defineBlock(layer,parent),blockInstance(parent.name,p(100,500),1.5,-90));
const render=(d,ref)=>blockGeometry(new Map(d.blocks.map(b=>[b.name,b])),ref);
test("nested v11 composes offset, rotation and scale and explodes exactly one level",()=>{
  assert.equal(JSON.parse(save(doc)).version,10);
  const encoded=save(nested);
  assert.equal(JSON.parse(encoded).version,11);
  const restored=decodeDrawingSnapshot(encoded).document;
  const ref=projectDrawing(restored).at(-1);
  const leaves=render(restored,ref);
  assert.deepEqual(leaves.map(e=>e.type),["line","polyline","line"]);
  assert.ok(Math.abs(leaves[0].points[1].x-.4)<1e-9);
  assert.ok(Math.abs(leaves[0].points[1].y*700-500)<1e-8);
  const first=explode(restored,ref.id);
  assert.deepEqual(first.entities.slice(-2).map(e=>e.type),["insert","line"]);
  assert.equal(first.entities.at(-2).block,def.name);
  assert.equal(first.entities.at(-2).layerId,"doors");
  assert.deepEqual(render(first,projectDrawing(first).at(-2)),leaves.slice(0,2));
  const second=explodeBlocks(first,first.revision,new Set([first.entities.at(-2).id]),"next");
  assert.deepEqual(second.entities.slice(-3).map(e=>e.type),["line","polyline","line"]);
  assert.deepEqual(undoDrawing(undoDrawing(second)).entities,restored.entities);
  assert.deepEqual(redoDrawing(undoDrawing(first)).entities,first.entities);
});
test("hidden nested instances are not picked or exploded, copies share definitions",()=>{
  const ref=projectDrawing(nested).at(-1);
  const copied=modifyDrawing(nested,nested.revision,new Set([ref.id]),{type:"copy",delta:{x:10,y:0}},"second");
  assert.equal(copied.blocks,nested.blocks);
  const copy=projectDrawing(copied).at(-1);
  assert.equal(copy.block,parent.name);
  assert.ok(Math.abs(render(copied,copy)[0].points[0].x-.2)<1e-8);
  const hidden=editDrawingLayers(editDrawingLayers(copied,{type:"activate",id:"0"}),{type:"toggle",id:"doors"});
  assert.equal(explode(hidden,copy.id,ref.id),hidden);
  const pick=buildDraftPicking([ref],new Set(["doors"]),1000,700,true,new Map([[0,render(nested,ref)]]));
  assert.equal(pickDraft(pick,{x:250,y:500},4),-1);
});
test("nested reflection reverses an arc only for odd parity",()=>{
  const arc=makeBlock("arc",[{...line,type:"arc",points:[...line.points,p(200,100)]}],p(200,200));
  const mirror=name=>({...blockInstance(name,p(0,0),1,0),points:[p(0,0),p(-1,0),p(0,1)]});
  const outer=makeBlock("pair",[mirror("arc")],p(0,0));
  const lib=new Map([[arc.name,arc],[outer.name,outer]]);
  assert.deepEqual(blockGeometry(lib,mirror("pair")),expandBlock(arc,blockInstance("arc",p(0,0),1,0)));
});
test("reject cyclic, missing, distorted and downgraded references",()=>{
  for(const mutate of [
    (o,m)=>m.block="absent",
    (o,m)=>m.block=parent.name,
    (o,m)=>o.document.blocks[0].members=[{...m,block:parent.name}],
    (o,m)=>m.points[1].x+=1,
    o=>o.version=10]){
    const o=JSON.parse(save(nested));
    mutate(o,o.document.blocks[1].members[0]);
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(o)));
  }
});
test("bound depth and repeated subtree cost before expansion, even without instances",()=>{
  const defs=[def];
  const wrap=(child,n)=>makeBlock("level"+n,[blockInstance(child.name,p(0,0),1,0)],p(0,0));
  for(let i=2;i<=8;i++) defs.push(wrap(defs.at(-1),i));
  assert(validBlocks(defs,[]));
  assert(!validBlocks([...defs,wrap(defs.at(-1),9)],[]));
  assert(!validBlocks([...defs,wrap(defs.at(-1),9)].reverse(),[]));
  const repeated=wrap(def,2);
  repeated.members=Array(200).fill(repeated.members[0]);
  const heavy=wrap(repeated,3);
  heavy.members=Array(200).fill(heavy.members[0]);
  assert(!validBlocks([def,repeated,heavy],[]));
  assert(!validBlocks([def,parent],[blockInstance(parent.name,p(0,0),600,0)]));
});
test("explode multiple references in order and preserve other entities, layer, colors and definition",()=>{
  const multi=updateDrawingFromStage(doc,"more",prev=>[...prev,line,
    blockInstance(def.name,p(200,300),1,0),blockInstance(def.name,p(300,500),1,45)]);
  const result=explode(multi,instance.id,"more:1","more:0");
  assert.equal(result.revision,multi.revision+1);
  assert.equal(result.blocks,multi.blocks);
  assert.deepEqual(result.entities.map(e=>e.type),["line","rect","line","polyline","line","line","polyline","insert"]);
  assert.equal(result.entities[4],multi.entities[3]);
  assert.equal(result.entities.at(-1),multi.entities.at(-1));
  for(const [i,part] of parts.entries()){
    const e=projectDrawing(result)[i+2];
    assert.equal(e.layerId,"doors");
    assert.equal(e.color,part.color);
    assert.deepEqual(e.points,part.points);
    assert.equal(e.block,undefined);
  }
  assert.deepEqual(undoDrawing(result).entities,multi.entities);
  assert.deepEqual(redoDrawing(undoDrawing(result)).entities,result.entities);
  const opened=decodeDrawingSnapshot(save(result)).document;
  const moved=modifyDrawing(opened,opened.revision,new Set(["split:0"]),{type:"move",delta:{x:1,y:2}},"move");
  assert.notDeepEqual(moved.entities[2].points,opened.entities[2].points);
  assert.deepEqual(moved.entities.slice(3),opened.entities.slice(3));
});
test("explode skips hidden references, stale commands and unsupported selections",()=>{
  const hidden=editDrawingLayers(editDrawingLayers(doc,{type:"activate",id:"0"}),{type:"toggle",id:"doors"});
  assert.equal(explode(hidden,instance.id),hidden);
  assert.equal(explode(doc,"base:0"),doc);
  assert.equal(explodeBlocks(doc,0,new Set([instance.id]),"old"),doc);
});
test("mirrored arc endpoints reverse once during explode",()=>{
  const curve=makeBlock("قوس",[{...line,type:"arc",points:[...line.points,p(200,100)]}],p(200,200));
  const ref=blockInstance(curve.name,p(500,350),1,0);
  ref.points[1]=p(499,350);
  const result=explode(add(defineBlock(start,curve),ref),"ref:0");
  const arc=projectDrawing(result).at(-1);
  assert.equal(arc.type,"arc");
  assert.ok(Math.abs(arc.points[1].y*700-250)<1e-8);
  assert.ok(Math.abs(arc.points[2].x*1000-400)<1e-8);
});
test("refuse an entire expansion exceeding entity, point or coordinate limits",()=>{
  const full={...doc,entities:[...doc.entities,...Array(99997).fill(start.entities[0])]};
  assert.equal(explode(full,instance.id),full);
  const path={...start.entities[0],type:"polyline",points:Array(999990).fill(p(0,0))};
  const dense={...doc,entities:[...doc.entities,path]};
  assert.equal(explode(dense,instance.id),dense);
  const far={...doc,blocks:[{...def,members:[{...def.members[0],points:[p(0,0),{x:1e8,y:0}]}]}]};
  const huge={...far,entities:[{...doc.entities.at(-1),points:[{x:0,y:0},{x:1,y:0},{x:0,y:1000/700}]}]};
  assert.equal(explode(huge,instance.id),huge);
});

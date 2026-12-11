import test from "node:test";
import assert from "node:assert/strict";
import {displayPitch,lineSettings,makeHatch,hatchGeometry,validHatch} from "../src/cad/solidHatch.ts";
import {createDrawingDocument,setDrawingUnits,updateDrawingFromStage,projectDrawing,editDrawingLayers,modifyDrawing,undoDrawing,redoDrawing} from "../src/cad/drawingDocument.ts";
import {encodeDrawingSnapshot,decodeDrawingSnapshot} from "../src/cad/drawingSnapshot.ts";
import {buildDraftPicking,pickDraft,windowDraft} from "../src/cad/draftPicking.ts";
const p=(x,y)=>({x:x/1000,y:y/700});
const rect={type:"rect",color:"#abcdef",points:[p(260,200),p(740,500)]};
const circle=(r,x=500,y=350)=>({...rect,type:"circle",points:[p(x,y),p(x+r,y)]});
const poly=(...coords)=>({...rect,type:"polyline",points:coords.map(([x,y])=>p(x,y))});
const fill=(...sources)=>makeHatch(sources,"#2563eb",65);
const hatch=fill(rect,circle(80));
const geometry=(e,unit="cm")=>hatchGeometry(e.points,e.hatch,unit);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+" vs "+b);
const layer=editDrawingLayers(setDrawingUnits(createDrawingDocument("fills"),"cm"),{type:"add",id:"paint",name:"تعبئة"});
const doc=updateDrawingFromStage(layer,"solid",()=>[hatch]);
const save=document=>encodeDrawingSnapshot({document,sheet:{createdAt:"2026-12-11T00:00:00Z",measurementPins:[],markups:[]}});
const linear={...hatch,hatch:{...hatch.hatch,lines:lineSettings(30,1.5,"cm")}};
const striped=updateDrawingFromStage(layer,"stripe",()=>[linear]);
test("parallel lines retain the solid mask, hole, exact area and unit-independent pitch",()=>{
  assert.equal(geometry(linear).path,geometry(hatch).path);
  assert.equal(geometry(linear).area,geometry(hatch).area);
  assert(!geometry(linear).inside({x:500,y:350}));
  assert.deepEqual(lineSettings(-150,.015,"m"),{angle:30,spacing:15});
  assert.deepEqual(lineSettings(390,15,"mm"),linear.hatch.lines);
  assert.equal(displayPitch(15,1),15);
  assert.equal(displayPitch(15,.05),60);
  assert.equal(setDrawingUnits(striped,"m").entities[0].hatch.lines.spacing,15);
  for(const pitch of [0,-1,Infinity,NaN,1e8]) assert.equal(lineSettings(0,pitch,"mm"),null);
});
test("rotation, reflection and scale transform the pattern with the boundary",()=>{
  const edit=(d,command)=>modifyDrawing(d,d.revision,new Set(["stripe:0"]),command,"edited");
  const pivot={x:0,y:0};
  const rotated=edit(striped,{type:"rotate",pivot,amount:45});
  close(rotated.entities[0].hatch.lines.angle,75);
  const mirrored=edit(rotated,{type:"mirror",start:pivot,end:{x:1,y:0}});
  close(mirrored.entities[0].hatch.lines.angle,105);
  const scaled=edit(mirrored,{type:"scale",pivot,amount:2});
  close(scaled.entities[0].hatch.lines.spacing,30);
  close(geometry(projectDrawing(scaled)[0]).area,4*geometry(linear).area);
  assert.deepEqual(redoDrawing(undoDrawing(scaled)).entities,scaled.entities);
  const copy=edit(scaled,{type:"copy",delta:{x:3,y:-2}});
  assert.deepEqual(copy.entities[1].hatch,scaled.entities[0].hatch);
});
test("v13 stores line patterns, v12 stays solid and rejects invalid patterns",()=>{
  assert.equal(JSON.parse(save(doc)).version,12);
  const raw=save(striped);
  assert.equal(JSON.parse(raw).version,13);
  assert.deepEqual(decodeDrawingSnapshot(raw).document.entities[0].hatch,linear.hatch);
  for(const bad of [{angle:-1},{angle:180},{spacing:0},{spacing:"15"}]){
    const obj=JSON.parse(raw);
    Object.assign(obj.document.entities[0].hatch.lines,bad);
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(obj)));
  }
  assert.throws(()=>decodeDrawingSnapshot(JSON.stringify({...JSON.parse(raw),version:12})));
});
test("exact circles, disjoint shells and alternating islands are independent of order",()=>{
  close(geometry(hatch).area,1440-64*Math.PI);
  close(geometry(hatch,"m").area,(1440-64*Math.PI)/10000);
  const g=geometry(fill(circle(20),circle(80),rect,circle(10,900)));
  close(g.area,1440-59*Math.PI);
  assert(g.inside({x:500,y:350}));
  assert(!g.inside({x:550,y:350}));
  assert(g.inside({x:900,y:350}));
  assert.match(g.path,/a80/);
});
test("accept concave closed paths and reject open, crossing, overlapping and tangent boundaries",()=>{
  close(geometry(fill(poly([0,0],[100,0],[100,100],[50,50],[0,100],[0,0]))).area,75);
  for(const bad of [
    [poly([0,0],[100,0],[100,100],[0,100])],
    [poly([0,0],[100,80],[0,100],[80,0],[0,0])],
    [poly([0,0],[100,0],[50,0],[50,50],[0,0])],
    [circle(0)],[rect,rect],[circle(150),rect],[circle(160),rect],
    [circle(80),circle(80,660)],[circle(80),circle(70,510)],
    [circle(80),circle(70,540)],[rect,{...rect,points:[p(400,400),p(900,600)]}]
  ]) assert.equal(fill(...bad),null);
});
test("pick the interior but not holes or hidden fills, and prefer boundary lines",()=>{
  const el=projectDrawing(doc)[0];
  const pick=(hidden=[],elements=[el])=>buildDraftPicking(elements,new Set(hidden),1000,700,true);
  assert.equal(pickDraft(pick(),{x:300,y:350},3),0);
  assert.equal(pickDraft(pick(),{x:500,y:350},3),-1);
  assert.equal(pickDraft(pick(["paint"]),{x:300,y:350},3),-1);
  assert.equal(pickDraft(pick([],[rect,el]),{x:261,y:350},3),0);
  assert.deepEqual(windowDraft(pick(),{x:250,y:190},{x:750,y:510}),[0]);
});
test("copy, rotate, mirror, scale, undo and reload preserve topology and appearance",()=>{
  const edit=(d,command)=>modifyDrawing(d,d.revision,new Set(["solid:0"]),command,"copy");
  const pivot={x:0,y:0};
  const rotated=edit(doc,{type:"rotate",pivot,amount:35});
  const mirrored=edit(rotated,{type:"mirror",start:pivot,end:{x:1,y:0}});
  assert.notEqual(mirrored,rotated);
  const scaled=edit(mirrored,{type:"scale",pivot,amount:2});
  const copy=edit(scaled,{type:"copy",delta:{x:10,y:0}});
  assert.equal(copy.entities.length,2);
  assert.deepEqual(undoDrawing(copy).entities,scaled.entities);
  const recovered=decodeDrawingSnapshot(save(redoDrawing(undoDrawing(copy)))).document;
  for(const e of projectDrawing(recovered)){
    close(geometry(e).area,4*geometry(hatch).area);
    assert.equal(e.layerId,"paint");
    assert.equal(e.color,"#2563eb");
    assert.equal(e.hatch.opacity,65);
  }
});
test("reject invalid archive version, loop sizes, opacity and geometry",()=>{
  assert(!validHatch({loops:[1025],opacity:25},Array(1025).fill(p(0,0))));
  for(const change of [o=>o.version=11,o=>o.document.entities[0].hatch.loops=[2],
    o=>o.document.entities[0].hatch.opacity=101,o=>o.document.entities[0].points[1]=o.document.entities[0].points[0]]){
    const o=JSON.parse(save(doc));assert.equal(o.version,12);change(o);
    assert.throws(()=>decodeDrawingSnapshot(JSON.stringify(o)));
  }
});

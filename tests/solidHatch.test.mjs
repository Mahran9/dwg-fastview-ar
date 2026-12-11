import test from "node:test";
import assert from "node:assert/strict";
import {makeHatch,hatchGeometry,validHatch} from "../src/cad/solidHatch.ts";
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

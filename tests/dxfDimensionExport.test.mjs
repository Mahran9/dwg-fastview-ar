import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import DxfParser from "dxf-parser";
import {blockDxf} from "../src/cad/blockDxf.ts";

const origin=(x,y)=>({x:.5+x/1000,y:.5-y/700});
const color="#0d9488", layers=[{id:"0",name:"0"}];
const a=origin(0,0), b=origin(300,400), offset=origin(30,-60);
const source={type:"line",points:[a,b],id:"edge",color};
const circle={type:"circle",id:"circle",color,points:[a,origin(100,0)]};
const linear=(axis,type,style)=>({type,color,points:[a,b],dimension:{axis,style,precision:2,offset:20,refs:[{id:"edge",end:0},{id:"edge",end:1}]}});
const radial=type=>({type,color,points:[a,origin(100,0),offset],radial:{source:"circle",curve:"circle",position:0,precision:1,style:"arrows"}});
const angular={type:"dimAngular",color,points:[a,origin(100,0),origin(0,100),origin(50,50)],
  angular:{precision:1,style:"ticks",refs:[]}};
const entities=[source,circle,linear("x","dimLinear","arrows"),linear("y","dimLinear","ticks"),
  linear("aligned","dimAligned","arrows"),radial("dimRadius"),radial("dimDiameter"),angular];
const close=(actual,expected)=>assert(Math.abs(actual-expected)<1e-9,`${actual} ≠ ${expected}`);

test("DXF dimension definitions and graphical blocks preserve geometry and markers",()=>{
  for(const [unit,factor] of [["mm",1],["cm",10],["m",1000]]){
    const file=blockDxf(entities,[],layers,unit);
    const parsed=new DxfParser().parseSync(file);
    close(parsed.header.$DIMTXT,12/factor);
    close(parsed.header.$DIMASZ,6/factor);
    const dims=parsed.entities.filter(e=>e.type==="DIMENSION");
    assert.deepEqual(dims.map(e=>e.dimensionType&7),[0,0,1,4,3,5]);
    const expected=[300,400,500,100,200].map(n=>n/factor).concat(Math.PI/2);
    for(const [i,dim] of dims.entries()){
      close(dim.actualMeasurement,expected[i]);
      const block=parsed.blocks[dim.block];
      assert(block.entities.some(e=>e.type==="TEXT"));
      assert.equal(block.entities.filter(e=>e.type==="SOLID").length,[2,0,2,1,2,0][i]);
    }
    close(dims[1].angle,90);
    close(dims[2].anchorPoint.x,(300+16)/factor);
    const alignedLabel=parsed.blocks[dims[2].block].entities.find(e=>e.type==="TEXT");
    close(alignedLabel.rotation,Math.atan2(400,300)*180/Math.PI);
    if(process.env.CAD_DXF_PROOF==="1" && unit==="cm")fs.writeFileSync(".wrangler/dimensions-6h.dxf",file);
  }
});


test("dimension export rejects missing, stale and zero-projection references",()=>{
  const dim=linear("x","dimLinear","arrows");
  assert.throws(()=>blockDxf([dim],[],layers,"mm"),/dxf-dimension/);
  assert.throws(()=>blockDxf([source,{...dim,points:[a,offset]}],[],layers,"mm"),/dxf-dimension/);
  assert.throws(()=>blockDxf([{...dim,points:[a,origin(0,100)],dimension:{...dim.dimension,refs:[null,null]}}],[],layers,"mm"),/dxf-dimension/);
});

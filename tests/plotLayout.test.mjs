import test from "node:test";
import assert from "node:assert/strict";
import {plotLayout,papers} from "../src/cad/plotLayout.ts";
const src={width:3000,height:2100,mmPerPixel:1/3};
const base={paper:"A4",landscape:true,margin:8,denominator:null,window:[0,0,100,100]};
const layout=(options={})=>plotLayout(src,{...base,...options});
test("fit is centered and undistorted for every supported page and orientation",()=>{
  for(const paper of Object.keys(papers)) for(const landscape of [true,false]){
    const p=layout({paper,landscape});
    assert.equal(p.clipped,false);
    assert.ok(Math.abs(p.width/p.height-10/7)<1e-12);
    assert.ok(Math.min(p.left,p.top)>=7.9999999);
    assert.equal(2*p.left+p.width,p.pageW);
    assert.equal(2*p.top+p.height,p.pageH);
  }
});
test("fixed scale keeps a 480 mm reference at 96 mm on both pages",()=>{
  for(const paper of ["A4","A3"]) {
    const p=layout({paper,landscape:paper==="A4",denominator:5});
    assert.equal(p.fullW*.48,96);
    assert.equal(p.fullH,140);
    assert.equal(p.clipped,false);
  }
});
test("crop rectangle is centered without rescaling or mutating its source",()=>{
  const p=layout({denominator:1,window:[10,20,50,40]});
  assert.equal(p.clipped,true);
  assert.equal(p.partial,true);
  assert.equal(p.width,281);
  assert.equal(p.offsetX,-209.5);
  assert.equal(p.offsetY,-183);
  assert.equal(src.width,3000);
});
test("reject missing scale, invalid paper bounds, nonfinite values and empty windows",()=>{
  const unknown={...src,mmPerPixel:null};
  assert.equal(plotLayout(unknown,{...base,denominator:5}),null);
  assert.equal(plotLayout(unknown,base).denominator,null);
  for(const v of [{margin:-1},{margin:105},{margin:NaN},{denominator:0},{denominator:Infinity},
    {window:[90,0,11,50]},{window:[0,0,0,20]},{window:[0,-1,10,10]}])assert.equal(layout(v),null);
});

import test from "node:test";
import assert from "node:assert/strict";
import {arcPath,decimal,takeForeground} from "../src/utils/cad/vectorPlot.ts";

test("PDF numbers never use exponential notation or invalid values",()=>{
  assert.equal(decimal(1e-8),"0.00000001");
  assert.equal(decimal(200),"200");
  assert.throws(()=>decimal(Infinity));
});

test("CAD arcs preserve sweep, endpoints and radius across all quadrants",()=>{
  for(const sweep of [Math.PI/2,1.9*Math.PI,2*Math.PI]){
    const rows=arcPath(2,3,1000,0,sweep).split("\n");
    assert.equal(rows.shift(),"1002 3 m");
    let x=1002,y=3;
    for(const row of rows){
      const [a,b,c,d,u,v]=row.split(" ").map(Number);
      for(let i=0;i<=20;i++){
        const t=i/20,s=1-t;
        const px=x*s**3+3*a*t*s*s+3*c*t*t*s+u*t**3;
        const py=y*s**3+3*b*t*s*s+3*d*t*t*s+v*t**3;
        assert(Math.abs(Math.hypot(px-2,py-3)-1000)<.00007);
      }
      x=u;y=v;
    }
    assert(Math.abs(x-2-1000*Math.cos(sweep))<1e-8);
    assert(Math.abs(y-3+1000*Math.sin(sweep))<1e-8);
  }
});

test("retain background order, vectorize only supported foreground strokes",()=>{
  const children=[];
  const svg={hasAttribute:()=>true,get lastElementChild(){return children.at(-1)}};
  function add(localName,attrs){
    const map={fill:"none",stroke:"#ff0000","stroke-width":"2",...attrs};
    children.push({localName,attributes:Object.keys(map).map(name=>({name})),getAttribute:k=>map[k],remove:()=>children.pop()});
  }
  add("rect",{width:20,height:30});add("text",{});
  add("polyline",{points:"1,2 3,4 5,6"});add("circle",{cx:3,cy:4,r:2});
  add("path",{"data-plot-arc":"0 0 10 0 1.5"});
  const ops=takeForeground(svg,false);
  assert.match(ops,/1 0 0 RG 2 w 1 2 m 3 4 l 5 6 l S/);
  assert.equal(ops.split(" S").length,4);
  assert.equal(children.length,2);
  assert.equal(children[1].localName,"text");
});

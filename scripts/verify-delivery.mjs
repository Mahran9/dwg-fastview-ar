import assert from "node:assert/strict";
import fs from "node:fs";
import DxfParser from "dxf-parser";
import {getDocument} from "pdfjs-dist/legacy/build/pdf.mjs";

const file=".wrangler/delivery-6y.pdf";
const dxf=new DxfParser().parseSync(fs.readFileSync(".wrangler/compatibility-6t.dxf","utf8"));
const points=dxf.entities.find(e=>e.type==="LINE" && e.color===0xdc2626).vertices;
const label=dxf.entities.find(e=>e.type==="TEXT" && e.text==="مَدْخَل CAD-42");
const dim=dxf.entities.find(e=>e.type==="DIMENSION");
assert.equal(dxf.header.$INSUNITS,4);
assert.equal(dxf.header.$DIMTXT,12);
assert.equal(dxf.header.$DIMASZ,6);
assert.equal(dim.actualMeasurement,1000);
const task=getDocument({data:new Uint8Array(fs.readFileSync(file))});
try{
  const doc=await task.promise;
  assert.equal(doc.numPages,1);
  const page=await doc.getPage(1);
  const mm=25.4/72;
  assert(Math.abs(page.view[2]*mm-420)<.01 && Math.abs(page.view[3]*mm-297)<.01,"A3 landscape");
  const viewport=page.getViewport({scale:4});
  const width=Math.ceil(viewport.width),height=Math.ceil(viewport.height);
  const canvas=doc.canvasFactory.create(width,height);
  await page.render({canvasContext:canvas.context,viewport}).promise;
  let left=width,right=0,redTop=height,redBottom=0,greenTop=height,greenBottom=0;
  let hatchLeft=width,hatchRight=0,hatchTop=height,hatchBottom=0;
  for(let y=0;y<height;y+=64){
    const {data}=canvas.context.getImageData(0,y,width,Math.min(64,height-y));
    for(let i=0;i<data.length;i+=4){
      const r=data[i],g=data[i+1],b=data[i+2],row=y+Math.floor(i/4/width);
      if(r>150 && g<105 && b<105){
        const x=(i/4)%width;
        left=Math.min(left,x);right=Math.max(right,x);redTop=Math.min(redTop,row);redBottom=Math.max(redBottom,row);
      }
      if(g>100 && r<105 && g-r>70 && g-b>45){
        greenTop=Math.min(greenTop,row);greenBottom=Math.max(greenBottom,row);
      }
      if(r>=175 && r<=205 && g>=195 && g<=220 && b>=230){
        const x=(i/4)%width;
        hatchLeft=Math.min(hatchLeft,x);hatchRight=Math.max(hatchRight,x);
        hatchTop=Math.min(hatchTop,row);hatchBottom=Math.max(hatchBottom,row);
      }
    }
  }
  const pixel=mm/4;
  const measured=(right-left+1)*pixel;
  const modelLength=Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y);
  assert(Math.abs(measured-modelLength/5)<.20,"1000 mm becomes 200 mm at 1:5");
  const blockHeight=(greenBottom-greenTop+1)*pixel;
  assert(Math.abs(blockHeight-60)<.20,"300 mm block member becomes 60 mm at 1:5");
  const hatchWidth=(hatchRight-hatchLeft+1)*pixel,hatchHeight=(hatchBottom-hatchTop+1)*pixel;
  assert(Math.abs(hatchWidth-160)<.20 && Math.abs(hatchHeight-100)<.20,"800 × 500 mm hatch at 1:5");
  const items=(await page.getTextContent()).items.filter(i=>i.str);
  const words=items.map(i=>i.str).join("");
  assert(words.includes("1000.00 mm") && words.includes("مَدْخَل CAD-42"),words);
  const runs=items.filter(i=>i.str.includes("مَدْخَل") || i.str.includes("CAD-42"));
  const insertion=runs[0].transform;
  const redY=page.view[3]*mm-(redTop+redBottom+1)*pixel/2;
  const dx=insertion[4]*mm-left*pixel;
  const dy=insertion[5]*mm-redY;
  assert(Math.abs(dx-(label.startPoint.x-points[0].x)/5)<1,"Arabic text insertion X");
  assert(Math.abs(dy-(label.startPoint.y-points[0].y)/5)<1,"Arabic text insertion Y");
  assert(Math.abs(Math.atan2(insertion[1],insertion[0])*180/Math.PI-label.rotation)<.05,"Arabic text rotation");
  const dimension=items.find(i=>i.str==="1000.00 mm");
  const dimCenter=(dimension.transform[4]+dimension.width/2)*mm-left*pixel;
  const dimBaseline=dimension.transform[5]*mm-redY;
  assert(Math.abs(dimCenter-(dim.middleOfText.x-points[0].x)/5)<1,"dimension center X");
  assert(Math.abs(dimBaseline-(dim.middleOfText.y-points[0].y)/5)<1,"dimension baseline Y");
  console.log("Delivery A3 1:5:",{measured,blockHeight,hatchWidth,hatchHeight,dx,dy,dimCenter,dimBaseline,modelLength});
}finally{await task.destroy()}

import assert from "node:assert/strict";
import fs from "node:fs";
import {getDocument,OPS} from "pdfjs-dist/legacy/build/pdf.mjs";

for(const name of ["weight-6b","edited-page-6b"]){
  const task=getDocument({data:new Uint8Array(fs.readFileSync(".wrangler/"+name+".pdf"))});
  try{
    const doc=await task.promise;
    assert.equal(doc.numPages,1);
    const page=await doc.getPage(1);
    const ops=await page.getOperatorList();
    const [sx,,,sy]=ops.argsArray[ops.fnArray.indexOf(OPS.transform)];
    const id=ops.argsArray[ops.fnArray.indexOf(OPS.paintImageXObject)][0];
    const image=await new Promise(resolve=>page.objs.get(id,resolve));
    const {width,height}=image;
    let data=image.data;
    if(name.startsWith("weight")){
      assert(ops.fnArray.includes(OPS.constructPath) && ops.fnArray.includes(OPS.clip));
      assert(data.every(v=>v===255),"native lines must not be duplicated as pixels");
      const [,, , ,tx,ty]=ops.argsArray[ops.fnArray.indexOf(OPS.transform)];
      const viewport=page.getViewport({scale:width/sx});
      const canvas=doc.canvasFactory.create(width,height);
      await page.render({canvasContext:canvas.context,viewport,transform:[1,0,0,1,-tx*width/sx,(ty+sy-page.view[3])*width/sx]}).promise;
      const pixels=canvas.context.getImageData(0,0,width,height).data;
      data=new Uint8Array(width*height*3);
      for(let i=0,j=0;i<pixels.length;i+=4){data[j++]=pixels[i];data[j++]=pixels[i+1];data[j++]=pixels[i+2]}
    }
    assert.equal(data.length,width*height*3);
    const px=sx*25.4/72/width,py=sy*25.4/72/height;
    let color=0,dark=0;
    for(let i=0;i<data.length;i+=3){
      if(Math.abs(data[i]-data[i+1])>3)color++;
      if(Math.max(data[i],data[i+1],data[i+2])<100)dark++;
    }
    if(name.startsWith("edited")){
      assert(color>100 && dark>100,"Both CAD overlay and original PDF ink must be present");
      continue;
    }
    assert.equal(color,0,"monochrome");
    const ink=(x,y)=>data[(y*width+x)*3]<195;
    let pixels=0,min=width,max=0;
    for(let y=0;y<height;y++){
      if(ink(Math.floor(width*.6),y))pixels++;
      for(let x=0;x<width;x++)if(ink(x,y)){min=Math.min(min,x);max=Math.max(max,x)}
    }
    const weight=pixels*py,length=(max-min+1)*px;
    console.log("Restored A3 1:5", {weight,length});
    assert(Math.abs(page.view[2]*25.4/72-420)<.01);
    assert(Math.abs(weight-.7)<.12);
    // The vertical segment adds half a stroke at the right edge.
    assert(Math.abs(length-.35-200)<.2);
  }finally{await task.destroy()}
}

import {PDFiumLibrary} from "@hyzyla/pdfium";
const mixed=fs.readFileSync(".wrangler/mixed-6d.pdf");
assert(mixed.length<250000,"cropped layers must stay compact on the reference drawing");
const reference=["مخطط","مَدْخَل CAD-42","مدخل A-12","Level 02"];
const fallback=fs.readFileSync(".wrangler/fallback-6e.pdf");
assert(!fallback.includes("/NotoCAD") && mixed.includes("/NotoCAD"));
const old=getDocument({data:new Uint8Array(fallback)});
try{
  const page=await (await old.promise).getPage(1);
  const original=(await page.getTextContent()).items.map(t=>t.str).join("");
  assert(reference.every(word=>original.includes(word)),original);
  assert.equal((await page.getOperatorList()).fnArray.filter(op=>op===OPS.paintImageXObject).length,3);
}finally{await old.destroy()}
const lib=await PDFiumLibrary.init();
try{
  const doc=await lib.loadDocument(mixed);
  try{assert.deepEqual(doc.getPage(0).getText().trim().split(/\r?\n/),reference)}
  finally{doc.destroy()}
}finally{lib.destroy()}
console.log("PDFium Arabic and Latin copy, bytes fallback / vector",fallback.length,mixed.length);
const task=getDocument({data:new Uint8Array(mixed)});
try{
  const doc=await task.promise,page=await doc.getPage(1);
  const text=await page.getTextContent();
  const labels=text.items.filter(t=>t.str);
  assert.equal(labels.map(t=>t.str).join(""),reference.join(""));
  assert(mixed.includes("/NotoCAD3") && !mixed.includes("/NotoCAD4"),"clipped paragraph stays raster");
  const rows=labels.filter(t=>Math.abs(t.height-24*194/700*72/25.4)<.01);
  const a=rows[0].transform,b=rows.at(-1).transform,angle=8*Math.PI/180;
  assert(Math.abs(Math.atan2(a[1],a[0])-angle)<.001);
  assert(Math.abs(((b[4]-a[4])*Math.sin(angle)-(b[5]-a[5])*Math.cos(angle))/rows[0].height-3)<.01,"blank row and line spacing");
  assert(Math.abs(labels[0].height*25.4/72-54*194/700)<.01);
  assert(Math.abs(Math.atan2(labels[1].transform[1],labels[1].transform[0])*180/Math.PI-12)<.01);
  const ops=await page.getOperatorList();
  assert.equal(ops.fnArray.filter(op=>op===OPS.paintImageXObject).length,3);
  assert(ops.fnArray.includes(OPS.clip));
  const viewport=page.getViewport({scale:4});
  const target=doc.canvasFactory.create(Math.ceil(viewport.width),Math.ceil(viewport.height));
  await page.render({canvasContext:target.context,viewport}).promise;
  const pixels=target.context.getImageData(1300,800,540,190).data;
  let dark=0;
  for(let i=0;i<pixels.length;i+=4)if(pixels[i]<70)dark++;
  assert(dark>10000 && dark<40000,"visible Arabic ink area at 400%: "+dark);
  // Fixed reference is A4 landscape with 8 mm margins and a 700 mm high model.
  const factor=4*72/25.4,scale=194/700,left=(297-1040*.8*scale)/2;
  const pixel=(x,y)=>Array.from(target.context.getImageData(Math.floor((left+(x+20)*scale)*factor),Math.floor((8+y*scale)*factor),1,1).data).slice(0,3);
  const check=(x,y,expected)=>{
    const actual=pixel(x,y);
    console.log(x,y,actual);
    assert(actual.every((c,i)=>Math.abs(c-expected[i])<25));
  };
  check(550,350,[22,163,74]);
  check(550,400,[22,163,74]);
  check(550,450,[249,115,22]);
  check(600,320,[190,208,249]);
  check(830,350,[255,255,255]);
  check(780,350,[220,38,38]);
  console.log("PASS mixed ink at 4x, partial viewport, Arabic search, bytes",mixed.length);
}finally{await task.destroy()}

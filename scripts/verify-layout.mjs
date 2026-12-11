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
    const {data,width,height}=await new Promise(resolve=>page.objs.get(id,resolve));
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

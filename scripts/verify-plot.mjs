import fs from "node:fs";
import assert from "node:assert/strict";
import {getDocument,OPS} from "pdfjs-dist/legacy/build/pdf.mjs";

// Independent of plotLayout: measure the coloured ink in the final PDF image
// using its physical placement matrix, not the dimensions of the preview.
for(const [format,pw,ph,scale] of [["A4",297,210,3],["A3",297,420,2]]){
  const task=getDocument({data:new Uint8Array(fs.readFileSync(".wrangler/plot-"+format+".pdf"))});
  try{
    const doc=await task.promise;
    assert.equal(doc.numPages,1);
    const page=await doc.getPage(1);
    const mm=25.4/72;
    assert(Math.abs(page.view[2]*mm-pw)<.01 && Math.abs(page.view[3]*mm-ph)<.01);
    assert((await page.getTextContent()).items.some(item=>item.str==="مخطط"));
    const ops=await page.getOperatorList();
    const [sx,,,sy]=ops.argsArray[ops.fnArray.indexOf(OPS.transform)];
    const id=ops.argsArray[ops.fnArray.indexOf(OPS.paintImageXObject)][0];
    const {data,width,height}=await new Promise(resolve=>page.objs.get(id,resolve));
    assert.equal(data.length,width*height*3);
    const blue=(x,y)=>{
      const i=(y*width+x)*3;
      return data[i+2]-data[i]>60;
    };
    const row=Math.floor(height/2),col=Math.floor(width/2);
    let first=0,last=width-1,top=0,bottom=height-1;
    while(first<width && !blue(first,row))first++;
    while(last>=0 && !blue(last,row))last--;
    while(top<height && !blue(col,top))top++;
    while(bottom>=0 && !blue(col,bottom))bottom--;
    assert(!blue(col,row));
    const measured=(last-first+1)*sx*mm/width;
    const vertical=(bottom-top+1)*sy*mm/height;
    console.log(format,{measured,vertical,scale});
    assert(Math.abs(measured-480/scale)<.2);
    assert(Math.abs(vertical-300/scale)<.2);
  }finally{await task.destroy()}
}

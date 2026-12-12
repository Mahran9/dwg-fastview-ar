import assert from "node:assert/strict";
import test from "node:test";
import DxfParser from "dxf-parser";
import {blockDxf} from "../src/cad/blockDxf.ts";
import {build} from "esbuild";

const {outputFiles:[reader]}=await build({
  stdin:{contents:'export {readDxfText} from "./src/utils/cad/dxfReader.ts"; export {cleanCadText} from "./src/utils/cad/displayList.ts";',resolveDir:process.cwd()},
  bundle:true,write:false,format:"esm",
});
const {readDxfText,cleanCadText}=await import("data:text/javascript;base64,"+Buffer.from(reader.text).toString("base64"));

const layers=[{id:"0",name:"0"},{id:"notes",name:"تعليقات"}];
const text={
  type:"mtext",layerId:"notes",color:"#101a29",points:[{x:.6,y:.4}],
  text:"مَدْخَل CAD-42",
  textStyle:{height:20,angle:30,align:"center"},
};
const close=(actual,expected)=>assert(Math.abs(actual-expected)<1e-9);

test("independent DXF parser reads UTF-8 TEXT baseline and MTEXT reference box in mm, cm and m",()=>{
  for(const [unit,factor,code] of [["mm",1,4],["cm",10,5],["m",1000,6]]){
    for(const [align,attachment] of [["left",1],["center",2],["right",3]]){
      const paragraph={...text,text:"وصف العربية {A}\n\n"+String.raw`Level 02 \\P`,textStyle:{...text.textStyle,align,paragraph:{width:200,spacing:1.5}}};
      const dxf=blockDxf([{...text,textStyle:{...text.textStyle,align}},paragraph],[],layers,unit);
      const parsed=new DxfParser().parseSync(dxf);
      const [label,body]=parsed.entities;
      assert.equal(parsed.header.$INSUNITS,code);
      assert.equal(label.type,"TEXT");
      assert.equal(label.text,text.text);
      assert.equal(label.layer,"تعليقات");
      assert.equal(label.halign,attachment-1);
      close(label.startPoint.x,100/factor);
      close(label.startPoint.y,70/factor);
      if(attachment>1)close(label.endPoint.x,100/factor);
      close(label.textHeight,20/factor);
      close(label.rotation,30);
      assert.equal(body.type,"MTEXT");
      assert.equal(body.attachmentPoint,attachment);
      close(body.position.x,(90+(attachment-1)*100*Math.sqrt(3)/2)/factor);
      close(body.position.y,(70+20*Math.sqrt(3)/2+(attachment-1)*50)/factor);
      close(body.width,200/factor);
      close(body.directionVector.x,Math.sqrt(3)/2);
      assert.equal(cleanCadText(body.text),paragraph.text);
      close(readDxfText(dxf).parsed.entities[1].lineSpacing,.9);
    }
  }
});

test("DXF keeps Arabic words, mixed identifiers and line breaks in logical order",()=>{
  const plain="خارج النافذة";
  const mixed="خَارِجُ النَّافِذَةِ CAD-42";
  const multiline="مدخل شمالي 120\nمخرج جنوبي 250";
  const cases=[[plain,false],[plain,true],[mixed,false],[mixed,true],[multiline,true]];
  const entities=cases.map(([value,paragraph])=>({
    ...text,text:value,textStyle:{...text.textStyle,...(paragraph?{paragraph:{width:440,spacing:1.5}}:{})},
  }));
  const file=blockDxf(entities,[],layers,"mm");
  for(const parsed of [readDxfText(file).parsed,new DxfParser().parseSync(file)]){
    assert.equal(parsed.header.$INSUNITS,4);
    assert.deepEqual(parsed.entities.map(e=>e.type),["TEXT","MTEXT","TEXT","MTEXT","MTEXT"]);
    assert.deepEqual(parsed.entities.map(e=>cleanCadText(e.text)),cases.map(([value])=>value));
  }
});

test("long MTEXT groups reassemble and invalid styled text rejects the whole file",()=>{
  const paragraph={...text,text:"مدخل A-42 ".repeat(70)+"نهاية",textStyle:{...text.textStyle,paragraph:{width:200,spacing:1.5}}};
  const dxf=blockDxf([paragraph],[],layers,"mm");
  // dxf-parser trims each group's value before reassembling it.
  assert.equal(new DxfParser().parseSync(dxf).entities[0].type,"MTEXT");
  assert.equal(readDxfText(dxf).parsed.entities[0].text,paragraph.text);
  for(const invalid of [{...text,textStyle:undefined},{...text,text:"%%d"},{...text,text:"^I"},{...text,text:"م".repeat(128)},{...text,points:[]}]){
    assert.throws(()=>blockDxf([text,invalid],[],layers,"mm"),/dxf-text/);
  }
  assert.throws(()=>blockDxf([text],[],layers,"unitless"),/units/);
});

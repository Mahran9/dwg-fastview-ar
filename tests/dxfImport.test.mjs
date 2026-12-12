import {blockDxf} from "../src/cad/blockDxf.ts";
import {makeHatch,hatchGeometry} from "../src/cad/solidHatch.ts";
import {createDrawingDocument,setDrawingUnits,updateDrawingFromStage,projectDrawing,modifyDrawing} from "../src/cad/drawingDocument.ts";
import assert from "node:assert/strict";
import test from "node:test";
import Module from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const { outputFiles } = buildSync({
  stdin: {
    contents: `export { buildDisplayList } from "./src/utils/cad/displayList.ts";
      export { computeHatchNetArea, parseDxfContent } from "./src/utils/dxfParser.ts";
      export { checkDxfSize, checkDxfText, checkDxfExpansion, DXF_MAX_BYTES } from "./src/utils/cad/dxfImportPolicy.ts";
      export { decodeDxfBuffer } from "./src/claude_merged/utils/dxfDecode.ts";`,
    resolveDir: root,
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
});
const bundled = new Module(fileURLToPath(new URL("dxf-test-bundle.cjs", import.meta.url)));
bundled._compile(outputFiles[0].text, bundled.filename ?? bundled.id);
const { buildDisplayList, computeHatchNetArea, parseDxfContent, checkDxfSize, checkDxfText, checkDxfExpansion, DXF_MAX_BYTES, decodeDxfBuffer } = bundled.exports;

const line = [0, "LINE", 8, "0", 10, 0, 20, 0, 11, 1000, 21, 500];
const circle = [0, "CIRCLE", 8, "0", 10, 250, 20, 250, 40, 100];
const arc = [0, "ARC", 10, 5, 20, 5, 40, 2, 50, 0, 51, 90];
const polyline = [0, "LWPOLYLINE", 90, 3, 70, 1, 10, 0, 20, 0, 10, 50, 20, 0, 42, 0.5, 10, 50, 20, 50];
const label = [0, "TEXT", 10, 200, 20, 50, 40, 12, 1, "مخطط تجريبي"];
const insert = [0, "INSERT", 2, "sample", 10, 10, 20, 10];
const header = (...entries) => [0, "SECTION", 2, "HEADER", ...entries, 0, "ENDSEC"];
const dxf = (entities, { extra = [], end = [0, "ENDSEC", 0, "EOF"], newline = "\n" } = {}) =>
  [...extra, 0, "SECTION", 2, "ENTITIES", ...entities, ...end].join(newline);
const block = (name, entities) => [0, "BLOCK", 2, name, 70, 0, 10, 0, 20, 0, ...entities, 0, "ENDBLK"];
const blocks = (...definitions) => [0, "SECTION", 2, "BLOCKS", ...definitions.flat(), 0, "ENDSEC"];
const fails = (code) => (error) => error.code === code;

for (const [description, input, count] of [
  ["standalone LINE", dxf(line), 1],
  ["CIRCLE", dxf(circle), 1],
  ["ARC", dxf(arc), 1],
  ["closed polyline with bulge", dxf(polyline), 1],
  ["Arabic TEXT", dxf([...line, ...label]), 2],
  ["CRLF line endings", dxf([...line, ...circle], { newline: "\r\n" }), 2],
  ["UTF-8 BOM and a leading comment", "\uFEFF999\nSample Drawing\n" + dxf(line), 1],
  ["signed decimal and exponent coordinates", dxf([0, "LINE", 10, "+.5", 20, "-0.15", 11, "1.2E2", 21, "1e-3"]), 1],
  ["millimetre header", dxf(line, { extra: header(9, "$ACADVER", 1, "AC1015", 9, "$INSUNITS", 70, 4) }), 1],
  ["valid block insertion", dxf(insert, { extra: blocks(block("sample", line)) }), 1],
  ["nested block insertion", dxf(insert, { extra: blocks(block("sample", [0, "INSERT", 2, "leaf", 10, 0, 20, 0]), block("leaf", circle)) }), 1],
]) {
  test("reads " + description, () => {
    const result = parseDxfContent(input);
    assert.equal(result.loadReport.entityCount, count);
    assert.equal(result.loadReport.truncated, false);
  });
}

test("decodes a legacy Windows Arabic code page without replacing a valid label", () => {
  const input = dxf([...line, 0, "TEXT", 10, 0, 20, 0, 40, 2, 1, "\xE3"], {
    extra: header(9, "$ACADVER", 1, "AC1015", 9, "$DWGCODEPAGE", 3, "ANSI_1256"),
  });
  const decoded = decodeDxfBuffer(Buffer.from(input, "latin1"));
  assert.equal(decoded.encoding, "windows-1256");
  assert.equal(parseDxfContent(decoded.text).parsedData.entities[1].text, "م");
});

test("reports an unsupported entity without dropping a supported neighbor", () => {
  const result = parseDxfContent(dxf([...line, 0, "IMAGE", 10, 0, 20, 0]));
  assert.equal(result.parsedData.entities.length, 1);
  assert.equal(result.loadReport.unsupported.IMAGE, 1);
});

test("reports an incomplete line without attaching it to its neighbor", () => {
  const result = parseDxfContent(dxf([...line, 0, "LINE", 10, 2, 20, 5]));
  assert.equal(result.parsedData.entities.length, 1);
  assert.equal(result.loadReport.skipped.LINE, 1);
});

test("reports a missing EOF while retaining complete entities", () => {
  const result = parseDxfContent(dxf(line, { end: [0, "ENDSEC"] }));
  assert.equal(result.parsedData.entities.length, 1);
  assert.equal(result.loadReport.truncated, true);
});

const cases = [
  ["unrelated text", "plain text", "format"],
  ["missing ENTITIES section", header(9, "$ACADVER", 1, "AC1015").join("\n"), "format"],
  ["empty drawing", dxf([]), "no-geometry"],
  ["only unsupported records", dxf([0, "IMAGE", 10, 0, 20, 0]), "no-geometry"],
  ["invalid coordinate", dxf([0, "LINE", 10, "not a number", 20, 0, 11, 1, 21, 1]), "numeric"],
  ["non-finite coordinate", dxf([0, "LINE", 10, "1e999", 20, 0, 11, 1, 21, 1]), "numeric"],
  ["coordinate above range", dxf([0, "LINE", 10, "1e13", 20, 0, 11, 1, 21, 1]), "numeric"],
  ["record line beyond the size limit", dxf([0, "TEXT", 1, "A".repeat(65_537)]), "complexity"],
  ["circular block definition", dxf(insert, { extra: blocks(block("sample", insert)) }), "blocks"],
  ["block array beyond the limit", dxf([...insert, 70, 51, 71, 51], { extra: blocks(block("sample", line)) }), "blocks"],
];
for (const [description, input, code] of cases) {
  test("rejects " + description, () => assert.throws(() => parseDxfContent(input), fails(code)));
}

test("enforces byte, record and aggregate expansion budgets", () => {
  assert.throws(() => checkDxfSize(0), fails("empty"));
  assert.throws(() => checkDxfSize(DXF_MAX_BYTES + 1), fails("size"));
  assert.doesNotThrow(() => checkDxfSize(DXF_MAX_BYTES));
  assert.throws(() => checkDxfText("0\nSECTION\n2\nENTITIES\n" + "0\nPOINT\n".repeat(100_001)), fails("complexity"));
  assert.throws(() => checkDxfExpansion({
    entities: [{ type: "INSERT", name: "grid", rowCount: 50, columnCount: 50 }],
    blocks: { grid: { entities: Array.from({ length: 5 }, () => ({ type: "CIRCLE" })) } },
  }), fails("complexity"));
});

const stage=(x,y)=>({x:x/1000,y:y/700});
const paintLayers=[{id:"0",name:"0"},{id:"a",name:"تشطيب"}];
const mask={...makeHatch([
  {type:"circle",points:[stage(500,350),stage(530,350)]},
  {type:"rect",points:[stage(200,200),stage(800,500)]},
  {type:"rect",points:[stage(490,340),stage(510,360)]},
  {type:"rect",points:[stage(300,300),stage(350,350)]}
],"#2563eb",65),layerId:"a"};
const closeTo=(a,b)=>assert(Math.abs(a-b)<1e-8,a+" vs "+b);
for(const [unit,factor,code] of [["mm",1,4],["cm",10,5],["m",1000,6]]) {
  test("HATCH round trip with unordered islands, color, opacity and pitch in "+unit,()=>{
    const stripe={...mask,hatch:{...mask.hatch,lines:{angle:105,spacing:30}}};
    const result=parseDxfContent(blockDxf([mask,stripe],[],paintLayers,unit)).parsedData;
    assert.equal(result.header.$INSUNITS,code);
    assert.equal(result.entities.length,2);
    for(const e of result.entities){
      assert.equal(e.layer,"تشطيب");
      assert.equal(e.trueColor,0x2563eb);
      assert.equal(Math.round(e.opacity*100),65);
      const metrics=computeHatchNetArea(e.boundaryPaths);
      assert.equal(metrics.holeCount,2);
      closeTo(metrics.netArea,hatchGeometry(mask.points,mask.hatch,unit).area);
      closeTo(metrics.netArea,(180000-900*Math.PI+400-2500)/factor**2);
    }
    const list=buildDisplayList(result);
    assert.equal(list.prims.filter(p=>p.kind==="fill").length,4);
    assert.equal(list.patterns[0].loops.length,4);
    const [family]=list.patterns[0].lines;
    closeTo(family.angle,105);
    closeTo(family.base.x,0);
    closeTo(family.base.y,0);
    closeTo(Math.hypot(family.offset.x,family.offset.y),30/factor);
    closeTo(family.offset.x*Math.cos(105*Math.PI/180)+family.offset.y*Math.sin(105*Math.PI/180),0);
  });
}
test("QCAD's uncached dimension displays the measurement from its definition points",()=>{
  const emptyLayout=[0,"SECTION",2,"OBJECTS",0,"LAYOUT",14,"1e20",15,"-1e20",0,"ENDSEC"];
  const emptyPaper=header(9,"$PEXTMIN",10,"1e20",9,"$PEXTMAX",10,"-1e20");
  const file=dxf([0,"DIMENSION",8,"0",70,160,42,-1,10,-500,20,-300,13,-500,23,0,14,500,24,0],
    {extra:[...emptyPaper,...emptyLayout]});
  const {parsedData}=parseDxfContent(file);
  assert.equal(parsedData.entities[0].actualMeasurement,undefined);
  assert.equal(buildDisplayList(parsedData).texts[0].text,"1000");
  assert.throws(()=>checkDxfText(dxf([0,"LINE",10,"1e20",20,0,11,1,21,1])),{code:"numeric"});
});

test("independent DXF fixture with a full circular edge and polygon opening",()=>{
  const text=dxf([0,"HATCH",8,"0",2,"SOLID",70,1,71,0,91,2,
    92,1,93,1,72,2,10,0,20,0,40,10,50,0,51,360,73,1,97,0,
    92,18,72,0,73,1,93,3,10,0,20,0,10,3,20,0,10,0,20,4,97,0,75,0,76,1,98,0]);
  const [entity]=parseDxfContent(text).parsedData.entities;
  const metrics=computeHatchNetArea(entity.boundaryPaths);
  closeTo(metrics.netArea,100*Math.PI-6);
  assert.equal(metrics.holeCount,1);
});
test("HATCH rejects invalid rings and excessive expanded geometry before serialization",()=>{
  const write=elements=>blockDxf(elements,[],paintLayers,"mm");
  assert.throws(()=>write([{...mask,hatch:{...mask.hatch,loops:[2]}}]),/hatch/);
  assert.throws(()=>write([{...mask,points:Array(1025).fill(stage(1,2)),hatch:{loops:[1025],opacity:50}}]),/hatch/);
  const circles=makeHatch(Array.from({length:64},(_,i)=>({type:"circle",points:[stage(i*10,1),stage(i*10+1,1)]})),"#ffffff",90);
  assert.throws(()=>write(Array(123).fill(circles)),fails("complexity"));
});

test("transformed HATCH keeps its anchor, angle, pitch and net area in exported DXF",()=>{
  const base=setDrawingUnits(createDrawingDocument("transforms"),"cm");
  const stripe={...mask,layerId:"0",hatch:{...mask.hatch,lines:{angle:30,spacing:15}}};
  let doc=updateDrawingFromStage(base,"stripe",()=>[stripe]);
  const pivot={x:0,y:0};
  for(const cmd of [{type:"rotate",pivot,amount:45},{type:"mirror",start:pivot,end:{x:1,y:0}},{type:"scale",pivot,amount:2},{type:"move",delta:{x:0.01,y:0.02}}]){
    doc=modifyDrawing(doc,doc.revision,new Set(["stripe:0"]),cmd,"change");
  }
  const elements=projectDrawing(doc);
  const [e]=parseDxfContent(blockDxf(elements,[],paintLayers,"cm")).parsedData.entities;
  const [family]=e.definitionLines;
  closeTo(family.angle,105);
  closeTo(Math.hypot(family.offset.x,family.offset.y),3);
  closeTo(family.base.x,(elements[0].points[0].x-.5)*100);
  closeTo(family.base.y,(.5-elements[0].points[0].y)*70);
  closeTo(computeHatchNetArea(e.boundaryPaths).netArea,4*hatchGeometry(mask.points,mask.hatch,"cm").area);
});

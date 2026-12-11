import test from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { makePlotPdf } from "../src/utils/cad/searchablePdf.ts";

async function extract(lines) {
  const height=lines.length*20+30;
  const labels=lines.map((text,i)=>({text,x:10,y:15+20*i,width:250,height:12,angle:0}));
  const file=await makePlotPdf(300,height,new Uint8Array(900*height),labels);
  const task=getDocument({data:new Uint8Array(await file.arrayBuffer())});
  try {
    const page=await (await task.promise).getPage(1);
    const content=await page.getTextContent();
    return content.items.map(item=>item.str).join("");
  } finally {await task.destroy();}
}

test("search layer retains Arabic marks, identifiers and mixed numbers in logical order",async()=>{
  const lines=["مِقْطَعٌ عَرَبِيّ (CAD-57) ١٢","CAD-42 (مِقْطَعٌ عَرَبِيّ) 2026",
    "مخطط الدور الأرضي (ABC) ١٢ / ٤٥ المبنى رقم 99 - المستوى الثاني خطوط الحديقة والنوافذ والأبواب الخارجية"];
  assert.equal(await extract(lines),lines.join(""));
});

test("Unicode code tables roll over without dropping labels or interpreting PDF syntax",async()=>{
  const lines=Array.from({length:110},(_,i)=>`ID (${i}) / غرفة`);
  assert.equal(await extract(lines),lines.join(""));
});

test("invalid raster dimensions cannot produce a corrupt download",async()=>{
  await assert.rejects(makePlotPdf(3,2,new Uint8Array(2),[]),/Invalid page/);
});

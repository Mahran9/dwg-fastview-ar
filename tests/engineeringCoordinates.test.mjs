import assert from "node:assert/strict";
import test from "node:test";
import { parseEngineeringLine, stageToEngineering } from "../src/cad/engineeringCoordinates.ts";

test("absolute and relative lines use Cartesian coordinates and stable physical dimensions", () => {
  const absolute = parseEngineeringLine("10,-20", "310,380", "mm");
  assert.deepEqual(parseEngineeringLine("١٠،−٢٠", "@۳۰۰،۴۰۰٫۰", "mm"), absolute);
  assert.deepEqual(parseEngineeringLine("1,-2", "@30,40", "cm").end, absolute.end);
  assert.equal(absolute.length, 500);
  const end = stageToEngineering(absolute.end, "m");
  assert.ok(Math.abs(end.x - 0.31) < 1e-12 && Math.abs(end.y - 0.38) < 1e-12);
});

test("invalid, coincident and unrepresentable coordinates do not create geometry", () => {
  for (const [start, end] of [["@0,0", "1,1"], ["0,0", "0,0"], ["0,0", "1e309,0"], ["0,0", "1,2,3"], ["0,0", "1e10,0"], ["0,0", "@,2"]]) {
    assert.equal(parseEngineeringLine(start, end, "mm"), null);
  }
});

test("no guessed coordinates or scale, including incomplete Arabic input",()=>{
  for(const text of ["","١،","،٣","@١،","١٢ سم،٢","1e,0","1,?","1..2,0","NaN,0","0,Infinity"]){
    assert.equal(parseEngineeringLine("0,0",text,"cm"),null,text);
  }
  for(const unit of [undefined,"unitless","ft"]) assert.equal(parseEngineeringLine("0,0","3,4",unit),null);
});
test("known 5 m diagonal survives coordinate conversion within 1e-9 mm",()=>{
  for(const [unit,k] of [["mm",1],["cm",10],["m",1000]]){
    const line=parseEngineeringLine("0,0",3000/k+","+4000/k,unit);
    const end=stageToEngineering(line.end,unit);
    assert.ok(Math.abs(line.length*k-5000)<=1e-9);
    assert.ok(Math.abs(end.x*k-3000)<=1e-9 && Math.abs(end.y*k-4000)<=1e-9);
  }
});

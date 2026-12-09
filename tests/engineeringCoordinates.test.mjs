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

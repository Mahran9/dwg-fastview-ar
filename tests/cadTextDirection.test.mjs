import assert from "node:assert/strict";
import test from "node:test";
import { cadTextDirection } from "../src/utils/cad/cadTextDirection.ts";

test("uses the first strong Arabic or Latin letter for mixed DXF text", () => {
  assert.equal(cadTextDirection("2026: مِقْطَعٌ (CAD-42)"), "rtl");
  assert.equal(cadTextDirection("CAD-42 (مِقْطَعٌ) 2026"), "ltr");
  assert.equal(cadTextDirection("(١٢.٥) طُولٌ"), "rtl");
  assert.equal(cadTextDirection("1250 mm"), "ltr");
});

test("respects explicit direction marks and defaults numeric labels to LTR", () => {
  assert.equal(cadTextDirection("\u200eالعربية"), "ltr");
  assert.equal(cadTextDirection("\u200fCAD"), "rtl");
  assert.equal(cadTextDirection("\u061c1250"), "rtl");
  assert.equal(cadTextDirection("(1000/50)"), "ltr");
});

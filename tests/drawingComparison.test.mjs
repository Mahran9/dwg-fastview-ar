import assert from "node:assert/strict";
import test from "node:test";
import { compareDrawingRevisions } from "../src/cad/drawingComparison.ts";
import { createDrawingDocument, createDrawingLine } from "../src/cad/drawingDocument.ts";
import { engineeringToStage } from "../src/cad/engineeringCoordinates.ts";
import { decodeDrawingSnapshot, encodeDrawingSnapshot } from "../src/cad/drawingSnapshot.ts";

const line = (id, x1, y1, x2, y2) => createDrawingLine(
  id, engineeringToStage({ x: x1, y: y1 }, "mm"), engineeringToStage({ x: x2, y: y2 }, "mm"),
);
const document = { ...createDrawingDocument("comparison-reference"), units: "mm" };
test("rectangles compare all four corners, dimensions and alternate diagonals", () => {
  const drawing = (...coords) => ({ ...document, entities: [{ ...line("box", ...coords), type: "rect" }] });
  const base = drawing(0, 0, 100, 50);
  const compare = (...coords) => compareDrawingRevisions(base, drawing(...coords), 0.25);
  assert.equal(compare(100, 0, 0, 50).unchanged, 1);
  assert.equal(compare(100, 50, 0, 0).unchanged, 1);
  const [change] = compare(3, 0, 100, 54).modified;
  assert(Math.abs(change.cornerDeltaMm - 5) < 1e-9);
  assert(Math.abs(change.widthDeltaMm + 3) < 1e-9);
  assert(Math.abs(change.heightDeltaMm - 4) < 1e-9);
  assert.equal(compare(-0.2, 0, 100.2, 50).modified.length, 1);
  assert.equal(compare(0.1, 0, 100.1, 50).unchanged, 1);
  assert.deepEqual(compare(0, 0, 0, 50), { ok: false, reason: "geometry" });
});
const original = {
  ...document,
  revision: 8,
  entities: [
    line("reversed", 0, 0, 1000, 0),
    line("removed", 0, 50, 500, 50),
    line("extended", 0, 100, 500, 100),
    line("within", 0, 150, 500, 150),
  ],
};
const revised = {
  ...document,
  revision: 11,
  units: "cm",
  entities: [
    line("extended", 0, 100, 510, 100),
    line("added", 0, 200, 500, 200),
    line("within", 0, 150, 500.125, 150),
    line("reversed", 1000, 0, 0, 0),
  ],
};
const archive = drawing => encodeDrawingSnapshot({
  document: drawing,
  sheet: { createdAt: "2026-12-12T00:00:00Z", measurementPins: [], markups: [] },
});

test("native reference revisions preserve evidence and classify the expected changes", () => {
  const before = decodeDrawingSnapshot(archive(original)).document;
  const after = decodeDrawingSnapshot(archive(revised)).document;
  const result = compareDrawingRevisions(before, after, 0.25);
  assert.equal(result.ok, true);
  assert.deepEqual(result.added.map(line => line.id), ["added"]);
  assert.deepEqual(result.removed.map(line => line.id), ["removed"]);
  assert.deepEqual(result.modified.map(item => item.before.id), ["extended"]);
  assert.equal(result.unchanged, 2);
  assert(Math.abs(result.modified[0].endpointDeltaMm - 10) < 1e-9);
  assert.equal(result.modified[0].propertiesChanged, false);
  assert.equal(archive(before), archive(original));
  assert.equal(archive(after), archive(revised));
});

test("reports exact property changes even when the endpoints match", () => {
  const layer = { id: "walls", name: "جدران" };
  const before = { ...document, layers: [...document.layers, layer], entities: [{ ...original.entities[0], layerId: layer.id }] };
  const after = { ...before, layers: [...document.layers, { ...layer, visible: false }] };
  const result = compareDrawingRevisions(before, after, 0.25);
  assert.equal(result.ok, true);
  assert.equal(result.modified[0].propertiesChanged, true);
  assert.equal(result.modified[0].endpointDeltaMm, 0);
});

test("rejects missing reference, units, tolerance, unsupported elements and invalid geometry", () => {
  for (const [after, tolerance, reason] of [
    [{ ...revised, id: "independent-model" }, 0.25, "reference"],
    [{ ...revised, units: "unitless" }, 0.25, "units"],
    [revised, 0, "tolerance"],
    [revised, Infinity, "tolerance"],
    [{ ...revised, entities: [{ ...revised.entities[0], type: "ellipse" }] }, 0.25, "unsupported"],
    [{ ...revised, entities: [revised.entities[0], revised.entities[0]] }, 0.25, "geometry"],
    [{ ...revised, entities: [{ ...revised.entities[0], points: [{ x: NaN, y: 0 }, { x: 1, y: 1 }] }] }, 0.25, "geometry"],
  ]) {
    assert.deepEqual(compareDrawingRevisions(original, after, tolerance), { ok: false, reason });
  }
});

test("arc direction wraps at north of the positive X axis while sweep retains major arcs", () => {
  const arc = (start, end, length = 50) => {
    const point = (angle, radius) => {
      const radians = angle * Math.PI / 180;
      const stage = engineeringToStage({ x: radius * Math.cos(radians), y: radius * Math.sin(radians) }, "mm");
      return { x: stage.x, y: -stage.y };
    };
    const points = [point(0, 0), point(start, 50), point(end, length)];
    return { ...document, entities: [{ ...original.entities[0], type: "arc", points }] };
  };
  const base = arc(350, 10);
  const [change] = compareDrawingRevisions(base, arc(10, 280), 0.25).modified;
  assert(Math.abs(change.startDelta * 180 / Math.PI - 20) < 1e-9);
  assert(Math.abs(change.sweepDelta * 180 / Math.PI - 250) < 1e-9);
  assert.equal(compareDrawingRevisions(base, arc(350, 10, 80), 0.25).unchanged, 1);
  assert.equal(compareDrawingRevisions(base, arc(350, 10.1), 0.25).unchanged, 1);
  assert.equal(compareDrawingRevisions(base, arc(350, 10.1), 0.05).modified.length, 1);
  assert.equal(compareDrawingRevisions(base, arc(0, 0), 0.25).reason, "geometry");
  assert.equal(compareDrawingRevisions(base, arc(0, 90, 0), 0.25).reason, "geometry");
});

test("compares mixed revisions and measures circle center displacement and signed radius change", () => {
  const circle = (...args) => ({ ...line(...args), type: "circle" });
  const fixed = line("fixed", 0, 0, 100, 0);
  const before = { ...original, entities: [
    fixed,
    circle("moved", 0, 0, 25, 0),
    circle("rotated-rim", 0, 0, 25, 0),
    circle("removed-circle", 0, 0, 10, 0),
    circle("resized", 0, 0, 25, 0),
  ] };
  const after = { ...revised, entities: [
    fixed,
    circle("moved", 3, 4, 23, 4),
    circle("rotated-rim", 0, 0, 0, 25),
    circle("added-circle", 0, 0, 10, 0),
    circle("resized", 0, 0, 26, 0),
  ] };
  const result = compareDrawingRevisions(
    decodeDrawingSnapshot(archive(before)).document,
    decodeDrawingSnapshot(archive(after)).document,
    0.25,
  );
  assert.equal(result.ok, true);
  assert.equal(result.unchanged, 2);
  assert.deepEqual(result.added.map(entity => entity.id), ["added-circle"]);
  assert.deepEqual(result.removed.map(entity => entity.id), ["removed-circle"]);
  assert.deepEqual(result.modified.map(change => change.kind), ["circle", "circle"]);
  const [moved, resized] = result.modified;
  assert(Math.abs(moved.centerDeltaMm - 5) < 1e-9);
  assert(Math.abs(moved.radiusDeltaMm + 5) < 1e-9);
  assert.equal(resized.centerDeltaMm, 0);
  assert(Math.abs(resized.radiusDeltaMm - 1) < 1e-9);
});

const pathDrawing = coords => ({ ...document, entities: [{ ...line("path",0,0,1,1), type:"polyline",
  points: coords.map(([x,y])=>engineeringToStage({x,y},"mm")) }] });
const A=[0,0], B=[30,0], C=[30,40];
const paths = (a,b,tol=0.25) => compareDrawingRevisions(pathDrawing(a),pathDrawing(b),tol);

test("polyline closing adds the closing edge even with a large tolerance",()=>{
  const [change]=paths([A,B,C],[A,B,C,A],100).modified;
  assert.equal(change.closureChanged,true);
  assert.equal(change.vertexDeltaMm,0);
  assert.ok(Math.abs(change.lengthDeltaMm-50)<1e-8);
  assert.equal(change.after.path.vertices.length,3);
  assert.equal(paths([A,B,C,A],[C,B,A]).modified[0].closureChanged,true);
});
test("open reversal and closed cyclic reversal preserve geometry, open rotation does not",()=>{
  assert.equal(paths([A,B,C],[C,B,A]).unchanged,1);
  assert.equal(paths([A,B,C,A],[B,A,C,B]).unchanged,1);
  assert.equal(paths([A,B,C],[B,C,A]).modified.length,1);
});
test("interior shift, tolerance, insertion and invalid vertices",()=>{
  assert.ok(Math.abs(paths([A,B,C],[A,[33,4],C]).modified[0].vertexDeltaMm-5)<1e-8);
  assert.equal(paths([A,B,C],[A,[30.01,0],C]).unchanged,1);
  assert.equal(paths([A,B,C],[A,[15,0],B,C]).modified[0].vertexDeltaMm,null);
  for(const bad of [[A,B,B,C],[A,B,A],[A,B,[NaN,2]]]) assert.equal(paths([A,B,C],bad).reason,"geometry");
});

import assert from "node:assert/strict";
import test from "node:test";
import { breakLine, connectCorner, joinPaths } from "../src/cad/lineConnections.ts";
import { applyPrecisionEdit, createDrawingDocument, editDrawingLayers, redoDrawing, undoDrawing, updateDrawingFromStage } from "../src/cad/drawingDocument.ts";
import { engineeringToStage, stageToEngineering } from "../src/cad/engineeringCoordinates.ts";

const p = (x, y) => ({ x, y });
const a = [p(0, 0), p(10, 0)], b = [p(0, 0), p(0, 10)];
const picks = [p(6, 0), p(0, 6)];
const rounded = (points) => points.map(({ x, y }) => [Number(x.toFixed(8)), Number(y.toFixed(8))]);

test("fillet is tangent and chamfer has equal setbacks at a 90-degree corner", () => {
  const fillet = connectCorner("fillet", a, b, picks, 2);
  assert.deepEqual(rounded(fillet.connector), [[2, 2], [0, 2], [2, 0]]);
  assert.deepEqual(rounded(fillet.firstLine), [[2, 0], [10, 0]]);
  assert.deepEqual(rounded(fillet.secondLine), [[0, 2], [0, 10]]);
  assert.deepEqual(rounded(connectCorner("chamfer", a, b, picks, 2).connector), [[2, 0], [0, 2]]);
});

test("oblique fillet remains tangent and rejects parallel, out-of-range and degenerate corners", () => {
  const oblique = [p(0, 0), p(8, 8)];
  const result = connectCorner("fillet", a, oblique, [p(6, 0), p(5, 5)], 1);
  assert.ok(result);
  const [center, s, e] = result.connector;
  assert.ok(Math.abs(Math.hypot(s.x - center.x, s.y - center.y) - 1) < 1e-9);
  assert.ok(Math.abs(Math.hypot(e.x - center.x, e.y - center.y) - 1) < 1e-9);
  assert.ok(Math.abs(e.x - center.x) < 1e-9);
  assert.equal(connectCorner("fillet", a, oblique, picks, 9), null);
  assert.equal(connectCorner("chamfer", a, [p(0, 1), p(0, 10)], picks, 2), null);
  assert.equal(connectCorner("chamfer", a, [...a].reverse(), picks, 2), null);
});

test("break projects onto the segment and join reverses paths safely at one endpoint", () => {
  assert.deepEqual(breakLine(a, p(4, 0.1)), p(4, 0));
  assert.equal(breakLine(a, a[0]), null);
  assert.deepEqual(joinPaths(a, b, 1e-6), [p(10, 0), p(0, 0), p(0, 10)]);
  assert.equal(joinPaths(a, [p(0, 0), p(3, 0)], 1e-6), null);
  assert.equal(joinPaths(a, [p(0, 1), p(0, 5)], 1e-6), null);
});

test("corner, break and join commit atomically and retain the source layer", () => {
  let doc = createDrawingDocument("connection");
  const append = (document, id, points) => updateDrawingFromStage(document, "create", (previous) => [
    ...previous, { id, type: "line", color: "#0d9488", points: points.map((point) => engineeringToStage(point, "mm")) },
  ]);
  doc = editDrawingLayers(doc, { type: "add", id: "walls", name: "Walls" });
  doc = append(doc, "first", a);
  doc = append(doc, "second", b);
  const command = { type: "fillet", firstId: "first", secondId: "second", firstPick: engineeringToStage(picks[0], "mm"), secondPick: engineeringToStage(picks[1], "mm"), size: 2 };
  const fillet = applyPrecisionEdit(doc, doc.revision, command, "corner");
  assert.equal(fillet.entities[2].type, "arc");
  assert.ok(fillet.entities.every(({ layerId }) => layerId === "walls"));
  assert.deepEqual(undoDrawing(fillet).entities, doc.entities);
  assert.deepEqual(redoDrawing(undoDrawing(fillet)).entities, fillet.entities);
  const split = applyPrecisionEdit(doc, doc.revision, { type: "break", targetId: "first", pick: engineeringToStage(p(4, 0), "mm") }, "split");
  assert.equal(split.entities.length, 3);
  assert.deepEqual(split.entities[0].points[1], split.entities[1].points[0]);
  const joined = applyPrecisionEdit(split, split.revision, { type: "join", firstId: "first", secondId: "split" }, "join");
  assert.equal(joined.entities[0].type, "polyline");
  assert.deepEqual(rounded(joined.entities[0].points.map(({ x, y }) => stageToEngineering({ x, y: -y }, "mm"))), [[0, 0], [4, 0], [10, 0]]);
  assert.deepEqual(undoDrawing(joined).entities, split.entities);
  const other = append(editDrawingLayers(doc, { type: "activate", id: "0" }), "other", b);
  assert.equal(applyPrecisionEdit(other, other.revision, { ...command, secondId: "other" }, "corner"), other);
});

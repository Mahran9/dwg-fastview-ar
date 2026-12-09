import assert from "node:assert/strict";
import test from "node:test";
import { appendDrawingLine, createDrawingDocument, createDrawingLine, editDrawingLayers, modifyDrawing, redoDrawing, setDrawingUnits, undoDrawing, updateDrawingFromStage } from "../src/cad/drawingDocument.ts";
import { parseDrawingTransform } from "../src/cad/drawingTransform.ts";
import { engineeringToStage, orthogonalPoint, stageToEngineering } from "../src/cad/engineeringCoordinates.ts";

const coordinates = (entity) => entity.points.map(({ x, y }) => {
  const point = stageToEngineering({ x, y: -y }, "cm");
  return [point.x, point.y].map((value) => Math.round(value * 1e9) / 1e9);
});

test("native selection edits in engineering units, preserving layers, order and reversible history", () => {
  let doc = setDrawingUnits(createDrawingDocument("matrix"), "cm");
  doc = appendDrawingLine(doc, doc.revision, createDrawingLine("base", engineeringToStage({ x: 1, y: 2 }, "cm"), engineeringToStage({ x: 4, y: 6 }, "cm")));
  doc = editDrawingLayers(doc, { type: "add", name: "Walls", id: "walls" });
  doc = appendDrawingLine(doc, doc.revision, createDrawingLine("wall", engineeringToStage({ x: 1, y: 2 }, "cm"), engineeringToStage({ x: 2, y: 2 }, "cm")));
  doc = editDrawingLayers(doc, { type: "toggle", id: "0" });
  const ids = new Set(["wall", "base"]);
  const apply = (type, a = "", b = "", document = doc) => modifyDrawing(document, document.revision, ids, parseDrawingTransform(type, a, b, "cm"), "edit");
  for (const [type, a, b, expected] of [
    ["move", "٣،−٢", "", [[4, 0], [5, 0]]],
    ["rotate", "0,0", "90", [[-2, 1], [-2, 2]]],
    ["scale", "0,0", "2", [[2, 4], [4, 4]]],
    ["mirror", "0,0", "@1,1", [[2, 1], [2, 2]]],
  ]) {
    const edited = apply(type, a, b);
    assert.equal(edited.entities[0], doc.entities[0]);
    assert.equal(edited.entities[1].layerId, "walls");
    assert.deepEqual(coordinates(edited.entities[1]), expected);
    assert.deepEqual(undoDrawing(edited).entities, doc.entities);
    assert.deepEqual(redoDrawing(undoDrawing(edited)).entities, edited.entities);
  }
  const copy = apply("copy", "1,0");
  assert.deepEqual(copy.entities.map(({ id, layerId }) => [id, layerId]), [["base", "0"], ["wall", "walls"], ["edit:0", "walls"]]);
  assert.deepEqual(coordinates(copy.entities[2]), [[2, 2], [3, 2]]);
  assert.deepEqual(apply("erase").entities, [doc.entities[0]]);
  assert.equal(modifyDrawing(doc, doc.revision - 1, ids, { type: "erase" }, "stale"), doc);
  assert.equal(apply("scale", "0,0", "1e99"), doc);
});

test("oblique transforms preserve all corners and the orientation of both ellipse axes", () => {
  const doc = updateDrawingFromStage(createDrawingDocument("mixed"), "create", () => [
    { type: "rect", id: "rect", points: [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.3 }], color: "#123" },
    { type: "ellipse", id: "ellipse", points: [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5 }, { x: 0.5, y: 0.3 }], color: "#123" },
  ]);
  const rotate = parseDrawingTransform("rotate", "0,0", "30", "mm");
  const edited = modifyDrawing(doc, doc.revision, new Set(["rect"]), rotate, "edit");
  assert.equal(edited.entities[0].type, "polyline");
  assert.equal(edited.entities[0].points.length, 5);
  assert.deepEqual(edited.entities[0].points[0], edited.entities[0].points[4]);
  const groupEdit = modifyDrawing(doc, doc.revision, new Set(["rect", "ellipse"]), rotate, "edit");
  assert.equal(groupEdit.entities[1].oriented, true);
  assert.equal(groupEdit.entities[1].type, "ellipse");
  assert.equal(parseDrawingTransform("scale", "0,0", "0", "mm"), null);
  assert.equal(parseDrawingTransform("mirror", "0,0", "@0,0", "mm"), null);
  assert.equal(parseDrawingTransform("move", "1,NaN", "", "mm"), null);
  assert.deepEqual(orthogonalPoint({ x: 12, y: 6 }, { x: 1, y: 2 }), { x: 12, y: 2 });
  assert.deepEqual(orthogonalPoint({ x: 2, y: -5 }, { x: 1, y: 2 }), { x: 1, y: -5 });
});

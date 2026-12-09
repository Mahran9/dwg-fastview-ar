import assert from "node:assert/strict";
import test from "node:test";
import {
  appendDrawingLine,
  createDrawingDocument,
  createDrawingLine,
  projectDrawing,
  redoDrawing,
  undoDrawing,
  updateDrawingFromStage,
} from "../src/cad/drawingDocument.ts";

const start = { x: 0.25, y: 0.3 };
const end = { x: 0.5, y: 0.6 };
const line = (id) => createDrawingLine(id, start, end);

test("a line records identity and a revision, with a reversible stage projection", () => {
  const empty = createDrawingDocument("sheet-A");
  assert.equal(empty.units, "unitless");
  assert.deepEqual(empty.layers, [{ id: "0", name: "0" }]);
  const added = appendDrawingLine(empty, 0, line("line-A"));
  assert.equal(added.id, empty.id);
  assert.equal(added.revision, 1);
  assert.deepEqual(empty.entities, []);
  assert.equal(added.entities[0].layerId, "0");
  assert.deepEqual(added.entities[0].points, [{ x: 0.25, y: -0.3 }, { x: 0.5, y: -0.6 }]);
  assert.deepEqual(projectDrawing(added)[0].points, [start, end]);
  assert.equal(added.lastChange.baseRevision, 0);
  assert.equal(added.lastChange.documentId, empty.id);
  assert.deepEqual(added.lastChange.inserted, added.entities);
});

test("degenerate, non-finite, duplicate and stale line commands leave the document intact", () => {
  assert.equal(createDrawingLine("degenerate", start, start), null);
  assert.equal(createDrawingLine("invalid", start, { x: Infinity, y: 0 }), null);
  const added = appendDrawingLine(createDrawingDocument("sheet-A"), 0, line("line-A"));
  assert.equal(appendDrawingLine(added, 1, line("line-A")), added);
  assert.equal(appendDrawingLine(added, 0, line("line-B")), added);
  assert.equal(appendDrawingLine(added, 1, { ...line("line-B"), points: [start, { x: NaN, y: 0 }] }), added);
});

test("a batch containing valid and invalid elements is rejected atomically", () => {
  const added = appendDrawingLine(createDrawingDocument("sheet-A"), 0, line("line-A"));
  const invalid = updateDrawingFromStage(added, "batch", (entities) => [
    ...entities,
    { type: "rect", color: "#fff", points: [start, end] },
    { type: "line", color: "#fff", points: [start, start] },
  ]);
  assert.equal(invalid, added);
  assert.equal(invalid.undo.length, 1);
  assert.equal(invalid.entities.length, 1);
});

test("undo and redo preserve identity and keep each document isolated", () => {
  const drawingA = appendDrawingLine(createDrawingDocument("sheet-A"), 0, line("line-A"));
  const drawingB = appendDrawingLine(createDrawingDocument("sheet-B"), 0, line("line-B"));
  const undone = undoDrawing(drawingA);
  assert.equal(undone.revision, 2);
  assert.equal(undone.lastChange.removed[0].id, "line-A");
  assert.equal(undone.entities.length, 0);
  assert.equal(drawingB.entities[0].id, "line-B");
  assert.equal(undoDrawing(undone), undone);
  const redone = redoDrawing(undone);
  assert.equal(redone.revision, 3);
  assert.equal(redone.entities[0], drawingA.entities[0]);
  assert.equal(redoDrawing(redone), redone);
  const branched = appendDrawingLine(undone, 2, line("line-C"));
  assert.equal(redoDrawing(branched), branched);
  assert.deepEqual(branched.entities.map(({ id }) => id), ["line-C"]);
});

test("undo restores a moved or erased line in the original order without undoing another element", () => {
  const initial = appendDrawingLine(createDrawingDocument("sheet-A"), 0, line("line-A"));
  const both = updateDrawingFromStage(initial, "rectangle", (entities) => [
    ...entities, { type: "rect", color: "#fff", points: [start, end] },
  ]);
  const moved = updateDrawingFromStage(both, "move", ([first, second]) => [
    { ...first, points: [{ x: 0.1, y: 0.2 }, end] }, second,
  ]);
  assert.equal(moved.entities[0].id, "line-A");
  assert.equal(moved.entities[1], both.entities[1]);
  assert.deepEqual(undoDrawing(moved).entities, both.entities);
  const erased = updateDrawingFromStage(moved, "erase", (entities) => entities.slice(1));
  assert.deepEqual(undoDrawing(erased).entities, moved.entities);
});

import assert from "node:assert/strict";
import test from "node:test";
import { editLineAtBoundary, offsetGeometry } from "../src/cad/precisionEdit.ts";
import { applyPrecisionEdit, createDrawingDocument, editDrawingLayers, setDrawingUnits, undoDrawing, redoDrawing, updateDrawingFromStage } from "../src/cad/drawingDocument.ts";
import { engineeringToStage, stageToEngineering } from "../src/cad/engineeringCoordinates.ts";

const p = (x, y) => ({ x, y });
const stage = (x, y) => engineeringToStage(p(x, y), "cm");
const line = [p(-4, 0), p(4, 0)];
const boundary = [p(0, -2), p(0, 2)];

test("trim removes the selected side only at a finite interior intersection", () => {
  assert.deepEqual(editLineAtBoundary("trim", line, boundary, p(3, 0)), [p(-4, 0), p(0, 0)]);
  assert.deepEqual(editLineAtBoundary("trim", line, boundary, p(-3, 0)), [p(0, 0), p(4, 0)]);
  assert.equal(editLineAtBoundary("trim", line, [p(0, 1), p(0, 2)], p(3, 0)), null);
  assert.equal(editLineAtBoundary("trim", line, [p(-4, -1), p(-4, 1)], p(3, 0)), null);
  assert.equal(editLineAtBoundary("trim", line, [p(0, 0), p(2, 0)], p(3, 0)), null);
});

test("extend reaches a finite boundary only beyond the picked endpoint", () => {
  const source = [p(1, 0), p(4, 0)];
  assert.deepEqual(editLineAtBoundary("extend", source, boundary, p(1.2, 0)), [p(0, 0), p(4, 0)]);
  assert.equal(editLineAtBoundary("extend", source, boundary, p(3.8, 0)), null);
  assert.equal(editLineAtBoundary("extend", source, [p(0, 1), p(0, 2)], p(1.2, 0)), null);
});

test("offset uses signed perpendicular distance or a concentric radius and rejects degenerate results", () => {
  assert.deepEqual(offsetGeometry("line", line, 2), [p(-4, 2), p(4, 2)]);
  assert.deepEqual(offsetGeometry("arc", [p(0, 0), p(3, 0), p(0, 3)], -1), [p(0, 0), p(2, 0), p(0, 2)]);
  assert.equal(offsetGeometry("circle", [p(0, 0), p(2, 0)], -2), null);
  assert.equal(offsetGeometry("line", line, 0), null);
});

test("precision commands preserve visible layers, enforce revisions, and undo as one operation", () => {
  let doc = setDrawingUnits(createDrawingDocument("precision"), "cm");
  const add = (document, id, points) => updateDrawingFromStage(document, "add", (elements) => [
    ...elements, { id, type: "line", points, color: "#0d9488" },
  ]);
  doc = add(doc, "boundary", [stage(0, -2), stage(0, 2)]);
  doc = editDrawingLayers(doc, { type: "add", name: "Walls", id: "walls" });
  doc = add(doc, "line", [stage(-4, 0), stage(4, 0)]);
  const command = { type: "trim", boundaryId: "boundary", targetId: "line", pick: stage(3, 0) };
  const hidden = editDrawingLayers(doc, { type: "toggle", id: "0" });
  assert.equal(applyPrecisionEdit(hidden, hidden.revision, command, "edit"), hidden);
  assert.equal(applyPrecisionEdit(doc, doc.revision - 1, command, "edit"), doc);
  const edited = applyPrecisionEdit(doc, doc.revision, command, "edit");
  assert.equal(edited.entities[1].id, "line");
  assert.equal(edited.entities[1].layerId, "walls");
  assert.deepEqual(undoDrawing(edited).entities, doc.entities);
  assert.deepEqual(redoDrawing(undoDrawing(edited)).entities, edited.entities);
  const offset = applyPrecisionEdit(edited, edited.revision, { type: "offset", targetId: "line", distance: -2 }, "offset");
  const { x, y } = offset.entities[2].points[1];
  assert.ok(Math.abs(stageToEngineering({ x, y: -y }, "cm").y + 2) < 1e-10);
  assert.equal(offset.entities[2].layerId, "walls");
});

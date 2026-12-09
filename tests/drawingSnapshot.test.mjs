import assert from "node:assert/strict";
import test from "node:test";
import { appendDrawingLine, createDrawingDocument, createDrawingLine, editDrawingLayers, setDrawingUnits, undoDrawing, redoDrawing, updateDrawingFromStage } from "../src/cad/drawingDocument.ts";
import { decodeDrawingSnapshot, DrawingSnapshotError, encodeDrawingSnapshot } from "../src/cad/drawingSnapshot.ts";

const document = appendDrawingLine(
  createDrawingDocument("drawing-sample"),
  0,
  createDrawingLine("entity-a", { x: 0.25, y: 0.5 }, { x: 0.75, y: 0.8 }),
);
const sheet = {
  createdAt: "2026-12-09T00:00:00.000Z",
  measurementPins: [{
    id: "pin-a", sheetId: document.id, type: "length", label: "طول معلوم",
    color: "#0d9488", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], calculatedValue: 2, unit: "m",
  }],
  markups: [{ id: "note-a", kind: "text", text: "ملاحظة عربية", color: "#fff", points: [{ x: 0.5, y: 0.5 }] }],
  calibration: {
    metersPerPixel: 0.01, referenceMeters: 2, p1: { x: 0.2, y: 0.2 }, p2: { x: 0.4, y: 0.2 },
    calibratedAt: "2026-12-09T01:00:00.000Z",
  },
};
const initial = encodeDrawingSnapshot({ document, sheet });
const invalid = (error) => error instanceof DrawingSnapshotError && error.reason === "invalid";

test("v3 stores active layer, entity membership and visibility with reversible layer edits", () => {
  const layered = editDrawingLayers(document, { type: "add", id: "walls", name: "الجدران" });
  assert.equal(layered.activeLayerId, "walls");
  assert.equal(editDrawingLayers(layered, { type: "toggle", id: "walls" }), layered);
  assert.equal(editDrawingLayers(layered, { type: "add", id: "duplicate", name: " الجدران " }), layered);
  const withLine = appendDrawingLine(layered, layered.revision, createDrawingLine("wall", { x: 0, y: 0 }, { x: 1, y: 1 }));
  assert.equal(withLine.entities[1].layerId, "walls");
  const hidden = editDrawingLayers(withLine, { type: "toggle", id: "0" });
  const changed = updateDrawingFromStage(hidden, "edit", (items) => items.map((item) => ({ ...item, color: "#123" })));
  assert.deepEqual(changed.entities.map(({ layerId }) => layerId), ["0", "walls"]);
  assert.equal(undoDrawing(hidden).layers[0].visible, undefined);
  assert.equal(redoDrawing(undoDrawing(hidden)).layers[0].visible, false);
  const encoded = encodeDrawingSnapshot({ document: hidden, sheet });
  const saved = JSON.parse(encoded);
  assert.equal(saved.version, 3);
  assert.equal(encodeDrawingSnapshot(decodeDrawingSnapshot(encoded)), encoded);
  saved.document.activeLayerId = "0";
  assert.throws(() => decodeDrawingSnapshot(JSON.stringify(saved)), invalid);
});

test("physical units survive a v2 round trip and participate in undo without moving geometry", () => {
  const physical = setDrawingUnits(document, "cm");
  assert.deepEqual(physical.entities, document.entities);
  assert.equal(undoDrawing(physical).units, "unitless");
  assert.equal(redoDrawing(undoDrawing(physical)).units, "cm");
  const encoded = encodeDrawingSnapshot({ document: physical, sheet });
  assert.equal(JSON.parse(encoded).version, 2);
  assert.equal(decodeDrawingSnapshot(encoded).document.units, "cm");
  assert.equal(JSON.stringify(decodeDrawingSnapshot(encoded).document.entities), JSON.stringify(document.entities));
  assert.equal(decodeDrawingSnapshot(initial).document.units, "unitless");
});

test("a native file restores entities, geometry, identity, annotations and calibration", () => {
  const restored = decodeDrawingSnapshot(initial);
  assert.deepEqual(restored.sheet, sheet);
  assert.equal(restored.document.id, document.id);
  assert.equal(restored.document.revision, document.revision);
  assert.equal(restored.document.entities[0].id, document.entities[0].id);
  assert.deepEqual(restored.document.entities[0].points, document.entities[0].points);
  assert.deepEqual(restored.document.undo, []);
  assert.equal(encodeDrawingSnapshot(restored), initial);
});

test("a future version and malformed or unrelated files are rejected distinctly", () => {
  const payload = JSON.parse(initial);
  assert.throws(() => decodeDrawingSnapshot(JSON.stringify({ ...payload, version: 999 })),
    (error) => error instanceof DrawingSnapshotError && error.reason === "version");
  assert.throws(() => decodeDrawingSnapshot(initial.slice(0, 40)), invalid);
  assert.throws(() => decodeDrawingSnapshot("{}"), invalid);
});

test("invalid coordinates, duplicate identity and invalid layer references are rejected", () => {
  const payload = JSON.parse(initial);
  const entity = payload.document.entities[0];
  for (const entities of [[entity, entity], [{ ...entity, layerId: "missing" }],
    [{ ...entity, points: [{ x: "0", y: 0 }, { x: 1, y: 0 }] }],
    [{ ...entity, points: [entity.points[0], entity.points[0]] }]]) {
    assert.throws(() => decodeDrawingSnapshot(JSON.stringify({
      ...payload, document: { ...payload.document, entities },
    })), invalid);
  }
});

test("export rejects unreadable annotation data before it can replace a stored snapshot", () => {
  assert.throws(() => encodeDrawingSnapshot({
    document,
    sheet: { ...sheet, markups: [{ ...sheet.markups[0], text: 42 }] },
  }), invalid);
});

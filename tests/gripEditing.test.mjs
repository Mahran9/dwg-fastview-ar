import assert from "node:assert/strict";
import test from "node:test";
import { moveGrip, polarPoint } from "../src/cad/gripEditing.ts";
import { applyPrecisionEdit, createDrawingDocument, setDrawingUnits, undoDrawing, updateDrawingFromStage } from "../src/cad/drawingDocument.ts";
import { engineeringToStage, stageToEngineering } from "../src/cad/engineeringCoordinates.ts";
import { buildDraftPicking, snapDraft } from "../src/cad/draftPicking.ts";

const p = (x, y) => ({ x, y });
const points = (values) => values.map(([x, y]) => p(x, y));
const circle = { type: "circle", points: points([[0.4, 0.5], [0.5, 0.5]]) };

test("grips edit a corner or radius without flattening the object or opening a closed polyline", () => {
  assert.equal(moveGrip("rect", points([[0, 0], [1, 1]]), 1, p(0, 3)), null);
  assert.deepEqual(moveGrip("circle", points([[0, 0], [2, 0]]), 0, p(1, 3)), points([[1, 3], [3, 3]]));
  assert.deepEqual(moveGrip("arc", points([[0, 0], [2, 0], [0, 2]]), 1, p(4, 0)), points([[0, 0], [4, 0], [0, 4]]));
  assert.equal(moveGrip("arc", points([[0, 0], [2, 0], [0, 2]]), 2, p(3, 0)), null);
  assert.deepEqual(moveGrip("polyline", points([[0, 0], [2, 0], [1, 2], [0, 0]]), 0, p(-1, -1)), points([[-1, -1], [2, 0], [1, 2], [-1, -1]]));
});

test("a grip changes one existing entity in native units and undoes the revision", () => {
  const doc = updateDrawingFromStage(setDrawingUnits(createDrawingDocument("grips"), "cm"), "line", () => [
    { id: "line", type: "line", points: points([[0.3, 0.4], [0.6, 0.4]]), color: "#0d9488" },
  ]);
  const changed = applyPrecisionEdit(doc, doc.revision, { type: "grip", targetId: "line", index: 1, pick: engineeringToStage(p(20, -3), "cm") }, "grip");
  const { x, y } = changed.entities[0].points[1];
  const world = stageToEngineering(p(x, -y), "cm");
  assert.ok(Math.abs(world.x - 20) < 1e-10 && Math.abs(world.y + 3) < 1e-10);
  assert.equal(changed.entities[0].id, "line");
  assert.deepEqual(undoDrawing(changed).entities, doc.entities);
});

test("Polar preserves distance, quantizes close directions and leaves distant directions free", () => {
  const point = polarPoint(p(109, 101), p(10, 10), 45);
  assert.ok(Math.abs(point.x - point.y) < 1e-10);
  assert.ok(Math.abs(Math.hypot(point.x - 10, point.y - 10) - Math.hypot(99, 91)) < 1e-10);
  assert.equal(polarPoint(p(100, 50), p(0, 0), 45), null);
  assert.deepEqual(polarPoint(p(2, -100), p(0, 0), 90), p(0, -Math.hypot(2, 100)));
});

test("quadrants follow actual arcs and principal ellipse axes", () => {
  const arc = { type: "arc", points: points([[0.4, 0.5], [0.5, 0.5], [0.4, 0.4]]) };
  const ellipse = { type: "ellipse", oriented: true, points: points([[0.7, 0.5], [0.76, 0.56], [0.68, 0.52]]) };
  const geometry = buildDraftPicking([arc, ellipse], new Set(), 1000, 1000, true);
  assert.equal(snapDraft(geometry, p(400, 600), 4, { quadrant: true }), null);
  assert.equal(snapDraft(geometry, p(402, 402), 4, { quadrant: true }).kind, "quadrant");
  assert.equal(snapDraft(geometry, p(762, 561), 4, { quadrant: true }).kind, "quadrant");
});

test("curve intersections handle tangency, finite segments, arc sweep and hidden shapes", () => {
  const tangent = { type: "line", layerId: "tangent", points: points([[0.2, 0.4], [0.6, 0.4]]) };
  const secondCircle = { type: "circle", points: points([[0.6, 0.5], [0.7, 0.5]]) };
  const arc = { type: "arc", points: points([[0.4, 0.5], [0.5, 0.5], [0.4, 0.4]]) };
  const bottom = { type: "line", points: points([[0.2, 0.6], [0.6, 0.6]]) };
  const modes = { intersection: true };
  const snap = (items, at, hidden = []) => snapDraft(buildDraftPicking(items, new Set(hidden), 1000, 1000, true), at, 5, modes);
  assert.deepEqual(snap([circle, tangent], p(401, 402)).p, p(400, 400));
  assert.equal(snap([circle, tangent], p(401, 402), ["tangent"]), null);
  assert.deepEqual(snap([circle, secondCircle], p(502, 502)).p, p(500, 500));
  assert.equal(snap([arc, bottom], p(401, 601)), null);
  assert.deepEqual(snap([arc, tangent], p(401, 402)).p, p(400, 400));
});

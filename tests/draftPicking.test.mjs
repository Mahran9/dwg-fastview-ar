import assert from "node:assert/strict";
import test from "node:test";
import { buildDraftPicking, pickDraft, snapDraft, windowDraft } from "../src/cad/draftPicking.ts";

const line = { type: "line", points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }] };
const circle = { type: "circle", layerId: "circle", points: [{ x: 0.6, y: 0.5 }, { x: 0.7, y: 0.5 }] };
const modes = { end: true, mid: true, center: true };

test("intersection snap finds a true finite crossing and excludes hidden or parallel segments", () => {
  const crossing = { type: "line", layerId: "cross", points: [{ x: 0.2, y: 0 }, { x: 0.4, y: 0.3 }] };
  const parallel = { type: "line", points: [{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.2 }] };
  const at = { x: 267, y: 72 };
  const geometry = buildDraftPicking([line, crossing, parallel], new Set(), 1000, 700, true);
  const hit = snapDraft(geometry, at, 8, { intersection: true });
  assert.equal(hit.kind, "intersection");
  assert.ok(Math.abs(hit.p.x - 800 / 3) < 1e-9 && Math.abs(hit.p.y - 70) < 1e-9);
  assert.equal(snapDraft(geometry, at, 1, { intersection: true }), null);
  const hidden = buildDraftPicking([line, crossing, parallel], new Set(["cross"]), 1000, 700, true);
  assert.equal(snapDraft(hidden, at, 8, { intersection: true }), null);
});

test("arc picking and window containment follow the drawn sweep", () => {
  const arc = { type: "arc", points: [{ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.4 }, { x: 0.4, y: 0.2 }] };
  const geometry = buildDraftPicking([arc], new Set(), 1000, 1000, true);
  const at = { x: 400 + 200 / Math.sqrt(2), y: 400 - 200 / Math.sqrt(2) };
  assert.equal(snapDraft(geometry, at, 8, { mid: true }).kind, "mid");
  assert.equal(pickDraft(geometry, at, 8), 0);
  assert.equal(pickDraft(geometry, { x: 400, y: 600 }, 8), -1);
  assert.deepEqual(windowDraft(geometry, { x: 395, y: 195 }, { x: 605, y: 405 }), [0]);
});

test("object snapping uses enabled exact points and screen-scaled tolerances", () => {
  const geometry = buildDraftPicking([line, circle], new Set(), 1000, 700, true);
  assert.deepEqual(snapDraft(geometry, { x: 103, y: 74 }, 6, modes), { kind: "end", p: { x: 100, y: 70 } });
  assert.equal(snapDraft(geometry, { x: 103, y: 74 }, 4, modes), null);
  assert.equal(snapDraft(geometry, { x: 300, y: 70 }, 6, { ...modes, mid: false }), null);
  assert.equal(snapDraft(geometry, { x: 300, y: 70 }, 6, modes).kind, "mid");
  assert.equal(snapDraft(geometry, { x: 600, y: 351 }, 6, modes).kind, "center");
});

test("window fully contains geometry, and hidden layers cannot be selected or snapped", () => {
  const geometry = buildDraftPicking([line, circle], new Set(), 1000, 700, true);
  assert.equal(pickDraft(geometry, { x: 600, y: 250 }, 8), 1);
  assert.deepEqual(windowDraft(geometry, { x: 710, y: 400 }, { x: 90, y: 60 }), [0]);
  assert.deepEqual(windowDraft(geometry, { x: 90, y: 60 }, { x: 710, y: 460 }), [0, 1]);
  const hidden = buildDraftPicking([line, circle], new Set(["circle"]), 1000, 700, true);
  assert.equal(snapDraft(hidden, { x: 600, y: 350 }, 8, modes), null);
  assert.equal(pickDraft(hidden, { x: 600, y: 250 }, 8), -1);
});

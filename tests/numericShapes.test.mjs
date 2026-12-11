import assert from "node:assert/strict";
import test from "node:test";
import { parseNumericShape } from "../src/cad/numericShapes.ts";
import { createDrawingDocument, modifyDrawing, projectDrawing, setDrawingUnits, updateDrawingFromStage } from "../src/cad/drawingDocument.ts";
import { decodeDrawingSnapshot, encodeDrawingSnapshot } from "../src/cad/drawingSnapshot.ts";
import { ellipseAxes, ellipsePrincipalAxes } from "../src/cad/ellipseGeometry.ts";
import { stageToEngineering } from "../src/cad/engineeringCoordinates.ts";
import { buildDxfFromEntities } from "../src/utils/cadEngine.ts";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
import DxfParser from "dxf-parser";

const { outputFiles } = buildSync({
  entryPoints: [fileURLToPath(new URL("../src/utils/cad/dxfReader.ts", import.meta.url))],
  bundle: true, platform: "node", format: "esm", write: false,
});
const { readDxfText } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);

const round = (value) => Number(value.toFixed(8));
const point = ({ x, y }) => [round(x), round(y)];

test("numeric shapes accept Arabic and relative coordinates and reject degenerate geometry", () => {
  const rect = parseNumericShape("rect", ["١،٢", "@٣،٤"], "cm");
  assert.deepEqual(rect.points.map((p) => point(stageToEngineering(p, "cm"))), [[1, 2], [4, 6]]);
  const circle = parseNumericShape("circle", ["0,0", "2"], "cm");
  assert.deepEqual(circle.points.map((p) => point(stageToEngineering(p, "cm"))), [[0, 0], [2, 0]]);
  const arc = parseNumericShape("arc", ["0,0", "2", "90,270"], "cm");
  assert.deepEqual(arc.points.map((p) => point(stageToEngineering(p, "cm"))), [[0, 0], [0, 2], [2, 0]]);
  const poly = parseNumericShape("polyline", ["0,0\n@4,0\n@0,5"], "cm", true);
  assert.deepEqual(poly.points.map((p) => point(stageToEngineering(p, "cm"))), [[0, 0], [4, 0], [4, 5], [0, 0]]);
  for (const [type, inputs] of [
    ["rect", ["1,1", "1,4"]], ["circle", ["0,0", "0"]], ["arc", ["0,0", "2", "0,360"]],
    ["polyline", ["0,0\n@0,0"]], ["ellipse", ["0,0", "5,0", "6"]],
  ]) assert.equal(parseNumericShape(type, inputs, "cm"), null);
});

test("rotated and reflected ellipse survives v4 storage with both semiaxes and imports as a DXF ellipse", () => {
  const initial = setDrawingUnits(createDrawingDocument("ellipse-roundtrip"), "cm");
  const drawn = updateDrawingFromStage(initial, "ellipse", () => [parseNumericShape("ellipse", ["0,0", "@4,0", "2"], "cm")]);
  const ids = new Set([drawn.entities[0].id]);
  const rotated = modifyDrawing(drawn, drawn.revision, ids, { type: "rotate", pivot: { x: 0, y: 0 }, amount: 30 }, "rotate");
  const reflected = modifyDrawing(rotated, rotated.revision, ids, { type: "mirror", start: { x: 0, y: 0 }, end: { x: 1, y: 1 } }, "reflect");
  const encoded = encodeDrawingSnapshot({ document: reflected, sheet: { createdAt: "2026-12-10T00:00:00Z", measurementPins: [], markups: [] } });
  assert.equal(JSON.parse(encoded).version, 4);
  const restored = projectDrawing(decodeDrawingSnapshot(encoded).document)[0];
  const points = restored.points.map((p) => stageToEngineering(p, "cm"));
  const { u, v } = ellipseAxes(points, restored.oriented);
  const { major, minor, theta } = ellipsePrincipalAxes(u, v);
  assert.deepEqual([round(major), round(minor), round(theta * 180 / Math.PI)], [4, 2, 60]);
  const entities = [
    { type: "ellipse", layer: "0", points, majorAxis: { x: major * Math.cos(theta), y: major * Math.sin(theta) }, axisRatio: minor / major },
    { type: "arc", layer: "0", points: [{ x: 10, y: 10 }], radius: 2, startAngle: Math.PI * 1.5, endAngle: Math.PI },
    { type: "polyline", layer: "0", points: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 0 }] },
  ];
  const dxf = buildDxfFromEntities(entities, 5);
  const { parsed } = readDxfText(dxf);
  assert.deepEqual(parsed.entities.map(({ type }) => type), ["ELLIPSE", "ARC", "LWPOLYLINE"]);
  assert.deepEqual(point(parsed.entities[0].majorAxisEndPoint), [2, 3.46410162]);
  assert.equal(round(parsed.entities[0].axisRatio), 0.5);
  assert.equal(round(parsed.entities[1].startAngle), round(Math.PI * 1.5));
  assert.equal(round(parsed.entities[1].endAngle), round(Math.PI));
  assert.equal(parsed.entities[2].shape, true);
  const external = new DxfParser().parseSync(dxf);
  assert.deepEqual(external.entities.map(({ type }) => type), ["ELLIPSE", "ARC", "LWPOLYLINE"]);
  assert.deepEqual(point(external.entities[0].majorAxisEndPoint), [2, 3.46410162]);
  assert.equal(round(external.entities[0].axisRatio), 0.5);
  for (const reader of [parsed, external]) {
    const arc = reader.entities[1];
    assert.deepEqual(point(arc.center), [10, 10]);
    assert.equal(arc.radius, 2);
    assert.equal(round(arc.startAngle), round(1.5 * Math.PI));
    assert.equal(round(arc.endAngle), round(Math.PI));
  }
  assert.equal(external.header.$INSUNITS, 5);
});

import assert from "node:assert/strict";
import test from "node:test";
import Module from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const { outputFiles } = buildSync({
  stdin: {
    contents: `export { parseDxfContent } from "./src/utils/dxfParser.ts";
      export { checkDxfSize, checkDxfText, checkDxfExpansion, DXF_MAX_BYTES } from "./src/utils/cad/dxfImportPolicy.ts";
      export { decodeDxfBuffer } from "./src/claude_merged/utils/dxfDecode.ts";`,
    resolveDir: root,
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
});
const bundled = new Module(fileURLToPath(new URL("dxf-test-bundle.cjs", import.meta.url)));
bundled._compile(outputFiles[0].text, bundled.filename ?? bundled.id);
const { parseDxfContent, checkDxfSize, checkDxfText, checkDxfExpansion, DXF_MAX_BYTES, decodeDxfBuffer } = bundled.exports;

const line = [0, "LINE", 8, "0", 10, 0, 20, 0, 11, 1000, 21, 500];
const circle = [0, "CIRCLE", 8, "0", 10, 250, 20, 250, 40, 100];
const arc = [0, "ARC", 10, 5, 20, 5, 40, 2, 50, 0, 51, 90];
const polyline = [0, "LWPOLYLINE", 90, 3, 70, 1, 10, 0, 20, 0, 10, 50, 20, 0, 42, 0.5, 10, 50, 20, 50];
const label = [0, "TEXT", 10, 200, 20, 50, 40, 12, 1, "مخطط تجريبي"];
const insert = [0, "INSERT", 2, "sample", 10, 10, 20, 10];
const header = (...entries) => [0, "SECTION", 2, "HEADER", ...entries, 0, "ENDSEC"];
const dxf = (entities, { extra = [], end = [0, "ENDSEC", 0, "EOF"], newline = "\n" } = {}) =>
  [...extra, 0, "SECTION", 2, "ENTITIES", ...entities, ...end].join(newline);
const block = (name, entities) => [0, "BLOCK", 2, name, 70, 0, 10, 0, 20, 0, ...entities, 0, "ENDBLK"];
const blocks = (...definitions) => [0, "SECTION", 2, "BLOCKS", ...definitions.flat(), 0, "ENDSEC"];
const fails = (code) => (error) => error.code === code;

for (const [description, input, count] of [
  ["standalone LINE", dxf(line), 1],
  ["CIRCLE", dxf(circle), 1],
  ["ARC", dxf(arc), 1],
  ["closed polyline with bulge", dxf(polyline), 1],
  ["Arabic TEXT", dxf([...line, ...label]), 2],
  ["CRLF line endings", dxf([...line, ...circle], { newline: "\r\n" }), 2],
  ["UTF-8 BOM and a leading comment", "\uFEFF999\nSample Drawing\n" + dxf(line), 1],
  ["signed decimal and exponent coordinates", dxf([0, "LINE", 10, "+.5", 20, "-0.15", 11, "1.2E2", 21, "1e-3"]), 1],
  ["millimetre header", dxf(line, { extra: header(9, "$ACADVER", 1, "AC1015", 9, "$INSUNITS", 70, 4) }), 1],
  ["valid block insertion", dxf(insert, { extra: blocks(block("sample", line)) }), 1],
  ["nested block insertion", dxf(insert, { extra: blocks(block("sample", [0, "INSERT", 2, "leaf", 10, 0, 20, 0]), block("leaf", circle)) }), 1],
]) {
  test("reads " + description, () => {
    const result = parseDxfContent(input);
    assert.equal(result.loadReport.entityCount, count);
    assert.equal(result.loadReport.truncated, false);
  });
}

test("decodes a legacy Windows Arabic code page without replacing a valid label", () => {
  const input = dxf([...line, 0, "TEXT", 10, 0, 20, 0, 40, 2, 1, "\xE3"], {
    extra: header(9, "$ACADVER", 1, "AC1015", 9, "$DWGCODEPAGE", 3, "ANSI_1256"),
  });
  const decoded = decodeDxfBuffer(Buffer.from(input, "latin1"));
  assert.equal(decoded.encoding, "windows-1256");
  assert.equal(parseDxfContent(decoded.text).parsedData.entities[1].text, "م");
});

test("reports an unsupported entity without dropping a supported neighbor", () => {
  const result = parseDxfContent(dxf([...line, 0, "IMAGE", 10, 0, 20, 0]));
  assert.equal(result.parsedData.entities.length, 1);
  assert.equal(result.loadReport.unsupported.IMAGE, 1);
});

test("reports an incomplete line without attaching it to its neighbor", () => {
  const result = parseDxfContent(dxf([...line, 0, "LINE", 10, 2, 20, 5]));
  assert.equal(result.parsedData.entities.length, 1);
  assert.equal(result.loadReport.skipped.LINE, 1);
});

test("reports a missing EOF while retaining complete entities", () => {
  const result = parseDxfContent(dxf(line, { end: [0, "ENDSEC"] }));
  assert.equal(result.parsedData.entities.length, 1);
  assert.equal(result.loadReport.truncated, true);
});

const cases = [
  ["unrelated text", "plain text", "format"],
  ["missing ENTITIES section", header(9, "$ACADVER", 1, "AC1015").join("\n"), "format"],
  ["empty drawing", dxf([]), "no-geometry"],
  ["only unsupported records", dxf([0, "IMAGE", 10, 0, 20, 0]), "no-geometry"],
  ["invalid coordinate", dxf([0, "LINE", 10, "not a number", 20, 0, 11, 1, 21, 1]), "numeric"],
  ["non-finite coordinate", dxf([0, "LINE", 10, "1e999", 20, 0, 11, 1, 21, 1]), "numeric"],
  ["coordinate above range", dxf([0, "LINE", 10, "1e13", 20, 0, 11, 1, 21, 1]), "numeric"],
  ["record line beyond the size limit", dxf([0, "TEXT", 1, "A".repeat(65_537)]), "complexity"],
  ["circular block definition", dxf(insert, { extra: blocks(block("sample", insert)) }), "blocks"],
  ["block array beyond the limit", dxf([...insert, 70, 51, 71, 51], { extra: blocks(block("sample", line)) }), "blocks"],
];
for (const [description, input, code] of cases) {
  test("rejects " + description, () => assert.throws(() => parseDxfContent(input), fails(code)));
}

test("enforces byte, record and aggregate expansion budgets", () => {
  assert.throws(() => checkDxfSize(0), fails("empty"));
  assert.throws(() => checkDxfSize(DXF_MAX_BYTES + 1), fails("size"));
  assert.doesNotThrow(() => checkDxfSize(DXF_MAX_BYTES));
  assert.throws(() => checkDxfText("0\nSECTION\n2\nENTITIES\n" + "0\nPOINT\n".repeat(100_001)), fails("complexity"));
  assert.throws(() => checkDxfExpansion({
    entities: [{ type: "INSERT", name: "grid", rowCount: 50, columnCount: 50 }],
    blocks: { grid: { entities: Array.from({ length: 5 }, () => ({ type: "CIRCLE" })) } },
  }), fails("complexity"));
});

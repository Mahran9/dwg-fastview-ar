import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const temp = path.join(root, ".wrangler");
const output = path.join(root, "output", "pdf");
fs.mkdirSync(temp, { recursive: true });
fs.mkdirSync(output, { recursive: true });

const { outputFiles } = await build({
  stdin: {
    contents: 'export { parseDxfContent } from "./src/utils/dxfParser.ts"; export { buildDisplayList } from "./src/utils/cad/displayList.ts";',
    resolveDir: root,
  },
  bundle: true, format: "cjs", platform: "node", write: false,
  external: ["@mlightcad/libredwg-web"],
});
const bundle = new Module(path.join(temp, "plot-proof-bundle.cjs"));
bundle._compile(outputFiles[0].text, bundle.id);
const { parseDxfContent, buildDisplayList } = bundle.exports;

const line = (x1, y1, x2, y2, color) => [0, "LINE", 10, x1, 20, y1, 11, x2, 21, y2, 420, color];
const label = (x, y, align, text) => [0, "TEXT", 10, x, 20, y, 11, x, 21, y, 40, 220, 72, align, 1, text];
const drawing = [
  0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1021", 9, "$INSUNITS", 70, 4, 0, "ENDSEC",
  0, "SECTION", 2, "ENTITIES",
  ...line(0, 0, 5000, 0, 0xcc2050),
  ...line(0, -150, 0, 150, 0x233d52), ...line(5000, -150, 5000, 150, 0x233d52),
  ...line(0, 500, 5000, 500, 0x233d52), ...line(5000, 500, 5000, 2500, 0x233d52),
  ...line(5000, 2500, 0, 2500, 0x233d52), ...line(0, 2500, 0, 500, 0x233d52),
  0, "CIRCLE", 10, 1500, 20, 1500, 40, 450, 420, 0x187a73,
  0, "ARC", 10, 3500, 20, 1500, 40, 500, 50, 0, 51, 180, 420, 0x187a73,
  ...label(5000, 3420, 2, "مِقْطَعٌ عَرَبِيّ (CAD-42) — المقياس 1:50"),
  ...label(0, 2840, 0, "CAD-42 (مِقْطَعٌ عَرَبِيّ) 2026"),
  ...label(5000, -570, 2, "مَسَافَةُ التَّحَقُّقِ (\u2066100 mm\u2069)"),
  0, "ENDSEC", 0, "EOF",
].join("\n");
const sourcePath = path.join(temp, "arabic-plot-fixture.dxf");
fs.writeFileSync(sourcePath, drawing, "utf8");
const parsed = parseDxfContent(drawing);
assert.equal(parsed.unitInfo.code, 4);
const display = buildDisplayList(parsed.parsedData);
assert.equal(display.texts.length, 3);
assert.deepEqual(display.texts.map(({ direction }) => direction), ["rtl", "ltr", "rtl"]);

const plotScale = 50;
const paperX = (x) => 48 + x / plotScale;
const paperY = (y) => 169 - y / plotScale;
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const strokes = display.prims.map((primitive) => {
  assert.equal(primitive.kind, "stroke", "The proof fixture only contains strokes");
  const commands = [];
  for (let i = 0; i < primitive.pts.length; i += 2) {
    commands.push((i === 0 ? "M" : "L") + paperX(primitive.pts[i]).toFixed(4) + " " + paperY(primitive.pts[i + 1]).toFixed(4));
  }
  if (primitive.closed) commands.push("Z");
  const color = /^#[a-f\d]{6}$/i.test(primitive.color) ? primitive.color : "#233d52";
  return '<path d="' + commands.join(" ") + '" stroke="' + color + '"/>';
}).join("\n");
const labels = display.texts.map((label) => {
  const align = label.hAlign === 2 ? 100 : label.hAlign === 1 ? 50 : 0;
  return '<div class="cad-label" dir="' + label.direction + '" style="left:' + paperX(label.x)
    + "mm;top:" + paperY(label.y) + "mm;font-size:" + (label.h / plotScale) + "mm;transform:translate(-"
    + align + '%,-80%)">' + escapeHtml(label.text) + "</div>";
}).join("\n");
const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><title>CAD Studio - Arabic Plot Proof</title>
<style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Tahoma, Arial, sans-serif; color: #132c42; }
.sheet { width: 210mm; height: 296mm; position: relative; overflow: hidden; }
.head { position: absolute; inset: 20mm 20mm auto; border-bottom: .35mm solid #187a73; padding-bottom: 7mm; }
h1 { margin: 2mm 0; font-size: 23pt; }
p { margin: 0; font-size: 12pt; }
.brand { color: #187a73; font: bold 10pt Tahoma, Arial, sans-serif; letter-spacing: .08em; }
.cad-label { position: absolute; line-height: 1; white-space: nowrap; unicode-bidi: isolate; }
svg { position: absolute; left: 0; top: 0; }
.notes { position: absolute; inset: 215mm 20mm auto; padding: 7mm; border: .25mm solid #aabad0; border-right: 1mm solid #187a73; }
.notes p + p { margin-top: 3mm; }
.footer { position: absolute; inset: auto 20mm 17mm; display: flex; justify-content: space-between; border-top: .25mm solid #aabad0; padding-top: 4mm; font-size: 10pt; }
</style></head>
<body><main class="sheet">
<header class="head"><p class="brand" dir="ltr">CAD STUDIO</p><h1>عيّنة الطباعة الهندسية</h1><p>اختبار اتجاه النص العربي ومقياس الرسم على ورقة بحجم <bdi>A4</bdi></p></header>
<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="210mm" height="296mm" viewBox="0 0 210 296" fill="none" stroke-width=".32">
${strokes}
</svg>
${labels}
<section class="notes"><p><strong>مقياس الرسم <bdi>1:50</bdi></strong></p>
<p>المسافة بين علامتي الخط المرجعي تمثل <bdi>5000 mm</bdi> في النموذج، وتساوي <bdi>100 mm</bdi> على الورق.</p>
<p>للتحقق بمسطرة، اطبع بحجم فعلي <bdi>100%</bdi> وأوقف خيار الملاءمة للصفحة.</p></section>
<footer class="footer"><span>تجربة النص العربي والطباعة</span><bdi>CAD-42 · A4</bdi></footer>
</main></body></html>`;

const htmlPath = path.join(temp, "arabic-cad-plot-proof.html");
fs.writeFileSync(htmlPath, html, "utf8");
const profile = fs.mkdtempSync(path.join(temp, "arabic-plot-chrome-"));
const chrome = process.env.CAD_BENCH_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const pdfPath = path.join(output, "arabic-cad-plot-proof.pdf");
try {
  execFileSync(chrome, [
    "--headless", "--disable-gpu", "--disable-background-networking", "--no-first-run", "--no-pdf-header-footer",
    "--user-data-dir=" + profile, "--print-to-pdf=" + pdfPath, pathToFileURL(htmlPath).href,
  ], { windowsHide: true, timeout: 120_000, stdio: "pipe" });
  assert(fs.statSync(pdfPath).size > 0, "Chrome did not produce the proof PDF");
} finally {
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
}
console.log("Generated " + pdfPath + " from " + sourcePath);

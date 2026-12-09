import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = path.join(root, "dist");
assert(fs.existsSync(path.join(dist, "index.html")), "Build the app first with npm run build.");
const browser = process.env.CAD_BENCH_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const repetitions = Number(process.env.CAD_BENCH_RUNS ?? 3);
const allowGpu = process.env.CAD_BENCH_ALLOW_GPU === "1";
if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 10) {
  throw new Error("CAD_BENCH_RUNS must be an integer from 1 to 10.");
}
const { outputFiles } = await build({
  entryPoints: [path.join(root, "scripts/canvas-benchmark-page.js")],
  bundle: true, format: "esm", platform: "browser", write: false,
  external: ["@mlightcad/libredwg-web"],
});
const profileRoot = path.join(root, ".wrangler");
fs.mkdirSync(profileRoot, { recursive: true });
const profile = fs.mkdtempSync(path.join(profileRoot, "canvas-benchmark-"));
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".svg": "image/svg+xml" };
const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  if (url.pathname === "/benchmark-module.js") return response.writeHead(200, { "Content-Type": "text/javascript" }).end(outputFiles[0].contents);
  if (url.pathname === "/isolated-canvas") return response.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html><title>Isolated CAD Canvas benchmark</title><style>body{margin:0}</style>");
  const file = path.resolve(dist, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
  if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end();
  response.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(response);
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read, label) {
  for (let i = 0; i < 150; i++) {
    const value = await read();
    if (value) return value;
    await delay(50);
  }
  throw new Error("Timeout waiting for " + label);
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(new Error(error.message));
    else request.resolve(result);
  };
  socket.onclose = () => {
    for (const request of pending.values()) request.reject(new Error("Chrome DevTools connection closed"));
    pending.clear();
  };
  return {
    close: () => socket.close(),
    command: (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    }),
  };
}

let chrome, page, browserClient, watchdog;
try {
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const base = "http://127.0.0.1:" + server.address().port;
  chrome = spawn(browser, [
    "--headless", ...(allowGpu ? [] : ["--disable-gpu"]), "--disable-background-networking", "--no-first-run",
    "--enable-precise-memory-info", "--js-flags=--expose-gc", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, "about:blank",
  ], { windowsHide: true, stdio: "ignore" });
  let launchError;
  chrome.on("error", (error) => { launchError = error; });
  watchdog = setTimeout(() => chrome.kill(), 240_000);
  const port = await until(() => {
    if (launchError) throw launchError;
    if (chrome.exitCode !== null) throw new Error("Chrome exited with " + chrome.exitCode);
    try { return fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split(/\r?\n/)[0]; }
    catch { return undefined; }
  }, "Chrome DevTools");
  const debug = "http://127.0.0.1:" + port;
  const [version, tabs] = await Promise.all(["/json/version", "/json/list"].map(async (api) => (await fetch(debug + api)).json()));
  page = await connect(tabs.find((tab) => tab.type === "page").webSocketDebuggerUrl);
  browserClient = await connect(version.webSocketDebuggerUrl);
  const system = await browserClient.command("SystemInfo.getInfo");
  const environment = {
    cpu: os.cpus()[0]?.model, threads: os.availableParallelism(), ramGiB: Number((os.totalmem() / 2 ** 30).toFixed(1)),
    os: [os.platform(), os.release(), os.arch()].join(" "), chrome: version.Browser,
    renderer: system.gpu.auxAttributes.glRenderer, gpuCompositing: system.gpu.featureStatus.gpu_compositing,
    gpuRequested: allowGpu, viewport: "1280×760 DPR 1", repetitions,
  };
  await page.command("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 760, deviceScaleFactor: 1, mobile: false,
  });
  const evaluate = async (expression) => {
    const outcome = await page.command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (outcome.exceptionDetails) throw new Error(outcome.exceptionDetails.exception?.description ?? outcome.exceptionDetails.text);
    return outcome.result.value;
  };
  const isolated = [], app = [];
  for (let run = 1; run <= repetitions; run++) {
    for (const n of [1000, 10_000, 100_000]) {
      await page.command("Page.navigate", { url: base + "/isolated-canvas" });
      await until(() => evaluate("document.title === 'Isolated CAD Canvas benchmark'"), "isolated page");
      isolated.push({ run, ...await evaluate("import('/benchmark-module.js').then(m => m.measureCanvas(" + n + "))") });
    }
    for (const n of [1000, 10_000, 50_000, ...(run === 1 ? [100_000] : [])]) {
      await page.command("Page.navigate", { url: base });
      await until(() => evaluate("Boolean(document.querySelector('.studio-home') && document.querySelector('input[type=file]'))"), "CAD Studio home");
      app.push({ run, ...await evaluate("import('/benchmark-module.js').then(m => m.measureApp(" + n + "))") });
    }
  }
  console.log(JSON.stringify({ environment, isolated, app }, null, 2));
} finally {
  clearTimeout(watchdog);
  page?.close();
  browserClient?.close();
  if (chrome?.pid && chrome.exitCode === null) {
    if (os.platform() === "win32") {
      spawnSync("taskkill.exe", ["/pid", String(chrome.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
    } else {
      chrome.kill();
    }
  }
  server.close();
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
}

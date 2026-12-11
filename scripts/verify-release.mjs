import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";

const workers = ["cad-studio", "dwg-fastview-ar"];
const requested = process.argv.slice(2);
assert(requested.every(name => workers.includes(name)), "Use an approved CAD Studio Worker name");

function listAssets(directory, prefix = "") {
  return readdirSync(directory, {withFileTypes:true}).flatMap(entry => {
    if (entry.name.startsWith(".") || (!prefix && entry.name === "wrangler.json")) return [];
    const relative = prefix + entry.name;
    if (entry.isDirectory()) return listAssets(join(directory, entry.name), relative + "/");
    assert(entry.isFile(), "Expected a regular build asset: " + relative);
    return [relative];
  });
}

const assets = listAssets("dist").map(name => ({
  name,
  expected: readFileSync(join("dist", name)),
}));
assert(assets.some(asset => asset.name === "index.html") && assets.some(asset => asset.name.endsWith(".wasm")),
  "Build CAD Studio before running this check");

async function checkAsset(origin, name, expected, attempt) {
  const path = name === "index.html" ? "/" : "/" + name.split("/").map(encodeURIComponent).join("/");
  const url = new URL(path, origin);
  if (name === "index.html") url.searchParams.set("verify", Date.now() + "-" + attempt);
  const response = await fetch(url, {headers:{"cache-control":"no-cache"}, signal:AbortSignal.timeout(12000)});
  assert.equal(response.status, 200, `${url.pathname} returned HTTP ${response.status}`);
  const actual = Buffer.from(await response.arrayBuffer());
  assert(expected.equals(actual), `${url.pathname} differs from the tested build`);
}

for (const worker of requested.length ? requested : workers) {
  const origin = `https://${worker}.steelflow.workers.dev`;
  let failure;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const results = await Promise.allSettled(assets.map(asset => checkAsset(origin, asset.name, asset.expected, attempt)));
    failure = results.filter(result => result.status === "rejected").map(result => result.reason.message);
    if (!failure.length) break;
    if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 1500));
  }
  assert(!failure.length, origin + "\n" + failure.join("\n"));
  console.log(`${origin} HTTP 200, ${assets.length} files match the tested build`);
}

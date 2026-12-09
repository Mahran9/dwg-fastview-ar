const assert = require("node:assert/strict");
const os = require("node:os");

const sizes = [1000, 10000, 50000, 100000];
const rounds = 3;
const pct = (samples, p) => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * p) - 1];
const round = (n) => Math.round(n * 10) / 10;

module.exports = async function runBenchmark({ evaluate, until, click, button, ribbon, back, home, cdp }) {
  const heap = async () => {
    const { usedSize } = await cdp("Runtime.getHeapUsage");
    return usedSize;
  };
  const meta = await cdp("Browser.getVersion");
  console.log(JSON.stringify({
    environment: { os: os.release(), cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length, ramGiB: round(os.totalmem() / 2 ** 30),
      browser: meta.product, viewport: "1366×900 DPR 1", gpu: "disabled by the Chrome launch flags" },
  }));

  for (const count of sizes) {
    const results = [];
    for (let trial = 1; trial <= rounds; trial++) {
      await cdp("HeapProfiler.collectGarbage");
      const baseline = await heap();
      const id = `bench-${count}-${trial}`;
      await evaluate(`(() => {
        const columns = Math.ceil(Math.sqrt(${count}));
        const pitch = 0.86 / columns;
        const entities = Array.from({length:${count}}, (_, i) => {
          const x = 0.07 + (i % columns) * pitch, y = -(0.07 + Math.floor(i / columns) * pitch);
          return {id:'line-' + i,type:'line',layerId:'0',color:'#0d9488',points:[{x,y},{x:x+pitch*0.53,y:y-pitch*0.38}]};
        });
        const text = JSON.stringify({format:'cad-studio-drawing',version:2,
          document:{id:${JSON.stringify(id)},revision:0,units:'mm',layers:[{id:'0',name:'0'}],entities},
          sheet:{createdAt:'2026-12-10T00:00:00Z',measurementPins:[],markups:[]}});
        const list = new DataTransfer();
        list.items.add(new File([text], ${JSON.stringify(id + ".cadstudio")}, {type:'application/json'}));
        const input = document.querySelector('input[type=file]');
        input.files = list.files;
        window.benchmark = {started:performance.now(),open:null,saved:null};
        const observer = new MutationObserver(() => {
          const svg = document.querySelector('[data-draft-geometry]');
          if (svg?.childElementCount === ${count} && window.benchmark.open === null) {
            window.benchmark.open = -1;
            requestAnimationFrame(() => requestAnimationFrame(() => {
              window.benchmark.open = performance.now() - window.benchmark.started;
            }));
          }
          if (svg?.childElementCount === ${count} && [...document.querySelectorAll('[role=status]')].some(el => el.textContent === 'Saved in this browser')) {
            window.benchmark.saved = performance.now() - window.benchmark.started;
            observer.disconnect();
          }
        });
        observer.observe(document.body,{subtree:true,childList:true,characterData:true});
        input.dispatchEvent(new Event('change',{bubbles:true}));
      })()`);
      const timing = await until(() => evaluate("window.benchmark.open > 0 && window.benchmark.saved > 0 && window.benchmark"), `${count} native elements open and save`, 240);
      await click(button("Line", ribbon), "enable drafting and snapping");
      await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
      const samples = await evaluate(`(async () => {
        const stage = document.querySelector('[aria-label="Drawing Canvas"]');
        const canvas = document.querySelector('[data-draft-geometry]');
        const first = canvas.querySelector('line');
        const target = new DOMPoint(first.x1.baseVal.value, first.y1.baseVal.value).matrixTransform(canvas.getScreenCTM());
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const values = [];
        let markers = 0;
        for (let i = 0; i < 32; i++) {
          await frame();
          const started = performance.now();
          stage.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse',clientX:target.x+(i%5)*3,clientY:target.y+(i%7)*2}));
          const painted = await frame();
          if (i >= 4) values.push(Math.max(0, painted - started));
          if (stage.querySelector('[data-draft-snap]')) markers++;
        }
        return {values, markers};
      })()`);
      assert(samples.markers > 0, "the benchmark exercised the actual snapping marker");
      await click(button("Select and Pan", ribbon), "enable view navigation");
      const pan = await evaluate(`(async () => {
        const stage = document.querySelector('[aria-label="Drawing Canvas"]');
        const r = stage.getBoundingClientRect();
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const move = (type, x, y) => stage.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1,pointerType:'mouse',button:0,buttons:type==='pointerup'?0:1,clientX:x,clientY:y}));
        const x = r.left+r.width/2, y = r.top+r.height/2, values = [];
        const svg = stage.querySelector('[data-draft-geometry]');
        const before = svg.style.transform;
        move('pointerdown',x,y);
        for(let i=1;i<=32;i++){
          await frame();
          const started=performance.now();
          move('pointermove',x+i*3,y+i);
          const painted=await frame();
          if(i>4) values.push(Math.max(0, painted-started));
        }
        move('pointerup',x+96,y+32);
        return {values, moved:svg.style.transform !== before};
      })()`);
      assert(pan.moved, "the pan must change the native drawing transform");
      const result = {
        count, trial, openMs: round(timing.open), saveMs: round(timing.saved),
        snapP95Ms: round(pct(samples.values, 0.95)), panP95Ms: round(pct(pan.values, 0.95)),
        heapDeltaMiB: round(((await heap()) - baseline) / 2 ** 20),
      };
      results.push(result);
      console.log(JSON.stringify(result));
      await back();
      // Isolate trials in the temporary Chrome profile and release the previous document.
      const origin = await evaluate("location.origin");
      await cdp("Storage.clearDataForOrigin", {origin, storageTypes:"indexeddb"});
      await cdp("Page.reload");
      await until(() => evaluate(`Boolean(${home})`), "home between benchmark trials", 140);
    }
    console.log(JSON.stringify({count, median: Object.fromEntries(
      ["openMs", "saveMs", "snapP95Ms", "panP95Ms", "heapDeltaMiB"].map((key) => [key, pct(results.map((row) => row[key]), 0.5)]),
    )}));
  }
};

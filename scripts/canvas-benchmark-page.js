import { renderDxfToCanvas } from "../src/utils/dxfParser.ts";

const WIDTH = 1280;
const HEIGHT = 760;
const MIB = 2 ** 20;
const frame = () => new Promise(requestAnimationFrame);
const heap = () => performance.memory?.usedJSHeapSize ?? 0;

function round(value) {
  return Number(value.toFixed(2));
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return {
    count: samples.length,
    medianMs: round(sorted[Math.ceil(sorted.length * 0.5) - 1]),
    p95Ms: round(sorted[Math.ceil(sorted.length * 0.95) - 1]),
    meanMs: round(mean),
  };
}

// Interleave four layers and permute insertion order to avoid benchmarking a favorable entity ordering.
function scene(count) {
  const size = Math.ceil(Math.sqrt(count));
  const origin = 100_000_000;
  const entities = Array.from({ length: count }, (_, index) => {
    const slot = (index * 8191) % count;
    const x = origin + (slot % size) * 30;
    const y = origin + Math.floor(slot / size) * 30;
    const common = { handle: String(index + 1), layer: "L" + (index % 4) };
    return index % 20 === 0
      ? { ...common, type: "ARC", center: { x, y }, radius: 10, startAngle: 0, endAngle: Math.PI / 2 }
      : { ...common, type: "LINE", vertices: [{ x, y }, { x: x + 20, y: y + 12 }] };
  });
  const layers = Object.fromEntries([7, 3, 4, 2].map((colorIndex, i) => ["L" + i, { name: "L" + i, colorIndex }]));
  return {
    entities, layers,
    bounds: { minX: origin - 10, minY: origin - 10, maxX: origin + size * 30, maxY: origin + size * 30 },
  };
}

export function makeDxf(count) {
  const { entities, layers } = scene(count);
  const groups = [0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1015", 9, "$INSUNITS", 70, 4, 0, "ENDSEC",
    0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LAYER", 70, 4];
  for (const [name, layer] of Object.entries(layers)) groups.push(0, "LAYER", 2, name, 70, 0, 62, layer.colorIndex, 6, "CONTINUOUS");
  groups.push(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");
  for (const entity of entities) {
    groups.push(0, entity.type, 8, entity.layer);
    if (entity.type === "LINE") {
      const [a, b] = entity.vertices;
      groups.push(10, a.x, 20, a.y, 11, b.x, 21, b.y);
    } else {
      groups.push(10, entity.center.x, 20, entity.center.y, 40, entity.radius, 50, 0, 51, 90);
    }
  }
  groups.push(0, "ENDSEC", 0, "EOF");
  return groups.join("\n");
}

export async function measureCanvas(count) {
  globalThis.gc?.();
  const before = heap();
  const { entities, layers, bounds } = scene(count);
  const parsed = { bounds, parsedData: { entities, tables: { layer: { layers } } } };
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  document.body.replaceChildren(canvas);
  const ctx = canvas.getContext("2d");
  const draw = (zoom, panX, panY) => renderDxfToCanvas(canvas, parsed, {}, undefined, {
    dark: true,
    view: { stageW: WIDTH, stageH: HEIGHT, zoom, panX, panY, stageOx: 0, stageOy: 0, dpr: 1, rot: 0 },
  });
  let peak = heap();
  try {
    await frame();
    const start = performance.now();
    draw(1, 0, 0);
    const submitted = performance.now();
    ctx.getImageData(0, 0, 1, 1);
    const firstPaint = performance.now();
    peak = Math.max(peak, heap());
    const measure = async (minZoom, zoomRange, panRange) => {
      const intervals = [], drawTimes = [];
      let last = await frame();
      for (let i = 0; i < 24; i++) {
        const t = i * Math.PI / 12;
        const z = minZoom + (0.5 - 0.5 * Math.cos(t)) * zoomRange;
        const beforeDraw = performance.now();
        draw(z, (1 - z) * WIDTH / 2 + panRange * Math.sin(t), (1 - z) * HEIGHT / 2 + panRange * 0.6 * Math.sin(t));
        drawTimes.push(performance.now() - beforeDraw);
        const next = await frame();
        intervals.push(next - last);
        last = next;
        peak = Math.max(peak, heap());
      }
      const cadence = stats(intervals);
      return { cadence, fps: round(1000 / cadence.meanMs), draw: stats(drawTimes) };
    };
    const nearFit = await measure(1, 0.35, 60);
    const zoomed = await measure(3, 2, 180);
    return {
      entities: count,
      firstSubmitMs: round(submitted - start),
      firstReadbackMs: round(firstPaint - start),
      nearFit, zoomed,
      sampledJsHeapIncreaseMiB: round(Math.max(0, peak - before) / MIB),
    };
  } finally {
    canvas.remove();
  }
}

export async function measureApp(count) {
  globalThis.gc?.();
  const before = heap();
  const input = document.querySelector('input[type="file"]');
  const files = new DataTransfer();
  files.items.add(new File([makeDxf(count)], "canvas-benchmark.dxf", { type: "application/dxf" }));
  const canvasSelector = '[aria-label="Drawing Canvas"] canvas';
  let painted = 0, peak = before, first = 0;
  const original = CanvasRenderingContext2D.prototype.fillRect;
  CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
    if (x === 0 && y === 0 && w === this.canvas.width && h === this.canvas.height && this.canvas.matches(canvasSelector)) {
      painted++;
      first ||= performance.now();
    }
    return original.call(this, x, y, w, h);
  };
  const start = performance.now();
  try {
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    while (!painted && performance.now() - start < 19_000) {
      peak = Math.max(peak, heap());
      const error = document.querySelector(".toast-error");
      if (error) return { entities: count, rejected: error.textContent.trim() };
      await frame();
    }
    if (!painted) throw new Error("Application did not draw the DXF");
    const firstFrame = performance.now();
    const stage = document.querySelector('[aria-label="Drawing Canvas"]');
    const rect = stage.getBoundingClientRect();
    const center = { clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 };
    const latency = async (dispatch) => {
      const samples = [];
      for (let i = 0; i < 16; i++) {
        const prior = painted;
        const sent = performance.now();
        dispatch(i);
        while (painted === prior && performance.now() - sent < 2000) {
          await frame();
          peak = Math.max(peak, heap());
        }
        if (painted === prior) throw new Error("Input did not trigger a CAD canvas redraw");
        samples.push(performance.now() - sent);
      }
      return stats(samples);
    };
    const wheel = await latency((i) => stage.dispatchEvent(new WheelEvent("wheel", {
      ...center, deltaY: i % 8 < 4 ? -40 : 40, cancelable: true, bubbles: true,
    })));
    const pointer = { ...center, pointerType: "mouse", pointerId: 64, button: 1, bubbles: true };
    stage.dispatchEvent(new PointerEvent("pointerdown", pointer));
    await frame();
    const pan = await latency((i) => stage.dispatchEvent(new PointerEvent("pointermove", {
      ...pointer, clientX: center.clientX + (i + 1) * 3, clientY: center.clientY + (i + 1),
    })));
    stage.dispatchEvent(new PointerEvent("pointerup", pointer));
    return {
      entities: count, firstDrawStartMs: round(first - start), firstFrameMs: round(firstFrame - start), wheel, pan,
      sampledJsHeapIncreaseMiB: round(Math.max(0, peak - before) / MIB),
    };
  } finally {
    CanvasRenderingContext2D.prototype.fillRect = original;
  }
}

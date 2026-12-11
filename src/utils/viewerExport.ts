/**
 * The viewer's «تصدير»: the drawing with its measurements and markups as a sharp PNG, to save, print or share.
 * A DXF/DWG is re-drawn at 3× the stage; a PDF page uses its page image at full resolution.
 */
import type { MeasurementPin, SheetMarkup } from "../types";
import { renderDxfToCanvas, ParsedDxfResult, DXF_DARK_BG } from "./dxfParser";
import { markupPath } from "./markups";
import { cadTextDirection } from "./cad/cadTextDirection";
import { drawCanvasText, type CanvasTextRun } from "./cad/canvasText";

const W = 1000, H = 700;

function circleThrough(points: { x: number; y: number }[]) {
  if (points.length < 3) return null;
  const [a, b, d] = points;
  const determinant = 2 * (a.x * (b.y - d.y) + b.x * (d.y - a.y) + d.x * (a.y - b.y));
  if (Math.abs(determinant) < 1e-6) return null;
  const aa = a.x * a.x + a.y * a.y;
  const bb = b.x * b.x + b.y * b.y;
  const dd = d.x * d.x + d.y * d.y;
  const x = (aa * (b.y - d.y) + bb * (d.y - a.y) + dd * (a.y - b.y)) / determinant;
  const y = (aa * (d.x - b.x) + bb * (a.x - d.x) + dd * (b.x - a.x)) / determinant;
  return { x, y, radius: Math.hypot(x - a.x, y - a.y) };
}

export interface ExportInput {
  dark: boolean;
  dxf?: ParsedDxfResult;
  layerState?: Record<string, boolean>;
  /** Page image and where it sits in the stage (object-fit: contain). */
  img?: HTMLImageElement | null;
  imgBox?: { ox: number; oy: number; w: number; h: number };
  pins: MeasurementPin[];
  markups: SheetMarkup[];
  blank?: boolean;
  collectText?: (run: CanvasTextRun) => void;
}

/** Draws the sheet; returns null when there is nothing to draw (e.g. a demo sheet). */
export function renderSheetForExport(o: ExportInput): HTMLCanvasElement | null {
  const c = document.createElement("canvas");
  let map: (p: { x: number; y: number }) => { x: number; y: number };
  let k: number; // export px per stage px
  if (o.dxf) {
    k = 3;
    c.width = W * k;
    c.height = H * k;
    // Drawn as the stage at 3× (same fit and padding), so measurements and markups land where they are on screen.
    renderDxfToCanvas(c, o.dxf, o.layerState || {}, undefined, {
      dark: o.dark,
      collectText: o.collectText,
      view: { stageW: W, stageH: H, zoom: k, panX: 0, panY: 0, stageOx: 0, stageOy: 0, dpr: 1 },
    });
    map = (p) => ({ x: p.x * W * k, y: p.y * H * k });
  } else if (o.img && o.img.naturalWidth && o.imgBox) {
    const b = o.imgBox;
    c.width = o.img.naturalWidth;
    c.height = o.img.naturalHeight;
    k = c.width / b.w;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = o.dark ? DXF_DARK_BG : "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    if (o.dark) ctx.filter = "invert(0.9) hue-rotate(180deg)";
    ctx.drawImage(o.img, 0, 0);
    ctx.filter = "none";
    map = (p) => ({ x: ((p.x * W - b.ox) / b.w) * c.width, y: ((p.y * H - b.oy) / b.h) * c.height });
  } else if (o.blank) {
    k = 3;
    c.width = W * k;
    c.height = H * k;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = o.dark ? DXF_DARK_BG : "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    map = (p) => ({ x: p.x * W * k, y: p.y * H * k });
  } else return null;

  const ctx = c.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  // Keep the physical anchor while deriving each label's paragraph direction.
  ctx.textAlign = "left";
  const label = (text: string, x: number, y: number, fontPx: number) => {
    ctx.direction = cadTextDirection(text);
    ctx.font = `bold ${fontPx}px "Segoe UI", Tahoma, Arial, sans-serif`;
    drawCanvasText(ctx, text, x, y, o.collectText);
  };
  const lw = Math.max(2, 2.5 * k);
  for (const pin of o.pins) {
    const pts = pin.points.map(map);
    if (!pts.length) continue;
    ctx.strokeStyle = ctx.fillStyle = pin.color || "#0d9488";
    if (pin.type === "point") {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, 4 * k, 0, Math.PI * 2);
      ctx.fill();
      const coordinates = pin.coordinates ? `X ${pin.coordinates.x} · Y ${pin.coordinates.y} ${pin.coordinates.unit}` : pin.label;
      label(coordinates, pts[0].x + 6 * k, pts[0].y - 6 * k, Math.round(10 * k));
      continue;
    }
    if (pin.type === "count") {
      for (const p of pts) { ctx.beginPath(); ctx.arc(p.x, p.y, 4 * k, 0, Math.PI * 2); ctx.fill(); }
      continue;
    }
    ctx.lineWidth = lw;
    ctx.beginPath();
    if (pin.type === "radius") {
      const circle = circleThrough(pts);
      if (circle) ctx.arc(circle.x, circle.y, circle.radius, 0, Math.PI * 2);
      else pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    } else {
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      if (pin.type === "area") { ctx.closePath(); ctx.globalAlpha = 0.2; ctx.fill(); ctx.globalAlpha = 1; }
    }
    ctx.stroke();
    const a = pts[0];
    label(`${pin.label}: \u2066${pin.calculatedValue} ${pin.unit}\u2069`, a.x + 6 * k, a.y - 6 * k, Math.round(12 * k));
  }
  // Markups: their paths are in stage px; scale them into the export.
  const s = map({ x: 1 / W, y: 0 }).x - map({ x: 0, y: 0 }).x; // export px per stage px
  const o0 = map({ x: 0, y: 0 });
  for (const m of o.markups) {
    ctx.strokeStyle = ctx.fillStyle = m.color;
    if (m.kind === "text") {
      if (m.points.length > 0) {
        const p = map(m.points[0]);
        label(m.text || "", p.x, p.y, Math.round((m.size || 14) * s));
      }
      continue;
    }
    ctx.save();
    ctx.setTransform(s, 0, 0, s, o0.x, o0.y);
    ctx.lineWidth = lw / s;
    ctx.stroke(new Path2D(markupPath(m, W, H, m.size || 14, m.size || 18)));
    ctx.restore();
  }
  return c;
}

export const canvasToBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png"));

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const SVG = "http://www.w3.org/2000/svg";
const svgBaselines: Record<CanvasTextBaseline, string> = {
  top: "text-before-edge", hanging: "hanging", middle: "central", alphabetic: "alphabetic",
  ideographic: "ideographic", bottom: "text-after-edge",
};

export type PlotJob={
  blob:Blob; title:string; width:number; height:number; language:"ar"|"en";
  textRuns:CanvasTextRun[]; drawingOverlay?:SVGSVGElement; fitCadLabels:boolean;
  directName?:string; ink?:DOMRect; native:boolean; mmPerPixel:number|null;
};

export function preparePlot(f:HTMLIFrameElement,job:PlotJob) {
  const {blob,title,width,height,language,textRuns,fitCadLabels,ink}=job;
  const drawingOverlay=job.drawingOverlay?.cloneNode(true) as SVGSVGElement|undefined;
  const url=URL.createObjectURL(blob);
  const d = f.contentDocument!;
  d.open();
  d.write("<!doctype html><html><head></head><body></body></html>");
  d.close();
  d.title = title;
  d.documentElement.lang = language;
  let left = 0, top = 0, right = width, bottom = height;
  if (fitCadLabels) {
    for (const { bounds } of textRuns) {
      if (![bounds.left, bounds.top, bounds.right, bounds.bottom].every(Number.isFinite)) continue;
      // Give edge labels room, within one half-stage around the fitted drawing.
      left = Math.min(left, Math.max(-width / 2, bounds.left - 6));
      right = Math.max(right, Math.min(width * 1.5, bounds.right + 6));
      top = Math.min(top, Math.max(-height / 2, bounds.top - 6));
      bottom = Math.max(bottom, Math.min(height * 1.5, bounds.bottom + 6));
    }
  }
  // Expand the paper and the native overlay together, keeping pins and
  // the background in the original coordinate system.
  if (ink && drawingOverlay) {
    const view=drawingOverlay.viewBox.baseVal;
    if (view.width>0 && view.height>0) {
      const sx=width/view.width, sy=height/view.height;
      left=Math.min(left,(ink.x-view.x)*sx-12);
      top=Math.min(top,(ink.y-view.y)*sy-12);
      right=Math.max(right,(ink.x+ink.width-view.x)*sx+12);
      bottom=Math.max(bottom,(ink.y+ink.height-view.y)*sy+12);
      drawingOverlay.setAttribute("viewBox", [view.x+left/sx,view.y+top/sy,(right-left)/sx,(bottom-top)/sy].join(" "));
    }
  }
  let plotWidth = right - left, plotHeight = bottom - top;
  const style = d.createElement("style");
  d.head.append(style);
  const sheet = d.createElement("main");
  const img = d.createElement("img");
  img.alt = "";
  img.className = "drawing-plane";
  sheet.append(img);
  if (textRuns.length) {
    const overlay = d.createElementNS(SVG, "svg");
    overlay.setAttribute("viewBox", `${left} ${top} ${plotWidth} ${plotHeight}`);
    overlay.setAttribute("preserveAspectRatio", "none");
    for (const run of textRuns) {
      const text = d.createElementNS(SVG, "text");
      const { a, b, c, d: dy, e, f: fy } = run.matrix;
      const rtl = run.direction === "rtl";
      const anchor = run.align === "center" ? "middle"
        : run.align === "left" ? (rtl ? "end" : "start")
        : run.align === "right" ? (rtl ? "start" : "end") : run.align;
      text.setAttribute("transform", `matrix(${a} ${b} ${c} ${dy} ${e} ${fy})`);
      text.setAttribute("x", String(run.x));
      text.setAttribute("y", String(run.y));
      text.setAttribute("direction", rtl ? "rtl" : "ltr");
      text.setAttribute("text-anchor", anchor);
      text.setAttribute("dominant-baseline", svgBaselines[run.baseline]);
      text.setAttribute("fill", run.color);
      text.setAttribute("opacity", String(run.opacity));
      text.style.font = run.font;
      text.style.whiteSpace = "pre";
      text.style.unicodeBidi = "isolate";
      text.textContent = run.text;
      overlay.append(text);
    }
    sheet.append(overlay);
  }
  if (drawingOverlay) {
    const drawing = d.importNode(drawingOverlay, true);
    drawing.removeAttribute("style");
    if(job.native) drawing.setAttribute("data-native-plot","");
    drawing.setAttribute("class", ink ? "expanded-drawing" : "drawing-plane");
    sheet.append(drawing);
  }
  d.body.append(sheet);
  // SVG fallback glyph metrics can extend beyond Canvas ink bounds (notably Arabic marks).
  const labels=sheet.querySelector<SVGSVGElement>("svg:not(.drawing-plane):not(.expanded-drawing)");
  if(fitCadLabels && labels){
    const b=labels.getBBox();
    left=Math.min(left,b.x-12);top=Math.min(top,b.y-12);
    right=Math.max(right,b.x+b.width+12);bottom=Math.max(bottom,b.y+b.height+12);
    plotWidth=right-left;plotHeight=bottom-top;
    labels.setAttribute("viewBox",[left,top,plotWidth,plotHeight].join(" "));
  }
  const view=drawingOverlay?.viewBox.baseVal;
  const mmPerPixel=job.native && view ? view.width/(ink?plotWidth:width) : job.mmPerPixel;
  const source={width:plotWidth,height:job.native && view && !ink ? plotWidth*view.height/view.width : plotHeight,mmPerPixel};
  // Cache the unmodified strokes of the print clone. Never style the live model.
  const strokes=Array.from(sheet.querySelectorAll<SVGElement>("svg[data-draft-geometry] [stroke]"))
    .filter(el=>el.getAttribute("stroke")!=="none" && !el.closest("defs"))
    .map(el=>({el,original:el.getAttribute("stroke-width")}));
  img.src=url;
  return {
    source,sheet,ready:img.decode().then(()=>d.fonts.ready),
    dispose:()=>URL.revokeObjectURL(url),
    apply(p:import("../cad/plotLayout").PlotLayout,mono:boolean,weight:number|null){
      sheet.style.filter=mono?"grayscale(1)":"";
      const userWidth=ink?p.fullW:p.fullW*width/plotWidth;
      for(const {el,original} of strokes){
        if(weight!==null && view?.width) el.setAttribute("stroke-width",String(weight*view.width/userWidth));
        else if(original===null) el.removeAttribute("stroke-width");
        else el.setAttribute("stroke-width",original);
      }
      const {pageW,pageH,width:w,height:h,fullW,fullH,offsetX:x,offsetY:y}=p;
      style.textContent=`@page{size:${pageW}mm ${pageH}mm;margin:0}
        html,body{margin:0;background:white;color-scheme:only light}
        main{position:absolute;overflow:hidden;left:${p.left}mm;top:${p.top}mm;width:${w}mm;height:${h}mm}
        main>img,main>svg{position:absolute;display:block;left:${x}mm;top:${y}mm;width:${fullW}mm;height:${fullH}mm}
        main>.drawing-plane{left:${x-left*fullW/plotWidth}mm;top:${y-top*fullH/plotHeight}mm;
          width:${width*fullW/plotWidth}mm;height:${height*fullH/plotHeight}mm}
        @media screen{body:after{content:"";position:absolute;inset:${p.margin}mm;border:1px dashed #0284c7;pointer-events:none}} `;
    }
  };
}

/** Shares the image through the device's share sheet; falls back to saving it. Returns how it went. */
export async function shareBlob(blob: Blob, name: string, title: string): Promise<"shared" | "saved" | "cancelled"> {
  const file = new File([blob], name, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title }); return "shared"; } catch { return "cancelled"; }
  }
  downloadBlob(blob, name);
  return "saved";
}

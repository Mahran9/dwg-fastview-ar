/**
 * Basic DXF writer — exports a parsed DXF drawing back to a standard DXF file.
 * Supports: LINE, LWPOLYLINE, CIRCLE, ARC, TEXT, INSERT (block references).
 * All numbers use standard 0-9 digits (no locale formatting).
 */
import type { ParsedDxfResult } from "./dxfParser";

function num(v: number): string {
  if (!Number.isFinite(v)) return "0";
  return Number(v.toFixed(6)).toString();
}

export function generateDxf(parsed: ParsedDxfResult, layerState?: Record<string, boolean>, drawnElements?: { type: "line" | "rect" | "circle" | "arc" | "ellipse" | "polyline" | "dimLinear" | "dimAligned" | "dimRadius" | "hatch" | "insert" | "dimAngular" | "dimDiameter" | "dimArc" | "mtext" | "leader"; points: { x: number; y: number }[]; color: string; text?: string }[], pins?: { id: string; type: string; points: { x: number; y: number }[]; bulges?: number[]; color?: string }[]): string {
  const lines: string[] = [];
  const push = (code: number, value: string | number) => {
    lines.push(String(code));
    lines.push(String(value));
  };

  // Header
  push(0, "SECTION");
  push(2, "HEADER");
  push(9, "$ACADVER");
  push(1, "AC1015");
  push(9, "$INSUNITS");
  push(70, parsed.unitInfo?.code ?? 4);
  push(0, "ENDSEC");

  // Tables
  push(0, "SECTION");
  push(2, "TABLES");

  // Layer table
  push(0, "TABLE");
  push(2, "LAYER");
  push(70, Object.keys(parsed.layers || {}).length);
  for (const [name] of Object.entries(parsed.layers || {})) {
    if (layerState && layerState[name] === false) continue;
    push(0, "LAYER");
    push(2, name);
    push(70, 0);
    push(62, 7);
    push(6, "CONTINUOUS");
  }
  push(0, "ENDTAB");
  push(0, "ENDSEC");

  // Entities
  push(0, "SECTION");
  push(2, "ENTITIES");

  const entities = parsed.parsedData?.entities || [];
  for (const e of entities) {
    const type = e.type || "UNKNOWN";
    const layer = e.layer || "0";
    if (layerState && layerState[layer] === false) continue;

    switch (type) {
      case "LINE": {
        push(0, "LINE");
        push(8, layer);
        push(10, num(e.x1 ?? e.vertices?.[0]?.x ?? 0));
        push(20, num(e.y1 ?? e.vertices?.[0]?.y ?? 0));
        push(11, num(e.x2 ?? e.vertices?.[1]?.x ?? 0));
        push(21, num(e.y2 ?? e.vertices?.[1]?.y ?? 0));
        break;
      }
      case "LWPOLYLINE":
      case "POLYLINE": {
        const verts = e.vertices || [];
        if (verts.length < 2) break;
        push(0, "LWPOLYLINE");
        push(8, layer);
        push(90, verts.length);
        push(70, e.closed ? 1 : 0);
        for (const v of verts) {
          push(10, num(v.x));
          push(20, num(v.y));
          if (v.bulge !== undefined) push(42, num(v.bulge));
        }
        break;
      }
      case "CIRCLE": {
        push(0, "CIRCLE");
        push(8, layer);
        push(10, num(e.center?.x ?? 0));
        push(20, num(e.center?.y ?? 0));
        push(40, num(e.radius ?? 0));
        break;
      }
      case "ARC": {
        push(0, "ARC");
        push(8, layer);
        push(10, num(e.center?.x ?? 0));
        push(20, num(e.center?.y ?? 0));
        push(40, num(e.radius ?? 0));
        push(50, num(e.startAngle ?? 0));
        push(51, num(e.endAngle ?? 0));
        break;
      }
      case "TEXT":
      case "MTEXT": {
        push(0, type);
        push(8, layer);
        push(10, num(e.x ?? e.insertionPoint?.x ?? 0));
        push(20, num(e.y ?? e.insertionPoint?.y ?? 0));
        push(40, num(e.height ?? 2.5));
        push(1, String(e.text || e.string || ""));
        break;
      }
      default:
        // Skip unsupported entity types
        break;
    }
  }

  // Add drawn elements
  if (drawnElements) {
    for (const el of drawnElements) {
      if (el.type === "line") {
        push(0, "LINE");
        push(8, "0");
        push(10, num(el.points[0].x));
        push(20, num(el.points[0].y));
        push(11, num(el.points[1].x));
        push(21, num(el.points[1].y));
      } else if (el.type === "rect") {
        const x1 = Math.min(el.points[0].x, el.points[1].x);
        const y1 = Math.min(el.points[0].y, el.points[1].y);
        const x2 = Math.max(el.points[0].x, el.points[1].x);
        const y2 = Math.max(el.points[0].y, el.points[1].y);
        push(0, "LWPOLYLINE");
        push(8, "0");
        push(90, 4);
        push(70, 1);
        push(10, num(x1)); push(20, num(y1));
        push(10, num(x2)); push(20, num(y1));
        push(10, num(x2)); push(20, num(y2));
        push(10, num(x1)); push(20, num(y2));
      } else if (el.type === "circle") {
        const cx = el.points[0].x;
        const cy = el.points[0].y;
        const r = Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y);
        push(0, "CIRCLE");
        push(8, "0");
        push(10, num(cx));
        push(20, num(cy));
        push(40, num(r));
      } else if (el.type === "polyline") {
        push(0, "LWPOLYLINE");
        push(8, "0");
        push(90, el.points.length);
        push(70, 0);
        for (const p of el.points) {
          push(10, num(p.x)); push(20, num(p.y));
        }
      } else if (el.type === "arc") {
        const cx = el.points[0].x;
        const cy = el.points[0].y;
        const r = Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y);
        const startAngle = Math.atan2(el.points[1].y - el.points[0].y, el.points[1].x - el.points[0].x) * 180 / Math.PI;
        const endAngle = Math.atan2(el.points[2].y - el.points[0].y, el.points[2].x - el.points[0].x) * 180 / Math.PI;
        push(0, "ARC");
        push(8, "0");
        push(10, num(cx));
        push(20, num(cy));
        push(30, num(0));
        push(40, num(r));
        push(50, num(startAngle));
        push(51, num(endAngle));
      } else if (el.type === "ellipse") {
        const cx = el.points[0].x;
        const cy = el.points[0].y;
        const rx = Math.abs(el.points[1].x - el.points[0].x);
        const ry = Math.abs(el.points[2].y - el.points[0].y);
        push(0, "ELLIPSE");
        push(8, "0");
        push(10, num(cx));
        push(20, num(cy));
        push(30, num(0));
        push(11, num(rx));
        push(21, num(ry));
        push(31, num(0));
      } else if (el.type === "dimLinear" && el.points.length >= 2) {
        push(0, "LINE");
        push(8, "0");
        push(10, num(el.points[0].x));
        push(20, num(el.points[0].y));
        push(11, num(el.points[1].x));
        push(21, num(el.points[1].y));
        push(0, "TEXT");
        push(8, "0");
        push(10, num((el.points[0].x + el.points[1].x) / 2));
        push(20, num((el.points[0].y + el.points[1].y) / 2));
        push(40, num(2.5));
        push(1, String(el.text || ""));
      } else if (el.type === "mtext" && el.points.length >= 1) {
        push(0, "MTEXT");
        push(8, "0");
        push(10, num(el.points[0].x));
        push(20, num(el.points[0].y));
        push(40, num(2.5));
        push(1, String(el.text || ""));
      } else if (el.type === "leader" && el.points.length >= 2) {
        push(0, "LINE");
        push(8, "0");
        push(10, num(el.points[0].x));
        push(20, num(el.points[0].y));
        push(11, num(el.points[1].x));
        push(21, num(el.points[1].y));
        push(0, "TEXT");
        push(8, "0");
        push(10, num(el.points[1].x));
        push(20, num(el.points[1].y));
        push(40, num(2.5));
        push(1, String(el.text || ""));
      } else if (el.type === "dimAligned" && el.points.length >= 2) {
        push(0, "LINE");
        push(8, "0");
        push(10, num(el.points[0].x));
        push(20, num(el.points[0].y));
        push(11, num(el.points[1].x));
        push(21, num(el.points[1].y));
        push(0, "TEXT");
        push(8, "0");
        push(10, num((el.points[0].x + el.points[1].x) / 2));
        push(20, num((el.points[0].y + el.points[1].y) / 2));
        push(40, num(2.5));
        push(1, String(el.text || ""));
      } else if (el.type === "dimDiameter" && el.points.length >= 2) {
        push(0, "CIRCLE");
        push(8, "0");
        push(10, num(el.points[0].x));
        push(20, num(el.points[0].y));
        push(40, num(Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y)));
        push(0, "TEXT");
        push(8, "0");
        push(10, num(el.points[1].x));
        push(20, num(el.points[1].y));
        push(40, num(2.5));
        push(1, String(el.text || ""));
      } else if (el.type === "dimRadius" && el.points.length >= 2) {
        push(0, "CIRCLE");
        push(8, "0");
        push(10, num(el.points[0].x));
        push(20, num(el.points[0].y));
        push(40, num(Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y)));
        push(0, "TEXT");
        push(8, "0");
        push(10, num(el.points[1].x));
        push(20, num(el.points[1].y));
        push(40, num(2.5));
        push(1, String(el.text || ""));
      } else if (el.type === "dimArc" && el.points.length >= 3) {
        const cx = el.points[0].x;
        const cy = el.points[0].y;
        const r = Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y);
        const startAngle = Math.atan2(el.points[1].y - el.points[0].y, el.points[1].x - el.points[0].x) * 180 / Math.PI;
        const endAngle = Math.atan2(el.points[2].y - el.points[0].y, el.points[2].x - el.points[0].x) * 180 / Math.PI;
        push(0, "ARC");
        push(8, "0");
        push(10, num(cx));
        push(20, num(cy));
        push(30, num(0));
        push(40, num(r));
        push(50, num(startAngle));
        push(51, num(endAngle));
        push(0, "TEXT");
        push(8, "0");
        push(10, num((el.points[1].x + el.points[2].x) / 2));
        push(20, num((el.points[1].y + el.points[2].y) / 2));
        push(40, num(2.5));
        push(1, String(el.text || ""));
      }
    }
  }

  // Export area measurement pins as closed LWPOLYLINE (arcs via bulge, code 42).
  if (pins) {
    for (const pin of pins) {
      if (pin.type !== "area" || !pin.points || pin.points.length < 2) continue;
      push(0, "LWPOLYLINE");
      push(8, "0");
      push(90, pin.points.length);
      push(70, 1);
      for (let i = 0; i < pin.points.length; i++) {
        const p = pin.points[i];
        push(10, num(p.x));
        push(20, num(p.y));
        const b = pin.bulges && i < pin.bulges.length ? pin.bulges[i] : 0;
        if (Math.abs(b) > 1e-6) push(42, num(b));
      }
    }
  }

  push(0, "ENDSEC");
  return lines.join("\n");
}

export function downloadDxf(parsed: ParsedDxfResult, fileName: string, layerState?: Record<string, boolean>, drawnElements?: { type: "line" | "rect" | "circle" | "arc" | "ellipse" | "polyline" | "dimLinear" | "dimAligned" | "dimRadius" | "hatch" | "insert" | "dimAngular" | "dimDiameter" | "dimArc" | "mtext" | "leader"; points: { x: number; y: number }[]; color: string; text?: string }[], pins?: { id: string; type: string; points: { x: number; y: number }[]; bulges?: number[]; color?: string }[]) {
  const content = generateDxf(parsed, layerState, drawnElements, pins);
  const blob = new Blob([content], { type: "application/dxf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName.replace(/\.(dwg|dxf)$/i, "") + "_exported.dxf";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

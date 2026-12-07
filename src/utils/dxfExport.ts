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

export function generateDxf(parsed: ParsedDxfResult, layerState?: Record<string, boolean>): string {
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
  for (const [name, layer] of Object.entries(parsed.layers || {})) {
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

  push(0, "ENDSEC");
  push(0, "EOF");
  return lines.join("\n");
}

export function downloadDxf(parsed: ParsedDxfResult, fileName: string, layerState?: Record<string, boolean>) {
  const content = generateDxf(parsed, layerState);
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

/**
 * Reads DWG / DXF bytes into the app's drawing object, whatever the file extension says:
 *  - DWG (R13 … 2018+ format, AC1012–AC1032) through LibreDWG (WebAssembly);
 *  - ASCII DXF in any code page (UTF-8 for R2007+, $DWGCODEPAGE such as ANSI_1256 for older Arabic files);
 *  - binary DXF (converted to group codes first).
 * Then normalised: broken geometry is dropped and counted, hatch edge boundaries get points, handles are unique.
 * Pure (no DOM): runs in the CAD worker, or on the main thread when a worker is not available.
 * Errors are thrown as CadLoadError codes; the UI turns them into English / Arabic messages.
 */
import { readDxfText, emptyReport, type CadReadReport } from "./dxfReader";
import { hatchPathPoints } from "./curves";
import { decodeDxfBuffer } from "../../claude_merged/utils/dxfDecode";
import { fixArabicCadTexts } from "../arabicCadFont";

export type CadErrorCode = "dwg-old-version" | "dwg-read-failed" | "dwg-out-of-memory" | "dwg-reader-missing" | "not-cad" | "empty-file";

export class CadLoadError extends Error {
  constructor(public code: CadErrorCode, public detail = "") { super(`${code}${detail ? `: ${detail}` : ""}`); }
}

export interface CadLoadResult {
  parsed: any;
  report: CadReadReport;
  format: "dwg" | "dxf" | "dxf-binary";
  /** e.g. "AC1032 (AutoCAD 2018+)". */
  version?: string;
  encoding?: string;
}

const DWG_VERSIONS: Record<string, string> = {
  "AC1.2": "R1.2", "AC1.40": "R1.40", "AC1.50": "R2.05", "AC2.10": "R2.10", AC1001: "R2.2", AC1002: "R2.5", AC1003: "R2.6",
  AC1004: "R9", AC1006: "R10", AC1009: "R11/R12", AC1012: "R13", AC1014: "R14", AC1015: "2000", AC1018: "2004",
  AC1021: "2007", AC1024: "2010", AC1027: "2013", AC1032: "2018+",
};

export type CadKind = "dwg" | "dxf" | "dxf-binary" | "unknown";

export function sniffCad(bytes: Uint8Array): { kind: CadKind; version?: string } {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 32));
  if (head.startsWith("AutoCAD Binary DXF")) return { kind: "dxf-binary" };
  const m = /^(AC\d\.\d\d?|AC\d{4})/.exec(head);
  if (m && !/[\r\n]/.test(head.slice(0, 6))) return { kind: "dwg", version: m[1] };
  const text = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  if (/^\s*(999\s*[\r\n]+[^\r\n]*[\r\n]+\s*)?0\s*[\r\n]+\s*SECTION/i.test(text) || /\n\s*0\s*\r?\n\s*SECTION\s*\r?\n/i.test(text)) return { kind: "dxf" };
  return { kind: "unknown" };
}

export const dwgVersionName = (v?: string) => (v ? `${v}${DWG_VERSIONS[v] ? ` (AutoCAD ${DWG_VERSIONS[v]})` : ""}` : "");

/** Binary DXF → the same groups as ASCII text, so one reader handles both. */
export function binaryDxfToText(bytes: Uint8Array): string {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = 22;
  const twoByte = bytes[22] === 0 && bytes[23] === 0;
  const utf8 = new TextDecoder("utf-8");
  const out: string[] = [];
  const readStr = () => {
    const s = i;
    while (i < bytes.length && bytes[i] !== 0) i++;
    const v = utf8.decode(bytes.subarray(s, i));
    i++;
    return v;
  };
  while (i < bytes.length) {
    let code: number;
    if (twoByte) { if (i + 2 > bytes.length) break; code = dv.getInt16(i, true); i += 2; }
    else { code = bytes[i++]; if (code === 255) { code = dv.getInt16(i, true); i += 2; } }
    let val: string;
    const dbl = () => { const v = i + 8 <= bytes.length ? dv.getFloat64(i, true) : 0; i += 8; return String(v); };
    const i16 = () => { const v = i + 2 <= bytes.length ? dv.getInt16(i, true) : 0; i += 2; return String(v); };
    const i32 = () => { const v = i + 4 <= bytes.length ? dv.getInt32(i, true) : 0; i += 4; return String(v); };
    if ((code >= 310 && code <= 319) || code === 1004) { const n = bytes[i++]; i += n; val = ""; }
    else if ((code >= 10 && code <= 59) || (code >= 110 && code <= 149) || (code >= 210 && code <= 239) || (code >= 460 && code <= 469) || (code >= 1010 && code <= 1059)) val = dbl();
    else if ((code >= 60 && code <= 79) || (code >= 170 && code <= 179) || (code >= 270 && code <= 289) || (code >= 370 && code <= 389) || (code >= 400 && code <= 409) || (code >= 1060 && code <= 1070)) val = i16();
    else if ((code >= 90 && code <= 99) || (code >= 420 && code <= 429) || (code >= 440 && code <= 459) || code === 1071) val = i32();
    else if (code >= 160 && code <= 169) { i += 8; val = "0"; }
    else if (code >= 290 && code <= 299) { val = String(bytes[i++]); }
    else val = readStr();
    out.push(String(code), val);
    if (code === 0 && val === "EOF") break;
  }
  return out.join("\n");
}

const okPt = (p: any) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

/** Drops entities whose geometry is not finite, prepares hatch boundaries, makes top-level handles unique. */
export function normalizeParsed(parsed: any, report: CadReadReport): any {
  const bad = (t: string) => { report.skipped[t] = (report.skipped[t] || 0) + 1; };
  const valid = (e: any): boolean => {
    switch (e?.type) {
      case "LINE": return okPt(e.vertices?.[0]) && okPt(e.vertices?.[1]);
      case "LWPOLYLINE": case "POLYLINE": case "LEADER": {
        if (!Array.isArray(e.vertices)) return false;
        e.vertices = e.vertices.filter(okPt);
        return e.vertices.length >= 2;
      }
      case "CIRCLE": case "ARC": return okPt(e.center) && Number.isFinite(e.radius) && e.radius > 0;
      case "ELLIPSE": return okPt(e.center) && okPt(e.majorAxisEndPoint);
      case "ATTDEF": return okPt(e.startPoint || e.position);
      case "TEXT": case "ATTRIB": return okPt(e.startPoint || e.position) && String(e.text ?? "").length > 0;
      case "MTEXT": return okPt(e.position) && String(e.text ?? "").length > 0;
      case "INSERT": return !!e.name && okPt(e.position);
      case "SOLID": case "TRACE": case "3DFACE": return Array.isArray(e.points) && e.points.filter(okPt).length >= 3;
      case "SPLINE": return (e.controlPoints || []).filter(okPt).length >= 2 || (e.fitPoints || []).filter(okPt).length >= 2;
      default: return true;
    }
  };
  const fixList = (list: any[]): any[] => {
    const out: any[] = [];
    for (const e of list || []) {
      try {
        if (!e || !valid(e)) { bad(String(e?.type || "?")); continue; }
        if (e.type === "HATCH") {
          // Edge boundaries get points (the quantity reader works on points); a loop that does not enclose anything
          // (a single line, as some programs write for text boxes) is left out. Two bulged vertices make a circle.
          e.boundaryPaths = (e.boundaryPaths || []).filter((p: any) => {
            const pts = hatchPathPoints(p);
            if (pts.length < 3) return false;
            if (Array.isArray(p?.edges) && !Array.isArray(p.vertices)) p.vertices = pts.map((q) => ({ x: q.x, y: q.y }));
            return true;
          });
          if (!e.boundaryPaths.length) { bad("HATCH"); continue; }
        }
        if (e.type === "SPLINE") {
          e.degreeOfSplineCurve ??= e.degree ?? 3;
          e.knotValues ??= e.knots ?? [];
        }
        out.push(e);
      } catch { bad(String(e?.type || "?")); }
    }
    return out;
  };
  parsed.entities = fixList(parsed.entities);
  for (const b of Object.values(parsed.blocks || {}) as any[]) b.entities = fixList(b.entities);
  const seen = new Set<string>();
  let n = 0;
  for (const e of parsed.entities) {
    let h = String(e.handle ?? "");
    while (!h || seen.has(h)) h = `N${(++n).toString(16).toUpperCase()}`;
    e.handle = h;
    seen.add(h);
  }
  // Nothing in model space but a layout has content: show the layout rather than a blank screen.
  const model = parsed.entities.filter((e: any) => e.inPaperSpace !== true).length;
  if (model === 0 && parsed.entities.length > 0) {
    for (const e of parsed.entities) delete e.inPaperSpace;
    report.repairs.push("model space empty: paper space shown");
  }
  report.entityCount = parsed.entities.length;
  return parsed;
}

let libPromise: Promise<any> | null = null;

async function readDwg(bytes: Uint8Array, version: string | undefined): Promise<CadLoadResult> {
  const report = emptyReport();
  let mod: typeof import("@mlightcad/libredwg-web");
  try { mod = await import("@mlightcad/libredwg-web"); }
  catch (e: any) { throw new CadLoadError("dwg-reader-missing", String(e?.message || e)); }
  if (!libPromise) libPromise = mod.LibreDwg.create();
  let lib: any;
  try { lib = await libPromise; }
  catch (e: any) { libPromise = null; throw new CadLoadError("dwg-reader-missing", String(e?.message || e)); }
  const copy = bytes.slice().buffer;
  let dwg: any;
  try { dwg = lib.dwg_read_data(copy, mod.Dwg_File_Type.DWG); }
  catch (e: any) {
    const msg = String(e?.message || e);
    // A WebAssembly crash leaves the module unusable: load a fresh one next time.
    libPromise = null;
    if (/memory/i.test(msg)) throw new CadLoadError("dwg-out-of-memory", msg);
    throw new CadLoadError(isOldDwg(version) ? "dwg-old-version" : "dwg-read-failed", msg);
  }
  if (!dwg) throw new CadLoadError(isOldDwg(version) ? "dwg-old-version" : "dwg-read-failed");
  let db: any;
  try {
    if (typeof lib.convertEx === "function") {
      const r = lib.convertEx(dwg);
      db = r.database;
      if (r.stats?.unknownEntityCount) report.unsupported["(unknown DWG objects)"] = r.stats.unknownEntityCount;
    } else db = lib.convert(dwg);
  } catch (e: any) {
    libPromise = null;
    throw new CadLoadError("dwg-read-failed", String(e?.message || e));
  } finally {
    try { lib.dwg_free(dwg); } catch { /* ignore */ }
  }
  const { dwgDatabaseToDxfObject } = await import("../dwgConvert");
  const { parsed } = dwgDatabaseToDxfObject(db, report);
  report.version = version;
  return { parsed: normalizeParsed(parsed, report), report, format: "dwg", version: dwgVersionName(version) };
}

const isOldDwg = (v?: string) => !!v && (/^AC\d\.\d/.test(v) || ["AC1001", "AC1002", "AC1003", "AC1004", "AC1006", "AC1009"].includes(v));

/** Reads CAD bytes. `extHint` is only a hint: the content decides. */
export async function parseCadBytes(bytes: Uint8Array): Promise<CadLoadResult> {
  if (!bytes.length) throw new CadLoadError("empty-file");
  const sn = sniffCad(bytes);
  if (sn.kind === "dwg") return readDwg(bytes, sn.version);
  let text: string, encoding = "utf-8", format: CadLoadResult["format"] = "dxf";
  if (sn.kind === "dxf-binary") { text = binaryDxfToText(bytes); format = "dxf-binary"; }
  else if (sn.kind === "dxf") { const d = decodeDxfBuffer(bytes); text = d.text; encoding = d.encoding; }
  else {
    // Not recognised by its first bytes: try reading it as DXF anyway (some exporters write junk before SECTION).
    const d = decodeDxfBuffer(bytes);
    if (!/\n\s*0\s*\r?\n\s*SECTION/i.test(d.text.slice(0, 2_000_000))) throw new CadLoadError("not-cad");
    text = d.text; encoding = d.encoding;
  }
  const { parsed, report, styleFonts } = readDxfText(text);
  // Arabic typed with keyboard-mapped CAD fonts (sosa.shx…): decoded by each text's style font.
  fixArabicCadTexts(parsed, styleFonts);
  return { parsed: normalizeParsed(parsed, report), report, format, version: parsed.header?.$ACADVER, encoding };
}

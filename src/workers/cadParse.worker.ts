/// <reference lib="webworker" />
/**
 * Reads DWG / DXF files off the main thread, so a large drawing never freezes the app while it opens.
 * Replies { id, ok, result } or { id, ok: false, code, detail }.
 */
import { parseCadBytes, CadLoadError } from "../utils/cad/cadLoad";

self.onmessage = async (ev: MessageEvent<{ id: number; buffer: ArrayBuffer }>) => {
  const { id, buffer } = ev.data;
  try {
    const result = await parseCadBytes(new Uint8Array(buffer));
    (self as unknown as Worker).postMessage({ id, ok: true, result });
  } catch (e) {
    const err = e as CadLoadError;
    (self as unknown as Worker).postMessage({ id, ok: false, code: err?.code || "dwg-read-failed", detail: String(err?.detail || err?.message || e) });
  }
};

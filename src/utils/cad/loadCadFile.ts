/**
 * Opens a DWG / DXF file in the CAD worker (off the main thread). If the worker cannot start or dies (out of memory,
 * blocked by the browser), the file is read on the main thread instead, so a file never fails only because of the
 * worker. Messages for every failure are given in English and Arabic.
 */
import { CadLoadError, type CadErrorCode, type CadLoadResult } from "./cadLoad";
import { t as tr } from "../../i18n";

let seq = 0;

function viaWorker(buffer: ArrayBuffer): Promise<CadLoadResult> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("../../workers/cadParse.worker.ts", import.meta.url), { type: "module" });
    } catch (e) {
      reject(Object.assign(new Error("worker-unavailable"), { workerFailure: true, cause: e }));
      return;
    }
    const id = ++seq;
    const done = () => { try { worker.terminate(); } catch { /* ignore */ } };
    worker.onmessage = (ev: MessageEvent) => {
      if (ev.data?.id !== id) return;
      done();
      if (ev.data.ok) resolve(ev.data.result as CadLoadResult);
      else reject(new CadLoadError(ev.data.code as CadErrorCode, ev.data.detail));
    };
    worker.onerror = (ev) => {
      ev.preventDefault?.();
      done();
      reject(Object.assign(new Error(ev.message || "worker-error"), { workerFailure: true }));
    };
    // The worker gets its own copy: the original buffer stays usable for re-export and re-reads.
    const copy = buffer.slice(0);
    worker.postMessage({ id, buffer: copy }, [copy]);
  });
}

export async function loadCadFile(buffer: ArrayBuffer): Promise<CadLoadResult> {
  try {
    return await viaWorker(buffer);
  } catch (e: any) {
    if (!e?.workerFailure) throw e;
    console.warn("CAD worker unavailable; reading on the main thread.", e);
    await new Promise((r) => setTimeout(r, 0));
    const { parseCadBytes } = await import("./cadLoad");
    return parseCadBytes(new Uint8Array(buffer));
  }
}

/** A clear message for a load failure (in the app's current language). */
export function cadErrorMessage(e: unknown, version?: string): string {
  const code = (e as CadLoadError)?.code;
  switch (code) {
    case "dwg-old-version":
      return tr("ملف DWG بإصدار قديم جداً ({0}) لا يقرؤه هذا العارض. افتحه في برنامج CAD واحفظه بصيغة DWG 2000 أو أحدث، أو DXF.", [version || "R12"]);
    case "dwg-out-of-memory":
      return tr("ملف DWG أكبر من الذاكرة المتاحة للمتصفح. أغلق التبويبات الأخرى وأعد المحاولة، أو احفظه DXF.");
    case "dwg-reader-missing":
      return tr("تعذر تحميل قارئ DWG في هذا المتصفح. حدّث المتصفح أو احفظ الملف بصيغة DXF.");
    case "dwg-read-failed":
      return tr("تعذر قراءة ملف DWG ({0}). قد يكون الملف تالفاً أو محمياً. احفظه من برنامج CAD بصيغة DXF وأعد فتحه.", [version || "DWG"]);
    case "not-cad":
      return tr("الملف ليس ملف DWG أو DXF صالحاً.");
    case "empty-file":
      return tr("الملف فارغ.");
    default:
      return (e as Error)?.message || tr("تعذر قراءة الملف.");
  }
}

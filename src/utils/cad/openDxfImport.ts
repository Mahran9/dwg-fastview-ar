import { getLang, t } from "../../i18n";
import type { ParsedDxfResult } from "../dxfParser";
import { checkDxfSize, DXF_IMPORT_TIMEOUT_MS, DxfImportError, type DxfImportCode } from "./dxfImportPolicy";

export const DXF_OPENED_EVENT = "cad-studio-dxf-opened";

export async function openDxfImport(file: File, signal: AbortSignal): Promise<ParsedDxfResult> {
  checkDxfSize(file.size);
  if (signal.aborted) throw new DxfImportError("cancelled");
  const buffer = await file.arrayBuffer();
  if (signal.aborted) throw new DxfImportError("cancelled");
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("../../workers/dxfImport.worker.ts", import.meta.url), { type: "module" });
    } catch {
      reject(new DxfImportError("worker"));
      return;
    }
    const cleanup = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    };
    const fail = (code: DxfImportCode) => {
      cleanup();
      reject(new DxfImportError(code));
    };
    const cancel = () => fail("cancelled");
    const timer = window.setTimeout(() => fail("timeout"), DXF_IMPORT_TIMEOUT_MS);
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data }: MessageEvent<{ ok: true; result: ParsedDxfResult } | { ok: false; code: DxfImportCode }>) => {
      if (data?.ok === false) { fail(data.code); return; }
      if (!data?.ok || !Array.isArray(data.result?.layers) || !Array.isArray(data.result?.parsedData?.entities)) {
        fail("worker");
        return;
      }
      cleanup();
      resolve(data.result);
    };
    worker.onerror = (event) => { event.preventDefault(); fail("worker"); };
    worker.onmessageerror = () => fail("worker");
    try {
      // Only DXF uses this transferred buffer. The original File remains available for later reads.
      worker.postMessage({ buffer, language: getLang() }, [buffer]);
    } catch {
      fail("worker");
    }
  });
}

const messages: Record<DxfImportCode, string> = {
  empty: "ملف DXF فارغ.",
  size: "ملف DXF يتجاوز الحد الحالي (32 ميغابايت).",
  binary: "هذا ملف DXF ثنائي. احفظ نسخة DXF نصية ثم أعد فتحها.",
  dwg: "محتوى الملف DWG. افتحه بامتداد DWG الصحيح.",
  format: "تعذر التعرف على بنية DXF نصية تتضمن قسم الكيانات.",
  numeric: "يحتوي DXF على إحداثيات أو قيم هندسية غير صالحة أو خارج النطاق.",
  complexity: "يتجاوز DXF حدود تعقيد الرسم. جرّب فتح جزء أصغر منه.",
  blocks: "يتجاوز DXF حدود تداخل البلوكات أو تكرارها، أو يحتوي مرجعاً دائرياً.",
  "no-geometry": "لا يحتوي DXF على عناصر مدعومة قابلة للعرض.",
  timeout: "استغرقت قراءة DXF أكثر من المهلة المحددة. جرّب ملفاً أصغر.",
  worker: "تعذر تشغيل قارئ DXF المعزول في هذا المتصفح.",
  cancelled: "أُلغيت قراءة DXF.",
};

export function dxfImportMessage(error: unknown): string {
  return t(error instanceof DxfImportError ? messages[error.code] ?? messages.worker : messages.format);
}

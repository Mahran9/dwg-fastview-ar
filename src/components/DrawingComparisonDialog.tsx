import { useState } from "react";
import { compareDrawingLines } from "../cad/drawingComparison";
import type { DrawingDocument } from "../cad/drawingDocument";
import { decodeDrawingSnapshot, MAX_SNAPSHOT_BYTES } from "../cad/drawingSnapshot";
import { parseDrawingNumber } from "../cad/engineeringCoordinates";
import { t } from "../i18n";
import { SettingsDialog } from "./SettingsDialog";

type Result = ReturnType<typeof compareDrawingLines>;
type Line = Extract<Result, { ok: true }>["added"][number];
const reasons = {
  reference: "اختر نسخة من المستند نفسه.",
  units: "حدّد وحدة هندسية في النسختين.",
  tolerance: "أدخل سماحية موجبة بالمليمتر.",
  unsupported: "تدعم المقارنة حاليًا المستندات التي تحتوي على خطوط فقط.",
  geometry: "وجدت المقارنة بيانات خطوط غير صالحة.",
};

function LineEvidence({ line }: { line: Line }) {
  return <div className="break-all">
    <bdi>{line.id}</bdi> · <bdi>{line.layer.name}</bdi> · <bdi>{line.color}</bdi> · {t(line.layer.visible ? "مرئية" : "مخفية")}
    <div dir="ltr">{line.points.map(({ x, y }) => `(${x}, ${y})`).join(" → ")} mm</div>
  </div>;
}

export function DrawingComparisonDialog({ document, close }: { document: DrawingDocument; close: () => void }) {
  const [file, setFile] = useState<File>();
  const [tolerance, setTolerance] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Extract<Result, { ok: true }>>();
  const [page, setPage] = useState(0);
  const clear = () => { setResult(undefined); setError(""); setPage(0); };
  const compare = async () => {
    if (!file || busy) return;
    clear();
    const distance = parseDrawingNumber(tolerance);
    if (distance === null || distance <= 0) { setError(reasons.tolerance); return; }
    if (file.size > MAX_SNAPSHOT_BYTES) { setError("النسخة المرجعية تتجاوز حد حجم الملف."); return; }
    setBusy(true);
    try {
      const reference = decodeDrawingSnapshot(await file.text()).document;
      const comparison = compareDrawingLines(reference, document, distance);
      if (comparison.ok) setResult(comparison);
      else setError(reasons[comparison.reason]);
    } catch {
      setError("تعذّرت قراءة نسخة CAD Studio المرجعية.");
    } finally {
      setBusy(false);
    }
  };
  const added = result?.added.length ?? 0;
  const removed = result?.removed.length ?? 0;
  const changed = added + removed + (result?.modified.length ?? 0);
  return <SettingsDialog title={t("مقارنة المخطط")} close={close}>
    <form className="grid gap-3" onSubmit={e => { e.preventDefault(); void compare(); }}>
      <p>{t("اختر ملف CAD Studio محفوظًا من المخطط نفسه. النسخة المفتوحة هي النسخة المعدّلة.")}</p>
      <label className="flex-col !items-start">{t("النسخة المرجعية")}
        <input className="max-w-full min-w-0" type="file" accept=".cadstudio" disabled={busy}
          onChange={e => { setFile(e.currentTarget.files?.[0]); clear(); }} />
      </label>
      <label className="flex-col !items-start">{t("السماحية بالمليمتر")}
        <input className="w-full rounded border border-border-subtle bg-surface-panel px-2 py-1" dir="ltr" inputMode="decimal"
          value={tolerance} disabled={busy} onChange={e => { setTolerance(e.target.value); clear(); }} />
      </label>
      <button className="btn btn-primary" disabled={!file || busy}>{t(busy ? "جارٍ المقارنة" : "قارن النسختين")}</button>
      {error && <p role="alert">{t(error)}</p>}
    </form>
    {result && <section className="grid gap-2">
      <p role="status">{t("إضافة {0} · حذف {1} · تعديل {2} · ضمن السماحية {3}",
        [added, removed, result.modified.length, result.unchanged])}</p>
      {Array.from({ length: Math.min(20, changed - page * 20) }, (_, offset) => {
        const index = page * 20 + offset;
        const modified = result.modified[index - added - removed];
        const line = index < added ? result.added[index] : result.removed[index - added];
        return <div className="rounded border border-border-subtle p-2" key={index}>
          {modified ? <>
            <strong>{t("خط معدّل")} · <bdi>{modified.endpointDeltaMm} mm</bdi></strong>
            <div>{t("قبل")}<LineEvidence line={modified.before}/></div>
            <div>{t("بعد")}<LineEvidence line={modified.after}/></div>
          </> : <>
            <strong>{t(index < added ? "خط مضاف" : "خط محذوف")}</strong><LineEvidence line={line}/>
          </>}
        </div>;
      })}
      {changed > 20 && <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>{t("السابق")}</button>
        <button type="button" className="btn" disabled={(page + 1) * 20 >= changed} onClick={() => setPage(page + 1)}>{t("التالي")}</button>
      </div>}
    </section>}
  </SettingsDialog>;
}

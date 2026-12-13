import { useState } from "react";
import { compareDrawingRevisions } from "../cad/drawingComparison";
import type { DrawingDocument } from "../cad/drawingDocument";
import { decodeDrawingSnapshot, MAX_SNAPSHOT_BYTES } from "../cad/drawingSnapshot";
import { parseDrawingNumber } from "../cad/engineeringCoordinates";
import { t } from "../i18n";
import { SettingsDialog } from "./SettingsDialog";

type Result = ReturnType<typeof compareDrawingRevisions>;
type Entity = Extract<Result, { ok: true }>["added"][number];
const reasons = {
  complexity: "تجاوزت المقارنة حد معالجة الرؤوس. قسّم المقارنة إلى ملفات أصغر.",
  reference: "اختر نسخة من المستند نفسه.",
  units: "حدّد وحدة هندسية في النسختين.",
  tolerance: "أدخل سماحية موجبة بالمليمتر.",
  unsupported: "تدعم المقارنة الخطوط والدوائر والمستطيلات والأقواس والخطوط المتعددة فقط.",
  geometry: "وجدت المقارنة بيانات هندسية غير صالحة.",
};

const displayMm = (value: number) => Number(value.toPrecision(12));
const degrees = (radians: number) => Number((radians * 180 / Math.PI).toPrecision(12));

function EntityEvidence({ entity }: { entity: Entity }) {
  const [first, second] = entity.points;
  const point = ({ x, y }: typeof first) => `(${displayMm(x)}, ${displayMm(y)}) mm`;
  return <div className="break-all">
    <bdi>{entity.id}</bdi> · <bdi>{entity.layer.name}</bdi> · <bdi>{entity.color}</bdi> · {t(entity.layer.visible ? "مرئية" : "مخفية")}
    {entity.arc && <div>{t("اتجاه البداية")} <bdi>{degrees(entity.arc.start)}°</bdi> · {t("المسح عكس عقارب الساعة")} <bdi>{degrees(entity.arc.sweep)}°</bdi></div>}
    {entity.path ? <>
      <div>{t(entity.path.closed ? "خط متعدد مغلق" : "خط متعدد مفتوح")}</div>
      <div>{t("عدد الرؤوس")} {entity.path.vertices.length} · {t("طول المسار")} <bdi>{displayMm(entity.path.lengthMm)} mm</bdi></div>
      <details><summary>{t("عدد الرؤوس")} ({entity.path.vertices.length})</summary>
        <div dir="ltr" className="max-h-40 overflow-auto">{entity.path.vertices.map(point).join(" → ")}</div>
      </details>
    </> : entity.type === "circle" || entity.arc ? <>
      <div>{t("المركز")} <bdi>{point(first)}</bdi></div>
      <div>{t("نصف القطر")} <bdi>{displayMm(Math.hypot(second.x - first.x, second.y - first.y))} mm</bdi></div>
    </> : <div dir="ltr">{point(first)} → {point(second)}</div>}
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
      const comparison = compareDrawingRevisions(reference, document, distance);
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
        const entity = index < added ? result.added[index] : result.removed[index - added];
        return <div className="rounded border border-border-subtle p-2" key={index}>
          {modified ? <>
            {modified.kind === "polyline" ? <>
              <strong>{t("خط متعدد معدّل")}</strong>
              {modified.closureChanged && <div>{t("تغيّرت حالة الإغلاق")}</div>}
              <div>{t("فرق طول المسار")} <bdi>{displayMm(modified.lengthDeltaMm)} mm</bdi></div>
              <div>{modified.vertexDeltaMm === null ? t("تعذرت مطابقة الرؤوس لاختلاف عددها") :
                <>{t("أقل إزاحة قصوى للرؤوس")} <bdi>{displayMm(modified.vertexDeltaMm)} mm</bdi></>}</div>
            </> : modified.kind === "rect" ? <>
              <strong>{t("مستطيل معدّل")}</strong>
              <div>{t("أكبر إزاحة للزوايا")} <bdi>{displayMm(modified.cornerDeltaMm)} mm</bdi></div>
              <div>{t("فرق العرض")} <bdi>{displayMm(modified.widthDeltaMm)} mm</bdi></div>
              <div>{t("فرق الارتفاع")} <bdi>{displayMm(modified.heightDeltaMm)} mm</bdi></div>
            </> : modified.kind === "circle" || modified.kind === "arc" ? <>
              <strong>{t(modified.kind === "arc" ? "قوس معدّل" : "دائرة معدّلة")}</strong>
              {modified.kind === "arc" && <>
                <div>{t("فرق اتجاه البداية")} <bdi>{degrees(modified.startDelta)}°</bdi></div>
                <div>{t("فرق زاوية المسح")} <bdi>{degrees(modified.sweepDelta)}°</bdi></div>
                <div>{t("الفارق الزاوي بالمليمتر")} <bdi>{displayMm(modified.angularDistanceMm)} mm</bdi></div>
              </>}
              <div>{t("إزاحة المركز")} <bdi>{displayMm(modified.centerDeltaMm)} mm</bdi></div>
              <div>{t("فرق نصف القطر")} <bdi>{modified.radiusDeltaMm > 0 ? "+" : ""}{displayMm(modified.radiusDeltaMm)} mm</bdi></div>
            </> : modified.kind === "line"
              ? <strong>{t("خط معدّل")} · <bdi>{displayMm(modified.endpointDeltaMm)} mm</bdi></strong>
              : <strong>{t("تغيّر نوع العنصر")}</strong>}
            <div>{t("قبل")}<EntityEvidence entity={modified.before}/></div>
            <div>{t("بعد")}<EntityEvidence entity={modified.after}/></div>
          </> : <>
            <strong>{t(entity.path ? (index < added ? "خط متعدد مضاف" : "خط متعدد محذوف") : entity.arc ? (index < added ? "قوس مضاف" : "قوس محذوف") : entity.type === "rect" ? (index < added ? "مستطيل مضاف" : "مستطيل محذوف") : entity.type === "circle"
              ? (index < added ? "دائرة مضافة" : "دائرة محذوفة")
              : (index < added ? "خط مضاف" : "خط محذوف"))}</strong>
            <EntityEvidence entity={entity}/>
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

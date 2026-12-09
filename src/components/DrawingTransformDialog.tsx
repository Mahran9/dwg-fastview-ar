import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { parseDrawingTransform, type DrawingTransform, type DrawingTransformMode } from "../cad/drawingTransform";
import type { EngineeringUnit } from "../cad/engineeringCoordinates";

const titles = {
  move: "نقل التحديد", copy: "نسخ التحديد", rotate: "تدوير التحديد",
  scale: "تحجيم التحديد", mirror: "عكس التحديد",
};

export function DrawingTransformDialog({ mode, unit, unitLabel, onApply, onClose }: {
  mode: Exclude<DrawingTransformMode, "erase">;
  unit: EngineeringUnit;
  unitLabel: string;
  onApply: (command: DrawingTransform) => boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [first, setFirst] = useState("0,0");
  const [second, setSecond] = useState(mode === "rotate" ? "90" : mode === "scale" ? "2" : "1,0");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const translation = mode === "move" || mode === "copy";
  const firstLabel = translation ? "الإزاحة dX,dY" : mode === "mirror" ? "بداية محور الانعكاس X,Y" : "نقطة الارتكاز X,Y";
  const secondLabel = { rotate: "الزاوية عكس عقارب الساعة (درجة)", scale: "معامل القياس", mirror: "نهاية محور الانعكاس X,Y" };

  return (
    <dialog ref={dialog} className="m-auto w-[min(92vw,25rem)] rounded-xl border border-border-subtle bg-surface-panel p-4 text-text shadow-xl backdrop:bg-black/50"
      aria-label={tr(titles[mode])} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <form className="grid gap-3" onSubmit={(event) => {
        event.preventDefault();
        const command = parseDrawingTransform(mode, first, second, unit);
        if (!command) { setError(tr("أدخل قيمًا هندسية صالحة.")); return; }
        if (!onApply(command)) { setError(tr("تعذر تطبيق التعديل على التحديد. تحقق من نوع العناصر وحدود الإحداثيات.")); return; }
        onClose();
      }}>
        <h2 className="text-sm font-bold">{tr(titles[mode])}</h2>
        <label className="grid gap-1 text-xs">{tr(firstLabel)} <bdi>{unitLabel}</bdi>
          <input dir="ltr" value={first} autoFocus onChange={(event) => { setFirst(event.target.value); setError(null); }}
            className="rounded border border-border-subtle bg-surface px-2 py-1.5 text-text" />
        </label>
        {!translation && <label className="grid gap-1 text-xs">{tr(secondLabel[mode])}{mode === "mirror" && <bdi>{unitLabel}</bdi>}
          <input dir="ltr" value={second} onChange={(event) => { setSecond(event.target.value); setError(null); }}
            className="rounded border border-border-subtle bg-surface px-2 py-1.5 text-text" />
        </label>}
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-outline" onClick={onClose}>{tr("إلغاء")}</button>
          <button type="submit" className="btn btn-primary">{tr("تطبيق")}</button>
        </div>
      </form>
    </dialog>
  );
}

import { useState } from "react";
import { X } from "lucide-react";
import { t as tr } from "../i18n";
import { parseNumericShape, type NumericShape } from "../cad/numericShapes";
import type { DrawnElement } from "../cad/drawingDocument";
import type { EngineeringUnit } from "../cad/engineeringCoordinates";

const formFields: Record<NumericShape, readonly [string, string][]> = {
  rect: [["الركن الأول X,Y", "0,0"], ["الركن المقابل X,Y أو @dX,dY", "@300,200"]],
  circle: [["المركز X,Y", "0,0"], ["نصف القطر", "100"]],
  arc: [["المركز X,Y", "0,0"], ["نصف القطر", "100"], ["زاوية البداية، زاوية القوس (بالدرجات عكس عقارب الساعة)", "0,90"]],
  ellipse: [["المركز X,Y", "0,0"], ["نهاية نصف المحور الأكبر X,Y أو @dX,dY", "@200,100"], ["نصف المحور الأصغر", "60"]],
  polyline: [["رؤوس الخط، نقطة X,Y أو @dX,dY في كل سطر", "0,0\n@300,0\n@0,200"]],
};
const formNames: Record<NumericShape, string> = {
  rect: "رسم مستطيل بالإحداثيات", circle: "رسم دائرة بالإحداثيات", arc: "رسم قوس بالإحداثيات",
  ellipse: "رسم قطع ناقص بالإحداثيات", polyline: "رسم خط متعدد بالإحداثيات",
};

export function NumericShapeForm({ type, unit, onCreate, onClose }: {
  type: NumericShape;
  unit?: EngineeringUnit;
  onCreate: (shape: DrawnElement) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState<string[]>([]);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState(false);
  const fieldStyle = "w-full min-w-24 rounded border border-border-subtle bg-surface-panel px-2 py-1 text-text";
  return (
    <form aria-label={tr(formNames[type])} className="cad-numeric-panel"
      onSubmit={(event) => {
        event.preventDefault();
        const shape = unit && parseNumericShape(type, values, unit, closed);
        if (!shape) { setError(true); return; }
        setError(false);
        onCreate(shape);
      }}>
      {formFields[type].map(([label, placeholder], index) => {
        const update = (value: string) => {
          setValues((previous) => Object.assign([...previous], { [index]: value }));
          setError(false);
        };
        return <label key={label} className="grid gap-1">{tr(label)}
          {type === "polyline"
            ? <textarea rows={3} dir="ltr" placeholder={placeholder} value={values[index] ?? ""} className={fieldStyle} onChange={(event) => update(event.target.value)} />
            : <input dir="ltr" placeholder={placeholder} value={values[index] ?? ""} className={fieldStyle} onChange={(event) => update(event.target.value)} />}
        </label>;
      })}
      {type === "polyline" && <label className="inline-flex items-center gap-1">
        <input type="checkbox" checked={closed} onChange={(event) => { setClosed(event.target.checked); setError(false); }} />
        {tr("إغلاق الخط المتعدد")}
      </label>}
      <button type="submit" className="btn btn-primary" disabled={!unit}>{tr("إنشاء الشكل رقميًا")}</button>
      <button type="button" className="cad-panel-close" aria-label={tr("إغلاق الإدخال الرقمي")} title={tr("إغلاق الإدخال الرقمي")}
        onClick={onClose} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();onClose();}}}><X aria-hidden="true" size={16}/></button>
      {!unit && <span>{tr("حدد وحدة الرسم لاستخدام الإدخال الرقمي.")}</span>}
      {error && <span role="alert">{tr("تحقق من الإحداثيات والأبعاد وحدود الشكل.")}</span>}
    </form>
  );
}

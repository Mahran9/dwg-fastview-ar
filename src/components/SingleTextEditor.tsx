import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { validTextStyle, type DrawnElement } from "../cad/drawingDocument";
import { parseDrawingNumber } from "../cad/engineeringCoordinates";
import { cadTextDirection } from "../utils/cad/cadTextDirection";

type Style = NonNullable<DrawnElement["textStyle"]>;
export function SingleTextEditor({ element, engineering, close, save }: {
  element: DrawnElement; engineering: boolean; close: () => void; save: (element: DrawnElement) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(element.text ?? "");
  const [height, setHeight] = useState(String(element.textStyle?.height ?? 16));
  const [angle, setAngle] = useState(String(element.textStyle?.angle ?? 0));
  const [align, setAlign] = useState<Style["align"]>(element.textStyle?.align ?? "left");
  const style = { height: parseDrawingNumber(height), angle: parseDrawingNumber(angle), align };
  const valid = validTextStyle(style, "mtext", text);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    node.querySelector("input")?.focus();
    return () => node.close();
  }, []);
  const field = "block w-full rounded border border-slate-500 bg-slate-900 p-2 text-sm text-white focus:border-teal-300";
  return <dialog ref={dialog} onCancel={close} aria-label={tr("خصائص النص")} data-text-editor
    className="m-auto w-[min(92vw,440px)] rounded-xl bg-slate-800 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/40">
    <form className="grid gap-4 text-xs" onSubmit={e => {
      e.preventDefault();
      if (validTextStyle(style, "mtext", text)) save({...element, text, textStyle: style});
    }}>
      <h2 className="text-base font-bold">{tr("خصائص النص")} <bdi className="text-teal-300">TEXT</bdi></h2>
      <label>{tr("محتوى النص")}<input name="text" className={field} dir="auto" maxLength={4096} value={text} onChange={e => setText(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label>{tr(engineering ? "حجم الخط بالملليمتر" : "حجم الخط بوحدات اللوحة")}<input name="height" className={field} dir="ltr" value={height} onChange={e => setHeight(e.target.value)} /></label>
        <label>{tr("زاوية النص بالدرجات")}<input name="angle" className={field} dir="ltr" value={angle} onChange={e => setAngle(e.target.value)} /></label>
      </div>
      <fieldset className="flex gap-1"><legend className="mb-1">{tr("محاذاة النص")}</legend>
        {(["left","center","right"] as const).map((key,i) => <button type="button" key={key} data-align={key} aria-pressed={align === key}
          className="flex-1 rounded bg-slate-700 p-2 aria-pressed:bg-teal-700" onClick={() => setAlign(key)}>
          {tr(["يسار","وسط","يمين"][i])}</button>)}
      </fieldset>
      <div className="overflow-auto whitespace-pre rounded bg-slate-950 p-3 text-lg" dir={cadTextDirection(text)} style={{textAlign:align}}>{text || " "}</div>
      {!valid && <p role="status" className="text-amber-200">{tr("أدخل نصاً وحجماً بين 0.1 و1000 وزاوية بين ‎−360 و360.")}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="px-3" onClick={close}>{tr("إلغاء")}</button>
        <button type="submit" disabled={!valid} className="rounded bg-teal-700 px-5 py-2 font-bold disabled:opacity-40">{tr("تطبيق")}</button>
      </div>
    </form>
  </dialog>;
}

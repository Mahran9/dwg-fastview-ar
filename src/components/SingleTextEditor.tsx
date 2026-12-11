import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { validTextStyle, type DrawnElement } from "../cad/drawingDocument";
import { parseDrawingNumber } from "../cad/engineeringCoordinates";
import { cadTextDirection } from "../utils/cad/cadTextDirection";
import { deletionRange, paragraphFont, paragraphRows } from "../cad/paragraphLayout";

type Style = NonNullable<DrawnElement["textStyle"]>;
export function DrawingTextEditor({ element, engineering, close, save }: {
  element: DrawnElement; engineering: boolean; close: () => void; save: (element: DrawnElement) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(element.text ?? "");
  const [height, setHeight] = useState(String(element.textStyle?.height ?? 16));
  const [angle, setAngle] = useState(String(element.textStyle?.angle ?? 0));
  const [align, setAlign] = useState<Style["align"]>(element.textStyle?.align ?? "left");
  const paragraph = element.textStyle?.paragraph ?? (element.id && !element.textStyle ? {width:240,spacing:1.5} : undefined);
  const [width,setWidth] = useState(String(paragraph?.width ?? 240));
  const [spacing,setSpacing] = useState(String(paragraph?.spacing ?? 1.5));
  const style = { height: parseDrawingNumber(height), angle: parseDrawingNumber(angle), align,
    ...(paragraph ? {paragraph:{width:parseDrawingNumber(width),spacing:parseDrawingNumber(spacing)}} : {}) };
  const valid = validTextStyle(style, "mtext", text);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    node.querySelector<HTMLElement>('[name="text"]')?.focus();
    return () => node.close();
  }, []);
  const field = "block w-full rounded border border-slate-500 bg-slate-900 p-2 text-sm text-white focus:border-teal-300";
  return <dialog ref={dialog} onCancel={close} aria-label={tr("خصائص النص")} data-text-editor
    className="m-auto w-[min(92vw,440px)] rounded-xl bg-slate-800 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/40">
    <form className="grid gap-4 text-xs" onKeyDown={e=>{
      if (e.nativeEvent.isComposing || e.ctrlKey || e.altKey || e.metaKey ||
          (e.key!=="Backspace" && e.key!=="Delete")) return;
      const field=e.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || field.name!=="text") return;
      const range=deletionRange(field.value,field.selectionStart!,field.selectionEnd!,e.key==="Backspace");
      if (range) field.setSelectionRange(...range);
    }} onSubmit={e => {
      e.preventDefault();
      if (validTextStyle(style, "mtext", text)) save({...element, text, textStyle: style});
    }}>
      <h2 className="text-base font-bold">{tr("خصائص النص")} <bdi className="text-teal-300">{paragraph ? "MTEXT" : "TEXT"}</bdi></h2>
      <label>{tr("محتوى النص")}{paragraph
        ? <textarea name="text" rows={4} className={field} dir="auto" style={{unicodeBidi:"plaintext"}} maxLength={4096} value={text} onChange={e=>setText(e.target.value)} />
        : <input name="text" className={field} dir="auto" maxLength={4096} value={text} onChange={e => setText(e.target.value)} />}</label>
      <div className="grid grid-cols-2 gap-3">
        <label>{tr(engineering ? "حجم الخط بالملليمتر" : "حجم الخط بوحدات اللوحة")}<input name="height" className={field} dir="ltr" value={height} onChange={e => setHeight(e.target.value)} /></label>
        <label>{tr("زاوية النص بالدرجات")}<input name="angle" className={field} dir="ltr" value={angle} onChange={e => setAngle(e.target.value)} /></label>
        {paragraph && <>
          <label>{tr(engineering ? "عرض الصندوق بالملليمتر" : "عرض الصندوق بوحدات اللوحة")}<input name="width" className={field} dir="ltr" value={width} onChange={e=>setWidth(e.target.value)} /></label>
          <label>{tr("تباعد الأسطر")}<input name="spacing" className={field} dir="ltr" value={spacing} onChange={e=>setSpacing(e.target.value)} /></label>
        </>}
      </div>
      <fieldset className="flex gap-1"><legend className="mb-1">{tr("محاذاة النص")}</legend>
        {(["left","center","right"] as const).map((key,i) => <button type="button" key={key} data-align={key} aria-pressed={align === key}
          className="flex-1 rounded bg-slate-700 p-2 aria-pressed:bg-teal-700" onClick={() => setAlign(key)}>
          {tr(["يسار","وسط","يمين"][i])}</button>)}
      </fieldset>
      {paragraph && valid && style.paragraph && style.height ?
        <div className="max-h-40 overflow-auto rounded bg-slate-950 p-2" dir="ltr">
          <div className="mx-auto border-x border-dashed border-teal-600 text-base" style={{width:style.paragraph.width!/style.height+"em",textAlign:align,lineHeight:style.paragraph.spacing!,fontFamily:paragraphFont}}>
            {paragraphRows(text,style.paragraph.width!/style.height).map((row,i)=>
              <div key={i} dir={row.direction} className="whitespace-pre">{row.value || " "}</div>)}
          </div>
        </div> :
        <div className="overflow-auto whitespace-pre rounded bg-slate-950 p-3 text-lg" dir={cadTextDirection(text)} style={{textAlign:align,fontFamily:paragraphFont}}>{text || " "}</div>}
      {paragraph && !valid && <p className="text-amber-200">{tr("عرض الصندوق من 0.1 إلى 100000 والتباعد من 1 إلى 5.")}</p>}
      {!valid && <p role="status" className="text-amber-200">{tr("أدخل نصاً وحجماً بين 0.1 و1000 وزاوية بين ‎−360 و360.")}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="px-3" onClick={close}>{tr("إلغاء")}</button>
        <button type="submit" disabled={!valid} className="rounded bg-teal-700 px-5 py-2 font-bold disabled:opacity-40">{tr("تطبيق")}</button>
      </div>
    </form>
  </dialog>;
}

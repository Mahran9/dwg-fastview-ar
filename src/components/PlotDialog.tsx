import React,{useLayoutEffect,useRef,useState} from "react";
import {Printer,FileDown,X} from "lucide-react";
import {plotLayout,papers,type PlotOptions} from "../cad/plotLayout";
import {parseDrawingNumber} from "../cad/engineeringCoordinates";
import {preparePlot,downloadBlob,type PlotJob} from "../utils/viewerExport";
import {validPresets,weights,type PaperPreset} from "../cad/paperPresets";
import "./plotDialog.css";

type Prepared=ReturnType<typeof preparePlot>;
const numeric=(s:string)=>parseDrawingNumber(s)??NaN;
export function PlotDialog({job,close,presets=[],save}:{job:PlotJob;close:()=>void;presets?:readonly PaperPreset[];save?:(items:PaperPreset[])=>boolean}){
  const ar=job.language==="ar";
  const t=(a:string,b:string)=>ar?a:b;
  const box=useRef<HTMLDialogElement>(null),frame=useRef<HTMLIFrameElement>(null);
  const [plot,setPlot]=useState<Prepared>();
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [paper,setPaper]=useState<PlotOptions["paper"]>("A4");
  const [landscape,orient]=useState(job.width>=job.height);
  const [margin,setMargin]=useState("8"),[fixed,setFixed]=useState(false),[den,setDen]=useState("10");
  const [partial,setPartial]=useState(false),[region,setRegion]=useState(["0","0","100","100"]);
  const [name,setName]=useState(""),[selected,select]=useState("");
  const [mono,setMono]=useState(false),[weight,setWeight]=useState<number|null>(null);
  const [notice,notify]=useState("");
  const [accepted,accept]=useState(false);
  useLayoutEffect(()=>{
    const dialog=box.current!;
    dialog.showModal();
    const prepared=preparePlot(frame.current!,job);
    let active=true;
    setPlot(prepared);
    prepared.ready.then(()=>{if(active)setReady(true)},()=>{if(active)setError(true)});
    return ()=>{active=false;prepared.dispose();dialog.close()};
  },[job]);
  const options:PaperPreset={name:name.trim(),paper,landscape,margin:numeric(margin),mono,weight,
    denominator:fixed?numeric(den):null,window:partial?region.map(numeric) as PlotOptions["window"]:[0,0,100,100]};
  const layout=plot && plotLayout(plot.source,options);
  const load=(id:string)=>{
    select(id);setName(id);accept(false);notify("");
    const entry=presets.find(item=>item.name===id);
    if(!entry)return;
    setPaper(entry.paper);orient(entry.landscape);setMargin(String(entry.margin));
    setFixed(entry.denominator!==null);setDen(String(entry.denominator??10));
    setPartial(entry.window[2]<100 || entry.window[3]<100);setRegion(entry.window.map(String));
    setMono(entry.mono);setWeight(entry.weight);
  };
  const store=(copy:boolean)=>{
    const items=copy||!selected?[...presets,options]:presets.map(p=>p.name===selected?options:p);
    if(!validPresets(items) || !save?.(items)){
      notify(t("تحقق من الاسم والحجم. الحد 32 تخطيطاً بأسماء مختلفة.","Check name and size. Up to 32 distinct layouts."));return;
    }
    select(options.name);setName(options.name);notify(t("أُضيف إلى المستند","Applied to document"));
  };
  const warning=layout && (layout.clipped || layout.partial);
  useLayoutEffect(()=>{
    if(!plot || !layout)return;
    plot.apply(layout,mono,weight);
    const el=frame.current!,area=el.parentElement!;
    const resize=()=>{
      const k=Math.min((area.clientWidth-32)/el.offsetWidth,(area.clientHeight-56)/el.offsetHeight);
      el.style.transform="translate(-50%,-50%) scale("+Math.max(.01,k)+")";
    };
    const observer=new ResizeObserver(resize);
    observer.observe(area);resize();
    return ()=>observer.disconnect();
  },[plot,paper,landscape,margin,fixed,den,partial,region,mono,weight]);
  async function submit(){
    if(!ready || !plot || !layout || busy || (warning && !accepted))return;
    if(!job.directName){
      const win=frame.current!.contentWindow!;
      win.focus();win.print();return;
    }
    setBusy(true);setError(false);
    try{
      const {renderSearchableSheet}=await import("../utils/cad/searchablePdf");
      const file=await renderSearchableSheet(plot.sheet,layout);
      downloadBlob(file,job.directName);close();
    }catch{setError(true);setBusy(false)}
  }
  const field=(label:string,id:string,value:string,set:(v:string)=>void)=>
    <label>{label}<input data-plot-field={id} dir="ltr" inputMode="decimal" value={value} onChange={e=>set(e.target.value)}/></label>;
  return <dialog className="cad-plot" data-plot-dialog ref={box} dir={ar?"rtl":"ltr"} aria-labelledby="plot-title"
    onCancel={e=>{e.preventDefault();if(!busy)close()}} onKeyDown={e=>e.stopPropagation()}>
    <header><strong id="plot-title">{t("إعداد الورقة ومعاينة الطباعة","Page setup and print preview")}</strong>
      <button disabled={busy} onClick={close} aria-label={t("إغلاق","Close")}><X size={17}/></button></header>
    <section>
      <fieldset disabled={busy} onChange={()=>{accept(false);notify("")}}>
        {save && <label>{t("تخطيطات المستند","Document layouts")}<select data-layout-select value={selected} onChange={e=>load(e.target.value)}><option value="">{t("تخطيط جديد","New layout")}</option>{presets.map(p=><option key={p.name}>{p.name}</option>)}</select></label>}
        <div className="plot-pair">
          <label>{t("الورق","Paper")}<select data-plot-paper value={paper} onChange={e=>setPaper(e.target.value as typeof paper)}>
            {Object.keys(papers).map(p=><option key={p}>{p}</option>)}</select></label>
          <label>{t("الاتجاه","Orientation")}<select data-plot-orientation value={landscape?"landscape":"portrait"} onChange={e=>orient(e.target.value==="landscape")}>
            <option value="landscape">{t("أفقي","Landscape")}</option><option value="portrait">{t("رأسي","Portrait")}</option></select></label>
        </div>
        {field(t("الهامش من كل جانب (مم)","Margin on each side (mm)"),"margin",margin,setMargin)}
        <label>{t("مقياس الطباعة","Plot scale")}<select data-plot-scale value={fixed?"fixed":"fit"} onChange={e=>setFixed(e.target.value==="fixed")}>
          <option value="fit">{t("ملاءمة للورقة","Fit to paper")}</option>
          <option disabled={!plot?.source.mmPerPixel} value="fixed">{t("مقياس ثابت","Fixed scale")}</option></select></label>
        {!plot?.source.mmPerPixel && <small>{t("المقياس الثابت يتطلب وحدة رسم معلومة.","Fixed scale requires known drawing units.")}</small>}
        {fixed && field(t("مقام المقياس (1 إلى ن)","Scale denominator (1 to n)"),"scale",den,setDen)}
        <label>{t("نافذة العرض","Viewport")}<select data-plot-window value={partial?"window":"all"} onChange={e=>setPartial(e.target.value==="window")}>
          <option value="all">{t("اللوحة كاملة","Full sheet")}</option><option value="window">{t("نافذة مخصصة (%)","Custom window (%)")}</option></select></label>
        {partial && <div className="plot-pair">{[t("من اليسار","From left"),t("من الأعلى","From top"),t("العرض","Width"),t("الارتفاع","Height")].map((label,i)=>
          <React.Fragment key={i}>{field(label+" %","window"+i,region[i],v=>setRegion(region.map((n,j)=>i===j?v:n)))}</React.Fragment>)}</div>}
        {save && <label>{t("وزن خطوط الرسم (مم)","Drawing lineweight (mm)")}<select data-layout-weight value={weight??""} onChange={e=>setWeight(e.target.value?Number(e.target.value):null)}>
          <option value="">{t("كما في الرسم","As drawn")}</option>{weights.map(n=><option key={n} value={n}>{n}</option>)}</select></label>}
        <div><input id="plot-mono" data-layout-mono type="checkbox" checked={mono} onChange={e=>setMono(e.target.checked)}/> <label htmlFor="plot-mono">{t("أحادي اللون (تدرج رمادي)","Monochrome (grayscale)")}</label></div>
        {save && <details open={!!selected || undefined}><summary>{t("حفظ التخطيط ونسخه","Save or copy layout")}</summary>
          <input data-layout-name aria-label={t("اسم التخطيط","Layout name")} placeholder={t("اسم التخطيط","Layout name")} value={name} maxLength={48} onChange={e=>setName(e.target.value)}/>
          <div className="plot-pair">
            <button type="button" data-layout-save disabled={!layout || !name.trim()} onClick={()=>store(false)}>{selected?t("تحديث","Update"):t("حفظ","Save")}</button>
            <button type="button" data-layout-copy disabled={!layout || !selected || !name.trim() || selected===name.trim()} onClick={()=>store(true)}>{t("حفظ نسخة","Save copy")}</button>
          </div><small role="status">{notice}</small></details>}
        <small>{t("الخط المتقطع يحدّد الهامش ولا يُطبع. اطبع بالحجم الفعلي 100% وأوقف ملاءمة الطابعة.","The dashed margin is not printed. Print at actual size (100%) with printer fitting off.")}</small>
      </fieldset>
      <div className="plot-preview">
        <iframe data-cad-print="" ref={frame} title={t("معاينة الورقة","Paper preview")} tabIndex={-1}
          style={{visibility:layout && ready?"visible":"hidden",width:(layout?.pageW??1)+"mm",height:(layout?.pageH??1)+"mm"}}/>
        {layout && ready && <output dir="ltr">{paper} · {layout.pageW} × {layout.pageH} mm {layout.denominator?" · 1:"+Number(layout.denominator.toPrecision(6)):""}</output>}
      </div>
    </section>
    {error && <p role="alert">{t("تعذّر تجهيز المخرجات. أعد المحاولة.","Unable to prepare output. Try again.")}</p>}
    {plot && !layout && <p role="alert">{t("إعداد غير صالح. راجع الهامش والمقياس وحدود النافذة.","Invalid setup. Check the margin, scale and viewport limits.")}</p>}
    {warning && <p><label><input data-plot-accept type="checkbox" disabled={busy} checked={accepted} onChange={e=>accept(e.target.checked)}/> {t("أوافق على قص ما يقع خارج النافذة أو الهوامش، بما فيه النصوص.","Allow clipping outside the window or margins, including text.")}</label></p>}
    <footer><button onClick={close} disabled={busy}>{t("إلغاء","Cancel")}</button>
      <button data-plot-submit disabled={!ready || busy || !layout || Boolean(warning && !accepted)} onClick={submit}>
        {job.directName?<FileDown size={16}/>:<Printer size={16}/>}
        {busy?t("جارٍ التجهيز…","Preparing…"):job.directName?t("تنزيل PDF","Download PDF"):t("طباعة","Print")}</button></footer>
  </dialog>;
}

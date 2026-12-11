import {useState} from "react";
import { Layers, FilePenLine, ArrowUpRight, Spline, PenTool, Circle, FileText, FolderOpen, Minus, Plus, Square } from "lucide-react";
import { dateLocale, t, td } from "../i18n";
import type { BlueprintSheet } from "../types";
import type { NewDrawingTool } from "../components/BlueprintViewer";
import { DRAFT_SAVE_LABELS, type DraftSaveStatus } from "../cad/useDrawingDraftStorage";
import "./studioHome.css";

interface Props {
  library?:boolean;
  sheets: BlueprintSheet[];
  recentFiles: BlueprintSheet[];
  draftStatuses: Record<string, DraftSaveStatus>;
  draftNotice: { recovered: number; unreadable: number; unavailable: boolean };
  onNewDrawing: (tool?: NewDrawingTool) => void;
  onOpenFile: () => void;
  onOpenFormat:(accept:string)=>void;
  onOpenDrawing: (sheet: BlueprintSheet) => void;
}

const tools = [
  { mode: "drawLine", label: "خط", Icon: Minus },
  { mode: "drawRect", label: "مستطيل", Icon: Square },
  { mode: "drawCircle", label: "دائرة", Icon: Circle },
  { mode: "drawArc", label: "قوس", Icon: Spline },
  { mode: "drawEllipse", label: "ناقص", Icon: Circle },
  { mode: "drawPolyline", label: "متعدد", Icon: PenTool },
] as const;

export function StudioHome({ library, sheets, recentFiles, draftStatuses, draftNotice, onNewDrawing, onOpenFile, onOpenFormat, onOpenDrawing }: Props) {
  const listedSheets = sheets.length > 0 ? sheets : recentFiles;
  const [search,find]=useState("");
  const matches=listedSheets.filter(s=>[s.title,s.code,s.fileName,s.fileType].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const formats=[
    [".dwg,.dxf","DWG · DXF",t("فتح مخطط AutoCAD"),t("نسخ الهندسة المدعومة للتحرير والتصدير بصيغة DXF"),Layers],
    [".pdf","PDF",t("تعديل صفحة PDF"),t("أضف رسماً أو تعليقاً وصدّر الصفحة المعدّلة"),FilePenLine],
    [".cadstudio","CAD Studio",t("استعادة مشروع"),t("افتح ملف المشروع بطبقاته وتخطيطات الطباعة"),FolderOpen],
  ] as const;

  return (
    <section className="studio-home" aria-labelledby="studio-home-title">
      <div className="studio-home__inner">
        {library ? <header className="cad-library">
          <h2 id="studio-home-title">{t("جميع المخططات")}</h2>
          <div className="studio-hero__actions">
            <button className="studio-action studio-action--primary" onClick={()=>onNewDrawing()}><Plus size={18}/>{t("إنشاء مخطط جديد")}</button>
            <button className="studio-action" onClick={onOpenFile}><FolderOpen size={18}/>{t("فتح ملف")}</button>
          </div>
          {!listedSheets.length && <p>{t("أنشئ رسماً أو افتح ملفاً لعرضه وقياسه.")}</p>}
        </header> : <>
        <div className="studio-hero">
          <div className="studio-hero__content">
            <h2 id="studio-home-title">{t("مساحة الرسم الهندسي")}</h2>
            <p>{t("أنشئ رسماً أو افتح ملفاً لعرضه وقياسه.")}</p>
            <div className="studio-hero__actions">
              <button type="button" className="studio-action studio-action--primary" onClick={() => onNewDrawing()}>
                <Plus aria-hidden="true" /> {t("إنشاء مخطط جديد")}
              </button>
              <button type="button" className="studio-action" onClick={onOpenFile}>
                <FolderOpen aria-hidden="true" /> {t("فتح ملف")}
              </button>
            </div>
          </div>
          <div className="studio-blueprint" aria-hidden="true">
            <div className="studio-blueprint__plate">
              <div className="studio-blueprint__outline" />
              <div className="studio-blueprint__hole studio-blueprint__hole--first" />
              <div className="studio-blueprint__hole studio-blueprint__hole--second" />
              <div className="studio-blueprint__axis studio-blueprint__axis--x" />
              <div className="studio-blueprint__axis studio-blueprint__axis--y" />
              <div className="studio-blueprint__dimension" />
            </div>
          </div>
        </div>

        <div className="studio-formats">
          {formats.map(([accept,tag,title,detail,Icon])=><button key={tag} type="button" data-format={accept} onClick={()=>onOpenFormat(accept)}>
            <span><Icon size={18}/><bdi>{tag}</bdi><ArrowUpRight size={15} className="studio-arrow"/></span>
            <strong>{title}</strong><small>{detail}</small>
          </button>)}
        </div>
        <section className="studio-section" aria-labelledby="studio-tools-title">
          <h3 id="studio-tools-title">{t("أدوات الإنشاء السريع")}</h3>
          <div className="studio-tools">
            {tools.map(({ mode, label, Icon }) => (
              <button key={mode} type="button" className="studio-tool" data-launch={mode} onClick={() => onNewDrawing(mode)}>
                <span className="studio-tool__icon"><Icon aria-hidden="true" /></span>
                <span>{t(label)}</span>
                <ArrowUpRight className="studio-arrow" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>

        </>}
        {(draftNotice.recovered > 0 || draftNotice.unreadable > 0 || draftNotice.unavailable) && (
          <div className="studio-section" role="status">
            {draftNotice.recovered > 0 && <p>{t("تم استرجاع {0} من النسخ الاحتياطية للمخططات.", [draftNotice.recovered])}</p>}
            {draftNotice.unreadable > 0 && <p>{t("تعذر استرجاع {0} من المخططات المحلية.", [draftNotice.unreadable])}</p>}
            {draftNotice.unavailable && <p>{t("التخزين المحلي للمخططات غير متاح. احفظ نسخة من ملف المخطط.")}</p>}
          </div>
        )}
        {listedSheets.length > 0 && (
          <section className="studio-section" aria-labelledby="studio-drawings-title">
            <h3 id="studio-drawings-title">{t(sheets.length ? "المخططات المحملة" : "آخر الملفات المفتوحة")}</h3>
            <input type="search" className="studio-find" value={search} onChange={e=>find(e.target.value)} aria-label={t("بحث في المخططات")} placeholder={t("بحث بالاسم أو الرمز أو الصيغة")}/>
            {!matches.length && <p role="status">{t("لا توجد مخططات مطابقة")}</p>}
            <ul className="studio-drawings">
              {matches.map((sheet) => {
                const draft = sheet.sourceKey?.startsWith("blank:");
                const status = draftStatuses[sheet.id];
                return (
                  <li key={sheet.id}>
                    <button type="button" className="studio-drawing" onClick={() => onOpenDrawing(sheet)}>
                      <FileText className="studio-drawing__icon" aria-hidden="true" />
                      <span className="studio-drawing__info">
                        <span className="studio-drawing__name">{draft ? <>{t("لوحة عمل فارغة")} · <bdi>{sheet.code}</bdi></> : <bdi>{sheet.title}</bdi>}</span>
                        <span className="studio-drawing__meta">
                          {status ? t(DRAFT_SAVE_LABELS[status]) : draft ? t("مسودة مؤقتة") : td(sheet.fileSize)}
                          {" · "}
                          {sheets.length ? t("{0} قياس", [sheet.measurementPins?.length ?? 0]) : new Date(sheet.createdAt).toLocaleDateString(dateLocale())}
                        </span>
                      </span>
                      <ArrowUpRight className="studio-arrow" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}

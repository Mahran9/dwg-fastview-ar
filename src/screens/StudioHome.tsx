import { ArrowUpRight, Spline, PenTool, Circle, FileText, FolderOpen, Minus, Plus, Square } from "lucide-react";
import { dateLocale, t, td } from "../i18n";
import type { BlueprintSheet } from "../types";
import type { NewDrawingTool } from "../components/BlueprintViewer";
import { DRAFT_SAVE_LABELS, type DraftSaveStatus } from "../cad/useDrawingDraftStorage";
import "./studioHome.css";

interface Props {
  sheets: BlueprintSheet[];
  recentFiles: BlueprintSheet[];
  draftStatuses: Record<string, DraftSaveStatus>;
  draftNotice: { recovered: number; unreadable: number; unavailable: boolean };
  onNewDrawing: (tool?: NewDrawingTool) => void;
  onOpenFile: () => void;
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

export function StudioHome({ sheets, recentFiles, draftStatuses, draftNotice, onNewDrawing, onOpenFile, onOpenDrawing }: Props) {
  const listedSheets = sheets.length > 0 ? sheets : recentFiles;

  return (
    <section className="studio-home" aria-labelledby="studio-home-title">
      <div className="studio-home__inner">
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
            <ul className="studio-drawings">
              {listedSheets.map((sheet) => {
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

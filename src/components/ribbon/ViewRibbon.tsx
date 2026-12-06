import React from "react";
import { Hand, BoxSelect, Expand, ZoomIn, ZoomOut, RotateCw, Layers, Info, ListTodo, Calculator, Contrast, Search, Maximize2, Minimize2, ChevronRight } from "lucide-react";
import { t as tr } from "../../i18n";

interface ViewRibbonProps {
  toolMode: string;
  onPickTool: (mode: string) => void;
  onFitView: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRotateView: () => void;
  rot: number;
  showLayersDropdown: boolean;
  onToggleLayers: () => void;
  showProperties: boolean;
  onToggleProperties: () => void;
  showMeasurements: boolean;
  onToggleMeasurements: () => void;
  showCommandLine: boolean;
  onToggleCommandLine: () => void;
  onToggleStatistics: () => void;
  showStatistics: boolean;
  onToggleMiniMap: () => void;
  showMiniMap: boolean;
  cadDark: boolean;
  onToggleCadDark: () => void;
  onToggleSearch: () => void;
  searchOpen: boolean;
  onToggleFull: () => void;
  isFull: boolean;
  dxfStats: any;
}

export const ViewRibbon: React.FC<ViewRibbonProps> = ({
  toolMode,
  onPickTool,
  onFitView,
  onZoomIn,
  onZoomOut,
  onRotateView,
  rot,
  showLayersDropdown,
  onToggleLayers,
  showProperties,
  onToggleProperties,
  showMeasurements,
  onToggleMeasurements,
  showCommandLine,
  onToggleCommandLine,
  onToggleStatistics,
  showStatistics,
  onToggleMiniMap,
  showMiniMap,
  cadDark,
  onToggleCadDark,
  onToggleSearch,
  searchOpen,
  onToggleFull,
  isFull,
  dxfStats,
}) => {
  const rbBtn = (active: boolean) => `h-8 rounded-t-lg border border-b-0 px-2.5 sm:px-3.5 text-[13px] font-bold -mb-px ${
    active ? "border-accent-primary text-accent-primary" : "border-transparent text-text-muted hover:text-text"
  }`;

  const rbGroup = (label: string, children: React.ReactNode) => (
    <div className="flex items-stretch gap-0.5 px-1.5">
      <div className="flex items-end gap-0.5 pt-1">{children}</div>
      <span className="flex items-end px-1 text-[10px] text-text-muted font-medium">{label}</span>
    </div>
  );

  return (
    <div className="flex items-stretch overflow-x-auto px-1 py-1" role="toolbar" aria-label={tr("عرض اللوحة")}>
      {rbGroup(tr("تنقل"), (
        <>
          <button onClick={() => onPickTool("select")} className={rbBtn(toolMode === "select")}><Hand className="w-5 h-5" />{tr("تحريك")}</button>
          <button onClick={() => onPickTool("windowSelect")} className={rbBtn(toolMode === "windowSelect")}><BoxSelect className="w-5 h-5" />{tr("تحديد نافذة")}</button>
          <button onClick={() => onPickTool("zoomWindow")} className={rbBtn(toolMode === "zoomWindow")}><BoxSelect className="w-5 h-5" />{tr("تكبير نافذة")}</button>
          <button onClick={onFitView} className={rbBtn(false)}><Expand className="w-5 h-5" />{tr("عرض الكل")}</button>
          <button onClick={onZoomIn} className={rbBtn(false)}><ZoomIn className="w-5 h-5" />{tr("تكبير")}</button>
          <button onClick={onZoomOut} className={rbBtn(false)}><ZoomOut className="w-5 h-5" />{tr("تصغير")}</button>
          <button onClick={onRotateView} className={rbBtn(rot !== 0)}><RotateCw className="w-5 h-5" />{tr("تدوير {0}", [rot ? `${rot * 90}°` : ""])}</button>
        </>
      ))}
      {rbGroup(tr("العرض"), (
        <>
          {dxfStats && <button onClick={onToggleStatistics} className={rbBtn(showStatistics)} title={tr("إحصائيات المخطط")}><ChevronRight className="w-5 h-5" />{tr("إحصائيات")}</button>}
          <button onClick={onToggleMiniMap} className={rbBtn(showMiniMap)} title={tr("مصغرة التنقل")}><ChevronRight className="w-5 h-5" />{tr("مصغرة")}</button>
          {showLayersDropdown && <button onClick={onToggleLayers} className={rbBtn(true)}><Layers className="w-5 h-5" />{tr("طبقات")}</button>}
          <button onClick={onToggleProperties} className={rbBtn(showProperties)}><Info className="w-5 h-5" />{tr("خصائص")}</button>
          <button onClick={onToggleMeasurements} className={rbBtn(showMeasurements)}><ListTodo className="w-5 h-5" />{tr("قياسات")}</button>
          <button onClick={onToggleCommandLine} className={rbBtn(showCommandLine)}><Calculator className="w-5 h-5" />{tr("أوامر")}</button>
          <button onClick={onToggleCadDark} className={rbBtn(false)} title={tr("خلفية الرسم: داكنة كبرامج الأوتوكاد أو ورق أبيض")}><Contrast className="w-5 h-5" />{cadDark ? tr("خلفية داكنة") : tr("ورق أبيض")}</button>
          <button onClick={onToggleSearch} className={rbBtn(searchOpen)}><Search className="w-5 h-5" />{tr("بحث نص")}</button>
          <button onClick={onToggleFull} className={`${rbBtn(isFull)} hidden sm:flex`}>{isFull ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}{isFull ? tr("خروج") : tr("ملء الشاشة")}</button>
        </>
      ))}
    </div>
  );
};
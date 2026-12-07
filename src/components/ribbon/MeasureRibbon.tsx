import React from "react";
import { MousePointer, Ruler, Square, Hash, Triangle, Crosshair, Copy, Spline, Pentagon, Type, Magnet, CornerDownLeft } from "lucide-react";
import { t as tr, td } from "../../i18n";
import { NumInput } from "../NumInput";

interface MeasureRibbonProps {
  toolMode: string;
  onPickTool: (mode: string) => void;
  snapOn: boolean;
  onToggleSnap: () => void;
  orthoOn: boolean;
  onToggleOrtho: () => void;
  smart: any;
  smartMsg: string;
  smartTol: number;
  onSmartTolChange: (value: number) => void;
  refLength: string;
  onRefLengthChange: (value: string) => void;
  onCancelSmart: () => void;
  activePoints: { x: number; y: number }[];
  onClearActivePoints: () => void;
}

const POINT_MODES = ["length", "area", "angle", "calibrate", "count"];
const SMART_MODES = ["symbols", "lines", "shape", "text"];

export const MeasureRibbon: React.FC<MeasureRibbonProps> = ({
  toolMode,
  onPickTool,
  snapOn,
  onToggleSnap,
  orthoOn,
  onToggleOrtho,
  smart,
  smartMsg,
  smartTol,
  onSmartTolChange,
  refLength,
  onRefLengthChange,
  onCancelSmart,
  activePoints,
  onClearActivePoints,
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

  const isLengthMode = toolMode === "lines";

  if (POINT_MODES.includes(toolMode)) {
    const isCalibrate = toolMode === "calibrate";
    return (
      <div className="flex items-stretch overflow-x-auto px-1 py-1" role="toolbar" aria-label={tr("قياس")}>
        {rbGroup(isCalibrate ? tr("معايرة المقياس") : tr("رسم"), (
          <>
            {isCalibrate ? (
              <>
                <span className="flex items-center h-8 px-2 text-[13px] font-bold text-text">
                  {activePoints.length === 0 ? tr("اضغط طرفي بُعد مكتوب على اللوحة") : tr("الآن اضغط الطرف الثاني")}
                </span>
              </>
            ) : (
              <>
                <span className="flex items-center h-8 px-2 text-[13px] font-bold text-text">
                  {activePoints.length === 0 ? tr("اضغط نقطة البداية") : tr("اضغط النقطة التالية")}
                </span>
              </>
            )}
            <button onClick={onClearActivePoints} className={rbBtn(false)}>{tr("إلغاء")}</button>
          </>
        ))}
        {rbGroup(tr("مساعدات"), (
          <>
            <button onClick={onToggleSnap} className={rbBtn(snapOn)} title="F3" aria-pressed={snapOn}><Magnet className="w-5 h-5" />{tr("التقاط")}</button>
            <button onClick={onToggleOrtho} className={rbBtn(orthoOn)} title="F8" aria-pressed={orthoOn}><CornerDownLeft className="w-5 h-5" />{tr("متعامد")}</button>
          </>
        ))}
      </div>
    );
  }

  if (SMART_MODES.includes(toolMode)) {
    return (
      <div className="flex items-stretch overflow-x-auto px-1 py-1" role="toolbar" aria-label={tr("حصر ذكي")}>
        {rbGroup(tr("حصر ذكي"), (
          <>
            <span className="flex items-center h-8 px-2 text-[13px] font-bold text-text">
              {smart ? smart.note : smartMsg}
            </span>
            {smart && (
              <>
                <div className="flex items-center gap-2 h-8 px-2">
                  <label className="text-xs font-bold text-text-muted">{tr("تحمل")}</label>
                  <input type="range" min="1" max="50" step="1" value={smartTol} onChange={(e) => onSmartTolChange(parseInt(e.target.value, 10))} className="flex-1 h-1.5 bg-surface-rounded accent-accent-primary appearance-none cursor-pointer" />
                  <span className="text-[10px] font-mono text-text-muted w-[32px] text-right">{smartTol}%</span>
                </div>
                {isLengthMode && (
                  <div className="flex items-center gap-2 h-8 px-2">
                    <label className="text-xs font-bold text-text-muted">{tr("الطول المرجعي")}</label>
                    <NumInput inputMode="decimal" dir="ltr" step="0.01" value={refLength} onChange={(e) => onRefLengthChange(e.target.value)} placeholder={tr("مثال: 5.0")} className="flex-1 h-8 rounded-lg border border-border-subtle px-2 text-sm text-text qto-input-surface" />
                    <span className="text-xs font-bold text-text-muted w-[48px] text-right">{td("م")}</span>
                  </div>
                )}
                <button onClick={onCancelSmart} className="h-8 rounded-lg border border-amber-300 px-2 text-xs font-bold text-amber-800 hover:bg-amber-100">{tr("إلغاء")}</button>
              </>
            )}
          </>
        ))}
      </div>
    );
  }

  return (
    <div className="flex items-stretch overflow-x-auto px-1 py-1" role="toolbar" aria-label={tr("قياس")}>
      {rbGroup(tr("قياس يدوي"), (
        <>
          <button onClick={() => onPickTool("select")} className={rbBtn(toolMode === "select")}><MousePointer className="w-5 h-5" />{tr("تصفح")}</button>
          <button onClick={() => onPickTool("length")} className={rbBtn(toolMode === "length")}><Ruler className="w-5 h-5" />{tr("مسافة")}</button>
          <button onClick={() => onPickTool("area")} className={rbBtn(toolMode === "area")}><Square className="w-5 h-5" />{tr("مساحة")}</button>
          <button onClick={() => onPickTool("angle")} className={rbBtn(toolMode === "angle")}><Triangle className="w-5 h-5" />{tr("زاوية")}</button>
          <button onClick={() => onPickTool("count")} className={rbBtn(toolMode === "count")}><Hash className="w-5 h-5" />{tr("عدّ")}</button>
          <button onClick={() => onPickTool("calibrate")} className={rbBtn(toolMode === "calibrate")}><Crosshair className="w-5 h-5" />{tr("معايرة")}</button>
        </>
      ))}
      {rbGroup(tr("حصر ذكي"), (
        <>
          <button onClick={() => onPickTool("symbols")} className={rbBtn(toolMode === "symbols")}><Copy className="w-5 h-5" />{tr("عدّ المتشابه")}</button>
          <button onClick={() => onPickTool("lines")} className={rbBtn(toolMode === "lines")}><Spline className="w-5 h-5" />{tr("أطوال متشابهة")}</button>
          <button onClick={() => onPickTool("shape")} className={rbBtn(toolMode === "shape")}><Pentagon className="w-5 h-5" />{tr("مساحة شكل")}</button>
          <button onClick={() => onPickTool("text")} className={rbBtn(toolMode === "text")}><Type className="w-5 h-5" />{tr("عدّ نص")}</button>
        </>
      ))}
      {rbGroup(tr("مساعدات الرسم"), (
        <>
          <button onClick={onToggleSnap} className={rbBtn(snapOn)} title="F3" aria-pressed={snapOn}><Magnet className="w-5 h-5" />{tr("التقاط")}</button>
          <button onClick={onToggleOrtho} className={rbBtn(orthoOn)} title="F8" aria-pressed={orthoOn}><CornerDownLeft className="w-5 h-5" />{tr("متعامد")}</button>
        </>
      ))}
    </div>
  );
};
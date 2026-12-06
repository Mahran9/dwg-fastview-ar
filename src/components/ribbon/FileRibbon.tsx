import React from "react";
import { Upload, FolderOpen, Save, Copy, Settings, HelpCircle, X, Printer, Share2, ImageDown, FileText, ChevronDown } from "lucide-react";
import { t as tr, dir } from "../../i18n";

interface FileRibbonProps {
  onNewFile: () => void;
  onOpenFile: () => void;
  onSaveProject: () => void;
  onSaveAs: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onCloseProject: () => void;
  onPrint: () => void;
  onExportImage: () => void;
  onExportShare: () => void;
  onExportQuantities: () => void;
  hasActiveSheet: boolean;
  hasMeasurements: boolean;
}

export const FileRibbon: React.FC<FileRibbonProps> = ({
  onNewFile,
  onOpenFile,
  onSaveProject,
  onSaveAs,
  onSettings,
  onHelp,
  onCloseProject,
  onPrint,
  onExportImage,
  onExportShare,
  onExportQuantities,
  hasActiveSheet,
  hasMeasurements,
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
    <div className="flex items-stretch overflow-x-auto px-1 py-1" role="toolbar" aria-label={tr("ملف")}>
      {rbGroup(tr("جديد"), (
        <>
          <button onClick={onNewFile} className={rbBtn(false)} title={tr("جديد (Ctrl+N)")}><Upload className="w-5 h-5" />{tr("جديد")}</button>
          <button onClick={onOpenFile} className={rbBtn(false)} title={tr("فتح (Ctrl+O)")}><FolderOpen className="w-5 h-5" />{tr("فتح")}</button>
        </>
      ))}
      {rbGroup(tr("مشروع"), (
        <>
          <button onClick={onSaveProject} className={rbBtn(false)} title={tr("حفظ (Ctrl+S)")} disabled={!hasActiveSheet}><Save className="w-5 h-5" />{tr("حفظ")}</button>
          <button onClick={onSaveAs} className={rbBtn(false)} disabled={!hasActiveSheet}><Copy className="w-5 h-5" />{tr("حفظ باسم")}</button>
          <button onClick={onCloseProject} className={rbBtn(false)} disabled={!hasActiveSheet}><X className="w-5 h-5" />{tr("إغلاق")}</button>
        </>
      ))}
      {rbGroup(tr("تصدير"), (
        <>
          <button onClick={onPrint} className={rbBtn(false)} disabled={!hasActiveSheet}><Printer className="w-5 h-5" />{tr("طباعة")}</button>
          <button onClick={onExportImage} className={rbBtn(false)} disabled={!hasActiveSheet}><ImageDown className="w-5 h-5" />{tr("حفظ صورة")}</button>
          <button onClick={onExportShare} className={rbBtn(false)} disabled={!hasActiveSheet}><Share2 className="w-5 h-5" />{tr("مشاركة")}</button>
          {hasMeasurements && (
            <button onClick={onExportQuantities} className={rbBtn(false)}><FileText className="w-5 h-5" />{tr("تصدير الكميات")}</button>
          )}
        </>
      ))}
      {rbGroup(tr("نظام"), (
        <>
          <button onClick={onSettings} className={rbBtn(false)}><Settings className="w-5 h-5" />{tr("إعدادات")}</button>
          <button onClick={onHelp} className={rbBtn(false)}><HelpCircle className="w-5 h-5" />{tr("مساعدة")}</button>
        </>
      ))}
    </div>
  );
};
import React from "react";
import { ImageDown, Printer, Share2, FileText, HelpCircle, Keyboard } from "lucide-react";
import { t as tr } from "../../i18n";

interface ExportRibbonProps {
  onExportImage: () => void;
  onPrint: () => void;
  onShare: () => void;
  onExportQuantities: () => void;
  onShowShortcuts: () => void;
  onShowCommands: () => void;
  hasActiveSheet: boolean;
  hasMeasurements: boolean;
}

export const ExportRibbon: React.FC<ExportRibbonProps> = ({
  onExportImage,
  onPrint,
  onShare,
  onExportQuantities,
  onShowShortcuts,
  onShowCommands,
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
    <div className="flex items-stretch overflow-x-auto px-1 py-1" role="toolbar" aria-label={tr("تصدير")}>
      {rbGroup(tr("تصدير اللوحة مع القياسات والتعليقات"), (
        <>
          <button onClick={onExportImage} className={rbBtn(false)} disabled={!hasActiveSheet}><ImageDown className="w-5 h-5" />{tr("حفظ صورة")}</button>
          <button onClick={onPrint} className={rbBtn(false)} disabled={!hasActiveSheet}><Printer className="w-5 h-5" />{tr("طباعة")}</button>
          <button onClick={onShare} className={rbBtn(false)} disabled={!hasActiveSheet}><Share2 className="w-5 h-5" />{tr("مشاركة")}</button>
        </>
      ))}
      {rbGroup(tr("تصدير الكميات"), (
        <>
          <button onClick={onExportQuantities} className={rbBtn(false)} disabled={!hasMeasurements}><FileText className="w-5 h-5" />{tr("تصدير الكميات من المخطط")}</button>
        </>
      ))}
      {rbGroup(tr("مساعدة"), (
        <>
          <button onClick={onShowShortcuts} className={rbBtn(false)}><Keyboard className="w-5 h-5" />{tr("اختصارات")}</button>
          <button onClick={onShowCommands} className={rbBtn(false)}><HelpCircle className="w-5 h-5" />{tr("أوامر")}</button>
        </>
      ))}
    </div>
  );
};
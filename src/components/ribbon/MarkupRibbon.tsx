import React from "react";
import { Cloud, MoveUpRight, Circle, Minus, Pencil, Eraser, Undo2, X, Palette } from "lucide-react";
import { t as tr } from "../../i18n";

const MARKUP_TOOLS: [string, string, React.ComponentType<{ className?: string }>][] = [
  ["cloud", tr("سحابة"), Cloud],
  ["arrow", tr("سهم"), MoveUpRight],
  ["rect", tr("مستطيل"), Square],
  ["circle", tr("دائرة"), Circle],
  ["line", tr("خط"), Minus],
  ["pencil", tr("قلم"), Pencil],
  ["eraser", tr("ممحاة"), Eraser],
];

const MARKUP_COLOURS = ["#0ea5e9", "#ef4444", "#22c55e", "#f59e0b", "#a855f7", "#ec4899", "#ffffff", "#000000"];

interface MarkupRibbonProps {
  toolMode: string;
  markupKind: string;
  markupColor: string;
  onPickMarkupKind: (kind: string) => void;
  onMarkupColorChange: (color: string) => void;
  onUndo: () => void;
  onClearAll: () => void;
  markupsLength: number;
}

export const MarkupRibbon: React.FC<MarkupRibbonProps> = ({
  toolMode,
  markupKind,
  markupColor,
  onPickMarkupKind,
  onMarkupColorChange,
  onUndo,
  onClearAll,
  markupsLength,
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
    <div className="flex items-stretch overflow-x-auto px-1 py-1" role="toolbar" aria-label={tr("تعليق")}>
      {rbGroup(tr("أدوات التعليق"), (
        <>
          {MARKUP_TOOLS.map(([k, label, Icon]) => (
            <button key={k} onClick={() => onPickMarkupKind(k)} className={rbBtn(toolMode === "markup" && markupKind === k)}><Icon className="w-5 h-5" />{label}</button>
          ))}
        </>
      ))}
      {rbGroup(tr("اللون"), (
        <div className="grid grid-cols-4 gap-1 px-1 h-8 items-center">
          {MARKUP_COLOURS.map((c) => (
            <button key={c} onClick={() => onMarkupColorChange(c)} aria-label={tr("لون {0}", [c])} aria-pressed={markupColor === c}
              className={`h-[22px] w-[22px] rounded-full border-2 ${markupColor === c ? "border-teal-600 ring-2 ring-teal-300" : "border-border-subtle"}`}
              style={{ backgroundColor: c }} />
          ))}
        </div>
      ))}
      {rbGroup(tr("تعديل"), (
        <>
          <button disabled={markupsLength === 0} onClick={onUndo} className={`${rbBtn(false)} disabled:opacity-40`}><Undo2 className="w-5 h-5" />{tr("تراجع")}</button>
          <button disabled={markupsLength === 0} onClick={onClearAll} className={`${rbBtn(false)} disabled:opacity-40`}><X className="w-4 h-4" />{tr("حذف الكل")}</button>
        </>
      ))}
    </div>
  );
};
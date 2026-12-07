import React from "react";
import { FileSpreadsheet, Plus } from "lucide-react";
import { t as tr, td, dir, reviewStatusLabel } from "../i18n";
import type { TakeoffItem } from "../types";
import { NumInput } from "./NumInput";

interface TakeoffTableProps {
  items: TakeoffItem[];
  mode: "takeoff" | "pricing";
  onOpenViewer: () => void;
  onUpdateItem: (id: string, patch: Partial<TakeoffItem>) => void;
}

const formatNumber = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 3 });

export const TakeoffTable: React.FC<TakeoffTableProps> = ({ items, mode, onOpenViewer, onUpdateItem }) => {
  const title = mode === "pricing" ? tr("التسعير والتقديرات") : tr("جدول حصر الكميات");
  const total = items.reduce((sum, item) => sum + (Number.isFinite(item.totalPrice) ? item.totalPrice : 0), 0);

  return (
    <section className="h-full overflow-auto p-4 sm:p-6" dir={dir()}>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-text">{title}</h2>
          <p className="mt-1 text-sm text-text-muted">
            {tr("{0} بند · الإجمالي المسعّر {1}", [items.length, formatNumber(total)])}
          </p>
        </div>
        <button onClick={onOpenViewer} className="btn btn-primary">
          <Plus className="h-4 w-4" /> {tr("إضافة قياس من المخطط")}
        </button>
      </header>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-border-subtle bg-surface p-8 text-center">
          <FileSpreadsheet className="mx-auto mb-3 h-10 w-10 text-text-muted" />
          <p className="font-bold text-text">{tr("لا توجد بنود حصر بعد")}</p>
          <p className="mt-1 text-sm text-text-muted">{tr("أضف قياساً من العارض ليظهر هنا مرتبطاً بمخططه.")}</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-subtle bg-surface">
          <table className="w-full min-w-[880px] border-collapse text-sm">
            <thead className="bg-surface-elevated text-start text-xs text-text-muted">
              <tr>
                <th className="px-3 py-3 text-start">{tr("البند / المخطط")}</th>
                <th className="px-3 py-3 text-start">{tr("التصنيف")}</th>
                <th className="px-3 py-3 text-start">{tr("الكمية")}</th>
                <th className="px-3 py-3 text-start">{tr("الوحدة")}</th>
                <th className="px-3 py-3 text-start">{tr("سعر الوحدة")}</th>
                <th className="px-3 py-3 text-start">{tr("الإجمالي")}</th>
                <th className="px-3 py-3 text-start">{tr("حالة المراجعة")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-border-subtle align-middle">
                  <td className="max-w-[280px] px-3 py-3">
                    <div className="truncate font-bold text-text" title={td(item.description)}>{td(item.description)}</div>
                    <div className="mt-1 truncate text-xs text-text-muted" title={td(item.sheetTitle || item.sheetCode || tr("مخطط غير محدد"))}>
                      {td(item.sheetTitle || item.sheetCode || tr("مخطط غير محدد"))}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-text">{td(item.category)}</td>
                  <td className="px-3 py-3">
                    <NumInput
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={item.quantity}
                      dir="ltr"
                      aria-label={tr("كمية {0}", [td(item.description)])}
                      onChange={(event) => {
                        const quantity = event.target.value === "" ? 0 : Number(event.target.value);
                        onUpdateItem(item.id, { quantity, totalPrice: quantity * item.unitPrice });
                      }}
                      className="w-28 rounded-md border border-border-subtle bg-surface px-2 py-1 text-end font-mono text-text"
                    />
                  </td>
                  <td className="px-3 py-3 font-mono text-text" dir="ltr">{td(item.unit)}</td>
                  <td className="px-3 py-3">
                    {mode === "pricing" ? (
                      <NumInput
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={item.unitPrice}
                        dir="ltr"
                        aria-label={tr("سعر الوحدة لـ {0}", [td(item.description)])}
                        onChange={(event) => {
                          const unitPrice = event.target.value === "" ? 0 : Number(event.target.value);
                          onUpdateItem(item.id, { unitPrice, totalPrice: item.quantity * unitPrice });
                        }}
                        className="w-28 rounded-md border border-border-subtle bg-surface px-2 py-1 text-end font-mono text-text"
                      />
                    ) : (
                      <span className="font-mono text-text" dir="ltr">
                        {item.unitPrice > 0 ? formatNumber(item.unitPrice) : tr("غير مسعّر")}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 font-mono font-bold text-text" dir="ltr">{formatNumber(item.totalPrice)}</td>
                  <td className="px-3 py-3 text-text">{reviewStatusLabel(item.reviewStatus || "draft")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

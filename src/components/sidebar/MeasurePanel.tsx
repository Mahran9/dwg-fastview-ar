import React from "react";
import { X, ListTodo } from "lucide-react";
import { t as tr, dir, td } from "../../i18n";
import { typeLabel } from "../../constants/measurement";
import type { MeasurementPin } from "../../types";

interface MeasurePanelProps {
  pins: MeasurementPin[];
  selectedPinId: string | null;
  onSelectPin: (id: string | null) => void;
  onClearAll: () => void;
  onClose: () => void;
}

export const MeasurePanel: React.FC<MeasurePanelProps> = ({
  pins,
  selectedPinId,
  onSelectPin,
  onClearAll,
  onClose,
}) => {
  return (
    <div className="qto-panel-slide qto-panel-open" style={{ width: "320px", maxWidth: "100%" }} dir={dir()} role="dialog" aria-label={tr("القياسات")}>
      <div className="flex items-center justify-between p-3 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <ListTodo className="w-5 h-5 text-accent-primary" />
          <h3 className="text-sm font-bold text-text">{tr("القياسات ({0})", [pins.length])}</h3>
        </div>
        <button onClick={onClose} className="btn btn-icon btn-ghost p-1" aria-label={tr("إغلاق")}><X className="w-4 h-4" /></button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
        {pins.length ? (
          pins.map((pin) => (
            <div key={pin.id} className={`rounded-lg border p-2 ${pin.id === selectedPinId ? "border-teal-400 bg-teal-50" : "border-border-subtle"}`} onClick={() => onSelectPin(pin.id === selectedPinId ? null : pin.id)}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-text truncate">{td(pin.label)}</span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: pin.color + "20", color: pin.color }}>{typeLabel(pin.type)}</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                {pin.type === "point" && pin.coordinates ? (
                  <span className="font-mono text-xs font-bold text-text" dir="ltr">X {pin.coordinates.x.toLocaleString("en-US", { maximumFractionDigits: 2 })} · Y {pin.coordinates.y.toLocaleString("en-US", { maximumFractionDigits: 2 })} {pin.coordinates.unit}</span>
                ) : (
                  <>
                    <span className="font-mono text-lg font-extrabold text-text">{pin.calculatedValue?.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>
                    <span className="text-xs text-text-muted">{pin.unit}</span>
                  </>
                )}
              </div>
              {pin.category && <div className="mt-1 text-[11px] text-text-muted truncate">{pin.category}</div>}
            </div>
          ))
        ) : (
          <div className="text-center text-text-muted py-8 text-sm">{tr("لا توجد قياسات بعد")}</div>
        )}
      </div>

      <div className="border-t border-border-subtle p-3 space-y-2">
        <button onClick={onClearAll} disabled={!pins.length} className="w-full h-9 rounded-xl border border-rose-300 text-sm font-bold text-rose-700 disabled:opacity-40">{tr("حذف جميع القياسات")}</button>
      </div>
    </div>
  );
};
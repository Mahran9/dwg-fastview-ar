import React from "react";
import { X, Eye, EyeOff, Search, Layers, Snowflake } from "lucide-react";
import { t as tr, dir } from "../../i18n";
import { getLayerColor } from "../../utils/dxfParser";

interface LayersPanelProps {
  layers: { name: string; entityCount: number; color?: string }[];
  layerState: Record<string, boolean>;
  frozenState: Record<string, boolean>;
  onToggleLayer: (name: string) => void;
  onToggleFreeze: (name: string) => void;
  onIsolateLayer: (name: string) => void;
  onShowAll: () => void;
  onHideAll: () => void;
  onReset: () => void;
  onSaveState: () => void;
  onRestoreState: () => void;
  cadDark: boolean;
  onClose: () => void;
}

export const LayersPanel: React.FC<LayersPanelProps> = ({
  layers,
  layerState,
  frozenState,
  onToggleLayer,
  onToggleFreeze,
  onIsolateLayer,
  onShowAll,
  onHideAll,
  onReset,
  onSaveState,
  onRestoreState,
  cadDark,
  onClose,
}) => {
  const [layerQuery, setLayerQuery] = React.useState("");

  const filteredLayers = layers.filter((l) =>
    !layerQuery.trim() || l.name.toLowerCase().includes(layerQuery.trim().toLowerCase())
  );

  return (
    <div className="qto-panel-slide qto-panel-open" style={{ width: "320px", maxWidth: "100%" }} dir={dir()} role="dialog" aria-label={tr("طبقات DXF")}>
      <div className="flex items-center justify-between p-3 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <Layers className="w-5 h-5 text-accent-primary" />
          <h3 className="text-sm font-bold text-text">{tr("طبقات DXF ({0})", [layers.length])}</h3>
        </div>
        <button onClick={onClose} className="btn btn-icon btn-ghost p-1" aria-label={tr("إغلاق")}><X className="w-4 h-4" /></button>
      </div>

      <div className="p-3 space-y-3">
        <div className="flex items-center gap-1.5">
          <label className="flex flex-1 items-center gap-1.5 rounded-lg border border-border-subtle px-2">
            <Search className="w-3.5 h-3.5 text-text-muted" />
            <input value={layerQuery} onChange={(e) => setLayerQuery(e.target.value)} placeholder={tr("ابحث عن طبقة")} className="h-8 w-full bg-transparent text-xs outline-none" />
          </label>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <button onClick={onShowAll} className="h-8 rounded-lg border border-border-subtle font-bold text-text">{tr("إظهار الكل")}</button>
          <button onClick={onHideAll} className="h-8 rounded-lg border border-border-subtle font-bold text-text">{tr("إخفاء الكل")}</button>
          <button onClick={onReset} className="h-8 rounded-lg border border-border-subtle font-bold text-text">{tr("إعادة التعيين")}</button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button onClick={onSaveState} className="h-8 rounded-lg bg-accent-bg text-accent-primary border border-accent-primary font-bold text-text">{tr("حفظ حالة")}</button>
          <button onClick={onRestoreState} className="h-8 rounded-lg border border-border-subtle font-bold text-text">{tr("استرجاع حالة")}</button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto space-y-1">
          {filteredLayers.map((l) => {
            const on = layerState[l.name] !== false;
            const frozen = frozenState[l.name] === true;
            return (
              <div key={l.name} className="group flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-surface-hover">
                <button onClick={() => onToggleLayer(l.name)} aria-label={on ? tr("إخفاء {0}", [l.name]) : tr("إظهار {0}", [l.name])} className="grid h-7 w-7 shrink-0 place-items-center rounded-md">
                  {on ? <Eye className="w-3.5 h-3.5 text-teal-700" /> : <EyeOff className="w-3.5 h-3.5 text-text-muted" />}
                </button>
                <span className="h-3 w-3 shrink-0 rounded-sm border border-border-subtle" style={{ backgroundColor: getLayerColor(l.name, layers, cadDark) }} />
                <span className={`flex-1 truncate font-mono ${on ? "text-text" : "text-text-muted"}`} dir="ltr" style={{ textAlign: "right" }} title={l.name}>{l.name}</span>
                <span className="font-mono text-[10px] text-text-muted">{l.entityCount}</span>
                <button onClick={() => onToggleFreeze(l.name)} aria-label={frozen ? tr("إلغاء تجميد {0}", [l.name]) : tr("تجميد {0}", [l.name])} aria-pressed={frozen} className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${frozen ? "bg-sky-100 text-sky-700" : "text-text-muted hover:bg-surface-hover"}`} title={frozen ? tr("إلغاء التجميد") : tr("تجميد الطبقة")}>
                  <Snowflake className="w-3.5 h-3.5" />
                </button>
                <button onClick={() => onIsolateLayer(l.name)} className="h-7 rounded-md px-1.5 text-[11px] font-bold text-teal-700 hover:bg-teal-50" title={tr("إظهار هذه الطبقة وحدها")}>{tr("عزل")}</button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
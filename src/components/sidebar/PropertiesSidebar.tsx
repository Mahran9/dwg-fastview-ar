import React from "react";
import { X, Copy, Layers, Ruler, Square, Palette, Minus, Hash, FileText, ChevronRight } from "lucide-react";
import { t as tr, dir } from "../../i18n";

interface EntityProperties {
  type: string;
  layer: string;
  color: string;
  lineType: string;
  lineWeight: string;
  length?: number;
  area?: number;
  closed?: boolean;
  vertices?: number;
  blockName?: string;
  text?: string;
  textHeight?: number;
  rotation?: number;
  bounds?: { minX: number; minY: number; maxX: number; maxY: number };
  handle?: string;
}

interface PropertiesSidebarProps {
  entity: EntityProperties | null;
  onClose: () => void;
  unit: string;
  dark?: boolean;
}

const TYPE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  LINE: Minus,
  LWPOLYLINE: Square,
  POLYLINE: Square,
  CIRCLE: Hash,
  ARC: Hash,
  HATCH: Square,
  TEXT: FileText,
  MTEXT: FileText,
  INSERT: Layers,
};

const formatNumber = (n: number, decimals = 3) => n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

export const PropertiesSidebar: React.FC<PropertiesSidebarProps> = ({ entity, onClose, unit, dark = false }) => {
  if (!entity) return null;

  const TypeIcon = TYPE_ICONS[entity.type] || FileText;
  const isDark = dark;

  const copyToClipboard = (value: string) => {
    navigator.clipboard.writeText(value);
  };

  const rows = [
    { label: tr("النوع"), value: entity.type, icon: <TypeIcon className="w-4 h-4" /> },
    { label: tr("الطبقة"), value: entity.layer, color: entity.color },
    { label: tr("اللون"), value: entity.color, isColor: true },
    { label: tr("نوع الخط"), value: entity.lineType },
    { label: tr("سماكة الخط"), value: entity.lineWeight },
    ...(entity.length != null ? [{ label: tr("الطول"), value: `${formatNumber(entity.length)} ${unit}`, icon: <Ruler className="w-4 h-4" /> }] : []),
    ...(entity.area != null ? [{ label: tr("المساحة"), value: `${formatNumber(entity.area)} ${unit}²`, icon: <Square className="w-4 h-4" /> }] : []),
    ...(entity.closed != null ? [{ label: tr("مغلق"), value: entity.closed ? tr("نعم") : tr("لا") }] : []),
    ...(entity.vertices != null ? [{ label: tr("الرؤوس"), value: String(entity.vertices) }] : []),
    ...(entity.blockName ? [{ label: tr("البلوك"), value: entity.blockName, icon: <Layers className="w-4 h-4" /> }] : []),
    ...(entity.text ? [{ label: tr("النص"), value: entity.text, icon: <FileText className="w-4 h-4" /> }] : []),
    ...(entity.textHeight != null ? [{ label: tr("ارتفاع النص"), value: `${formatNumber(entity.textHeight)} ${unit}` }] : []),
    ...(entity.rotation != null ? [{ label: tr("الدوران"), value: `${entity.rotation.toFixed(1)}°` }] : []),
    ...(entity.bounds ? [
      { label: tr("الحد الأدنى X"), value: formatNumber(entity.bounds.minX) },
      { label: tr("الحد الأدنى Y"), value: formatNumber(entity.bounds.minY) },
      { label: tr("الحد الأقصى X"), value: formatNumber(entity.bounds.maxX) },
      { label: tr("الحد الأقصى Y"), value: formatNumber(entity.bounds.maxY) },
    ] : []),
    ...(entity.handle ? [{ label: tr("المعرف"), value: entity.handle }] : []),
  ];

  return (
    <div
      className="qto-panel-slide qto-panel-open"
      style={{
        width: "320px",
        maxWidth: "100%",
        background: isDark ? "var(--surface-panel)" : "var(--surface)",
        borderInlineStart: "1px solid var(--border-subtle)",
        boxShadow: "var(--shadow-xl)",
        zIndex: 200,
      }}
      dir={dir()}
      role="dialog"
      aria-label={tr("خصائص الكائن")}
    >
      <div className="flex items-center justify-between p-3 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <TypeIcon className="w-5 h-5 text-accent-primary" />
          <h3 className="text-sm font-bold text-text">{tr("خصائص الكائن")}</h3>
          <span className="text-xs px-2 py-0.5 rounded bg-accent-bg text-accent-primary font-medium">{entity.type}</span>
        </div>
        <button onClick={onClose} className="btn btn-icon btn-ghost p-1" aria-label={tr("إغلاق")}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 overflow-y-auto max-h-[calc(100vh-120px)]">
        <div className="space-y-3">
          {rows.map((row, idx) => (
            <div key={idx} className="group flex items-start gap-2">
              {row.icon && <span className="shrink-0 mt-0.5 text-text-muted">{row.icon}</span>}
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium text-text-muted">{row.label}</div>
                <div className="flex items-center gap-2 mt-0.5">
                  {row.isColor ? (
                    <span className="flex items-center gap-2">
                      <span className="h-5 w-5 rounded-sm border border-border-subtle" style={{ backgroundColor: row.value }} />
                      <span className="font-mono text-text select-all" dir="ltr">{row.value}</span>
                      <button onClick={() => copyToClipboard(row.value)} className="btn btn-icon btn-ghost p-0.5 opacity-0 group-hover:opacity-100" aria-label={tr("نسخ")}><Copy className="w-3.5 h-3.5" /></button>
                    </span>
                  ) : (
                    <span className="font-mono text-text select-all truncate" dir="ltr">{row.value}</span>
                  )}
                  {!row.isColor && <button onClick={() => copyToClipboard(row.value)} className="btn btn-icon btn-ghost p-0.5 opacity-0 group-hover:opacity-100" aria-label={tr("نسخ")}><Copy className="w-3.5 h-3.5" /></button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
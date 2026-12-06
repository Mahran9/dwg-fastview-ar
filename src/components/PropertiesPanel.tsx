import React from "react";
import { X, Copy, FileText, Layers, Ruler, Square, Palette, Minus, Hash } from "lucide-react";
import { t as tr, dir, td } from "../i18n";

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

interface PropertiesPanelProps {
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

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({ entity, onClose, unit, dark = false }) => {
  if (!entity) return null;

  const TypeIcon = TYPE_ICONS[entity.type] || FileText;
  const isDark = dark;

  const copyToClipboard = (value: string, label: string) => {
    navigator.clipboard.writeText(value);
  };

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
          {entity.handle && (
            <PropertyRow label={tr("المعرف")} value={entity.handle} copyable />
          )}

          <PropertyRow
            label={tr("الطبقة")}
            value={entity.layer}
            icon={<Layers className="w-4 h-4" />}
            copyable
          />

          <PropertyRow
            label={tr("اللون")}
            value={
              <div className="flex items-center gap-2">
                <div
                  className="w-6 h-6 rounded border border-border-subtle"
                  style={{ backgroundColor: entity.color || "#000000" }}
                />
                <span className="font-mono text-xs">{entity.color}</span>
              </div>
            }
            icon={<Palette className="w-4 h-4" />}
          />

          <PropertyRow
            label={tr("نوع الخط")}
            value={entity.lineType || tr("ByLayer")}
            icon={<Minus className="w-4 h-4" />}
          />

          <PropertyRow
            label={tr("سمك الخط")}
            value={entity.lineWeight || tr("ByLayer")}
            icon={<Ruler className="w-4 h-4" />}
          />

          {entity.blockName && (
            <PropertyRow
              label={tr("البلوك")}
              value={entity.blockName}
              icon={<Layers className="w-4 h-4" />}
              copyable
            />
          )}

          {entity.text && (
            <PropertyRow
              label={tr("النص")}
              value={
                <div className="max-w-[200px] truncate" title={entity.text}>
                  {entity.text}
                </div>
              }
              icon={<FileText className="w-4 h-4" />}
              copyable
            />
          )}

          {entity.textHeight && (
            <PropertyRow
              label={tr("ارتفاع النص")}
              value={`${formatNumber(entity.textHeight)} ${unit}`}
              icon={<Ruler className="w-4 h-4" />}
            />
          )}

          {entity.rotation !== undefined && (
            <PropertyRow
              label={tr("الدوران")}
              value={`${formatNumber(entity.rotation, 1)}°`}
              icon={<Ruler className="w-4 h-4" />}
            />
          )}

          <div className="pt-2 border-t border-border-subtle" />

          {entity.length !== undefined && (
            <PropertyRow
              label={tr("الطول")}
              value={`${formatNumber(entity.length)} ${unit}`}
              icon={<Ruler className="w-4 h-4" />}
              highlight
            />
          )}

          {entity.area !== undefined && (
            <PropertyRow
              label={tr("المساحة")}
              value={`${formatNumber(entity.area)} ${unit}²`}
              icon={<Square className="w-4 h-4" />}
              highlight
            />
          )}

          {entity.closed !== undefined && (
            <PropertyRow
              label={tr("مغلق")}
              value={entity.closed ? tr("نعم") : tr("لا")}
              icon={<Square className="w-4 h-4" />}
            />
          )}

          {entity.vertices !== undefined && (
            <PropertyRow
              label={tr("الرؤوس")}
              value={entity.vertices.toString()}
              icon={<Hash className="w-4 h-4" />}
            />
          )}

          {entity.bounds && (
            <div className="space-y-1 text-xs">
              <div className="font-medium text-text-muted">{tr("الحدود")}</div>
              <PropertyRow
                label={tr("X min / max")}
                value={`${formatNumber(entity.bounds.minX)} / ${formatNumber(entity.bounds.maxX)} ${unit}`}
                icon={<Ruler className="w-4 h-4" />}
              />
              <PropertyRow
                label={tr("Y min / max")}
                value={`${formatNumber(entity.bounds.minY)} / ${formatNumber(entity.bounds.maxY)} ${unit}`}
                icon={<Ruler className="w-4 h-4" />}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface PropertyRowProps {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  copyable?: boolean;
  highlight?: boolean;
}

function PropertyRow({ label, value, icon, copyable, highlight }: PropertyRowProps) {
  return (
    <div className={`flex items-start gap-2 ${highlight ? "bg-accent-bg/50 rounded-lg p-2" : ""}`}>
      {icon && <span className="shrink-0 text-text-muted mt-0.5">{icon}</span>}
      <div className="flex-1 min-w-0">
        <div className="text-[11px] font-medium text-text-muted">{label}</div>
        <div className="flex items-center gap-1 text-sm font-mono text-text">{value}</div>
      </div>
      {copyable && typeof value === "string" && (
        <button
          onClick={() => navigator.clipboard.writeText(value)}
          className="btn btn-icon btn-ghost p-1 opacity-0 hover:opacity-100 transition-opacity"
          aria-label={tr("نسخ")}
          title={tr("نسخ")}
        >
          <Copy className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}
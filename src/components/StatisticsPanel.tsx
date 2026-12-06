import React from "react";
import { FileText, Minus, Circle, Hash, Type, Layers, Box, BarChart2, RefreshCw } from "lucide-react";
import { t as tr, dir } from "../i18n";

interface DxfStatistics {
  lines: number;
  polylines: number;
  circles: number;
  arcs: number;
  hatches: number;
  texts: number;
  mtexts: number;
  inserts: number;
  layers: number;
  blocks: number;
  totalEntities: number;
  bounds?: { minX: number; minY: number; maxX: number; maxY: number };
}

interface StatisticsPanelProps {
  stats: DxfStatistics | null;
  dark?: boolean;
  onRefresh?: () => void;
  position?: "top-right" | "top-left" | "bottom-right" | "bottom-left";
}

const STAT_ITEMS: { key: keyof DxfStatistics; label: string; icon: React.ComponentType<{ className?: string }>; color: string }[] = [
  { key: "lines", label: tr("خطوط"), icon: Minus, color: "#8AB4F8" },
  { key: "polylines", label: tr("خطوط متعددة"), icon: Box, color: "#A8C7FA" },
  { key: "circles", label: tr("دوائر"), icon: Circle, color: "#4ADE80" },
  { key: "arcs", label: tr("أقواس"), icon: Circle, color: "#FBBF24" },
  { key: "hatches", label: tr("تهشير"), icon: Hash, color: "#F87171" },
  { key: "texts", label: tr("نصوص أحادية"), icon: Type, color: "#FB923C" },
  { key: "mtexts", label: tr("نصوص متعددة"), icon: FileText, color: "#A78BFA" },
  { key: "inserts", label: tr("بلوكات"), icon: Layers, color: "#22D3EE" },
];

export const StatisticsPanel: React.FC<StatisticsPanelProps> = ({
  stats,
  dark = false,
  onRefresh,
  position = "top-right",
}) => {
  if (!stats) return null;

  const total = stats.totalEntities || Object.values(stats).reduce((a, b) => a + (typeof b === "number" ? b : 0), 0);

  return (
    <div
      className={`fixed z-20 transition-all duration-300 ${
        position.includes("right") ? "right-4" : "left-4"
      } ${position.includes("bottom") ? "bottom-4" : "top-4"}`}
      dir={dir()}
      style={{ pointerEvents: "auto" }}
    >
      <div
        className="rounded-xl overflow-hidden shadow-2xl border border-border-subtle"
        style={{
          background: dark ? "var(--surface-panel)" : "var(--surface)",
          minWidth: 280,
          maxWidth: 320,
        }}
      >
        <div className="flex items-center justify-between p-3 border-b border-border-subtle">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-5 h-5 text-accent-primary" />
            <h3 className="text-sm font-bold text-text">{tr("إحصائيات الرسم")}</h3>
          </div>
          <div className="flex items-center gap-1">
            {onRefresh && (
              <button
                onClick={onRefresh}
                className="btn btn-icon btn-ghost p-1"
                aria-label={tr("تحديث")}
                title={tr("تحديث الإحصائيات")}
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="p-3 space-y-2 max-h-[60vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-2">
            {STAT_ITEMS.map((item) => {
              const count = stats[item.key] || 0;
              if (count === 0) return null;
              return (
                <div
                  key={item.key}
                  className="flex items-center gap-2 p-2 rounded-lg border border-border-subtle hover:bg-surface-hover transition-colors"
                >
                  <div
                    className="flex items-center justify-center w-8 h-8 rounded-lg text-white text-xs font-bold"
                    style={{ backgroundColor: item.color }}
                  >
                    <item.icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium text-text-muted truncate">{item.label}</div>
                    <div className="text-lg font-bold text-text font-mono">{count.toLocaleString()}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {(stats.layers || stats.blocks) && (
            <div className="pt-2 border-t border-border-subtle grid grid-cols-2 gap-2">
              {stats.layers && (
                <div className="flex items-center gap-2 p-2 rounded-lg border border-border-subtle bg-surface-elevated">
                  <Layers className="w-5 h-5 text-amber-400" />
                  <div>
                    <div className="text-xs font-medium text-text-muted">{tr("الطبقات")}</div>
                    <div className="text-lg font-bold text-text font-mono">{stats.layers.toLocaleString()}</div>
                  </div>
                </div>
              )}
              {stats.blocks && (
                <div className="flex items-center gap-2 p-2 rounded-lg border border-border-subtle bg-surface-elevated">
                  <Box className="w-5 h-5 text-purple-400" />
                  <div>
                    <div className="text-xs font-medium text-text-muted">{tr("البلوكات")}</div>
                    <div className="text-lg font-bold text-text font-mono">{stats.blocks.toLocaleString()}</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {stats.bounds && (
            <div className="pt-2 border-t border-border-subtle">
              <div className="text-xs font-medium text-text-muted mb-1">{tr("الحدود (وحدات الرسم)")}</div>
              <div className="grid grid-cols-2 gap-1 text-xs font-mono text-text">
                <div>X: {stats.bounds.minX.toFixed(2)} → {stats.bounds.maxX.toFixed(2)}</div>
                <div>Y: {stats.bounds.minY.toFixed(2)} → {stats.bounds.maxY.toFixed(2)}</div>
                <div>W: {(stats.bounds.maxX - stats.bounds.minX).toFixed(2)}</div>
                <div>H: {(stats.bounds.maxY - stats.bounds.minY).toFixed(2)}</div>
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-border-subtle flex items-center justify-between">
            <div className="text-xs text-text-muted">{tr("إجمالي الكيانات")}</div>
            <div className="text-lg font-bold text-text font-mono">{total.toLocaleString()}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Compute statistics from DXF tool data
 */
export function computeDxfStatistics(dxfTool: any): DxfStatistics | null {
  if (!dxfTool || !dxfTool.geom) return null;

  const g = dxfTool.geom;
  const primLayer = dxfTool.primLayer || [];
  const inserts = dxfTool.inserts || [];

  // Count by type using flags
  const counts = {
    lines: 0,
    polylines: 0,
    circles: 0,
    arcs: 0,
    hatches: 0,
    texts: dxfTool.tokens?.length || 0,
    mtexts: 0,
    inserts: inserts.length,
    layers: 0,
    blocks: 0,
    totalEntities: 0,
  };

  // Analyze primitives
  for (let i = 0; i < g.starts.length - 1; i++) {
    const flags = g.flags[i];
    const closed = (flags & 1) !== 0; // F_CLOSED
    const filled = (flags & 2) !== 0; // F_FILLED
    // const _stroked = (flags & 4) !== 0; // F_STROKED
    // const _dashed = (flags & 8) !== 0; // F_DASHED

    const ptCount = g.starts[i + 1] - g.starts[i];

    if (filled && closed) {
      counts.hatches++;
    } else if (closed && ptCount > 10) {
      // Many points + closed = likely circle or polygon
      counts.circles++;
    } else if (closed && ptCount <= 10) {
      counts.polylines++;
    } else if (!closed && ptCount === 2) {
      counts.lines++;
    } else if (!closed && ptCount > 2) {
      counts.polylines++;
    } else {
      counts.lines++;
    }
    counts.totalEntities++;
  }

  // Unique layers
  const uniqueLayers = new Set(primLayer);
  counts.layers = uniqueLayers.size;

  // Unique block names
  const uniqueBlocks = new Set(inserts.map((ins: any) => ins.name));
  counts.blocks = uniqueBlocks.size;

  return counts;
}
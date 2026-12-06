import React, { useMemo, useState } from "react";
import {
  Ruler,
  Square,
  Box,
  Download,
  Upload,
  X,
  FileSpreadsheet,
  Layers,
  Hash,
  Send,
  AlertTriangle,
  Info,
  MessageSquare,
} from "lucide-react";
import { t as tr, dir, td } from "../i18n";
import type { BlueprintSheet, DrawingEntityProperties, MeasurementPin, TakeoffItem, DxfLayerInfo } from "../types";
import { answerEngineeringQuestion, auditEngineeringContext, type AgentContext } from "../agents";

interface BOQAssistantPanelProps {
  sheets: BlueprintSheet[];
  activeSheetId: string;
  takeoffItems: TakeoffItem[];
  dxfLayers?: DxfLayerInfo[];
  onClose: () => void;
  unit: string;
  dark?: boolean;
  selectedEntity?: DrawingEntityProperties | null;
  onConvertPinToItem: (pin: MeasurementPin) => void;
}

const formatNumber = (n: number, decimals = 3) => n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

export const BOQAssistantPanel: React.FC<BOQAssistantPanelProps> = ({
  sheets,
  activeSheetId,
  takeoffItems,
  dxfLayers = [],
  onClose,
  unit = "وحدة الرسم",
  dark = false,
  selectedEntity = null,
  onConvertPinToItem,
}) => {
  const activeSheet = sheets.find((s) => s.id === activeSheetId);
  const isDark = dark;
  const [question, setQuestion] = useState("");
  const [chatMessages, setChatMessages] = useState<{ id: string; role: "assistant" | "user"; text: string }[]>([
    { id: "welcome", role: "assistant", text: tr("مرحباً، أراجع البيانات الفعلية للمخطط والقياسات وبنود الحصر. اسأل عن النواقص أو اطلب تدقيقاً.") },
  ]);

  const allMeasurements = useMemo(() => {
    return takeoffItems.filter((item) => item.sheetId === activeSheetId);
  }, [takeoffItems, activeSheetId]);
  const assistantContext = useMemo<AgentContext | null>(() => activeSheet ? ({
    sheet: activeSheet,
    measurementPins: activeSheet.measurementPins || [],
    takeoffItems,
    calibration: activeSheet.calibration,
    visualTokens: activeSheet.visualTokens || [],
    markups: activeSheet.markups || [],
    layers: dxfLayers.map((layer) => layer.name),
    activeTool: "غير محدد",
    selectedEntity,
  }) : null, [activeSheet, takeoffItems, dxfLayers, selectedEntity]);
  const auditFindings = useMemo(() => assistantContext ? auditEngineeringContext(assistantContext) : [], [assistantContext]);
  const unlinkedPins = (activeSheet?.measurementPins || []).filter((pin) =>
    !pin.linkedItemId && !takeoffItems.some((item) => item.sourceDetails?.measurementPinId === pin.id)
  );

  const stats = useMemo(() => {
    const groupByUnit = (items: TakeoffItem[]) => {
      const totals = new Map<string, number>();
      for (const item of items) totals.set(item.unit || tr("بلا وحدة"), (totals.get(item.unit || tr("بلا وحدة")) || 0) + item.quantity);
      return [...totals].map(([unit, value]) => ({ unit, value }));
    };

    return {
      linear: groupByUnit(allMeasurements.filter((item) => item.dimensionType === "linear")),
      area: groupByUnit(allMeasurements.filter((item) => item.dimensionType === "area")),
      volume: groupByUnit(allMeasurements.filter((item) => item.dimensionType === "volume")),
      count: groupByUnit(allMeasurements.filter((item) => item.dimensionType === "count")),
    };
  }, [allMeasurements]);

  const dxfStats = useMemo(() => {
    if (!dxfLayers.length) return null;
    const totalLineLength = dxfLayers.reduce((sum, l) => sum + (l.lineLength || 0), 0);
    const totalArea = dxfLayers.reduce((sum, l) => sum + (l.areaSum || 0), 0);
    const closedPolylines = dxfLayers.reduce((sum, l) => sum + (l.closedPolylinesCount || 0), 0);
    const closedPerimeter = dxfLayers.reduce((sum, l) => sum + (l.closedPerimeterSum || 0), 0);
    return { totalLineLength, totalArea, closedPolylines, closedPerimeter, layerCount: dxfLayers.length };
  }, [dxfLayers]);
  const statisticCards = [
    ...stats.linear.map((group) => ({ icon: Ruler, label: tr("إجمالي الأطوال"), ...group, color: "#3B82F6" })),
    ...stats.area.map((group) => ({ icon: Square, label: tr("إجمالي المساحات"), ...group, color: "#10B981" })),
    ...stats.volume.map((group) => ({ icon: Box, label: tr("إجمالي الحجوم"), ...group, color: "#8B5CF6" })),
    ...stats.count.map((group) => ({ icon: Hash, label: tr("إجمالي العدد"), ...group, color: "#F59E0B" })),
  ];

  const handleExportToBOQ = () => {
    if (!activeSheet || unlinkedPins.length === 0) return;
    unlinkedPins.forEach(onConvertPinToItem);
  };

  const exportCsv = () => {
    const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const rows = [
      [tr("رمز البند"), tr("الوصف"), tr("التصنيف"), tr("الكمية"), tr("الوحدة"), tr("سعر الوحدة"), tr("الإجمالي")],
      ...allMeasurements.map((item) => [item.itemCode, item.description, item.category, item.quantity, item.unit, item.unitPrice, item.totalPrice]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(escape).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `boq-${activeSheet?.code || activeSheetId}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const askAssistant = (event: React.FormEvent) => {
    event.preventDefault();
    const prompt = question.trim();
    if (!prompt) return;
    const userMessage = { id: `user-${Date.now()}`, role: "user" as const, text: prompt };
    const reply = assistantContext
      ? answerEngineeringQuestion(prompt, assistantContext)
      : tr("افتح مخططاً أولاً حتى أراجع بياناته.");
    setChatMessages((messages) => [...messages, userMessage, { id: `assistant-${Date.now()}`, role: "assistant", text: reply }]);
    setQuestion("");
  };

  const StatCard = ({ icon: Icon, label, value, unit: statUnit, color, highlight }: { icon: React.ComponentType<{ className?: string }>; label: string; value: number; unit?: string; color: string; highlight?: boolean }) => (
    <div className={`flex items-center gap-3 p-3 rounded-xl border ${highlight ? "border-amber-300 bg-amber-50" : "border-border-subtle bg-surface-elevated"}`}>
      <div className="flex items-center justify-center w-10 h-10 rounded-lg text-white" style={{ backgroundColor: color }}>
        <Icon className="w-5 h-5" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-xs font-medium text-text-muted truncate">{label}</div>
        <div className="flex items-baseline gap-1">
          <span className="font-bold text-text font-mono text-lg">{formatNumber(value)}</span>
          {statUnit && <span className="text-xs text-text-muted font-mono">{td(statUnit)}</span>}
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="qto-panel-slide qto-panel-open"
      style={{
        width: "380px",
        maxWidth: "100%",
        background: isDark ? "var(--surface-panel)" : "var(--surface)",
        borderInlineStart: "1px solid var(--border-subtle)",
        boxShadow: "var(--shadow-xl)",
        zIndex: 200,
      }}
      dir={dir()}
      role="dialog"
      aria-label={tr("المساعد الهندسي")}
    >
      <div className="flex items-center justify-between p-3 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5 text-accent-primary" />
          <h3 className="text-sm font-bold text-text">{tr("المساعد الهندسي")}</h3>
        </div>
        <button onClick={onClose} className="btn btn-icon btn-ghost p-1" aria-label={tr("إغلاق")}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <section className="border-b border-border-subtle p-3" aria-label={tr("المحادثة الهندسية")}>
        <div className="mb-2 flex items-center gap-2 text-sm font-bold text-text">
          <MessageSquare className="h-4 w-4 text-accent-primary" />
          <span>{tr("محادثة المشروع")}</span>
          <span className="ms-auto text-[11px] font-normal text-text-muted">{tr("مراجعة محلية للبيانات المسجلة")}</span>
        </div>
        <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg bg-surface-elevated p-2" role="log" aria-live="polite">
          {chatMessages.map((message) => (
            <div key={message.id} className={`rounded-lg px-2.5 py-2 text-xs leading-5 ${message.role === "user" ? "ms-6 bg-accent-primary text-white" : "me-6 border border-border-subtle bg-surface text-text"}`}>
              <p className="whitespace-pre-line">{message.text}</p>
            </div>
          ))}
        </div>
        <form onSubmit={askAssistant} className="mt-2 flex gap-2">
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={tr("اسأل عن القياسات أو اطلب تدقيق BOQ")}
            aria-label={tr("اكتب سؤالك الهندسي")}
            className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-text"
          />
          <button type="submit" disabled={!question.trim()} className="btn btn-primary px-3 disabled:opacity-50" aria-label={tr("إرسال")}>
            <Send className="h-4 w-4" />
          </button>
        </form>
        {auditFindings.length > 0 && (
          <div className="mt-2 space-y-1">
            {auditFindings.slice(0, 3).map((finding, index) => (
              <div key={`${finding.severity}-${index}`} className="flex items-start gap-1.5 text-[11px] leading-4 text-text-muted">
                {finding.severity === "error" || finding.severity === "warning"
                  ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  : <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />}
                <span>{finding.message}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="p-3 overflow-y-auto max-h-[calc(100vh-140px)]">
        <div className="space-y-4">
          {/* Summary Stats */}
          <div className="grid grid-cols-2 gap-2">
            {statisticCards.map((card, index) => (
              <StatCard key={`${card.label}-${card.unit}-${index}`} icon={card.icon} label={card.label} value={card.value} unit={card.unit} color={card.color} highlight={card.value > 0} />
            ))}
          </div>

          {/* DXF Geometry Stats */}
          {dxfStats && (
            <div className="border-t border-border-subtle pt-3 space-y-2">
              <div className="text-xs font-bold text-text-muted flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" /> {tr("هندسة الرسم (DXF)")}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <StatCard icon={Ruler} label={tr("إجمالي أطوال الخطوط")} value={dxfStats.totalLineLength} unit={unit} color="#6366F1" />
                <StatCard icon={Square} label={tr("إجمالي المساحات")} value={dxfStats.totalArea} unit={`${unit}²`} color="#4F46E5" />
                <StatCard icon={Hash} label={tr("الأشكال المغلقة")} value={dxfStats.closedPolylines} unit="قطعة" color="#4338CA" highlight />
                <StatCard icon={Ruler} label={tr("محيط الأشكال المغلقة")} value={dxfStats.closedPerimeter} unit={unit} color="#3730A3" />
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="border-t border-border-subtle pt-3 space-y-2">
            <button
              onClick={handleExportToBOQ}
              disabled={unlinkedPins.length === 0}
              className="w-full h-10 rounded-xl bg-accent-primary text-white font-bold flex items-center justify-center gap-2 transition-all hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              <span>{tr("ترحيل القياسات غير المرتبطة إلى BOQ ({0})", [unlinkedPins.length])}</span>
            </button>

            <button
              onClick={exportCsv}
              disabled={allMeasurements.length === 0}
              className="w-full h-10 rounded-xl border border-border-subtle bg-surface-elevated text-text font-bold flex items-center justify-center gap-2 transition-all hover:bg-surface-hover"
            >
              <Download className="w-4 h-4" />
              <span>{tr("تصدير جدول BOQ بصيغة CSV")}</span>
            </button>
          </div>

          {/* Empty State */}
          {allMeasurements.length === 0 && (!dxfStats || dxfStats.layerCount === 0) && (
            <div className="text-center py-8 text-text-muted">
              <FileSpreadsheet className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p className="text-sm">{tr("لا توجد قياسات أو بيانات DXF متاحة")}</p>
              <p className="text-xs mt-1">{tr("قم بإجراء قياسات في العارض أو ارفع ملف DXF لتحليل الهندسة")}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
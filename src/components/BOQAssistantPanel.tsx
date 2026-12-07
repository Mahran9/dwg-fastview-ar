import React, { useEffect, useMemo, useRef, useState } from "react";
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
  Sparkles,
  Square as StopSquare,
  AlertTriangle,
  Info,
  MessageSquare,
} from "lucide-react";
import { t as tr, dir, td, getLang } from "../i18n";
import type { BlueprintSheet, DrawingEntityProperties, MeasurementPin, TakeoffItem, DxfLayerInfo } from "../types";
import {
  answerEngineeringQuestion,
  auditEngineeringContext,
  buildEngineeringSystemPrompt,
  runEngineeringWorkflow,
  type AgentContext,
  type EngineeringAuditFinding,
} from "../agents";
import { auditExtraction, extractEngineeringQuantitiesFromDxf, type ParsedDxfResult } from "../utils/dxfParser";
import { cadQuantityToTakeoffItem } from "../utils/cadTakeoffToItem";
import {
  agentSupport,
  askAgent,
  isModelDownloaded,
  loadAgent,
  modelDownloadMb,
  stopAgent,
  type AgentSupport,
} from "../claude_merged/utils/localAgent";
import type { ChatCompletionMessageParam } from "@mlc-ai/web-llm";
import { downloadTakeoffXlsx } from "../utils/takeoffXlsx";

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
  onAddTakeoffItems: (items: TakeoffItem[]) => void;
}

const formatNumber = (n: number, decimals = 3) => n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
type ModelStage = "checking" | "unsupported" | "absent" | "loading" | "ready" | "error";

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
  onAddTakeoffItems,
}) => {
  const activeSheet = sheets.find((s) => s.id === activeSheetId);
  const isDark = dark;
  const language = getLang();
  const [question, setQuestion] = useState("");
  const [chatMessages, setChatMessages] = useState<{ id: string; role: "assistant" | "user"; text: string }[]>([
    { id: "welcome", role: "assistant", text: tr("مرحباً، أراجع البيانات الفعلية للمخطط والقياسات وبنود الحصر. اسأل عن النواقص أو اطلب تدقيقاً.") },
  ]);
  useEffect(() => {
    setChatMessages((messages) => messages.map((message) => message.id === "welcome"
      ? { ...message, text: tr("مرحباً، أراجع البيانات الفعلية للمخطط والقياسات وبنود الحصر. اسأل عن النواقص أو اطلب تدقيقاً.") }
      : message));
  }, [language]);
  const [modelStage, setModelStage] = useState<ModelStage>("checking");
  const [modelSupport, setModelSupport] = useState<AgentSupport | null>(null);
  const [modelProgress, setModelProgress] = useState({ fraction: 0, text: "" });
  const [modelError, setModelError] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantStatus, setAssistantStatus] = useState("");
  const messageEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const checkLocalModel = async () => {
      try {
        const support = await agentSupport();
        if (cancelled) return;
        setModelSupport(support);
        if (!support.ok) {
          setModelStage("unsupported");
          return;
        }
        if (await isModelDownloaded(support.model)) {
          if (cancelled) return;
          setModelStage("loading");
          await loadAgent(support.model, (fraction, text) => setModelProgress({ fraction, text }));
          if (!cancelled) setModelStage("ready");
        } else if (!cancelled) {
          setModelStage("absent");
        }
      } catch (error) {
        if (cancelled) return;
        // Silently fall back to local rule-based engine on any fetch/storage error
        setModelError("");
        setModelStage("absent");
      }
    };
    void checkLocalModel();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [chatMessages]);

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
  const dxfExtraction = useMemo(() => {
    if (!activeSheet?.dxfRawSummary?.parsedData) return null;
    const parsed = activeSheet.dxfRawSummary as ParsedDxfResult;
    const quantities = extractEngineeringQuantitiesFromDxf(parsed);
    return { quantities, audit: auditExtraction(parsed, quantities) };
  }, [activeSheet, language]);
  const cadDrafts = useMemo(() => {
    if (!activeSheet || !dxfExtraction) return [];
    const existing = new Set(takeoffItems.map((item) => item.sourceDetails?.sourceKey).filter(Boolean));
    return dxfExtraction.quantities
      .filter((quantity) => quantity.selected)
      .map((quantity) => cadQuantityToTakeoffItem(quantity, activeSheet))
      .filter((item) => !existing.has(item.sourceDetails?.sourceKey));
  }, [activeSheet, dxfExtraction, takeoffItems]);
  const auditFindings = useMemo<EngineeringAuditFinding[]>(() => [
    ...(assistantContext ? auditEngineeringContext(assistantContext) : []),
    ...(dxfExtraction?.audit.checks.map((check) => ({
      severity: check.level === "error" ? "error" as const : check.level === "warn" ? "warning" as const : "info" as const,
      message: check.message,
    })) || []),
  ], [assistantContext, dxfExtraction, language]);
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
  }, [allMeasurements, language]);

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

  const startLocalModel = async () => {
    if (!modelSupport?.ok || modelStage === "loading" || modelStage === "ready") return;
    setModelStage("loading");
    setModelError("");
    try {
      await loadAgent(modelSupport.model, (fraction, text) => setModelProgress({ fraction, text }));
      setModelStage("ready");
    } catch (error) {
      setModelError("");
      setModelStage("absent");
    }
  };

  const handleCreateCadDrafts = () => {
    if (cadDrafts.length) onAddTakeoffItems(cadDrafts);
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

  const exportExcel = () => {
    if (!activeSheet || !allMeasurements.length) return;
    try {
      const fileName = downloadTakeoffXlsx(activeSheet, allMeasurements, auditFindings);
      setAssistantStatus(tr("تم إنشاء ملف Excel: {0}", [fileName]));
    } catch (error) {
      setAssistantStatus(tr("تعذّر تصدير Excel: {0}", [String((error as Error)?.message || error)]));
    }
  };

  const askAssistant = async (event: React.FormEvent) => {
    event.preventDefault();
    const prompt = question.trim();
    if (!prompt || assistantBusy) return;
    const userMessage = { id: `user-${Date.now()}`, role: "user" as const, text: prompt };
    setQuestion("");
    if (!assistantContext) {
      setChatMessages((messages) => [...messages, userMessage, { id: `assistant-${Date.now()}`, role: "assistant", text: tr("افتح مخططاً أولاً حتى أراجع بياناته.") }]);
      return;
    }
    if (modelStage !== "ready") {
      const reply = answerEngineeringQuestion(prompt, assistantContext);
      const notice = modelStage === "unsupported"
        ? tr("المتصفح لا يدعم النموذج المحلي؛ هذه إجابة من فحوص البيانات المباشرة فقط.")
        : tr("هذه إجابة من فحوص البيانات المباشرة فقط. نزّل النموذج المحلي للأسئلة الحرة الأوسع.");
      setChatMessages((messages) => [...messages, userMessage, { id: `assistant-${Date.now()}`, role: "assistant", text: `${reply}\n\n${notice}` }]);
      return;
    }

    const responseId = `assistant-${Date.now()}`;
    const workflow = runEngineeringWorkflow(prompt, assistantContext);
    const history = chatMessages.slice(-2).map((message) => ({
      role: message.role,
      content: message.text.slice(-1000),
    })) as ChatCompletionMessageParam[];
    const modelMessages: ChatCompletionMessageParam[] = [
      { role: "system", content: buildEngineeringSystemPrompt(workflow) },
      ...history,
      { role: "user", content: prompt },
    ];
    setAssistantBusy(true);
    setAssistantStatus(tr("جارٍ جمع أدلة المخطط وتدقيقها محلياً…"));
    setChatMessages((messages) => [...messages, userMessage, { id: responseId, role: "assistant", text: "" }]);
    try {
      await askAgent(modelMessages, (text) => {
        setAssistantStatus(tr("المساعد المحلي يصوغ الرد…"));
        setChatMessages((messages) => messages.map((message) => message.id === responseId ? { ...message, text } : message));
      });
      setAssistantStatus("");
    } catch (error) {
      // Silently fall back to local rule-based answer on any failure
      const reply = answerEngineeringQuestion(prompt, assistantContext);
      setChatMessages((messages) => messages.map((message) => message.id === responseId
        ? { ...message, text: `${reply}\n\n${tr("تم استخدام الفحص المحلي (النموذج غير متاح حالياً).")}` }
        : message));
      setAssistantStatus("");
      setModelStage("absent");
    } finally {
      setAssistantBusy(false);
    }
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
          <div ref={messageEndRef} />
        </div>
        <form onSubmit={askAssistant} className="mt-2 flex gap-2">
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={tr("اسأل عن القياسات أو اطلب تدقيق BOQ")}
            aria-label={tr("اكتب سؤالك الهندسي")}
            className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-text"
            disabled={assistantBusy}
          />
          {assistantBusy
            ? <button type="button" onClick={() => void stopAgent()} className="btn btn-secondary px-3" aria-label={tr("إيقاف")}>
                <StopSquare className="h-4 w-4" />
              </button>
            : <button type="submit" disabled={!question.trim()} className="btn btn-primary px-3 disabled:opacity-50" aria-label={tr("إرسال")}>
                <Send className="h-4 w-4" />
              </button>}
        </form>
        <div className="mt-2 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-2 text-[11px] leading-4 text-text-muted">
          {modelStage === "checking" && <span>{tr("جارٍ فحص دعم النموذج المحلي…")}</span>}
          {modelStage === "unsupported" && <span role="status">{tr("النموذج المحلي يحتاج متصفحاً يدعم WebGPU؛ فحوص الحصر المباشرة ما زالت متاحة.")}</span>}
          {modelStage === "absent" && (
            <div className="flex items-center justify-between gap-2">
              <span>{tr("تشغيل محلي وخاص؛ التنزيل الأول نحو {0} م.ب ويتطلب WebGPU.", [modelDownloadMb(modelSupport?.ok ? modelSupport.model : "")])}</span>
              <button type="button" onClick={() => void startLocalModel()} className="btn btn-secondary shrink-0 px-2 py-1 text-[11px]">
                <Sparkles className="me-1 h-3.5 w-3.5" />{tr("تنزيل النموذج")}
              </button>
            </div>
          )}
          {modelStage === "loading" && (
            <div role="status">
              <div className="mb-1 flex justify-between gap-2">
                <span>{tr("جارٍ تحميل النموذج المحلي؛ لا تُرسل بيانات الرسم إلى الإنترنت.")}</span>
                <span dir="ltr">{Math.round(modelProgress.fraction * 100)}%</span>
              </div>
              <progress className="h-1.5 w-full" max={1} value={modelProgress.fraction} />
              {modelProgress.text && <div className="mt-1 truncate" dir="ltr">{modelProgress.text}</div>}
            </div>
          )}
          {modelStage === "ready" && <span role="status">{tr("المساعد المحلي جاهز؛ بيانات المخطط تبقى على هذا الجهاز.")}</span>}
          {modelStage === "error" && (
            <div role="alert" className="flex items-center justify-between gap-2" style={{ color: "var(--danger)" }}>
              <span>{tr("تعذّر تحميل النموذج: {0}", [modelError])}</span>
              <button type="button" onClick={() => void startLocalModel()} className="btn btn-secondary shrink-0 px-2 py-1 text-[11px]">{tr("إعادة المحاولة")}</button>
            </div>
          )}
        </div>
        {assistantStatus && <p className="mt-1 text-[11px] text-text-muted" role="status">{assistantStatus}</p>}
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
                <StatCard icon={Hash} label={tr("الأشكال المغلقة")} value={dxfStats.closedPolylines} unit="عدد" color="#4338CA" highlight />
                <StatCard icon={Ruler} label={tr("محيط الأشكال المغلقة")} value={dxfStats.closedPerimeter} unit={unit} color="#3730A3" />
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="border-t border-border-subtle pt-3 space-y-2">
            {cadDrafts.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <p className="font-bold">{tr("اقتراحات حصر DXF تحتاج مراجعة: {0}", [cadDrafts.length])}</p>
                <p className="mt-1">{tr("الكميات مستخرجة من طبقات وأشكال الملف؛ راجع الوحدة والتصنيف قبل اعتمادها.")}</p>
                <button onClick={handleCreateCadDrafts} className="mt-2 w-full rounded-lg bg-amber-700 px-3 py-2 font-bold text-white hover:bg-amber-800">
                  {tr("إضافة المسودات إلى جدول الحصر")}
                </button>
              </div>
            )}
            <button
              onClick={handleExportToBOQ}
              disabled={unlinkedPins.length === 0}
              className="w-full h-10 rounded-xl bg-accent-primary text-white font-bold flex items-center justify-center gap-2 transition-all hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              <span>{tr("ترحيل القياسات غير المرتبطة إلى BOQ ({0})", [unlinkedPins.length])}</span>
            </button>

            <button
              onClick={exportExcel}
              disabled={allMeasurements.length === 0}
              className="w-full h-10 rounded-xl bg-emerald-700 text-white font-bold flex items-center justify-center gap-2 transition-all hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4" />
              <span>{tr("تصدير جدول BOQ إلى Excel (.xlsx)")}</span>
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
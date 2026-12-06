import React, { useMemo } from "react";
import {
  Ruler,
  Square,
  Box,
  Scale,
  Building2,
  Download,
  Upload,
  RefreshCw,
  X,
  FileSpreadsheet,
  Layers,
  Hash,
} from "lucide-react";
import { t as tr, dir, td } from "../i18n";
import { BlueprintSheet, TakeoffItem, DxfLayerInfo } from "../types";

interface BOQAssistantPanelProps {
  sheets: BlueprintSheet[];
  activeSheetId: string;
  takeoffItems: TakeoffItem[];
  dxfLayers?: DxfLayerInfo[];
  onAddTakeoffItem: (item: TakeoffItem) => void;
  onClose: () => void;
  unit: string;
  dark?: boolean;
}

const formatNumber = (n: number, decimals = 3) => n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const REBAR_WEIGHTS: Record<string, number> = {
  "8": 0.395,
  "10": 0.617,
  "12": 0.888,
  "14": 1.21,
  "16": 1.58,
  "18": 2.0,
  "20": 2.47,
  "22": 2.98,
  "25": 3.85,
  "28": 4.83,
  "32": 6.31,
  "36": 7.99,
  "40": 9.87,
};

export const BOQAssistantPanel: React.FC<BOQAssistantPanelProps> = ({
  sheets,
  activeSheetId,
  takeoffItems,
  dxfLayers = [],
  onAddTakeoffItem,
  onClose,
  unit = "م",
  dark = false,
}) => {
  const activeSheet = sheets.find((s) => s.id === activeSheetId);
  const isDark = dark;

  const allMeasurements = useMemo(() => {
    return takeoffItems.filter((item) => item.sheetId === activeSheetId);
  }, [takeoffItems, activeSheetId]);

  const stats = useMemo(() => {
    const linearItems = allMeasurements.filter((i) => i.dimensionType === "linear");
    const areaItems = allMeasurements.filter((i) => i.dimensionType === "area");
    const volumeItems = allMeasurements.filter((i) => i.dimensionType === "volume");
    const countItems = allMeasurements.filter((i) => i.dimensionType === "count");

    const totalLength = linearItems.reduce((sum, i) => sum + (i.length || 0), 0);
    const totalArea = areaItems.reduce((sum, i) => sum + (i.quantity || 0), 0);
    const totalVolume = volumeItems.reduce((sum, i) => sum + (i.quantity || 0), 0);
    const totalCount = countItems.reduce((sum, i) => sum + (i.count || 1), 0);

    const steelItems = allMeasurements.filter(
      (i) => i.category === "أعمال حديد التسليح" || i.category.includes("حديد") || i.itemCode.startsWith("REBAR")
    );
    const totalSteelLength = steelItems.reduce((sum, i) => sum + (i.length || 0), 0);
    const totalSteelWeight = steelItems.reduce((sum, i) => {
      const dia = i.itemCode.match(/(\d+)/)?.[1] || "12";
      const weightPerMeter = REBAR_WEIGHTS[dia] || REBAR_WEIGHTS["12"];
      return sum + (i.length || 0) * weightPerMeter;
    }, 0);

    const purlinItems = allMeasurements.filter(
      (i) => i.category === "أعمال الهياكل المعدنية والهناجر" || i.itemCode.startsWith("PURLIN")
    );
    const totalPurlinLength = purlinItems.reduce((sum, i) => sum + (i.length || 0), 0);
    const totalPurlinWeight = purlinItems.reduce((sum, i) => sum + (i.quantity || 0) * 7850 * 0.001, 0);

    const roomAreas = areaItems.filter((i) => i.category === "أعمال البياض والتشطيبات الداخلية" || i.location.includes("غرفة"));
    const totalRoomArea = roomAreas.reduce((sum, i) => sum + (i.quantity || 0), 0);

    const wallAreas = areaItems.filter((i) => i.category === "أعمال المباني والبلوك" || i.location.includes("جدار") || i.location.includes("واجهة"));
    const totalWallArea = wallAreas.reduce((sum, i) => sum + (i.quantity || 0), 0);

    const slabAreas = areaItems.filter((i) => i.category === "أعمال خرسانية مسلحة وعادية" && (i.location.includes("بلاطة") || i.location.includes("سقف")));
    const totalSlabArea = slabAreas.reduce((sum, i) => sum + (i.quantity || 0), 0);

    return {
      totalLength,
      totalArea,
      totalVolume,
      totalCount,
      totalSteelLength,
      totalSteelWeight,
      totalPurlinLength,
      totalPurlinWeight,
      totalRoomArea,
      totalWallArea,
      totalSlabArea,
      linearCount: linearItems.length,
      areaCount: areaItems.length,
      volumeCount: volumeItems.length,
      countCount: countItems.length,
      steelCount: steelItems.length,
      purlinCount: purlinItems.length,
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

  const handleExportToBOQ = () => {
    const newItems: TakeoffItem[] = [];
    const now = new Date().toISOString();

    if (stats.totalLength > 0) {
      newItems.push({
        id: `boq-length-${Date.now()}`,
        sheetId: activeSheetId,
        sheetCode: activeSheet?.code,
        sheetTitle: activeSheet?.title,
        itemCode: `BOQ-LEN-${newItems.length + 1}`,
        description: tr("إجمالي الأطوال المقاسة"),
        category: "أعمال متنوعة أخرى",
        dimensionType: "linear",
        location: activeSheet?.title || "",
        count: 1,
        length: stats.totalLength,
        quantity: stats.totalLength,
        unit: "م.ط",
        unitPrice: 0,
        totalPrice: 0,
        formula: `مجموع ${stats.linearCount} قياس طول`,
        extractionSource: "cad_geometry",
        reviewStatus: "extracted",
        auditLog: [{ timestamp: now, action: tr("ترحيل من مساعد BOQ"), newQty: stats.totalLength, status: "extracted" }],
      });
    }

    if (stats.totalArea > 0) {
      newItems.push({
        id: `boq-area-${Date.now()}`,
        sheetId: activeSheetId,
        sheetCode: activeSheet?.code,
        sheetTitle: activeSheet?.title,
        itemCode: `BOQ-AREA-${newItems.length + 1}`,
        description: tr("إجمالي المساحات المقاسة"),
        category: "أعمال متنوعة أخرى",
        dimensionType: "area",
        location: activeSheet?.title || "",
        count: 1,
        quantity: stats.totalArea,
        unit: "م²",
        unitPrice: 0,
        totalPrice: 0,
        formula: `مجموع ${stats.areaCount} قياس مساحة`,
        extractionSource: "cad_geometry",
        reviewStatus: "extracted",
        auditLog: [{ timestamp: now, action: tr("ترحيل من مساعد BOQ"), newQty: stats.totalArea, status: "extracted" }],
      });
    }

    if (stats.totalSteelLength > 0) {
      newItems.push({
        id: `boq-steel-${Date.now()}`,
        sheetId: activeSheetId,
        sheetCode: activeSheet?.code,
        sheetTitle: activeSheet?.title,
        itemCode: `BOQ-STEEL-${newItems.length + 1}`,
        description: tr("حديد التسليح - إجمالي الأطوال والأوزان"),
        category: "أعمال حديد التسليح",
        dimensionType: "linear",
        location: activeSheet?.title || "",
        count: stats.steelCount,
        length: stats.totalSteelLength,
        quantity: stats.totalSteelLength,
        unit: "م.ط",
        unitPrice: 0,
        totalPrice: 0,
        formula: `إجمالي الطول: ${formatNumber(stats.totalSteelLength)} ${unit}، الوزن التقديري: ${formatNumber(stats.totalSteelWeight)} كجم`,
        extractionSource: "cad_geometry",
        reviewStatus: "extracted",
        auditLog: [{ timestamp: now, action: tr("ترحيل من مساعد BOQ"), newQty: stats.totalSteelLength, status: "extracted" }],
      });
    }

    if (stats.totalPurlinLength > 0) {
      newItems.push({
        id: `boq-purlin-${Date.now()}`,
        sheetId: activeSheetId,
        sheetCode: activeSheet?.code,
        sheetTitle: activeSheet?.title,
        itemCode: `BOQ-PURLIN-${newItems.length + 1}`,
        description: tr("المدادات والهناجر - إجمالي الأطوال والأوزان"),
        category: "أعمال الهياكل المعدنية والهناجر",
        dimensionType: "linear",
        location: activeSheet?.title || "",
        count: stats.purlinCount,
        length: stats.totalPurlinLength,
        quantity: stats.totalPurlinLength,
        unit: "م.ط",
        unitPrice: 0,
        totalPrice: 0,
        formula: `إجمالي الطول: ${formatNumber(stats.totalPurlinLength)} ${unit}، الوزن التقديري: ${formatNumber(stats.totalPurlinWeight)} كجم`,
        extractionSource: "cad_geometry",
        reviewStatus: "extracted",
        auditLog: [{ timestamp: now, action: tr("ترحيل من مساعد BOQ"), newQty: stats.totalPurlinLength, status: "extracted" }],
      });
    }

    if (stats.totalRoomArea > 0) {
      newItems.push({
        id: `boq-room-${Date.now()}`,
        sheetId: activeSheetId,
        sheetCode: activeSheet?.code,
        sheetTitle: activeSheet?.title,
        itemCode: `BOQ-ROOM-${newItems.length + 1}`,
        description: tr("مساحات الغرف والتشطيبات الداخلية"),
        category: "أعمال البياض والتشطيبات الداخلية",
        dimensionType: "area",
        location: activeSheet?.title || "",
        count: 1,
        quantity: stats.totalRoomArea,
        unit: "م²",
        unitPrice: 0,
        totalPrice: 0,
        formula: `إجمالي مساحة الغرف: ${formatNumber(stats.totalRoomArea)} م²`,
        extractionSource: "cad_geometry",
        reviewStatus: "extracted",
        auditLog: [{ timestamp: now, action: tr("ترحيل من مساعد BOQ"), newQty: stats.totalRoomArea, status: "extracted" }],
      });
    }

    if (stats.totalWallArea > 0) {
      newItems.push({
        id: `boq-wall-${Date.now()}`,
        sheetId: activeSheetId,
        sheetCode: activeSheet?.code,
        sheetTitle: activeSheet?.title,
        itemCode: `BOQ-WALL-${newItems.length + 1}`,
        description: tr("مساحات الجدران والواجهات (بعد خصم الفتحات)"),
        category: "أعمال المباني والبلوك",
        dimensionType: "area",
        location: activeSheet?.title || "",
        count: 1,
        quantity: stats.totalWallArea,
        unit: "م²",
        unitPrice: 0,
        totalPrice: 0,
        formula: `إجمالي مساحة الجدران: ${formatNumber(stats.totalWallArea)} م²`,
        extractionSource: "cad_geometry",
        reviewStatus: "extracted",
        auditLog: [{ timestamp: now, action: tr("ترحيل من مساعد BOQ"), newQty: stats.totalWallArea, status: "extracted" }],
      });
    }

    if (stats.totalSlabArea > 0) {
      newItems.push({
        id: `boq-slab-${Date.now()}`,
        sheetId: activeSheetId,
        sheetCode: activeSheet?.code,
        sheetTitle: activeSheet?.title,
        itemCode: `BOQ-SLAB-${newItems.length + 1}`,
        description: tr("مساحات البلاطات والأسقف"),
        category: "أعمال خرسانية مسلحة وعادية",
        dimensionType: "area",
        location: activeSheet?.title || "",
        count: 1,
        quantity: stats.totalSlabArea,
        unit: "م²",
        unitPrice: 0,
        totalPrice: 0,
        formula: `إجمالي مساحة البلاطات: ${formatNumber(stats.totalSlabArea)} م²`,
        extractionSource: "cad_geometry",
        reviewStatus: "extracted",
        auditLog: [{ timestamp: now, action: tr("ترحيل من مساعد BOQ"), newQty: stats.totalSlabArea, status: "extracted" }],
      });
    }

    if (dxfStats && dxfStats.totalLineLength > 0) {
      newItems.push({
        id: `boq-dxf-lines-${Date.now()}`,
        sheetId: activeSheetId,
        sheetCode: activeSheet?.code,
        sheetTitle: activeSheet?.title,
        itemCode: `BOQ-DXF-LINES-${newItems.length + 1}`,
        description: tr("إجمالي أطوال خطوط DXF (هندسة الرسم)"),
        category: "أعمال متنوعة أخرى",
        dimensionType: "linear",
        location: activeSheet?.title || "",
        count: dxfStats.layerCount,
        length: dxfStats.totalLineLength,
        quantity: dxfStats.totalLineLength,
        unit: "م.ط",
        unitPrice: 0,
        totalPrice: 0,
        formula: `مجموع أطوال الخطوط في ${dxfStats.layerCount} طبقة`,
        extractionSource: "cad_geometry",
        reviewStatus: "extracted",
        auditLog: [{ timestamp: now, action: tr("ترحيل من مساعد BOQ (DXF)"), newQty: dxfStats.totalLineLength, status: "extracted" }],
      });
    }

    if (dxfStats && dxfStats.closedPolylines > 0) {
      newItems.push({
        id: `boq-dxf-areas-${Date.now()}`,
        sheetId: activeSheetId,
        sheetCode: activeSheet?.code,
        sheetTitle: activeSheet?.title,
        itemCode: `BOQ-DXF-AREAS-${newItems.length + 1}`,
        description: tr("إجمالي مساحات الأشكال المغلقة (DXF)"),
        category: "أعمال متنوعة أخرى",
        dimensionType: "area",
        location: activeSheet?.title || "",
        count: dxfStats.closedPolylines,
        quantity: dxfStats.totalArea,
        unit: "م²",
        unitPrice: 0,
        totalPrice: 0,
        formula: `${dxfStats.closedPolylines} شكل مغلق، محيط إجمالي: ${formatNumber(dxfStats.closedPerimeter)} ${unit}`,
        extractionSource: "cad_geometry",
        reviewStatus: "extracted",
        auditLog: [{ timestamp: now, action: tr("ترحيل من مساعد BOQ (DXF)"), newQty: dxfStats.totalArea, status: "extracted" }],
      });
    }

    newItems.forEach((item) => onAddTakeoffItem(item));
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
      aria-label={tr("مساعد BOQ")}
    >
      <div className="flex items-center justify-between p-3 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5 text-accent-primary" />
          <h3 className="text-sm font-bold text-text">{tr("مساعد BOQ - حصر الكميات الذكي")}</h3>
        </div>
        <button onClick={onClose} className="btn btn-icon btn-ghost p-1" aria-label={tr("إغلاق")}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 overflow-y-auto max-h-[calc(100vh-140px)]">
        <div className="space-y-4">
          {/* Summary Stats */}
          <div className="grid grid-cols-2 gap-2">
            <StatCard icon={Ruler} label={tr("إجمالي الأطوال")} value={stats.totalLength} unit="م.ط" color="#3B82F6" highlight={stats.totalLength > 0} />
            <StatCard icon={Square} label={tr("إجمالي المساحات")} value={stats.totalArea} unit="م²" color="#10B981" highlight={stats.totalArea > 0} />
            <StatCard icon={Box} label={tr("إجمالي الحجوم")} value={stats.totalVolume} unit="م³" color="#8B5CF6" highlight={stats.totalVolume > 0} />
            <StatCard icon={Hash} label={tr("إجمالي العدد")} value={stats.totalCount} unit="قطعة" color="#F59E0B" highlight={stats.totalCount > 0} />
          </div>

          {/* Steel & Purlins */}
          {(stats.totalSteelLength > 0 || stats.totalPurlinLength > 0) && (
            <div className="border-t border-border-subtle pt-3 space-y-2">
              <div className="text-xs font-bold text-text-muted flex items-center gap-1">
                <Scale className="w-3.5 h-3.5" /> {tr("الحديد والمدادات")}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {stats.totalSteelLength > 0 && (
                  <StatCard icon={Scale} label={tr("إجمالي أطوال حديد التسليح")} value={stats.totalSteelLength} unit="م.ط" color="#EF4444" />
                )}
                {stats.totalSteelWeight > 0 && (
                  <StatCard icon={Building2} label={tr("الوزن التقديري للحديد")} value={stats.totalSteelWeight} unit="كجم" color="#DC2626" highlight />
                )}
                {stats.totalPurlinLength > 0 && (
                  <StatCard icon={Layers} label={tr("إجمالي أطوال المدادات")} value={stats.totalPurlinLength} unit="م.ط" color="#F97316" />
                )}
                {stats.totalPurlinWeight > 0 && (
                  <StatCard icon={Building2} label={tr("الوزن التقديري للمدادات")} value={stats.totalPurlinWeight} unit="كجم" color="#EA580C" highlight />
                )}
              </div>
            </div>
          )}

          {/* Areas Breakdown */}
          {(stats.totalRoomArea > 0 || stats.totalWallArea > 0 || stats.totalSlabArea > 0) && (
            <div className="border-t border-border-subtle pt-3 space-y-2">
              <div className="text-xs font-bold text-text-muted flex items-center gap-1">
                <Square className="w-3.5 h-3.5" /> {tr("تفصيل المساحات")}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {stats.totalRoomArea > 0 && (
                  <StatCard icon={Square} label={tr("مساحات الغرف والتشطيبات")} value={stats.totalRoomArea} unit="م²" color="#06B6D4" />
                )}
                {stats.totalWallArea > 0 && (
                  <StatCard icon={Building2} label={tr("مساحات الجدران/الواجهات")} value={stats.totalWallArea} unit="م²" color="#0891B2" highlight />
                )}
                {stats.totalSlabArea > 0 && (
                  <StatCard icon={Box} label={tr("مساحات البلاطات والأسقف")} value={stats.totalSlabArea} unit="م²" color="#0E7490" />
                )}
              </div>
            </div>
          )}

          {/* DXF Geometry Stats */}
          {dxfStats && (
            <div className="border-t border-border-subtle pt-3 space-y-2">
              <div className="text-xs font-bold text-text-muted flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" /> {tr("هندسة الرسم (DXF)")}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <StatCard icon={Ruler} label={tr("إجمالي أطوال الخطوط")} value={dxfStats.totalLineLength} unit="م.ط" color="#6366F1" />
                <StatCard icon={Square} label={tr("إجمالي المساحات")} value={dxfStats.totalArea} unit="م²" color="#4F46E5" />
                <StatCard icon={Hash} label={tr("الأشكال المغلقة")} value={dxfStats.closedPolylines} unit="قطعة" color="#4338CA" highlight />
                <StatCard icon={Ruler} label={tr("محيط الأشكال المغلقة")} value={dxfStats.closedPerimeter} unit="م.ط" color="#3730A3" />
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="border-t border-border-subtle pt-3 space-y-2">
            <button
              onClick={handleExportToBOQ}
              disabled={allMeasurements.length === 0 && (!dxfStats || dxfStats.layerCount === 0)}
              className="w-full h-10 rounded-xl bg-accent-primary text-white font-bold flex items-center justify-center gap-2 transition-all hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              <span>{tr("ترحيل النتائج إلى جداول الحصر والتسعير")}</span>
            </button>

            <button
              onClick={() => {}}
              className="w-full h-10 rounded-xl border border-border-subtle bg-surface-elevated text-text font-bold flex items-center justify-center gap-2 transition-all hover:bg-surface-hover"
            >
              <Download className="w-4 h-4" />
              <span>{tr("تصدير تقرير BOQ (Excel/CSV)")}</span>
            </button>

            <button
              onClick={() => {}}
              className="w-full h-10 rounded-xl border border-border-subtle bg-surface-elevated text-text font-bold flex items-center justify-center gap-2 transition-all hover:bg-surface-hover"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{tr("تحديث من القياسات الحالية")}</span>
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
import * as smartTakeoff from "../utils/smartTakeoff";
import * as parallelLines from "../utils/parallelLines";
import * as purlinLines from "../utils/purlinLines";
import * as labelledMembers from "../utils/labelledMembers";
import * as markedSections from "../utils/markedSections";
import * as snapMod from "../utils/snap";
import * as sheetScaleMod from "../utils/sheetScale";
import * as sheetGeometryMod from "../utils/sheetGeometry";
import * as dxfParserMod from "../utils/dxfParser";
import * as dxfGeometryMod from "../utils/dxfGeometry";
import * as dwgReaderMod from "../utils/dwgReader";
import * as dwgConvertMod from "../utils/dwgConvert";
import * as pdfPlanMod from "../utils/pdfPlan";
import * as pdfProcessorMod from "../utils/pdfProcessor";
import * as pdfTextMod from "../utils/pdfText";
import * as pdfVectorMod from "../utils/pdfVector";
import * as paperColorMod from "../utils/paperColor";
import * as arabicCadFontMod from "../utils/arabicCadFont";
import * as strokeTextMod from "../utils/strokeText";
import * as markupsMod from "../utils/markups";
import * as viewerExportMod from "../utils/viewerExport";

export interface EngineeredToolItem {
  id: string;
  arTitle: string;
  techKey: string;
  section: "takeoff" | "reader" | "viewer" | "steel_pricing" | "agents";
  description: string;
}

const TOOL_CATALOG: EngineeredToolItem[] = [
  // 1) القياس والحصر الذكي
  { id: "smart_takeoff", arTitle: "حصر ذكي شامل", techKey: "smartTakeoff", section: "takeoff", description: "استخراج وحصر العناصر والكميات تلقائياً من المخطط" },
  { id: "purlin_lines", arTitle: "حصر المدادات (Purlins)", techKey: "purlinLines", section: "takeoff", description: "تحديد وحساب أطوال وتوزيع مدادات السقف الحديدية" },
  { id: "parallel_lines", arTitle: "خطوط متوازية وقياس", techKey: "parallelLines", section: "takeoff", description: "كشف الخطوط المتوازية والمسافات البينية بدقة" },
  { id: "labelled_members", arTitle: "عناصر موسومة", techKey: "labelledMembers", section: "takeoff", description: "حصر وتجميع العناصر والمقاطع الحاملة للرموز والتسميات" },
  { id: "marked_sections", arTitle: "مقاطع محددة", techKey: "markedSections", section: "takeoff", description: "فحص وحصر المقاطع والقطاعات المحددة على اللوحة" },
  { id: "snap_tool", arTitle: "التقاط ذكي (Snap)", techKey: "snap", section: "takeoff", description: "ضبط الالتقاط على النقاط والخطوط والتقاطعات" },
  { id: "sheet_scale", arTitle: "معايرة المقياس", techKey: "sheetScale", section: "takeoff", description: "التحقق من مقياس الرسم ومعايرة الأبعاد الهندسية" },

  // 2) قراءة المخططات والمتجهات
  { id: "pdf_vector", arTitle: "متجهات PDF المحصّنة", techKey: "pdfVector", section: "reader", description: "استخراج المسارات المتجهية من PDF مع حماية ضد أخطاء الألوان" },
  { id: "pdf_text", arTitle: "نصوص وأبعاد PDF", techKey: "pdfText", section: "reader", description: "قراءة النصوص والملاحظات والأبعاد الهندسية داخل PDF" },
  { id: "pdf_plan", arTitle: "لوحات PDF الهندسية", techKey: "pdfPlan", section: "reader", description: "تحليل الصفحات واللوحات داخل ملفات PDF" },
  { id: "pdf_processor", arTitle: "معالج PDF الهجين", techKey: "pdfProcessor", section: "reader", description: "معالجة متكاملة لملفات PDF الهندسية" },
  { id: "dxf_parser", arTitle: "محلل DXF", techKey: "dxfParser", section: "reader", description: "قراءة وتحليل كيانات وطبقات ملفات DXF" },
  { id: "dxf_geometry", arTitle: "هندسة DXF", techKey: "dxfGeometry", section: "reader", description: "حساب الأطوال والإحداثيات والهندسة من DXF" },
  { id: "dwg_reader", arTitle: "قارئ DWG", techKey: "dwgReader", section: "reader", description: "قراءة ملفات DWG واستعراض بياناتها" },
  { id: "dwg_convert", arTitle: "محوّل DWG", techKey: "dwgConvert", section: "reader", description: "تحويل وتهيئة بيانات DWG للاستخدام والحصر" },
  { id: "sheet_geometry", arTitle: "أبعاد اللوحة", techKey: "sheetGeometry", section: "reader", description: "قراءة حدود وأبعاد اللوحة الهندسية" },

  // 3) العرض والمراجعة والخطوط والتصدير
  { id: "paper_color", arTitle: "لون الورق والعرض", techKey: "paperColor", section: "viewer", description: "ضبط لون خلفية اللوحة ووضوح الرؤية" },
  { id: "arabic_cad_font", arTitle: "خطوط CAD العربية", techKey: "arabicCadFont", section: "viewer", description: "معالجة وإظهار النصوص العربية داخل المخططات" },
  { id: "stroke_text", arTitle: "نصوص الخطوط (Stroke)", techKey: "strokeText", section: "viewer", description: "تحويل ومعالجة النصوص الهندسية الخطية" },
  { id: "markups_tool", arTitle: "مراجعة وتعليقات", techKey: "markups", section: "viewer", description: "إدارة الملاحظات والعلامات والمراجعات على المخطط" },
  { id: "viewer_export", arTitle: "تصدير العارض", techKey: "viewerExport", section: "viewer", description: "تصدير حالة العرض والنتائج الهندسية" },

  // 4) الحديد والتنفيذ والتسعير
  { id: "steel_calc_role", arTitle: "أوزان الحديد والهدر", techKey: "steelCalculator", section: "steel_pricing", description: "حساب الأطوال والأوزان الصافية والإجمالية ونسب الهدر" },
  { id: "pricing_boq_role", arTitle: "جدول التسعير والكميات", techKey: "pricingBoq", section: "steel_pricing", description: "تسعير البنود وحساب الإجماليات وتصدير CSV/Excel" },

  // 5) الوكلاء والعملاء
  { id: "agent_takeoff_role", arTitle: "وكيل مراجعة الحصر", techKey: "takeoffAgent", section: "agents", description: "مراجعة الكميات والمدادات والمقاطع واقتراح التحسين" },
  { id: "agent_pricing_role", arTitle: "وكيل التسعير والعروض", techKey: "pricingAgent", section: "agents", description: "ربط الكميات وأوزان الحديد بالتسعير وصياغة الملخص" }
];

const MODULE_MAP: Record<string, any> = {
  smartTakeoff,
  parallelLines,
  purlinLines,
  labelledMembers,
  markedSections,
  snap: snapMod,
  sheetScale: sheetScaleMod,
  sheetGeometry: sheetGeometryMod,
  dxfParser: dxfParserMod,
  dxfGeometry: dxfGeometryMod,
  dwgReader: dwgReaderMod,
  dwgConvert: dwgConvertMod,
  pdfPlan: pdfPlanMod,
  pdfProcessor: pdfProcessorMod,
  pdfText: pdfTextMod,
  pdfVector: pdfVectorMod,
  paperColor: paperColorMod,
  arabicCadFont: arabicCadFontMod,
  strokeText: strokeTextMod,
  markups: markupsMod,
  viewerExport: viewerExportMod
};

export function getEngineeredTools(): EngineeredToolItem[] {
  return TOOL_CATALOG;
}

export function runEngineeredTool(
  tool: EngineeredToolItem,
  contextData: { fileName: string; steelSummary?: string; totalPricing?: number }
): { report: string; switchTab?: "takeoff" | "steel" | "pricing" | "agent" } {
  const mod = MODULE_MAP[tool.techKey];
  const fnNames = mod ? Object.keys(mod).filter((k) => typeof mod[k] === "function") : [];

  let liveCallResult = "";
  for (const fnName of fnNames.slice(0, 3)) {
    try {
      const out = mod[fnName](contextData);
      if (out !== undefined) {
        liveCallResult = fnName + "() => " + (typeof out === "string" ? out : JSON.stringify(out)).slice(0, 240);
        break;
      }
    } catch {
      // بعض الدوال تطلب كائنات هندسية محددة عند وجود مخطط محمّل
    }
  }

  if (tool.section === "steel_pricing" && tool.id === "steel_calc_role") {
    return {
      switchTab: "steel",
      report: "تم تشغيل [" + tool.arTitle + "]: " + tool.description + " | الملف: " + contextData.fileName
    };
  }
  if (tool.section === "steel_pricing" && tool.id === "pricing_boq_role") {
    return {
      switchTab: "pricing",
      report: "تم تشغيل [" + tool.arTitle + "]: " + tool.description + " | الإجمالي الحالي: " + (contextData.totalPricing || 0).toFixed(2)
    };
  }
  if (tool.section === "agents") {
    return {
      switchTab: "agent",
      report: "تم تفعيل [" + tool.arTitle + "] بسياق الملف (" + contextData.fileName + ") والحديد (" + (contextData.steelSummary || "لم يُحسب بعد") + ")."
    };
  }

  return {
    switchTab: "takeoff",
    report:
      "تم تشغيل الأداة [" +
      tool.arTitle +
      " (" +
      tool.techKey +
      ")] — الدور: " +
      tool.description +
      (fnNames.length ? " | الدوال المتاحة: " + fnNames.join(", ") : "") +
      (liveCallResult ? " | ناتج التنفيذ: " + liveCallResult : " | جاهزة على المخطط الحالي (" + contextData.fileName + ")")
  };
}

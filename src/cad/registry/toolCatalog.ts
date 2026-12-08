import type { ComponentType } from "react";
import { LucideProps } from "lucide-react";
import { EXTENDED_CAD_TOOLS } from "./extendedCadTools";

export type Lang = "ar" | "en";

export interface CadCatalogEntry {
  id: string;
  code: string;
  group: string;
  en: string;
  ar: string;
  shortcut: string;
}

export interface ToolHandler {
  activate: () => void;
  deactivate?: () => void;
}

export interface ToolDefinition {
  toolId: string;
  category: string;
  subCategory?: string;
  label: (lang: Lang) => string;
  icon: ComponentType<LucideProps>;
  tooltip?: (lang: Lang) => string;
  order?: number;
  isBuiltIn?: boolean;
  loadHandler?: () => Promise<ToolHandler>;
}

interface RegistryEntry {
  definition: ToolDefinition;
  handlerPromise: Promise<ToolHandler> | null;
}

export class ToolRegistry {
  private tools = new Map<string, RegistryEntry>();

  register(definition: ToolDefinition): void {
    this.tools.set(definition.toolId, {
      definition,
      handlerPromise: null,
    });
  }

  get(toolId: string): ToolDefinition | undefined {
    return this.tools.get(toolId)?.definition;
  }

  has(toolId: string): boolean {
    return this.tools.has(toolId);
  }

  all(): ToolDefinition[] {
    return [...this.tools.values()].map((entry) => entry.definition);
  }

  byCategory(category: string): ToolDefinition[] {
    return this.all().filter((def) => def.category === category);
  }

  search(query: string): ToolDefinition[] {
    const q = query.toLowerCase();
    return this.all().filter((def) => {
      const ar = def.label("ar").toLowerCase();
      const en = def.label("en").toLowerCase();
      return ar.includes(q) || en.includes(q) || def.toolId.toLowerCase().includes(q);
    });
  }

  categories(): string[] {
    return Array.from(new Set(this.all().map((def) => def.category)));
  }

  async loadHandler(toolId: string): Promise<ToolHandler | null> {
    const entry = this.tools.get(toolId);
    if (!entry) return null;
    if (!entry.definition.loadHandler) return null;
    if (entry.handlerPromise) return entry.handlerPromise;
    entry.handlerPromise = entry.definition.loadHandler().catch((error) => {
      console.error(`Tool handler failed to load for "${toolId}".`, error);
      entry.handlerPromise = null;
      throw error;
    });
    return entry.handlerPromise;
  }

  size(): number {
    return this.tools.size;
  }
}

export const catalog = new ToolRegistry();

function labelAr(en: string, ar: string) {
  return (lang: Lang) => (lang === "ar" ? ar : en);
}

function registerTool(def: Omit<ToolDefinition, "toolId"> & { toolId: string }): void {
  catalog.register(def as ToolDefinition);
}

export function initBuiltInTools(): void {
  if (catalog.size() > 0) return;

  const measure = "measure";
  const view = "view";
  const markup = "markup";
  const modify = "modify";
  const exportCat = "export";

  registerTool({
    toolId: "cad.measure.distance",
    category: measure,
    label: labelAr("Distance", "مسافة"),
    icon: (() => {
      const { Ruler } = require("lucide-react");
      return Ruler;
    })(),
    tooltip: labelAr("Measure distance between two points (auto-finish)", "قياس المسافة بين نقطتين (إنهاء تلقائي)"),
    order: 1,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.measure.area",
    category: measure,
    label: labelAr("Area", "مساحة"),
    icon: (() => {
      const { Square } = require("lucide-react");
      return Square;
    })(),
    tooltip: labelAr("Measure area of a closed shape", "قياس مساحة شكل مغلق"),
    order: 2,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.measure.count",
    category: measure,
    label: labelAr("Count", "عدّ"),
    icon: (() => {
      const { Hash } = require("lucide-react");
      return Hash;
    })(),
    tooltip: labelAr("Count items on the sheet", "عدّ العناصر على اللوحة"),
    order: 3,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.measure.calibrate",
    category: measure,
    label: labelAr("Calibrate", "معايرة"),
    icon: (() => {
      const { Crosshair } = require("lucide-react");
      return Crosshair;
    })(),
    tooltip: labelAr("Calibrate scale with two known points", "معايرة المقياس بنقطتين معلومتي المسافة"),
    order: 4,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.view.select",
    category: view,
    label: labelAr("Select", "تصفح"),
    icon: (() => {
      const { MousePointer } = require("lucide-react");
      return MousePointer;
    })(),
    tooltip: labelAr("Select and pan the drawing", "تحديد وتحريك الرسم"),
    order: 1,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.view.zoomIn",
    category: view,
    label: labelAr("Zoom In", "تكبير"),
    icon: (() => {
      const { ZoomIn } = require("lucide-react");
      return ZoomIn;
    })(),
    tooltip: labelAr("Zoom in", "تكبير العرض"),
    order: 2,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.view.zoomOut",
    category: view,
    label: labelAr("Zoom Out", "تصغير"),
    icon: (() => {
      const { ZoomOut } = require("lucide-react");
      return ZoomOut;
    })(),
    tooltip: labelAr("Zoom out", "تصغير العرض"),
    order: 3,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.view.fit",
    category: view,
    label: labelAr("Fit View", "عرض الكل"),
    icon: (() => {
      const { Expand } = require("lucide-react");
      return Expand;
    })(),
    tooltip: labelAr("Fit the whole sheet in the viewport", "إظهار المخطط بأكمله داخل العارض"),
    order: 4,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.markup.cloud",
    category: markup,
    label: labelAr("Revision Cloud", "سحابة"),
    icon: (() => {
      const { Cloud } = require("lucide-react");
      return Cloud;
    })(),
    tooltip: labelAr("Draw a revision cloud", "رسم سحابة مراجعة"),
    order: 1,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.markup.rect",
    category: markup,
    label: labelAr("Rectangle", "مستطيل"),
    icon: (() => {
      const { RectangleHorizontal } = require("lucide-react");
      return RectangleHorizontal;
    })(),
    tooltip: labelAr("Draw a rectangle", "رسم مستطيل"),
    order: 2,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.markup.line",
    category: markup,
    label: labelAr("Line", "خط"),
    icon: (() => {
      const { Minus } = require("lucide-react");
      return Minus;
    })(),
    tooltip: labelAr("Draw a line", "رسم خط"),
    order: 3,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.markup.text",
    category: markup,
    label: labelAr("Text", "نص"),
    icon: (() => {
      const { Type } = require("lucide-react");
      return Type;
    })(),
    tooltip: labelAr("Add text annotation", "إضافة نص توضيحي"),
    order: 4,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.modify.move",
    category: modify,
    label: labelAr("Move", "تحريك"),
    icon: (() => {
      const { Move } = require("lucide-react");
      return Move;
    })(),
    tooltip: labelAr("Move a drawn element", "تحريك عنصر مرسوم"),
    order: 1,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.modify.copy",
    category: modify,
    label: labelAr("Copy", "نسخ"),
    icon: (() => {
      const { Copy } = require("lucide-react");
      return Copy;
    })(),
    tooltip: labelAr("Copy a drawn element", "نسخ عنصر مرسوم"),
    order: 2,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.modify.erase",
    category: modify,
    label: labelAr("Erase", "مسح"),
    icon: (() => {
      const { Trash2 } = require("lucide-react");
      return Trash2;
    })(),
    tooltip: labelAr("Erase a drawn element", "مسح عنصر مرسوم"),
    order: 3,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.export.png",
    category: exportCat,
    label: labelAr("Save Image", "حفظ صورة"),
    icon: (() => {
      const { ImageDown } = require("lucide-react");
      return ImageDown;
    })(),
    tooltip: labelAr("Export sheet as PNG image", "تصدير اللوحة كصورة PNG"),
    order: 1,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.export.dxf",
    category: exportCat,
    label: labelAr("Export DXF", "تصدير DXF"),
    icon: (() => {
      const { Download } = require("lucide-react");
      return Download;
    })(),
    tooltip: labelAr("Export drawing as DXF", "تصدير الرسم كملف DXF"),
    order: 2,
    isBuiltIn: true,
  });

  const osnap = "osnap";

  registerTool({
    toolId: "cad.osnap.endpoint",
    category: osnap,
    label: labelAr("Endpoint", "نهاية"),
    icon: (() => {
      const { MapPin } = require("lucide-react");
      return MapPin;
    })(),
    tooltip: labelAr("Snap to endpoint of a line or arc", "التقاط نهاية الخط أو القوس"),
    order: 1,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.osnap.midpoint",
    category: osnap,
    label: labelAr("Midpoint", "منتصف"),
    icon: (() => {
      const { Minus } = require("lucide-react");
      return Minus;
    })(),
    tooltip: labelAr("Snap to midpoint of a line or arc", "التقاط منتصف الخط أو القوس"),
    order: 2,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.osnap.center",
    category: osnap,
    label: labelAr("Center", "مركز"),
    icon: (() => {
      const { Circle } = require("lucide-react");
      return Circle;
    })(),
    tooltip: labelAr("Snap to center of a circle or arc", "التقاط مركز الدائرة أو القوس"),
    order: 3,
    isBuiltIn: true,
  });

  registerTool({
    toolId: "cad.osnap.intersection",
    category: osnap,
    label: labelAr("Intersection", "تقاطع"),
    icon: (() => {
      const { Crosshair } = require("lucide-react");
      return Crosshair;
    })(),
    tooltip: labelAr("Snap to intersection of two lines or arcs", "التقاط نقطة تقاطع خطين أو قوسين"),
    order: 4,
    isBuiltIn: true,
  });
}

export function initExtendedTools(): void {
  for (const tool of EXTENDED_CAD_TOOLS) {
    const iconComponent = (() => {
      const { Package } = require("lucide-react");
      return Package;
    })();

    registerTool({
      toolId: `cad.ext.${tool.id}`,
      category: tool.group,
      label: labelAr(tool.en, tool.ar),
      icon: iconComponent,
      tooltip: labelAr(tool.en, tool.ar),
      order: 100,
      isBuiltIn: false,
    });
  }
}

export { labelAr };

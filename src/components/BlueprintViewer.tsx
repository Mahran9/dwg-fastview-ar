import "./cadWorkspace.css";
import {PlotDialog} from "./PlotDialog";
import {SettingsDialog} from "./SettingsDialog";
import { DrawingComparisonDialog } from "./DrawingComparisonDialog";
import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Boxes, Box, Scissors, CornerUpRight, Combine, Slash, Spline, Scaling, SquareSplitHorizontal, Terminal,
  ZoomIn,
  ZoomOut,
  MousePointer,
  Hash,
  Ruler,
  Square,
  ScanSearch,
  Eye,
  EyeOff,
  MapPin,
  SlidersHorizontal,
  PlusCircle,
  X,
   Undo2,
   Redo2,
  Copy,
  Type,
  Expand,
  ArrowLeft,
  Maximize2,
  Minimize2,
  Contrast,
  Search,
  Crosshair,
  RotateCw,
  Activity,
  Printer,
  Share2,
  Cloud,
  Move,
  MoveUpRight,
  Circle,
  Minus,
  Pencil,
  Eraser,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ImageDown,
  RectangleHorizontal,
  Hand,
  CornerDownLeft,
  Triangle,
  BoxSelect,
  FileText,
  Layers as LayersIcon,
  Minimize2 as PanelClose,
  Calculator,
  ListTodo,
  Info,
  Trash2,
  AlertTriangle,
  MapPin as MiniMapIcon,
  BarChart3,
  Snowflake,
  Download,
  Upload,
  FlipVertical2,
  LayoutGrid,
} from "lucide-react";
import {
  BlueprintSheet,
  MeasurementPin,
  SheetCalibration,
  VisualSearchToken,
  SheetMarkup,
  MarkupKind,
  DrawingEntityProperties,
} from "../types";
// No sample drawings in standalone viewer
import { renderDxfToCanvas, dxfMetersPerCanvasPixel, ParsedDxfResult, DXF_DARK_BG, MODEL_LIGHT_BG, getLayerColor, dxfUnitSymbol } from "../utils/dxfParser";

import { ptToMetres, stagePxPerPt } from "../utils/pdfPlan";
import { pdfScaleDenominator, staleScale } from "../utils/sheetScale";
import { loadGeometry, pageGeometryKey, PageGeometry, F_CLOSED } from "../utils/sheetGeometry";
import { closedShapeAt, similarLines, similarSymbols, textMatches } from "../utils/smartTakeoff";
import { buildDxfToolData, sameBlockInserts, pickPrim } from "../utils/dxfGeometry";
import { buildSnapIndex, snapAt } from "../utils/snap";
import { MARKUP_COLOURS, markupPath, markupAt, thinStroke } from "../utils/markups";
import { renderSheetForExport, canvasToBlob, downloadBlob, type PlotJob, shareBlob } from "../utils/viewerExport";
import { cadTextDirection } from "../utils/cad/cadTextDirection";
import { DrawingTextEditor } from "./SingleTextEditor";
import { DrawingDimension } from "./DrawingDimension";
import {HatchGraphics} from "./HatchGraphics";
import {makeHatch,hatchGeometry,lineSettings} from "../cad/solidHatch";
import {blockInstance,blockGeometry,makeBlock,validBlocks,type BlockDefinition} from "../cad/blocks";
import {BlockGraphics} from "./BlockGraphics";
import {placeAngular} from "../cad/angularDimension";
import {placeRadial} from "../cad/radialDimension";
import { placeDimension, type DimensionPoint, type DimensionSpec } from "../cad/linkedDimension";
import { paragraphRows, paragraphFont } from "../cad/paragraphLayout";
import type { CanvasTextRun } from "../utils/cad/canvasText";
import { orthogonalPoint, parseDrawingNumber, parseEngineeringLine, stageToEngineering, type DrawingUnit, type EngineeringUnit } from "../cad/engineeringCoordinates";
import type { BoundaryOperation, ConnectionOperation, PrecisionEdit } from "../cad/precisionEdit";
import { polarPoint as trackPolar } from "../cad/gripEditing";
import type { DrawingTransform, DrawingTransformMode } from "../cad/drawingTransform";
import { DrawingTransformDialog } from "./DrawingTransformDialog";
import { NumericShapeForm } from "./NumericShapeForm";
import type { NumericShape } from "../cad/numericShapes";
import { ellipseAxes, ellipsePrincipalAxes } from "../cad/ellipseGeometry";
import { auditEngineeringContext, createAgentSystem, AgentContext, CoordinatorAgent } from "../agents";
import { typeLabel } from "../constants/measurement";
import { PropertiesPanel } from "./PropertiesPanel";
import { MiniMap } from "./MiniMap";
import { StatisticsPanel } from "./StatisticsPanel";
import { computeDxfStatistics } from "../utils/dxfStatistics";
import { t as tr, dir, td } from "../i18n";
import type { DrawingDocument, DrawingPoint, DrawnElement, editDrawingLayers } from "../cad/drawingDocument";
import { MAX_DRAWING_LAYERS, validDrawingLayerName, validTextStyle } from "../cad/drawingDocument";
import { buildDraftPicking, draftArc, pickDraft, snapDraft, windowDraft } from "../cad/draftPicking";
import { DRAFT_SAVE_LABELS, type DraftSaveStatus } from "../cad/useDrawingDraftStorage";
import { NumInput } from "./NumInput";
import {
  CadEntity,
  CadPoint,
  applyModifyToEntity,
  buildDxfFromEntities,
  getPagesLayoutConfig,
  PageDisplayMode,
} from "../utils/cadEngine";

const CAD_LAYER = "0";

export type NewDrawingTool = "drawLine" | "drawRect" | "drawCircle" | "drawArc" | "drawEllipse" | "drawPolyline";

function cadTypeOf(dt: DrawnElement["type"]): CadEntity["type"] {
  switch (dt) {
    case "line": return "line";
    case "rect": return "rectangle";
    case "circle": return "circle";
    case "arc": return "arc";
    case "ellipse": return "ellipse";
    case "polyline": return "polyline";
    default: return "dimension";
  }
}

function drawnElementId(el: DrawnElement): string {
  return el.id ?? `drawn-${el.type}-${el.points.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join("-")}`;
}

function toCadEntity(el: DrawnElement): CadEntity {
  const p0 = el.points[0] ?? { x: 0, y: 0 };
  const p1 = el.points[1] ?? { x: 0, y: 0 };
  const p2 = el.points[2] ?? { x: 0, y: 0 };
  const ent: CadEntity = {
    id: drawnElementId(el),
    type: cadTypeOf(el.type),
    layer: CAD_LAYER,
    points: el.points.map(({ x, y }): CadPoint => ({ x, y })),
    label: el.text ?? undefined,
  };
  if (el.type === "circle" || el.type === "arc") {
    ent.radius = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  }
  if (el.type === "ellipse") {
    ent.radiusX = Math.abs(p1.x - p0.x);
    ent.radiusY = Math.abs(p2.y - p0.y);
    const { u, v } = ellipseAxes(el.points, el.oriented);
    const { major, minor, theta } = ellipsePrincipalAxes(u, v);
    ent.majorAxis = { x: major * Math.cos(theta), y: major * Math.sin(theta) };
    ent.axisRatio = major ? Math.min(1, minor / major) : 0;
  }
  if (el.type === "arc") {
    ent.startAngle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    ent.endAngle = Math.atan2(p2.y - p0.y, p2.x - p0.x);
  }
  return ent;
}

function toDrawnElement(ent: CadEntity, color: string, text?: string): DrawnElement {
  return {
    type: (() => {
      switch (ent.type) {
        case "line": return "line";
        case "rectangle": return "rect";
        case "circle": return "circle";
        case "arc": return "arc";
        case "ellipse": return "ellipse";
        case "polyline": return "polyline";
        default: return "mtext";
      }
    })(),
    points: ent.points.map(({ x, y }) => ({ x, y })),
    color,
    text: ent.label ?? text,
  };
}

interface BlueprintViewerProps {
  sheet: BlueprintSheet;
  sheets?: BlueprintSheet[];
  onSheetChange?: (id: string) => void;
  onNote?: (note: string) => void;
  onAddMeasurementPin: (pin: MeasurementPin) => void;
  onRemoveMeasurementPin: (pinId: string) => void;
  onCalibrateSheet: (calibration: SheetCalibration, pageNumber?: number) => void;
  onOpenVisualSearch?: () => void;
  onOpenExtractionModal?: () => void;
  highlightedTokens?: VisualSearchToken[];
  highlightLabel?: string;
  onClearHighlights?: () => void;
  /** Saves the sheet's markups (clouds, arrows, notes…) drawn in the viewer. */
  onSaveMarkups?: (markups: SheetMarkup[], pageNumber?: number) => void;
  onPdfPageChange?: (pageNumber: number) => Promise<void | boolean>;
  onExportSheetState?: () => void;
  onImportSheetState?: () => void;
  onBack?: () => void;
  layerState?: Record<string, boolean>;
  onLayerStateChange?: (state: Record<string, boolean>) => void;
  frozenLayerState?: Record<string, boolean>;
  onFrozenLayerStateChange?: (state: Record<string, boolean>) => void;
  selectedPinId?: string | null;
  onSelectedPinChange?: (id: string | null) => void;
  onSelectedEntityChange?: (entity: DrawingEntityProperties | null) => void;
  /** Tool ID from the command bar / tool catalog to activate (e.g. "cad.measure.distance", "cad.osnap.center"). */
  activeToolId?: string;
  initialDrawingTool?: NewDrawingTool;
  onDrawingToolActivated: () => void;
  drawnElements: DrawnElement[];
  drawingLayers?: DrawingDocument;
  drawingGrid: boolean;
  draftingHints: boolean;
  onSavePresets?:(items:import("../cad/paperPresets").PaperPreset[])=>boolean;
  onEditableCopy?:(visibility:Record<string,boolean>,exportOnly?:boolean)=>void;
  onExplodeBlocks:(ids:ReadonlySet<string>)=>boolean;
  onDefineBlock:(definition:BlockDefinition)=>boolean;
  onPrecisionEdit: (command: PrecisionEdit) => boolean;
  onModifyDrawing: (ids: ReadonlySet<string>, command: DrawingTransform) => boolean;
  onEditDrawingLayers: (action: Parameters<typeof editDrawingLayers>[1]) => void;
  onDrawnElementsChange: (update: (previous: DrawnElement[]) => DrawnElement[]) => void;
  onCreateLine: (start: DrawingPoint, end: DrawingPoint) => boolean;
  canUndoDrawing: boolean;
  drawingUnits: DrawingUnit;
  onDrawingUnitsChange: (unit: EngineeringUnit) => void;
  canRedoDrawing: boolean;
  onUndoDrawing: () => void;
  onRedoDrawing: () => void;
  draftSaveStatus?: DraftSaveStatus;
  onRetryDraft: () => void;
  onSaveNativeFile?: () => void;
}

type ToolMode = "hatch" | "block" | "insert" | "singleText" | "numberText" | "select" | "windowSelect" | BoundaryOperation | ConnectionOperation | "calibrate" | "count" | "length" | "area" | "angle" | "radius" | "point" | "zoomWindow" | "markup" | "drawLine" | "drawRect" | "drawCircle" | "drawArc" | "drawEllipse" | "drawPolyline" | "rotate" | "scale" | "mirror" | "erase" | "dimsettings" | "dimLinear" | "dimAligned" | "dimRadius" | "dimDiameter" | "dimAngular" | "dimArc" | "mtext" | "leader" | "info" | "move" | "copy" | "offset" | SmartMode;
type PickedEntity = DrawingEntityProperties & { d: string };
/** Tools that place points on the drawing: they snap to it and show the magnifier under a finger. */
const POINT_MODES: string[] = ["calibrate", "count", "length", "area", "angle", "radius", "point", "dimLinear", "dimAligned", "dimRadius", "dimDiameter", "dimAngular", "dimArc", "mtext", "leader"];
const DRAFT_POINT_MODES: readonly ToolMode[] = ["hatch","block","insert","dimLinear","dimAligned","singleText","numberText", "mtext", "drawLine", "drawRect", "drawCircle", "drawArc", "drawEllipse", "drawPolyline", "mirror"];
const connectionLabel = { fillet: "تدوير الزاوية", chamfer: "شطف الزاوية", break: "تقسيم خط", join: "ضم الخطوط" } as const;
const cadCommands = [
  ["hatch","H","تعبئة مصمتة","حدود مغلقة وجزر","hatch"],
  ["explode","X","تفكيك البلوكات","نسخ بلوكات محددة"],
  ["block","B","تعريف بلوك","تحديد ثم نقطة أساس","block"],
  ["insert","I","إدراج بلوك","موضع ودوران ومقياس","insert"],
  ["dimradius","DRA","نصف القطر","دائرة أو قوس ثم موضع النص","dimRadius"],
  ["dimangular","DAN","بعد زاوي","خطّان أو قوس ثم موضع النص","dimAngular"],
  ["dimdiameter","DDI","القطر","دائرة أو قوس ثم موضع النص","dimDiameter"],
  ["dimlinear","DLI","البعد الخطي","نقطتان ثم موضع البعد","dimLinear"],
  ["dimaligned","DAL","البعد المائل","نقطتان ثم موضع البعد","dimAligned"],
  ["text","DT","نص مفرد","إنشاء عنصر","singleText"],
  ["mtext","MT","نص متعدد الأسطر","إنشاء عنصر","mtext"],
  ["line","L","خط","إنشاء عنصر","drawLine"],
  ["rectang","REC","مستطيل","إنشاء عنصر","drawRect"],
  ["circle","C","دائرة","إنشاء عنصر","drawCircle"],
  ["arc","A","قوس","إنشاء عنصر","drawArc"],
  ["ellipse","EL","ناقص","إنشاء عنصر","drawEllipse"],
  ["pline","PL","متعدد","إنشاء عنصر","drawPolyline"],
  ["move","M","نقل التحديد","عناصر محددة"],
  ["copy","CO","نسخ التحديد","عناصر محددة"],
  ["rotate","RO","تدوير التحديد","عناصر محددة"],
  ["scale","SC","تحجيم التحديد","عناصر محددة"],
  ["mirror","MI","عكس التحديد","عناصر محددة"],
  ["erase","E","حذف العناصر المحددة","عناصر محددة"],
  ["trim","TR","قص خط","خط وحد مستقيم"],
  ["extend","EX","تمديد خط","خط وحد مستقيم"],
  ["offset","O","الإزاحة الموازية","خط أو دائرة أو قوس"],
  ["fillet","F",connectionLabel.fillet,"خطان متقاطعان على طبقة واحدة"],
  ["chamfer","CHA",connectionLabel.chamfer,"خطان متقاطعان على طبقة واحدة"],
  ["break","BR",connectionLabel.break,"داخل خط مستقيم"],
  ["join","J",connectionLabel.join,"خطان أو مساران مفتوحان بطرف مشترك على طبقة واحدة"],
] as const;
const isConnectionTool = (mode: string): mode is ConnectionOperation => Object.hasOwn(connectionLabel, mode);
const numericShapeByTool: Partial<Record<ToolMode, NumericShape>> = {
  drawRect: "rect", drawCircle: "circle", drawArc: "arc", drawEllipse: "ellipse", drawPolyline: "polyline",
};
type Ribbon = "view" | "measure" | "markup" | "export";
const getRibbons = (): [Ribbon, string][] => [["view", tr("عرض اللوحة")], ["measure", tr("قياس")], ["markup", tr("تعليق")], ["export", tr("تصدير")]];
const getMarkupTools = (): [MarkupKind | "eraser", string, React.ComponentType<{ className?: string }>] [] => [
  ["cloud", tr("سحابة"), Cloud], ["rect", tr("مستطيل"), RectangleHorizontal], ["ellipse", tr("بيضاوي"), Circle], ["line", tr("خط"), Minus],
  ["arrow", tr("سهم"), MoveUpRight], ["pen", tr("قلم حر"), Pencil], ["text", tr("نص"), Type], ["eraser", tr("ممحاة"), Eraser],
];
/** cos, sin of 0–3 quarter turns clockwise (screen y points down). */
const CS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const rotP = (p: { x: number; y: number }, q: number) => { const [c, n] = CS[q]; return { x: p.x * c - p.y * n, y: p.x * n + p.y * c }; };
const unrotP = (p: { x: number; y: number }, q: number) => { const [c, n] = CS[q]; return { x: p.x * c + p.y * n, y: -p.x * n + p.y * c }; };
const getSnapName = (): Record<string, string> => ({ end: tr("نهاية"), mid: tr("منتصف"), center: tr("مركز"), intersection: tr("تقاطع"), near: tr("على الخط"), ortho: tr("متعامد") });
/** Tools that read the drawn geometry: tap one thing, the app finds the rest. */
type SmartMode = "symbols" | "lines" | "shape" | "text";
const SMART_MODES: string[] = ["symbols", "lines", "shape", "text"];
const getSmartHint = (): Record<SmartMode, string> => ({
  symbols: tr("اضغط على رمز واحد (عمود، قاعدة، نقطة إنارة…) فيُعدّ كل رمز مطابق له في اللوحة"),
  lines: tr("اضغط على خط واحد فيُجمع طول كل الخطوط المرسومة بنفس اللون والنوع"),
  shape: tr("اضغط داخل شكل مغلق مرسوم (غرفة، بلاطة، تهشير) فتُحسب مساحته"),
  text: tr("اضغط على علامة مكتوبة (مثل C2 أو D1) فيُعدّ كل مكان كُتبت فيه في اللوحة"),
});
/** What a smart tool found (stage fractions), waiting for the person to name and add it. */
interface SmartResult {
  kind: SmartMode;
  type: "length" | "area" | "count";
  value: number;
  unit: string;
  label: string;
  note: string;
  points: { x: number; y: number }[];
  segs?: string;
  poly?: { x: number; y: number }[];
}

/** Short Arabic unit name for the scale chip (e.g. "مم"), marked when it was inferred rather than written in the file. */
function dxfUnitShort(d: ParsedDxfResult): string {
  const u = d.unitInfo;
  const name = u ? dxfUnitSymbol(u.code) : tr("؟");
  return u?.guessed ? tr("{0}، مستنتج", [name]) : name;
}

/** DXF unit code -> conversion factor from metres to native drawing unit. */
const UNIT_FACTOR: Record<number, number> = { 4: 1000, 5: 100, 6: 1, 1: 39.3701, 2: 3.28084 };
/** DXF unit code -> conversion factor from square metres to native drawing area unit. */
const UNIT_AREA_FACTOR: Record<number, number> = { 4: 1000000, 5: 10000, 6: 1, 1: 1550.0031, 2: 10.7639 };
/** DXF unit code -> Arabic unit label. */
const getUnitLabel = (): Record<number, string> => ({ 4: td("مم"), 5: td("سم"), 6: td("م"), 1: tr("بوصة"), 2: tr("قدم") });

const STAGE_W = 1000;
const STAGE_H = 700;

/** Quick names for a measurement, with the BOQ section each one belongs to. */
const getQuick = (): Record<"length" | "area" | "count" | "angle" | "radius", { name: string; category: string }[]> => ({
  length: [
    { name: tr("جدار بلوك"), category: tr("أعمال المباني والبلوك") },
    { name: tr("ميدة خرسانية"), category: tr("أعمال خرسانية مسلحة وعادية") },
    { name: tr("أنبوب صرف"), category: tr("أعمال التغذية والصرف الصحي") },
    { name: tr("تمديد كهرباء"), category: tr("أعمال التمديدات الكهربائية والإنارة") },
  ],
  area: [
    { name: tr("أرضية"), category: tr("أعمال الأرضيات والرخام والبورسلين") },
    { name: tr("لياسة"), category: tr("أعمال البياض والتشطيبات الداخلية") },
    { name: tr("دهان"), category: tr("أعمال الدهانات والديكورات") },
    { name: tr("بلاطة سقف"), category: tr("أعمال خرسانية مسلحة وعادية") },
  ],
  count: [
    { name: tr("باب"), category: tr("أعمال الأبواب والشبابيك والألمنيوم") },
    { name: tr("نافذة"), category: tr("أعمال الأبواب والشبابيك والألمنيوم") },
    { name: tr("نقطة إنارة"), category: tr("أعمال التمديدات الكهربائية والإنارة") },
    { name: tr("عمود"), category: tr("أعمال خرسانية مسلحة وعادية") },
  ],
  angle: [
    { name: tr("زاوية جدار"), category: tr("أعمال المباني والبلوك") },
    { name: tr("ميل سقف"), category: tr("أعمال خرسانية مسلحة وعادية") },
    { name: tr("انحدار صرف"), category: tr("أعمال التغذية والصرف الصحي") },
    { name: tr("زاوية تمديد"), category: tr("أعمال التمديدات الكهربائية والإنارة") },
  ],
  radius: [
    { name: tr("أنبوب صرف"), category: tr("أعمال التغذية والصرف الصحي") },
    { name: tr("قوس معماري"), category: tr("أعمال متنوعة أخرى") },
    { name: tr("عنصر دائري"), category: tr("أعمال متنوعة أخرى") },
  ],
});
export const BlueprintViewer: React.FC<BlueprintViewerProps> = ({
  sheet,
  onNote,
  onAddMeasurementPin,
  onRemoveMeasurementPin,
  onCalibrateSheet,
  highlightedTokens = [],
  highlightLabel = "",
  onClearHighlights,
  onSaveMarkups,
  onPdfPageChange,
  onExportSheetState,
  onImportSheetState,
  onBack,
  layerState,
  onLayerStateChange,
  frozenLayerState = {},
  onFrozenLayerStateChange,
  selectedPinId: selectedPinIdProp,
  onSelectedPinChange,
  onSelectedEntityChange,
  activeToolId,
  initialDrawingTool,
  onDrawingToolActivated,
  drawnElements,
  drawingLayers,
  drawingGrid,
  draftingHints,
  onPrecisionEdit,
  onModifyDrawing,
  onExplodeBlocks,
  onDefineBlock,
  onEditDrawingLayers,
  onSavePresets,onEditableCopy,
  onDrawnElementsChange: setDrawnElements,
  onCreateLine,
  canUndoDrawing,
  drawingUnits,
  onDrawingUnitsChange,
  canRedoDrawing,
  onUndoDrawing,
  onRedoDrawing,
  draftSaveStatus,
  onRetryDraft,
  onSaveNativeFile,
}) => {
  const RIBBONS = getRibbons();
  const MARKUP_TOOLS = getMarkupTools();
  const SNAP_NAME = getSnapName();
  const SMART_HINT = getSmartHint();
  const UNIT_LABEL = getUnitLabel();
  const QUICK = getQuick();
  const containerRef = useRef<HTMLDivElement>(null);
  const dxfCanvasRef = useRef<HTMLCanvasElement>(null);
  const draftSvgRef = useRef<SVGSVGElement>(null);

  const [toolMode, setToolMode] = useState<ToolMode>("select");
  const numericShape = numericShapeByTool[toolMode];
  const [numericPanelClosed, setNumericPanelClosed] = useState(false);
  const placesPoint = POINT_MODES.includes(toolMode) || (drawingLayers && DRAFT_POINT_MODES.includes(toolMode));
  const [zoom, setZoom] = useState<number>(1);
  const [pageDisplayMode, setPageDisplayMode] = useState<PageDisplayMode>("single");
  const isRtl = dir() === "rtl";
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const middleDrag = useRef<{id:number;x:number;y:number;panX:number;panY:number;moved:boolean} | null>(null);
  const middleClick = useRef<{x:number;y:number;at:number} | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [activePoints, setActivePoints] = useState<DimensionPoint[]>([]);
  /** Bulge per segment (activeBulges[i] = bulge for segment activePoints[i] -> activePoints[i+1]); 0 = straight. */
  const [activeBulges, setActiveBulges] = useState<number[]>([]);
  const [size, setSize] = useState({ w: STAGE_W, h: STAGE_H });
  // Aspect of the page image as drawn: tells a rotated page apart on sheets read before the rotation was kept.
  const [loadedImage, setLoadedImage] = useState<{ url?: string; aspect: number } | null>(null);
  const imageAspect = loadedImage && loadedImage.url === sheet.imageUrl ? loadedImage.aspect : undefined;
  const isTemporaryDrawing = sheet.sourceKey?.startsWith("blank:") ?? false;
  const engineeringUnit = isTemporaryDrawing && drawingUnits !== "unitless" ? drawingUnits : undefined;
  const [lineStartInput, setLineStartInput] = useState("");
  const [lineEndInput, setLineEndInput] = useState("");
  const [lineInputError, setLineInputError] = useState(false);
  const fitAfterLine = useRef(false);
  const linePreview = engineeringUnit ? parseEngineeringLine(lineStartInput, lineEndInput, engineeringUnit) : null;
  const unitLabel = (unit: EngineeringUnit) => td(({ mm: "مم", cm: "سم", m: "م" })[unit]);
  const [selectedDrawnIndex, setSelectedDrawnIndex] = useState<number | null>(null);
  const [activeGrip, setActiveGrip] = useState<{ id: string; index: number }>();
  const [windowIds, setWindowIds] = useState<ReadonlySet<string>>(new Set());
  const [transformMode, setTransformMode] = useState<Exclude<DrawingTransformMode, "erase"> | null>(null);
  const [blockName,setBlockName]=useState("");
  const [blockChoice,setBlockChoice]=useState("");
  const [blockScale,setBlockScale]=useState("1");
  const [blockRotation,setBlockRotation]=useState("0");
  const hatchTool=isTemporaryDrawing && toolMode==="hatch";
  const [hatchIds,setHatchIds]=useState<ReadonlySet<string>>(new Set());
  const [linearFill,setLinearFill]=useState(false);
  const [fillAngle,setFillAngle]=useState("45");
  const [fillPitch,setFillPitch]=useState("");
  const pitchDefault=engineeringUnit==="m"?"0.01":engineeringUnit==="cm"?"1":"10";
  const angleValue=parseDrawingNumber(fillAngle),pitchValue=parseDrawingNumber(fillPitch);
  const hatchLines=useMemo(()=>engineeringUnit && angleValue!==null && pitchValue!==null
    ? lineSettings(angleValue,pitchValue,engineeringUnit):null,[engineeringUnit,angleValue,pitchValue]);
  const [hatchColor,setHatchColor]=useState("#0891b2");
  const [transparency,setTransparency]=useState(55);
  const blockTool=isTemporaryDrawing && (toolMode==="block" || toolMode==="insert");
  const definitions=drawingLayers?.blocks;
  const chosenBlock=definitions?.find(d=>d.name===blockChoice)??definitions?.[0];
  const [layerName, setLayerName] = useState("");
  const [layerNameError, setLayerNameError] = useState(false);
  const changeDraftLayer = (action: Parameters<typeof editDrawingLayers>[1]) => {
    setActiveGrip(undefined);
    setSelectedDrawnIndex(null);
    setWindowIds(new Set());
    setHover(null);
    setBoundaryId(undefined);
    setBoundaryError(false);
    setConnectionPick(undefined);
    setConnectionError("");
    onEditDrawingLayers(action);
  };
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [moveDx, setMoveDx] = useState("0");
  const [moveDy, setMoveDy] = useState("0");
  const [showCopyDialog, setShowCopyDialog] = useState(false);
  const [copyDx, setCopyDx] = useState("0");
  const [copyDy, setCopyDy] = useState("0");
  const [showOffsetDialog, setShowOffsetDialog] = useState(false);
  const [offsetDistance, setOffsetDistance] = useState("0");
  const [offsetError, setOffsetError] = useState(false);
  const [boundaryId, setBoundaryId] = useState<string>();
  const [boundaryError, setBoundaryError] = useState(false);
  const [connectionPick, setConnectionPick] = useState<{ id: string; point: DrawingPoint }>();
  const [connectionSize, setConnectionSize] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [pendingModify, setPendingModify] = useState<"move" | "copy" | "rotate" | "scale" | "mirror" | "erase" | "offset" | null>(null);
  const [showRotateDialog, setShowRotateDialog] = useState(false);
  const [rotateAngle, setRotateAngle] = useState("0");
  const [showScaleDialog, setShowScaleDialog] = useState(false);
  const [scaleFactor, setScaleFactor] = useState("1");
  const [showEntityInspector, setShowEntityInspector] = useState(false);
  const [entityData, setEntityData] = useState<string[]>([]);
  const [showDimensionSettings, setShowDimensionSettings] = useState(false);
  const [workspaceSettingsOpen, setWorkspaceSettingsOpen] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [dimPrecision, setDimPrecision] = useState(2);
  const [dimAxis,setDimAxis]=useState<"x"|"y">("x");
  const [dimStyle,setDimStyle]=useState<DimensionSpec["style"]>("arrows");
  const angularTool=isTemporaryDrawing && toolMode==="dimAngular";
  const radialTool=isTemporaryDrawing && (toolMode==="dimRadius" || toolMode==="dimDiameter") ? toolMode : null;
  const dimensionTool=angularTool?"dimAngular":isTemporaryDrawing && (toolMode==="dimLinear" || toolMode==="dimAligned") ? toolMode : radialTool;
  const [dimUnit, setDimUnit] = useState("m");
  const [draft, setDraft] = useState<{ type: "length" | "area" | "count" | "angle" | "radius"; value: number; unit: string; points: { x: number; y: number }[]; bulges?: number[] } | null>(null);
  const [dimText, setDimText] = useState("");
  const [editingText, setEditingText] = useState<DrawnElement>();
  const [numberPrefix,setNumberPrefix]=useState("A-");
  const [nextTextNumber,setNextTextNumber]=useState("01");
  const sequenceNumber=nextTextNumber.trim().replace(/[٠-٩۰-۹]/gu,digit=>String(digit.charCodeAt(0)&15));
  const sequenceLabel=numberPrefix+sequenceNumber;
  const sequenceStyle={height:16,angle:0,align:"left"} as const;
  const sequenceError = !/^\d{1,9}$/.test(sequenceNumber)
    ? "أدخل رقمًا صحيحًا من 1 إلى 9 خانات."
    : /[\u0000-\u001f\u007f^\p{Surrogate}]|%%|%<|\\[UM]\+/iu.test(numberPrefix) || !validTextStyle(sequenceStyle, "mtext", sequenceLabel)
      ? "بادئة الترقيم تحتوي على رموز غير مدعومة."
      : null;
  const [draftName, setDraftName] = useState("");
  const [draftCat, setDraftCat] = useState("");
  const [localSelectedPinId, setLocalSelectedPinId] = useState<string | null>(null);
  const selectedPinId = selectedPinIdProp === undefined ? localSelectedPinId : selectedPinIdProp;
  const setSelectedPinId = (id: string | null) => {
    if (selectedPinIdProp === undefined) setLocalSelectedPinId(id);
    onSelectedPinChange?.(id);
  };
  const [showLayersDropdown, setShowLayersDropdown] = useState<boolean>(false);
  const [localDxfLayerState, setLocalDxfLayerState] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(`qto-layers-${sheet.id}`);
      return saved ? JSON.parse(saved) : {};
    } catch { return {}; }
  });
  const dxfLayerState = layerState ?? localDxfLayerState;
  const renderDxfLayerState = useMemo(() => {
    const state = { ...dxfLayerState };
    for (const [name, frozen] of Object.entries(frozenLayerState)) {
      if (frozen) state[name] = false;
    }
    return state;
  }, [dxfLayerState, frozenLayerState]);
  const updateDxfLayerState = (nextOrUpdater: Record<string, boolean> | ((current: Record<string, boolean>) => Record<string, boolean>)) => {
    const next = typeof nextOrUpdater === "function" ? nextOrUpdater(dxfLayerState) : nextOrUpdater;
    if (layerState === undefined) setLocalDxfLayerState(next);
    onLayerStateChange?.(next);
  };
  const updateFrozenLayerState = (name: string) => {
    const next = { ...frozenLayerState, [name]: !frozenLayerState[name] };
    if (!next[name]) delete next[name];
    onFrozenLayerStateChange?.(next);
  };
  useEffect(() => {
    try { localStorage.setItem(`qto-layers-${sheet.id}`, JSON.stringify(dxfLayerState)); } catch { /* private mode */ }
  }, [sheet.id, dxfLayerState]);

  // Calibration prompt state
  const [pendingCalibPts, setPendingCalibPts] = useState<{ x: number; y: number }[] | null>(null);
  const [calibMetersInput, setCalibMetersInput] = useState<string>("5.0");
  const [geom, setGeom] = useState<PageGeometry | null | undefined>(undefined);
  const [smart, setSmart] = useState<SmartResult | null>(null);
  const [smartMsg, setSmartMsg] = useState("");
  const [sameDir, setSameDir] = useState(true);
  /** Tolerance % for smart matching (symbols: size match; lines: length match). */
  const [smartTol, setSmartTol] = useState(10);
  /** Reference length for Similar Lengths (native drawing units), editable by user. */
  const [refLength, setRefLength] = useState("");
  const lastTapRef = useRef<{ x: number; y: number } | null>(null);
  // CAD look: black model space by default (as in DWG programs); the choice is kept on this device.
  const [cadDark, setCadDark] = useState(() => { try { return localStorage.getItem("qto-cad-dark") !== "0"; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem("qto-cad-dark", cadDark ? "1" : "0"); } catch { /* private mode */ } }, [cadDark]);
  const [layerQuery, setLayerQuery] = useState("");
  /** A drawn line picked in «تصفح» (DXF): its layer and size, like a CAD properties panel. */
  const [picked, setPicked] = useState<PickedEntity | null>(null);
  const coordRef = useRef<HTMLSpanElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    const on = () => setIsFull(document.fullscreenElement === rootRef.current && !!rootRef.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void rootRef.current?.requestFullscreen?.().catch(() => undefined);
  };

  const [rot, setRot] = useState(0);
  const [snapModes, setSnapModes] = useState(() => {
    const defaults = { end: true, mid: true, center: false, intersection: false, quadrant: false };
    try {
      const saved = localStorage.getItem("qto-snap-modes");
      return saved ? { ...defaults, ...JSON.parse(saved) } as typeof defaults : defaults;
    } catch { return defaults; }
  });
  const snapOn = snapModes.end || snapModes.mid || snapModes.center || snapModes.intersection || Boolean(drawingLayers && snapModes.quadrant);
  const toggleSnap = () => {
    const next = !snapOn;
    setSnapModes({ end: next, mid: next, center: next, intersection: next, quadrant: Boolean(drawingLayers && next) });
  };
  const [orthoOn, setOrthoOn] = useState(false);
  const [polarOn, setPolarOn] = useState(false);
  const [polarIncrement, setPolarIncrement] = useState(45);
  const togglePolar = () => { if (!polarOn) setOrthoOn(false); setPolarOn(!polarOn); };
  const toggleOrtho = () => { if (!orthoOn) setPolarOn(false); setOrthoOn(!orthoOn); };
  const [showGrid, setShowGrid] = useState(isTemporaryDrawing && drawingGrid);
  useEffect(() => { try { localStorage.setItem("qto-snap-modes", JSON.stringify(snapModes)); } catch { /* private mode */ } }, [snapModes]);
  /** Where the next point would land (stage px), shown as a snap marker and a rubber band. */
  const [hover, setHover] = useState<{ p: { x: number; y: number }; kind: string | null } | null>(null);
  /** Live preview point (stage fractions 0..1) shown as a rubber-band preview while drawing. */
  const [previewPt, setPreviewPt] = useState<{ x: number; y: number } | null>(null);
  /** Zoom window rectangle (screen pixels) while dragging. */
  const [zoomWindow, setZoomWindow] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  /** Window selection rectangle (stage pixels) while dragging. */
  const [windowSelect, setWindowSelect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const windowStart = useRef<DrawingPoint | null>(null);
  /** Selected entity indices for multi-select */
  /** Touch magnifier: finger position in the stage box (px) and the point it will place. */
  const [loupe, setLoupe] = useState<{ cx: number; cy: number; p: { x: number; y: number }; kind: string | null } | null>(null);
  const loupeRef = useRef<{ id: number; p: { x: number; y: number } } | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  // UI Panels state (must be before effects that depend on them)
  const [showProperties, setShowProperties] = useState(() => { try { return localStorage.getItem("qto-show-props") === "1"; } catch { return false; } });
  const [showMeasurements, setShowMeasurements] = useState(() => { try { return localStorage.getItem("qto-show-meas") === "1"; } catch { return true; } });
  const [showCommandLine, setShowCommandLine] = useState(() => { try { return localStorage.getItem("qto-show-cmd") === "1"; } catch { return false; } });
  const [showStatistics, setShowStatistics] = useState(() => { try { return localStorage.getItem("qto-show-stats") === "1"; } catch { return false; } });
  const [showMiniMap, setShowMiniMap] = useState(() => { try { return localStorage.getItem("qto-show-minimap") === "1"; } catch { return true; } });
  const [commandInput, setCommandInput] = useState("");
  const [commandHistory, setCommandHistory] = useState<string[]>(() => { try { const h = localStorage.getItem("qto-cmd-history"); return h ? JSON.parse(h) : []; } catch { return []; } });
  const [commandOutput, setCommandOutput] = useState<string[]>([]);
  const toolsRef=useRef<HTMLDivElement>(null);
  const [folded,setFolded]=useState(()=>{
    try{return localStorage.getItem("cad-folded")==="1";}catch{return false;}
  });
  const [overflow,setOverflow]=useState({start:false,end:false});
  const [ribbon, setRibbon] = useState<Ribbon>(() => {
    if(sheet.dxfData || sheet.fileType==="pdf")return "view";
    try {
      const savedRibbon = localStorage.getItem("qto-ribbon");
      return RIBBONS.find(([key]) => key === savedRibbon)?.[0] ?? "measure";
    } catch {
      return "measure";
    }
  });
  useEffect(()=>{
    try{localStorage.setItem("cad-folded",folded?"1":"0");}catch{}
    const el=toolsRef.current;
    if(!el || folded) return;
    el.scrollLeft=0;
    const update=()=>{
      const pos=Math.abs(el.scrollLeft);
      const start=pos>2,end=pos+el.clientWidth<el.scrollWidth-2;
      setOverflow(old=>old.start===start && old.end===end?old:{start,end});
    };
    const observer=new ResizeObserver(update);
    observer.observe(el);
    for(const group of el.children) observer.observe(group);
    el.addEventListener("scroll",update,{passive:true});
    update();
    return ()=>{observer.disconnect();el.removeEventListener("scroll",update);};
  },[ribbon,folded,isRtl,isTemporaryDrawing]);
  const scrollTools=(forward:boolean)=>{
    const el=toolsRef.current;
    if(el) el.scrollBy({left:(forward!==isRtl?1:-1)*Math.max(120,el.clientWidth-60),behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  };
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchIdx, setSearchIdx] = useState(0);
  const [markupKind, setMarkupKind] = useState<MarkupKind | "eraser">("cloud");
  const [markupColor, setMarkupColor] = useState<string>(MARKUP_COLOURS[0]);
  const [mkDraft, setMkDraft] = useState<SheetMarkup | null>(null);
  const mkRef = useRef<SheetMarkup | null>(null);
  const [textDraft, setTextDraft] = useState<{ p: { x: number; y: number }; text: string } | null>(null);
  const [note, setNote] = useState("");
  // Export quantities modal state
  const [showExportQuantities, setShowExportQuantities] = useState(false);

  useEffect(() => { try { localStorage.setItem("qto-ribbon", ribbon); } catch { } }, [ribbon]);
  useEffect(() => { try { localStorage.setItem("qto-show-props", showProperties ? "1" : "0"); } catch { } }, [showProperties]);
  useEffect(() => { try { localStorage.setItem("qto-show-meas", showMeasurements ? "1" : "0"); } catch { } }, [showMeasurements]);
  useEffect(() => { try { localStorage.setItem("qto-show-cmd", showCommandLine ? "1" : "0"); } catch { } }, [showCommandLine]);
  useEffect(() => { try { localStorage.setItem("qto-show-stats", showStatistics ? "1" : "0"); } catch { } }, [showStatistics]);
  useEffect(() => { try { localStorage.setItem("qto-show-minimap", showMiniMap ? "1" : "0"); } catch { } }, [showMiniMap]);
  useEffect(() => { try { localStorage.setItem("qto-cmd-history", JSON.stringify(commandHistory.slice(-50))); } catch { } }, [commandHistory]);

  const pageNumber = sheet.pdfPageNumber || 1;
  const pagesLayout = useMemo(() => getPagesLayoutConfig(pageDisplayMode, sheet.pdfTotalPages || 1, pageNumber, zoom * 100), [pageDisplayMode, sheet.pdfTotalPages, pageNumber, zoom]);
  const renderScale = pagesLayout.renderScale;
  const visiblePins = (sheet.measurementPins || []).filter((pin) => (pin.pageNumber || 1) === pageNumber);
  const activeCalibration = sheet.fileType === "pdf"
    ? sheet.calibrationByPage && Object.prototype.hasOwnProperty.call(sheet.calibrationByPage, String(pageNumber))
      ? sheet.calibrationByPage[String(pageNumber)] || undefined
      : pageNumber === 1 ? sheet.calibration : undefined
    : sheet.calibration;
  const markups = sheet.markupsByPage
    ? sheet.markupsByPage[String(pageNumber)] || []
    : pageNumber === 1 ? sheet.markups || [] : [];
  const saveMarkups = (list: SheetMarkup[]) => onSaveMarkups?.(list, sheet.fileType === "pdf" ? pageNumber : undefined);
  const [isChangingPdfPage, setIsChangingPdfPage] = useState(false);
  const changePdfPage = async (nextPage: number) => {
    if (!onPdfPageChange || isChangingPdfPage || nextPage < 1 || nextPage > (sheet.pdfTotalPages || 1)) return;
    setIsChangingPdfPage(true);
    try { await onPdfPageChange(nextPage); }
    finally { setIsChangingPdfPage(false); }
  };

  // Agent System - links AGENT_INSTRUCTIONS.md roles to runtime agents
  const agentContext: AgentContext = useMemo(() => ({
    sheet,
    measurementPins: visiblePins.filter((pin) => pin.type !== "point"),
    takeoffItems: [],
    calibration: activeCalibration,
    visualTokens: sheet.visualTokens || [],
    markups,
    layers: sheet.dxfLayers?.map((l) => l.name) || [],
    activeTool: toolMode,
    selectedEntity: picked,
  }), [sheet, markups, toolMode, picked]);

  const agentSystem = useMemo(() => createAgentSystem(agentContext), [agentContext]);
  const coordinator = agentSystem.coordinator as CoordinatorAgent;

  const viewStateBySheetRef = useRef<Record<string, { zoom: number; pan: { x: number; y: number }; rot: number }>>({});
  const viewSaveMountedRef = useRef(false);

  // Restore last saved zoom & pan for this sheet
  useEffect(() => {
    const saved = viewStateBySheetRef.current[sheet.id];
    setEditingText(undefined);
    if (saved) {
      setZoom(saved.zoom);
      setPan(saved.pan);
      setRot(saved.rot);
    } else {
      setRot(0);
      fitView(0);
    }
    setTextDraft(null);
    setMkDraft(null);
    setSearchQ("");
    setNote("");
    setActivePoints([]);
    setPendingCalibPts(null);
    setDraft(null);
    setSelectedPinId(null);
    setSmart(null);
    setSmartMsg("");
    setPicked(null);
    setSelectedDrawnIndex(null);
    setActiveGrip(undefined);
    setWindowIds(new Set());
    setShowLayersDropdown(false);
    setLayerName("");
    setLayerNameError(false);
    setPendingModify(null);
    setTransformMode(null);
    setBoundaryId(undefined);
    setBoundaryError(false);
    setConnectionPick(undefined);
    setConnectionError("");
    setShowOffsetDialog(false);
    setOffsetError(false);
    setLineStartInput("");
    setLineEndInput("");
    setLineInputError(false);
    fitAfterLine.current = false;
  }, [sheet.id]);
  useEffect(() => { onSelectedEntityChange?.(picked); }, [picked, onSelectedEntityChange]);

  // The page's drawn lines, kept at upload (older uploads have none: the smart tools then ask for a new upload).
  useEffect(() => {
    let off = false;
    setGeom(undefined);
    if (sheet.fileType !== "pdf" || !sheet.pdfPageNumber) { setGeom(null); return; }
    loadGeometry(pageGeometryKey(sheet.pdfPageNumber, sheet.pdfVector, sheet.visualTokens)).then((g) => { if (!off) setGeom(g); });
    return () => { off = true; };
  }, [sheet.id, sheet.pdfPageNumber, sheet.pdfVector, sheet.visualTokens]);

  // Save current zoom & pan whenever changed
  useEffect(() => {
    if (!viewSaveMountedRef.current) {
      viewSaveMountedRef.current = true;
      return;
    }
    viewStateBySheetRef.current[sheet.id] = { zoom, pan, rot };
  }, [sheet.id, zoom, pan, rot]);

  // Activate tool from command bar (activeToolId prop from App.tsx)
  useEffect(() => {
    if (!activeToolId) return;
    if (activeToolId === "cad.measure.distance") { setRibbon("measure"); pickTool("length"); }
    else if (activeToolId === "cad.measure.area") { setRibbon("measure"); pickTool("area"); }
    else if (activeToolId === "cad.measure.count") { setRibbon("measure"); pickTool("count"); }
    else if (activeToolId === "cad.measure.calibrate") { setRibbon("measure"); pickTool("calibrate"); }
    else if (activeToolId === "cad.view.select") { setRibbon("view"); pickTool("select"); }
    else if (activeToolId === "cad.osnap.endpoint") { setSnapModes((s) => ({ ...s, end: true })); }
    else if (activeToolId === "cad.osnap.midpoint") { setSnapModes((s) => ({ ...s, mid: true })); }
    else if (activeToolId === "cad.osnap.center") { setSnapModes((s) => ({ ...s, center: true })); }
    else if (activeToolId === "cad.osnap.intersection") { setSnapModes((s) => ({ ...s, intersection: true })); }
  }, [activeToolId]);

  useEffect(() => {
    if (!isTemporaryDrawing) return;
    setRibbon("view");
    pickTool(initialDrawingTool ?? "select");
    if (initialDrawingTool) onDrawingToolActivated();
  }, [sheet.id]);

  // Cleanup on unmount: clear timeouts, release canvas
  useEffect(() => {
    return () => {
      // Clear any pending timeouts from note display
      // Clear loupe canvas
      if (loupeCanvasRef.current) {
        const ctx = loupeCanvasRef.current.getContext("2d");
        ctx?.clearRect(0, 0, loupeCanvasRef.current.width, loupeCanvasRef.current.height);
      }
      // Clear dxf canvas
      if (dxfCanvasRef.current) {
        const ctx = dxfCanvasRef.current.getContext("2d");
      ctx?.clearRect(0, 0, dxfCanvasRef.current.width, dxfCanvasRef.current.height);
      }
    }
  }, []);

  // Stage pixel -> metres. A person's own calibration wins; otherwise the scale the PDF reader verified from the drawing's
  // own dimension numbers is used (stage = page fitted into 1000x700, so one stage pixel is a fixed number of PDF points).
  // A DXF carries real-world coordinates: the canvas fit transform plus the file's unit give the scale exactly.
  const dxfSummary = sheet.fileType === "dxf" && !sheet.imageUrl ?(sheet.dxfRawSummary as ParsedDxfResult | undefined) : undefined;
  const dxfImportReport = dxfSummary?.sourceEncoding ? dxfSummary.loadReport : undefined;
  const sumReport = (counts: Record<string, number>) => Object.values(counts).reduce((sum, count) => sum + count, 0);
  /** Current drawing's native unit code (from DXF metadata), or undefined. */
  const drawingUnitCode = () => engineeringUnit ? ({ mm: 4, cm: 5, m: 6 })[engineeringUnit] : dxfSummary?.unitInfo?.code;
  /** Convert a metres value into the drawing's native unit. */
  const metresToNative = (m: number) => m * (UNIT_FACTOR[drawingUnitCode() ?? 0] || 1);
  /** Convert a square-metres value into the drawing's native area unit. */
  const metresSqToNative = (m2: number) => m2 * (UNIT_AREA_FACTOR[drawingUnitCode() ?? 0] || 1);
  /** Convert a measurement value to native units (count is left as-is). */
  const valueToNative = (type: "length" | "area" | "count" | "angle" | "radius", value: number) => {
    if (type === "count") return value;
    if (type === "area") return metresSqToNative(value);
    if (type === "angle") return value; // Angle is in degrees, no conversion needed
    return metresToNative(value);
  };
  /** Native unit label for a measurement type. */
  const nativeUnitLabel = (type: "length" | "area" | "count" | "angle" | "radius") => {
    if (type === "count") return tr("عدد");
    if (type === "area") return tr("م²");
    if (type === "angle") return tr("°");
    const code = drawingUnitCode();
    return code ? UNIT_LABEL[code] || td("م") : td("م");
  };
  // A DXF/DWG carries its lines, texts and blocks: the smart tools read them directly (hidden layers left out).
  const dxfTool = useMemo(() => {
    if (!dxfSummary) return null;
    const hidden = new Set(Object.keys(renderDxfLayerState).filter((k) => renderDxfLayerState[k] === false));
    return buildDxfToolData(dxfSummary as any, hidden);
  }, [dxfSummary, renderDxfLayerState]);
  const dxfStats = useMemo(() => dxfTool ? computeDxfStatistics(dxfTool) : null, [dxfTool]);
  const toolGeom = dxfTool ? dxfTool.geom : geom;
  const autoMpp = (() => {
    if (engineeringUnit) return 0.001;
    if (dxfSummary) return dxfMetersPerCanvasPixel(dxfSummary, STAGE_W, STAGE_H);
    const v = sheet.pdfVector;
    const den = pdfScaleDenominator(v);
    if (!v || !den || !v.pageWidthPt || !v.pageHeightPt) return 0;
    return ptToMetres(1, den, v.userUnit || 1) / stagePxPerPt(v, STAGE_W, STAGE_H, imageAspect);
  })();
  const metersPerPixel = engineeringUnit ? autoMpp : activeCalibration?.metersPerPixel ?? (autoMpp || 0.02);
  const scaleState: "manual" | "auto" | "none" = engineeringUnit ? "auto" : activeCalibration ? "manual" : autoMpp ? "auto" : "none";

  // The stage is centred in the viewport; overlays live in a stage-sized layer at this offset.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      setSize({ w: r.width, h: r.height });
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sheet.id]);
  const stageOx = (size.w - STAGE_W) / 2;
  const stageOy = (size.h - STAGE_H) / 2;
  const draftWidth = engineeringUnit ? STAGE_W : size.w;
  const draftHeight = engineeringUnit ? STAGE_H : size.h;
  const hiddenDraftLayers = useMemo(() => new Set(drawingLayers?.layers.filter(({ visible }) => visible === false).map(({ id }) => id)), [drawingLayers?.layers]);
  const visibleDrawnElements = useMemo(() => drawnElements.filter(({ layerId }) => !hiddenDraftLayers.has(layerId ?? "0")), [drawnElements, hiddenDraftLayers]);
  const angleSources=useMemo(()=>angularTool ? activePoints.flatMap(p=>{
    const source=visibleDrawnElements.find(el=>el.id===p.curveId);
    return source?[source]:[];
  }):[],[angularTool,activePoints,visibleDrawnElements]);
  const angleReady=angleSources.length===2 || angleSources[0]?.type==="arc";
  const radialSource=useMemo(()=>radialTool && activePoints[0]?.curveId
    ? visibleDrawnElements.find(el=>el.id===activePoints[0].curveId) : undefined,[radialTool,visibleDrawnElements,activePoints]);
  const hatchPreview=useMemo(()=>{
    if(!hatchTool || !engineeringUnit) return null;
    const boundaries=visibleDrawnElements.filter(el=>el.id && hatchIds.has(el.id));
    if(boundaries.length!==hatchIds.size) return null;
    const solid=makeHatch(boundaries,hatchColor,100-transparency);
    if(!linearFill) return solid;
    return solid?.hatch && hatchLines ? {...solid,hatch:{...solid.hatch,lines:hatchLines}}:null;
  },[hatchTool,engineeringUnit,hatchIds,hatchColor,transparency,visibleDrawnElements,linearFill,hatchLines]);
  const hatchInfo=hatchPreview?.hatch && engineeringUnit ? hatchGeometry(hatchPreview.points,hatchPreview.hatch,engineeringUnit):null;
  const applyHatch=()=>{
    if(!hatchPreview) return;
    setDrawnElements(prev=>[...prev,hatchPreview]);
    setSelectedDrawnIndex(null);pickTool("select");
  };
  const blockLibrary=useMemo(()=>new Map(definitions?.map(d=>[d.name,d])),[definitions]);
  const blockParts=useMemo(()=>{
    const parts=new Map<number,DrawnElement[]>();
    if(definitions?.length){

      drawnElements.forEach((el,i)=>{
        const def=el.block && blockLibrary.get(el.block);
        if(def) parts.set(i,blockGeometry(blockLibrary,el));
      });
    }
    return parts;
  },[definitions,drawnElements,blockLibrary]);
  const draftPicking = useMemo(() => drawingLayers && draftWidth > 0 && draftHeight > 0
    ? buildDraftPicking(drawnElements, hiddenDraftLayers, draftWidth, draftHeight, Boolean(engineeringUnit),blockParts) : null,
    [Boolean(drawingLayers),blockParts, drawnElements, hiddenDraftLayers, draftWidth, draftHeight, Boolean(engineeringUnit)]);
  const windowCount = windowIds.size ? visibleDrawnElements.filter(({ id }) => id && windowIds.has(id)).length : 0;
  const engineeringOverlayStyle = engineeringUnit ? {
    overflow: "visible", transformOrigin: "0 0",
    transform: `translate(${pan.x}px, ${pan.y}px) rotate(${rot * 90}deg) scale(${zoom}) translate(${stageOx}px, ${stageOy}px)`,
  } : undefined;
  const lastEngineeringLine = useMemo(() => {
    if (!engineeringUnit || toolMode !== "drawLine") return undefined;
    for (let i = visibleDrawnElements.length - 1; i >= 0; i--) {
      if (visibleDrawnElements[i].type === "line") return visibleDrawnElements[i];
    }
    return undefined;
  }, [visibleDrawnElements, engineeringUnit, toolMode]);
  const lastEngineeringLength = lastEngineeringLine && engineeringUnit ? (() => {
    const [a, b] = lastEngineeringLine.points.map((point) => stageToEngineering(point, engineeringUnit));
    return Math.hypot(b.x - a.x, b.y - a.y);
  })() : undefined;

  // A DXF/DWG is drawn like a CAD program: into a screen-sized canvas, re-drawn sharp at every zoom and pan.
  const dxfView = sheet.fileType === "dxf" && !!sheet.dxfRawSummary && !sheet.imageUrl;
  useEffect(() => {
    const c = dxfCanvasRef.current;
    if (!dxfView || !c) return;
    const id = requestAnimationFrame(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(size.w * dpr)), h = Math.max(1, Math.round(size.h * dpr));
      if (c.width !== w) c.width = w;
      if (c.height !== h) c.height = h;
      renderDxfToCanvas(c, sheet.dxfRawSummary as ParsedDxfResult, renderDxfLayerState, undefined, {
        dark: cadDark,
        view: { stageW: STAGE_W, stageH: STAGE_H, zoom, panX: pan.x, panY: pan.y, stageOx, stageOy, dpr, rot },
      });
    });
    return () => cancelAnimationFrame(id);
  }, [sheet, dxfView, renderDxfLayerState, zoom, pan, size, cadDark, stageOx, stageOy, rot]);

  const setAllLayers = (on: boolean) => {
    updateDxfLayerState(Object.fromEntries((sheet.dxfLayers || []).map((l) => [l.name, on])));
    if (on) onFrozenLayerStateChange?.({});
  };
  const isolateLayer = (name: string) => updateDxfLayerState(Object.fromEntries((sheet.dxfLayers || []).map((l) => [l.name, l.name === name])));

  // Initialize layer visibility when DXF layers are loaded (all visible by default)
  useEffect(() => {
    if (sheet.dxfLayers && sheet.dxfLayers.length > 0) {
      const next = { ...dxfLayerState };
      let changed = false;
      for (const l of sheet.dxfLayers) {
        if (!(l.name in next)) {
          next[l.name] = true;
          changed = true;
        }
      }
      if (changed) updateDxfLayerState(next);
    }
  }, [sheet.dxfLayers]);

  const toggleLayer = (layerName: string) => {
    updateDxfLayerState((prev) => ({
      ...prev,
      [layerName]: prev[layerName] === false ? true : false,
    }));
  };

  const zoomAbout = (k: number) => {
    const r = containerRef.current?.getBoundingClientRect();
    const { zoom: z0, pan: p0 } = viewRef.current;
    const nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z0 * k));
    const mx = (r?.width ?? 0) / 2, my = (r?.height ?? 0) / 2;
    setZoom(nz);
    setPan({ x: mx - ((mx - p0.x) / z0) * nz, y: my - ((my - p0.y) / z0) * nz });
  };
  const handleZoomIn = () => zoomAbout(1.25);
  const handleZoomOut = () => zoomAbout(0.8);
  // Fit the whole sheet inside the stage (what a phone needs first); the stage is centred, so scale about its middle.
  // Turned a quarter, the sheet's width and height swap; the stage centre is the viewport centre before the turn.
  const fitView = (q: number = viewRef.current.rot) => {
    const r = containerRef.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const odd = q % 2 === 1;
    if (engineeringUnit && drawnElements.length) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const svg = draftSvgRef.current;
      if (svg?.querySelector("text")) {
        const box=svg.getBBox();
        minX=box.x/STAGE_W; minY=box.y/STAGE_H;
        maxX=(box.x+box.width)/STAGE_W; maxY=(box.y+box.height)/STAGE_H;
      }
      for (const { bounds } of draftPicking?.shapes ?? []) {
        minX = Math.min(minX, bounds.minX / STAGE_W); maxX = Math.max(maxX, bounds.maxX / STAGE_W);
        minY = Math.min(minY, bounds.minY / STAGE_H); maxY = Math.max(maxY, bounds.maxY / STAGE_H);
      }
      if (Number.isFinite(minX + minY)) {
        const spanX = Math.max(1, (maxX - minX) * STAGE_W), spanY = Math.max(1, (maxY - minY) * STAGE_H);
        const z = Math.min(1, r.width * 0.85 / (odd ? spanY : spanX), r.height * 0.85 / (odd ? spanX : spanY));
        const c = rotP({ x: (r.width - STAGE_W) / 2 + (minX + maxX) * STAGE_W / 2,
          y: (r.height - STAGE_H) / 2 + (minY + maxY) * STAGE_H / 2 }, q);
        setZoom(z);
        setPan({ x: r.width / 2 - z * c.x, y: r.height / 2 - z * c.y });
        return;
      }
    }
    const z = Math.min(1, r.width / (odd ? STAGE_H : STAGE_W), r.height / (odd ? STAGE_W : STAGE_H));
    const c = rotP({ x: r.width / 2, y: r.height / 2 }, q);
    setZoom(z);
    setPan({ x: r.width / 2 - z * c.x, y: r.height / 2 - z * c.y });
  };
  useEffect(() => {
    if (!fitAfterLine.current) return;
    fitAfterLine.current = false;
    fitView();
  }, [drawnElements]);
  const regenView = () => {
    setPicked(null);
    setActivePoints([]);
    setPreviewPt(null);
    fitView();
    setZoomWindow(null);
    setWindowSelect(null);
  };
  const handleResetView = () => fitView();
  /** Turns the view a quarter clockwise about the middle of the screen (the drawing itself is not changed). */
  const rotateView = () => {
    const r = containerRef.current?.getBoundingClientRect();
    if (!r) return;
    const { zoom: z, pan: p, rot: q0 } = viewRef.current;
    const m = { x: r.width / 2, y: r.height / 2 };
    const L = unrotP({ x: (m.x - p.x) / z, y: (m.y - p.y) / z }, q0);
    const q1 = (q0 + 1) % 4;
    const c = rotP(L, q1);
    setRot(q1);
    setPan({ x: m.x - z * c.x, y: m.y - z * c.y });
  };

  // ── Pan / pinch / wheel (pointer events: one code path for mouse, touch and pen) ──
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{ dist: number; zoom: number; pan: { x: number; y: number }; mid: { x: number; y: number } } | null>(null);
  const suppressClickRef = useRef(false);
  const viewRef = useRef({ zoom, pan, rot });
  viewRef.current = { zoom, pan, rot };
  const MAX_ZOOM = sheet.fileType === "dxf" && !sheet.imageUrl ? 400 : 8;
  const MIN_ZOOM = engineeringUnit ? 1e-8 : 0.2;

  const localPoint = (clientX: number, clientY: number) => {
    const r = containerRef.current?.getBoundingClientRect();
    return { x: clientX - (r?.left ?? 0), y: clientY - (r?.top ?? 0) };
  };
  /** Screen point -> stage px (0..1000, 0..700), through pan, zoom and the view's turn. */
  const stagePxAt = (clientX: number, clientY: number) => {
    const l = localPoint(clientX, clientY);
    const { zoom: z, pan: p, rot: q } = viewRef.current;
    const u = unrotP({ x: (l.x - p.x) / z, y: (l.y - p.y) / z }, q);
    return { x: u.x - stageOx, y: u.y - stageOy };
  };
  /** Stage px -> point in the stage box on screen. */
  const screenOf = (sp: { x: number; y: number }) => {
    const { zoom: z, pan: p, rot: q } = viewRef.current;
    const v = rotP({ x: stageOx + sp.x, y: stageOy + sp.y }, q);
    return { x: p.x + z * v.x, y: p.y + z * v.y };
  };
  const draftPointAt = (clientX: number, clientY: number) => {
    const matrix = draftSvgRef.current?.getScreenCTM();
    if (matrix) return new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return engineeringUnit ? stagePxAt(clientX, clientY) : localPoint(clientX, clientY);
  };
  const draftSnap = drawingLayers && !isDragging && (placesPoint || activeGrip) && (loupe ?? hover);
  const draftScreenPoint = (p: DrawingPoint) => {
    return engineeringUnit ? screenOf(p) : { x: p.x / STAGE_W * draftWidth, y: p.y / STAGE_H * draftHeight };
  };
  const snapMarker = draftSnap && draftSnap.kind && ["end", "mid", "center", "intersection", "quadrant", "ortho", "polar"].includes(draftSnap.kind)
    ? { kind: draftSnap.kind, at: draftScreenPoint(draftSnap.p) }
    : null;
  const draftCrosshair = isTemporaryDrawing && !isDragging && !loupe && hover && DRAFT_POINT_MODES.includes(toolMode)
    ? draftScreenPoint(hover.p)
    : null;
  const nativeLineStart = isTemporaryDrawing && toolMode === "drawLine" && activePoints[0]
    ? draftScreenPoint({ x: activePoints[0].x * STAGE_W, y: activePoints[0].y * STAGE_H })
    : null;
  const nativeLineEnd = loupe ? draftScreenPoint(loupe.p) : draftCrosshair;
  const nativePreviewMode = isTemporaryDrawing && ["drawRect", "drawCircle", "drawArc", "drawEllipse", "drawPolyline"].includes(toolMode);
  const shapeAnchor = nativePreviewMode && activePoints[0]
    ? draftScreenPoint({ x: activePoints[0].x * STAGE_W, y: activePoints[0].y * STAGE_H }) : null;
  const gripEntity = isTemporaryDrawing && toolMode === "select" && selectedDrawnIndex !== null ? drawnElements[selectedDrawnIndex] : undefined;
  const gripPoints = gripEntity && !hiddenDraftLayers.has(gripEntity.layerId ?? "0") &&
    ["line", "rect", "circle", "arc", "polyline"].includes(gripEntity.type) ? gripEntity.points : [];
  const gripPosition = (point: DrawingPoint) => engineeringUnit ? screenOf({ x: point.x * STAGE_W, y: point.y * STAGE_H })
    : { x: point.x * draftWidth, y: point.y * draftHeight };
  /** Centres a stage point on screen at zoom `nz`. */
  const centreOn = (sp: { x: number; y: number }, nz: number) => {
    const r = containerRef.current?.getBoundingClientRect();
    if (!r) return;
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nz));
    const c = rotP({ x: stageOx + sp.x, y: stageOy + sp.y }, viewRef.current.rot);
    setZoom(z);
    setPan({ x: r.width / 2 - z * c.x, y: r.height / 2 - z * c.y });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;
    if (e.pointerType === "mouse" && e.button === 1) {
      e.preventDefault();
      if(pointersRef.current.size || middleDrag.current)return;
      const currentPan=viewRef.current.pan;
      middleDrag.current={id:e.pointerId,x:e.clientX,y:e.clientY,panX:currentPan.x,panY:currentPan.y,moved:false};
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setIsDragging(true);
      return;
    }
    middleClick.current=null;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      // a second finger means pinch: drop the stroke or the magnifier the first one started
      mkRef.current = null; setMkDraft(null);
      loupeRef.current = null; setLoupe(null);
    }
    if (pointersRef.current.size === 1 && toolMode === "markup" && markupKind !== "eraser" && markupKind !== "text" && e.button === 0 && !e.altKey) {
      const sp = stagePxAt(e.clientX, e.clientY);
      const f0 = { x: sp.x / STAGE_W, y: sp.y / STAGE_H };
      mkRef.current = { id: `mk-${Date.now()}`, kind: markupKind, color: markupColor, points: [f0, f0], size: 16 / zoom };
      setMkDraft(mkRef.current);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    if (pointersRef.current.size === 1 && e.pointerType !== "mouse" && placesPoint && !draft && !pendingCalibPts) {
      const sp = stagePxAt(e.clientX, e.clientY);
      const r = resolvePoint(sp, draftPointAt(e.clientX, e.clientY));
      const l = localPoint(e.clientX, e.clientY);
      loupeRef.current = { id: e.pointerId, p: r.p };
      setLoupe({ cx: l.x, cy: l.y, p: r.p, kind: r.kind });
      return;
    }
    if (pointersRef.current.size === 2) {
      const [p1, p2] = [...pointersRef.current.values()];
      gestureRef.current = {
        dist: Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1,
        zoom: viewRef.current.zoom,
        pan: viewRef.current.pan,
        mid: localPoint((p1.x + p2.x) / 2, (p1.y + p2.y) / 2),
      };
      setIsDragging(false);
      suppressClickRef.current = true;
    } else if (pointersRef.current.size === 1 && (toolMode === "select" || toolMode === "windowSelect" || toolMode === "zoomWindow" || e.button === 1 || e.altKey)) {
      setIsDragging(true);
      const windowTool = toolMode === "windowSelect" || toolMode === "zoomWindow";
      setDragStart({ x: e.clientX - (windowTool ? 0 : pan.x), y: e.clientY - (windowTool ? 0 : pan.y) });
      if (toolMode === "windowSelect") {
        windowStart.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
    }
  };

  const showCoords = (clientX: number, clientY: number) => {
    const el = coordRef.current;
    const r = containerRef.current?.getBoundingClientRect();
    if (!el || !r) return;
    const { x: sx, y: sy } = stagePxAt(clientX, clientY);
    const n = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (engineeringUnit) { const w = stageToEngineering({ x: sx / STAGE_W, y: sy / STAGE_H }, engineeringUnit); el.textContent = `X ${n(w.x)}  Y ${n(w.y)} ${engineeringUnit}`; }
    else if (dxfTool) { const w = dxfTool.toWorld(sx, sy); el.textContent = `X ${n(w.x)}  Y ${n(w.y)}`; }
    else if (scaleState !== "none") el.textContent = `X ${n((sx - imgOx) * metersPerPixel)} m  Y ${n((sy - imgOy) * metersPerPixel)} m`;
    else el.textContent = `X ${Math.round(sx - imgOx)}  Y ${Math.round(sy - imgOy)} px`;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const middle=middleDrag.current;
    if(middle){
      if(middle.id===e.pointerId){
        const dx=e.clientX-middle.x,dy=e.clientY-middle.y;
        middle.moved ||= Math.hypot(dx,dy)>4;
        if(middle.moved)setPan({x:middle.panX+dx,y:middle.panY+dy});
      }
      return;
    }
    if (e.pointerType === "mouse") {
      showCoords(e.clientX, e.clientY);
      if ((placesPoint || activeGrip) && !draft && !pendingCalibPts && !isDragging) {
        const r = resolvePoint(stagePxAt(e.clientX, e.clientY), draftPointAt(e.clientX, e.clientY));
        setHover(r);
        // Live preview: show where the next point would land
        if (toolMode !== "calibrate" && activePoints.length > 0) {
          setPreviewPt({ x: r.p.x / STAGE_W, y: r.p.y / STAGE_H });
        } else if (toolMode === "calibrate" && activePoints.length === 1) {
          setPreviewPt({ x: r.p.x / STAGE_W, y: r.p.y / STAGE_H });
        } else {
          setPreviewPt(null);
        }
      }
    }
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const mk = mkRef.current;
    if (mk && pointersRef.current.size === 1) {
      const sp = stagePxAt(e.clientX, e.clientY);
      const f1 = { x: sp.x / STAGE_W, y: sp.y / STAGE_H };
      mkRef.current = { ...mk, points: mk.kind === "pen" ? [...mk.points, f1] : [mk.points[0], f1] };
      setMkDraft(mkRef.current);
      return;
    }
    if (loupeRef.current?.id === e.pointerId) {
      showCoords(e.clientX, e.clientY);
      const r = resolvePoint(stagePxAt(e.clientX, e.clientY), draftPointAt(e.clientX, e.clientY));
      const l = localPoint(e.clientX, e.clientY);
      loupeRef.current = { id: e.pointerId, p: r.p };
      setLoupe({ cx: l.x, cy: l.y, p: r.p, kind: r.kind });
      return;
    }
    const g = gestureRef.current;
    if (pointersRef.current.size === 2 && g) {
      const [p1, p2] = [...pointersRef.current.values()];
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1;
      const nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, g.zoom * (dist / g.dist)));
      const mid = localPoint((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
      // keep the drawing point that was under the fingers at the start under the fingers now
      const cx = (g.mid.x - g.pan.x) / g.zoom;
      const cy = (g.mid.y - g.pan.y) / g.zoom;
      setZoom(nz);
      setPan({ x: mid.x - cx * nz, y: mid.y - cy * nz });
    } else if (isDragging) {
      if (toolMode === "zoomWindow") {
        const x = Math.min(e.clientX, dragStart.x);
        const y = Math.min(e.clientY, dragStart.y);
        const w = Math.abs(e.clientX - dragStart.x);
        const h = Math.abs(e.clientY - dragStart.y);
        setZoomWindow({ x, y, w, h });
        if (w > 4 || h > 4) suppressClickRef.current = true;
      } else if (toolMode === "windowSelect") {
        const x = Math.min(e.clientX, dragStart.x);
        const y = Math.min(e.clientY, dragStart.y);
        const w = Math.abs(e.clientX - dragStart.x);
        const h = Math.abs(e.clientY - dragStart.y);
        setWindowSelect({ x, y, w, h });
        if (w > 4 || h > 4) suppressClickRef.current = true;
      } else {
        const dx = e.clientX - dragStart.x - pan.x;
        const dy = e.clientY - dragStart.y - pan.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) suppressClickRef.current = true;
        setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
      }
    }
  };

  const endPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const middle=middleDrag.current;
    if(middle?.id===e.pointerId){
      middleDrag.current=null;
      setIsDragging(false);
      const now=performance.now();
      const previous=middleClick.current;
      middleClick.current=null;
      if(e.type==="pointerup" && !middle.moved && Math.hypot(e.clientX-middle.x,e.clientY-middle.y)<=4){
        if(previous && now-previous.at<=400 && Math.hypot(e.clientX-previous.x,e.clientY-previous.y)<=6)fitView();
        else middleClick.current={x:e.clientX,y:e.clientY,at:now};
      }
      return;
    }
    const mk = mkRef.current;
    if (mk && pointersRef.current.size === 1) {
      mkRef.current = null;
      setMkDraft(null);
      const a = mk.points[0], b = mk.points[mk.points.length - 1];
      let moved = 0;
      for (const q of mk.points) moved = Math.max(moved, Math.hypot((q.x - a.x) * STAGE_W, (q.y - a.y) * STAGE_H));
      if (e.type === "pointerup" && moved * zoom > 4 && b) {
        saveMarkups([...markups, mk.kind === "pen" ? { ...mk, points: thinStroke(mk.points, 1.5 / zoom, STAGE_W, STAGE_H) } : mk]);
      }
      suppressClickRef.current = true;
    }
    const lp = loupeRef.current;
    if (lp && lp.id === e.pointerId) {
      loupeRef.current = null;
      setLoupe(null);
      if (e.type === "pointerup") addPointAt(resolvePoint(stagePxAt(e.clientX, e.clientY), draftPointAt(e.clientX, e.clientY)).p);
      suppressClickRef.current = true;
    }
    if (toolMode === "zoomWindow" && zoomWindow) {
      const r = containerRef.current?.getBoundingClientRect();
      if (r && zoomWindow.w > 10 && zoomWindow.h > 10) {
        // Convert screen rect to stage coordinates
        const stageX1 = (zoomWindow.x - pan.x) / zoom;
        const stageY1 = (zoomWindow.y - pan.y) / zoom;
        const stageX2 = (zoomWindow.x + zoomWindow.w - pan.x) / zoom;
        const stageY2 = (zoomWindow.y + zoomWindow.h - pan.y) / zoom;
        const cx = (stageX1 + stageX2) / 2;
        const cy = (stageY1 + stageY2) / 2;
        const stageW = Math.abs(stageX2 - stageX1);
        const stageH = Math.abs(stageY2 - stageY1);
        // Fit the window rect into the view
        const nz = Math.min(MAX_ZOOM, Math.min(r.width / stageW, r.height / stageH));
        setZoom(nz);
        setPan({ x: r.width / 2 - nz * cx, y: r.height / 2 - nz * cy });
      }
      setZoomWindow(null);
      setToolMode("select");
      suppressClickRef.current = true;
    }
    if (toolMode === "windowSelect" && windowStart.current) {
      const start = windowStart.current;
      windowStart.current = null;
      const window = { x: Math.min(start.x, e.clientX), y: Math.min(start.y, e.clientY),
        w: Math.abs(start.x - e.clientX), h: Math.abs(start.y - e.clientY) };
      const r = containerRef.current?.getBoundingClientRect();
      if (e.type === "pointerup" && draftPicking && window.w > 8 && window.h > 8) {
        const { x, y, w, h } = window;
        const indices = windowDraft(draftPicking, draftPointAt(x, y), draftPointAt(x + w, y + h));
        setSelectedDrawnIndex(indices.length === 1 ? indices[0] : null);
        setWindowIds(new Set(indices.flatMap((i) => drawnElements[i].id ?? [])));
      } else if (e.type === "pointerup" && r && window.w > 8 && window.h > 8 && dxfTool) {
        // Convert screen rect to stage fractions
        const stageX1 = (window.x - pan.x) / zoom;
        const stageY1 = (window.y - pan.y) / zoom;
        const stageX2 = (window.x + window.w - pan.x) / zoom;
        const stageY2 = (window.y + window.h - pan.y) / zoom;
        const minX = Math.min(stageX1, stageX2) / STAGE_W;
        const maxX = Math.max(stageX1, stageX2) / STAGE_W;
        const minY = Math.min(stageY1, stageY2) / STAGE_H;
        const maxY = Math.max(stageY1, stageY2) / STAGE_H;

        // Find entities within rectangle
        const g = dxfTool.geom;
        const newSelection = new Set<number>();
        for (let i = 0; i < g.starts.length - 1; i++) {
          const a = g.starts[i], b = g.starts[i + 1];
          let inside = false;
          for (let k = a; k < b; k++) {
            const x = g.coords[k * 2];
            const y = g.coords[k * 2 + 1];
            if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
              inside = true;
              break;
            }
          }
          if (inside) newSelection.add(i);
        }
        if (newSelection.size > 0) {
          setShowProperties(true);
        }
      }
      setWindowSelect(null);
      setToolMode("select");
      suppressClickRef.current = true;
    }
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) gestureRef.current = null;
    if (pointersRef.current.size === 0) {
      setIsDragging(false);
      // a pinch or drag must not also drop a measuring point
      window.setTimeout(() => { suppressClickRef.current = false; }, 300);
    }
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if(ev.target instanceof Element && ev.target.closest("[data-native-layer-palette]"))return;
      ev.preventDefault();
      const { zoom: z0, pan: p0 } = viewRef.current;
      const pixels=ev.deltaY*(ev.deltaMode===1?16:ev.deltaMode===2?el.clientHeight:1);
      const delta=Math.max(-240,Math.min(240,pixels));
      if(!Number.isFinite(delta) || !delta)return;
      middleClick.current=null;
      const nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z0 * Math.exp(-delta * 0.0015)));
      const r = el.getBoundingClientRect();
      const mx = ev.clientX - r.left;
      const my = ev.clientY - r.top;
      const cx = (mx - p0.x) / z0;
      const cy = (my - p0.y) / z0;
      setZoom(nz);
      setPan({ x: mx - cx * nz, y: my - cy * nz });
      setHover(null);
      setPreviewPt(null);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [sheet.id]);

  const polyLengthM = (pts: { x: number; y: number }[]) => {
    let px = 0;
    for (let i = 1; i < pts.length; i++) px += Math.hypot((pts[i].x - pts[i - 1].x) * STAGE_W, (pts[i].y - pts[i - 1].y) * STAGE_H);
    return px * metersPerPixel;
  };
  const polyAreaM2 = (pts: { x: number; y: number }[], bulges: number[] = []) => {
    const n = pts.length;
    if (n < 3) return 0;
    let total = 0;
    for (let i = 0; i < n; i++) {
      const p0 = { x: pts[i].x * STAGE_W, y: pts[i].y * STAGE_H };
      const p1 = { x: pts[(i + 1) % n].x * STAGE_W, y: pts[(i + 1) % n].y * STAGE_H };
      const b = i < n - 1 ? (bulges[i] ?? 0) : 0; // closing segment is straight
      if (Math.abs(b) < 1e-6) {
        total += p0.x * p1.y - p1.x * p0.y;
        continue;
      }
      const dx = p1.x - p0.x, dy = p1.y - p0.y;
      const c = Math.hypot(dx, dy);
      if (c < 1e-6) continue;
      const theta = 4 * Math.atan(b); // signed included angle, CCW positive
      const r = c * (1 + b * b) / (4 * Math.abs(b));
      const mx = (p0.x + p1.x) / 2, my = (p0.y + p1.y) / 2;
      const off = c * (1 - b * b) / (4 * b); // signed distance from midpoint to center along left normal
      const cx = mx - (dy / c) * off;
      const cy = my + (dx / c) * off;
      total += cx * (p1.y - p0.y) - cy * (p1.x - p0.x) + r * r * theta;
    }
    return (Math.abs(total) / 2) * metersPerPixel * metersPerPixel;
  };

  /** Build an SVG path for an area polygon where segments may be arcs (bulge != 0). Coordinates in stage px. */
  const areaPath = (pts: { x: number; y: number }[], bulges: number[] = []): string => {
    const n = pts.length;
    if (n < 2) return "";
    const d: string[] = [`M ${pts[0].x * STAGE_W} ${pts[0].y * STAGE_H}`];
    for (let i = 0; i < n - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      const b = bulges[i] ?? 0;
      const x0 = p0.x * STAGE_W, y0 = p0.y * STAGE_H;
      const x1 = p1.x * STAGE_W, y1 = p1.y * STAGE_H;
      if (Math.abs(b) < 1e-6) {
        d.push(`L ${x1} ${y1}`);
        continue;
      }
      const dx = x1 - x0, dy = y1 - y0;
      const c = Math.hypot(dx, dy);
      if (c < 1e-6) { d.push(`L ${x1} ${y1}`); continue; }
      const r = c * (1 + b * b) / (4 * Math.abs(b));
      const largeArc = Math.abs(b) > 1 ? 1 : 0;
      const sweep = b > 0 ? 1 : 0;
      d.push(`A ${r} ${r} 0 ${largeArc} ${sweep} ${x1} ${y1}`);
    }
    d.push("Z");
    return d.join(" ");
  };

  /** Calculate angle in degrees between three points (p1-p2-p3, where p2 is the vertex) */
  const calculateAngle = (p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }) => {
    const v1 = { x: (p1.x - p2.x) * STAGE_W, y: (p1.y - p2.y) * STAGE_H };
    const v2 = { x: (p3.x - p2.x) * STAGE_W, y: (p3.y - p2.y) * STAGE_H };
    const dot = v1.x * v2.x + v1.y * v2.y;
    const mag1 = Math.hypot(v1.x, v1.y);
    const mag2 = Math.hypot(v2.x, v2.y);
    if (mag1 === 0 || mag2 === 0) return 0;
    const cos = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
    const angle = Math.acos(cos) * 180 / Math.PI;
    return angle;
  };

  const circleThroughThreePoints = (points: { x: number; y: number }[]) => {
    if (points.length < 3) return null;
    const [a, b, c] = points.slice(0, 3).map((p) => ({ x: p.x * STAGE_W, y: p.y * STAGE_H }));
    const determinant = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(determinant) < 1e-6) return null;
    const aa = a.x * a.x + a.y * a.y;
    const bb = b.x * b.x + b.y * b.y;
    const cc = c.x * c.x + c.y * c.y;
    const center = {
      x: (aa * (b.y - c.y) + bb * (c.y - a.y) + cc * (a.y - b.y)) / determinant,
      y: (aa * (c.x - b.x) + bb * (a.x - c.x) + cc * (b.x - a.x)) / determinant,
    };
    return { ...center, radius: Math.hypot(center.x - a.x, center.y - a.y) };
  };

  /** Live value of the measurement being drawn. */
  const liveValue = (points = activePoints) =>
    toolMode === "length" ? polyLengthM(points) :
    toolMode === "area" ? polyAreaM2(points, activeBulges) :
    toolMode === "angle" && points.length >= 3 ? calculateAngle(points[0], points[1], points[2]) :
    toolMode === "radius" ? (circleThroughThreePoints(points)?.radius || 0) * metersPerPixel :
    points.length;
  const minPoints = toolMode === "area" || toolMode === "angle" || toolMode === "radius" || toolMode === "dimArc" ? 3 : toolMode === "length" || toolMode === "dimLinear" || toolMode === "dimAligned" || toolMode === "dimRadius" || toolMode === "dimDiameter" ? 2 : 1;

  // Page image inside the 1000×700 stage (object-fit: contain): page fraction <-> stage fraction.
  const pageAspect = dxfTool ? STAGE_W / STAGE_H : imageAspect || (geom ? geom.vpW / geom.vpH : STAGE_W / STAGE_H);
  const imgW = Math.min(STAGE_W, STAGE_H * pageAspect);
  const imgH = imgW / pageAspect;
  const imgOx = (STAGE_W - imgW) / 2;
  const imgOy = (STAGE_H - imgH) / 2;
  const fracToStage = (p: { x: number; y: number }) => ({ x: (imgOx + p.x * imgW) / STAGE_W, y: (imgOy + p.y * imgH) / STAGE_H });
  const stageToFrac = (p: { x: number; y: number }) => ({ x: (p.x * STAGE_W - imgOx) / imgW, y: (p.y * STAGE_H - imgOy) / imgH });
  const fmt2 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const miss = (msg: string) => { setSmart(null); setSmartMsg(msg); };

  const runSmart = (
    mode: SmartMode,
    tapStage: { x: number; y: number },
    dirOnly = sameDir,
    tolerancePercent = smartTol,
    referenceLength = refLength,
  ) => {
    lastTapRef.current = tapStage;
    const f = stageToFrac(tapStage);
    const tolStagePx = 14 / zoom;
    if (mode === "text") {
      const toks = dxfTool ? dxfTool.tokens : (sheet.visualTokens || []).filter((t) => t.source === "pdf_text");
      const r = textMatches(toks, f, tolStagePx / imgW);
      if (!r) return miss(tr("لا توجد كتابة هنا؛ اضغط على العلامة نفسها"));
      setSmartMsg("");
      setSmart({
        kind: mode, type: "count", value: r.hits.length, unit: tr("عدد"), label: r.text,
        note: tr("«{0}» مكتوبة {1} مرة في هذه اللوحة", [r.text, r.hits.length]),
        points: r.hits.map((t) => fracToStage({ x: t.x + t.w / 2, y: t.y + t.h / 2 })),
      });
      return;
    }
    if (!toolGeom) return miss(toolGeom === undefined ? tr("جارٍ تحميل خطوط اللوحة…") : tr("هذه الأداة تحتاج خطوط اللوحة: ارفع ملف PDF من جديد (اللوحات المرفوعة قبل الإصدار 8.63 لم تُحفظ خطوطها)"));
    const mPerPt = metersPerPixel * (imgW / toolGeom.vpW);
    const tolPt = tolStagePx * (toolGeom.vpW / imgW);
    if (mode === "symbols") {
      // A DXF block (same block name) is the surest "same symbol": counted from the file itself.
      const b = dxfTool ? sameBlockInserts(dxfTool.inserts, f, tolStagePx / STAGE_W) : null;
      if (b) {
        setSmartMsg("");
        setSmart({ kind: mode, type: "count", value: b.hits.length, unit: tr("عدد"), label: b.name, note: tr("{0} نسخة من البلوك «{1}» في الملف", [b.hits.length, b.name]), points: b.hits.map(fracToStage) });
        return;
      }
      const r = similarSymbols(toolGeom, f, tolPt, tolerancePercent);
      if (!r) return miss(tr("لا يوجد رمز صغير هنا؛ اضغط على خط من خطوط الرمز نفسه"));
      setSmartMsg("");
      setSmart({ kind: mode, type: "count", value: r.count, unit: tr("عدد"), label: tr("رمز مكرر"), note: tr("{0} رمزاً مطابقاً (تحمل {1}%)", [r.count, tolerancePercent]), points: r.centres.map(fracToStage) });
    } else if (mode === "lines") {
      const targetNativeLength = Number.parseFloat(referenceLength);
      const targetMeters = targetNativeLength / (UNIT_FACTOR[drawingUnitCode() ?? 0] || 1);
      const targetLengthPt = Number.isFinite(targetMeters) && targetMeters > 0 ? targetMeters / mPerPt : undefined;
      const r = similarLines(toolGeom, f, tolPt, dirOnly, tolerancePercent, targetLengthPt);
      if (!r) return miss(tr("لا يوجد خط هنا؛ اضغط على الخط نفسه"));
      setSmartMsg("");
      const d = r.segments
        .map(([a, b]) => { const p = fracToStage(a), q = fracToStage(b); return `M${(p.x * STAGE_W).toFixed(1)} ${(p.y * STAGE_H).toFixed(1)}L${(q.x * STAGE_W).toFixed(1)} ${(q.y * STAGE_H).toFixed(1)}`; })
        .join("");
      const totalLength = Number((r.lengthPt * mPerPt).toFixed(2));
      setSmart({
        kind: mode, type: "length", value: totalLength, unit: nativeUnitLabel("length"), label: tr("أطوال متشابهة"),
        note: tr("{0} خطاً مطابقاً (±{1}%)؛ الطول الكلي {2} {3}", [r.count, tolerancePercent, valueToNative("length", totalLength), nativeUnitLabel("length")]), points: [], segs: d,
      });
    } else {
      const r = closedShapeAt(toolGeom, f);
      if (!r) return miss(tr("لا يوجد شكل مغلق مرسوم حول هذه النقطة؛ استعمل أداة «مساحة» واضغط الزوايا"));
      setSmartMsg("");
      const poly = r.outline.map(fracToStage);
      setSmart({ kind: mode, type: "area", value: Number((r.areaPt2 * mPerPt * mPerPt).toFixed(2)), unit: tr("م²"), label: tr("مساحة شكل"), note: tr("أصغر شكل مغلق مرسوم حول النقطة ({0} زاوية)", [poly.length]), points: poly, poly });
    }
  };

  const addSmart = () => {
    if (!smart) return;
    setDraft({ type: smart.type, value: smart.value, unit: smart.unit, points: smart.points });
    setDraftName(smart.kind === "text" ? smart.label : "");
    setDraftCat("");
    setSmart(null);
  };

  const finishMeasure = (points = activePoints) => {
    if ((toolMode !== "length" && toolMode !== "area" && toolMode !== "count" && toolMode !== "angle" && toolMode !== "radius") || points.length < minPoints) return;
    if (toolMode === "radius" && !circleThroughThreePoints(points)) {
      setNote(tr("النقاط على استقامة واحدة؛ اختر ثلاث نقاط غير مستقيمة لقياس نصف القطر."));
      return;
    }
    const v = liveValue(points);
    setDraft({ type: toolMode, value: engineeringUnit ? v : Number(v.toFixed(2)), unit: nativeUnitLabel(toolMode), points, bulges: toolMode === "area" ? activeBulges : undefined });
    setDraftName("");
    setDraftCat("");
  };

  const saveDraft = () => {
    if (!draft) return;
    const name = draftName.trim() || tr("{0} مقاسة", [typeLabel(draft.type)]);
    const pin: MeasurementPin = {
      id: `pin-${Date.now()}`,
      sheetId: sheet.id,
      type: draft.type,
      label: name,
      color: draft.type === "length" ? "#0d9488" : draft.type === "area" ? "#0f766e" : draft.type === "angle" ? "#d97706" : "#d97706",
      points: draft.points,
      bulges: draft.bulges,
      calculatedValue: valueToNative(draft.type, draft.value),
      unit: nativeUnitLabel(draft.type),
      pageNumber: sheet.fileType === "pdf" ? pageNumber : undefined,
      category: draftCat || undefined,
    };
    onAddMeasurementPin(pin);
    setDraft(null);
    setActivePoints([]);
    setActiveBulges([]);
  };

  const confirmCalibration = () => {
    if (!pendingCalibPts || pendingCalibPts.length !== 2) return;
    const realMeters = parseFloat(calibMetersInput);
    if (!realMeters || realMeters <= 0) return;

    const dxPx = (pendingCalibPts[1].x - pendingCalibPts[0].x) * STAGE_W;
    const dyPx = (pendingCalibPts[1].y - pendingCalibPts[0].y) * STAGE_H;
    const distPx = Math.hypot(dxPx, dyPx);
    if (distPx < 2) return;

    onCalibrateSheet({
      metersPerPixel: realMeters / distPx,
      referenceMeters: realMeters,
      p1: pendingCalibPts[0],
      p2: pendingCalibPts[1],
      calibratedAt: new Date().toISOString(),
    }, sheet.fileType === "pdf" ? pageNumber : undefined);
    setPendingCalibPts(null);
    setActivePoints([]);
    setToolMode("length");
  };

  const pickAt = (tapStage: { x: number; y: number }) => {
    if (!dxfTool) return;
    const g = dxfTool.geom;
    const r = pickPrim(g, tapStage, (10 / zoom) * (g.vpW / STAGE_W));
    if (!r) { setPicked(null); return; }
    const mPerPt = metersPerPixel * (STAGE_W / g.vpW);
    let d = "";
    for (let k = g.starts[r.index]; k < g.starts[r.index + 1]; k++) d += `${d ? "L" : "M"}${(g.coords[k * 2] * STAGE_W).toFixed(1)} ${(g.coords[k * 2 + 1] * STAGE_H).toFixed(1)}`;
    if (r.closed) d += "Z";
    const layer = dxfTool.primLayer[r.index];
    const sourceProperties = dxfTool.primProperties[r.index];
    const flags = g.flags[r.index];
    const closed = (flags & 1) !== 0;
    const dashed = (flags & 8) !== 0;

    // Compute bounds
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const nativeToMeters = dxfSummary?.unitInfo?.toMeters || 1;
    for (let k = g.starts[r.index]; k < g.starts[r.index + 1]; k++) {
      const world = dxfTool.toWorld(g.coords[k * 2] * STAGE_W, g.coords[k * 2 + 1] * STAGE_H);
      const x = world.x * nativeToMeters;
      const y = world.y * nativeToMeters;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }

    const entityInfo = {
      type: sourceProperties.entityType,
      layer,
      length: r.lengthPt * mPerPt,
      area: r.areaPt2 * mPerPt * mPerPt,
      closed,
      d,
      color: getLayerColor(layer, sheet.dxfLayers || [], cadDark),
      lineWeight: typeof sourceProperties.lineWeight === "number" && sourceProperties.lineWeight >= 0
        ? `${(sourceProperties.lineWeight / 100).toLocaleString("en-US")} mm`
        : sourceProperties.lineWeight === -2 ? "ByBlock" : sourceProperties.lineWeight === -3 ? "Default" : "ByLayer",
      lineType: sourceProperties.lineType || (dashed ? "Dashed" : "Continuous"),
      vertices: sourceProperties.vertexCount,
      blockName: sourceProperties.blockName,
      handle: sourceProperties.handle,
      bounds: { minX, minY, maxX, maxY },
    };

    setPicked(entityInfo);
    setShowProperties(true);
  };

  /**
   * Where a point lands: on the nearest drawn end, middle or line within 12 screen px (snap, F3), else straight
   * across or down from the last point (ortho, F8), else where the pointer is. Stage px in and out.
   */
  /** Center of a closed shape (circle/arc/polygon) approximated as centroid of its vertices. */
  const shapeCenter = (g: PageGeometry, index: number): { x: number; y: number } | null => {
    const a = g.starts[index], b = g.starts[index + 1];
    if (b - a < 2) return null;
    let sx = 0, sy = 0, n = 0;
    for (let k = a; k < b; k++) { sx += g.coords[k * 2] * g.vpW; sy += g.coords[k * 2 + 1] * g.vpH; n++; }
    if (n === 0) return null;
    return { x: sx / n, y: sy / n };
  };

  /** Intersection point of two line segments (page points), or null if they don't cross within tolerance. */
  const segIntersect = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number, px: number, py: number, tol: number): { x: number; y: number } | null => {
    const d1x = bx - ax, d1y = by - ay;
    const d2x = dx - cx, d2y = dy - cy;
    const den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((cx - ax) * d2y - (cy - ay) * d2x) / den;
    const u = ((cx - ax) * d1y - (cy - ay) * d1x) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    const ix = ax + t * d1x, iy = ay + t * d1y;
    const d = Math.hypot(ix - px, iy - py);
    if (d > tol) return null;
    return { x: ix, y: iy };
  };

  const resolvePoint = (sp: DrawingPoint, draftPoint?: DrawingPoint): { p: DimensionPoint; kind: string | null } => {
    if ((hatchTool || angularTool || radialTool) && draftPoint) return {p:draftPoint,kind:null};
    if (draftPicking && draftPoint && snapOn) {
      const hit = snapDraft(draftPicking, draftPoint, 12 / (engineeringUnit ? viewRef.current.zoom : 1), snapModes);
      if (hit) return { p: { x: hit.p.x / draftWidth * STAGE_W, y: hit.p.y / draftHeight * STAGE_H, endpoint:hit.endpoint }, kind: hit.kind };
    }
    if (snapOn && snapIdx && toolGeom) {
      const z = viewRef.current.zoom;
      const pt = { x: ((sp.x - imgOx) / imgW) * toolGeom.vpW, y: ((sp.y - imgOy) / imgH) * toolGeom.vpH };
      const tol = (12 / z) * (toolGeom.vpW / imgW);
      const h = snapAt(snapIdx, pt, tol);
      if (h && ((h.kind === "end" && snapModes.end) || (h.kind === "mid" && snapModes.mid) || (h.kind === "near" && snapModes.end))) {
        return { p: { x: imgOx + (h.x / toolGeom.vpW) * imgW, y: imgOy + (h.y / toolGeom.vpH) * imgH }, kind: h.kind };
      }
      // Center snap: nearest closed shape center
      if (snapModes.center) {
        const g = toolGeom;
        const n = g.starts.length - 1;
        let best: { x: number; y: number } | null = null;
        let bestD = tol;
        for (let i = 0; i < n; i++) {
          if ((g.flags[i] & F_CLOSED) === 0) continue;
          const c = shapeCenter(g, i);
          if (!c) continue;
          const d = Math.hypot(c.x - pt.x, c.y - pt.y);
          if (d < bestD) { bestD = d; best = c; }
        }
        if (best) return { p: { x: imgOx + (best.x / toolGeom.vpW) * imgW, y: imgOy + (best.y / toolGeom.vpH) * imgH }, kind: "center" };
      }
      // Intersection snap: nearest segment crossing
      if (snapModes.intersection) {
        const g = toolGeom;
        const segs: { x0: number; y0: number; x1: number; y1: number }[] = [];
        const n = g.starts.length - 1;
        for (let i = 0; i < n; i++) {
          const a = g.starts[i], b = g.starts[i + 1];
          const closed = (g.flags[i] & F_CLOSED) !== 0;
          const last = closed ? b : b - 1;
          for (let k = a; k < last; k++) {
            const k2 = k + 1 < b ? k + 1 : a;
            segs.push({ x0: g.coords[k * 2] * g.vpW, y0: g.coords[k * 2 + 1] * g.vpH, x1: g.coords[k2 * 2] * g.vpW, y1: g.coords[k2 * 2 + 1] * g.vpH });
          }
        }
        let best: { x: number; y: number } | null = null;
        let bestD = tol;
        for (let i = 0; i < segs.length; i++) {
          for (let j = i + 1; j < segs.length; j++) {
            const s0 = segs[i], s1 = segs[j];
            const hit = segIntersect(s0.x0, s0.y0, s0.x1, s0.y1, s1.x0, s1.y0, s1.x1, s1.y1, pt.x, pt.y, tol);
            if (hit) {
              const d = Math.hypot(hit.x - pt.x, hit.y - pt.y);
              if (d < bestD) { bestD = d; best = hit; }
            }
          }
        }
        if (best) return { p: { x: imgOx + (best.x / toolGeom.vpW) * imgW, y: imgOy + (best.y / toolGeom.vpH) * imgH }, kind: "intersection" };
      }
    }
    const last = activePoints[activePoints.length - 1];
    if (drawingLayers && draftPoint && DRAFT_POINT_MODES.includes(toolMode)) {
      const model = { x: draftPoint.x / draftWidth * STAGE_W, y: draftPoint.y / draftHeight * STAGE_H };
      if (polarOn && last && (toolMode === "drawLine" || toolMode === "drawPolyline")) {
        const point = trackPolar(model, { x: last.x * STAGE_W, y: last.y * STAGE_H }, polarIncrement);
        if (point) return { p: point, kind: "polar" };
      }
      const kind = !dimensionTool && orthoOn && last ? "ortho" : null;
      const at = kind && last ? orthogonalPoint(draftPoint, { x: last.x * draftWidth, y: last.y * draftHeight }) : draftPoint;
      return { p: { x: at.x / draftWidth * STAGE_W, y: at.y / draftHeight * STAGE_H }, kind };
    }
    if (orthoOn && last && toolMode !== "count") {
      return { p: orthogonalPoint(sp, { x: last.x * STAGE_W, y: last.y * STAGE_H }), kind: "ortho" };
    }
    return { p: sp, kind: null };
  };

  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) return;
    if (toolMode === "zoomWindow" || toolMode === "windowSelect") return;
    const sp = stagePxAt(e.clientX, e.clientY);
    if (toolMode === "markup") {
      const f0 = { x: sp.x / STAGE_W, y: sp.y / STAGE_H };
      if (markupKind === "text") setTextDraft({ p: f0, text: "" });
      else if (markupKind === "eraser") {
        const i = markupAt(markups, sp, 10 / zoom, STAGE_W, STAGE_H);
        if (i >= 0) saveMarkups(markups.filter((_, k) => k !== i));
      }
      return;
    }
    if (toolMode === "select") {
      if (activeGrip) {
        const point = draftPointAt(e.clientX, e.clientY);
        const snapped = resolvePoint(sp, point);
        const pick = snapped.kind ? { x: snapped.p.x / STAGE_W, y: snapped.p.y / STAGE_H }
          : { x: point.x / draftWidth, y: point.y / draftHeight };
        if (onPrecisionEdit({ type: "grip", targetId: activeGrip.id, index: activeGrip.index, pick })) {
          setActiveGrip(undefined);
          setHover(null);
        } else onNote?.(tr("اختر موضعًا صالحًا للمقبض."));
        return;
      }
      setWindowIds(new Set());
      if (isTemporaryDrawing && !pendingModify && draftSvgRef.current) {
        const labels = draftSvgRef.current.querySelectorAll<SVGTextElement>("text[data-single-text],text[data-mtext]");
        for (let i = labels.length - 1; i >= 0; --i) {
          const label = labels[i];
          const matrix = label.getScreenCTM();
          if (!matrix) continue;
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
          const box = label.getBBox();
          if (p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height) {
            setSelectedDrawnIndex(Number(label.dataset.singleText ?? label.dataset.mtext));
            return;
          }
        }
      }
      if (dxfTool) {
        pickAt({ x: sp.x / STAGE_W, y: sp.y / STAGE_H });
      } else if (draftPicking) {
        addPointAt(sp, pickDraft(draftPicking, draftPointAt(e.clientX, e.clientY), 8 / (engineeringUnit ? zoom : 1)));
      }
      return;
    }
    if (draft) return;
    if (SMART_MODES.includes(toolMode)) {
      setSelectedPinId(null);
      runSmart(toolMode as SmartMode, { x: Math.max(0, Math.min(1, sp.x / STAGE_W)), y: Math.max(0, Math.min(1, sp.y / STAGE_H)) });
      return;
    }
    const draftPoint = draftPointAt(e.clientX, e.clientY);
    if (isConnectionTool(toolMode)) {
      const index = draftPicking ? pickDraft(draftPicking, draftPoint, 8 / (engineeringUnit ? zoom : 1)) : -1;
      const entity = drawnElements[index];
      if (!entity?.id || (entity.type !== "line" && !(toolMode === "join" && entity.type === "polyline"))) {
        setConnectionError(tr(toolMode === "join" ? "اختر خطًا أو خطًا متعددًا مفتوحًا." : "اختر خطًا مستقيمًا."));
        return;
      }
      const point = { x: draftPoint.x / draftWidth, y: draftPoint.y / draftHeight };
      if (toolMode !== "break" && !connectionPick) {
        setConnectionPick({ id: entity.id, point });
        setSelectedDrawnIndex(index);
        setConnectionError("");
        return;
      }
      let command: PrecisionEdit;
      if (toolMode === "break") {
        const snapped = resolvePoint(sp, draftPoint);
        command = { type: toolMode, targetId: entity.id, pick: snapped.kind ? { x: snapped.p.x / STAGE_W, y: snapped.p.y / STAGE_H } : point };
      }
      else {
        const first = connectionPick!;
        if (toolMode === "join") command = { type: toolMode, firstId: first.id, secondId: entity.id };
        else {
          const size = parseDrawingNumber(connectionSize);
          if (size === null || size <= 0) { setConnectionError(tr("أدخل قيمة موجبة صالحة.")); return; }
          command = { type: toolMode, firstId: first.id, secondId: entity.id, firstPick: first.point, secondPick: point, size };
        }
      }
      if (!onPrecisionEdit(command)) {
        setConnectionError(tr(toolMode === "join" ? "اختر عنصرين على الطبقة نفسها لهما طرف مشترك واحد."
          : toolMode === "break" ? "انقر داخل الخط بعيدًا عن طرفيه."
          : "اختر خطين متقاطعين على الطبقة نفسها وقيمة تتسع لها الزاوية."));
        return;
      }
      setSelectedDrawnIndex(null);
      setConnectionPick(undefined);
      setConnectionError("");
      return;
    }
    if (toolMode === "trim" || toolMode === "extend") {
      const index = draftPicking ? pickDraft(draftPicking, draftPoint, 8 / (engineeringUnit ? zoom : 1)) : -1;
      const line = drawnElements[index];
      if (line?.type !== "line" || !line.id || line.id === boundaryId) { setBoundaryError(true); return; }
      if (!boundaryId) {
        setBoundaryId(line.id);
        setSelectedDrawnIndex(index);
        setBoundaryError(false);
        return;
      }
      setBoundaryError(!onPrecisionEdit({ type: toolMode, boundaryId, targetId: line.id, pick: { x: draftPoint.x / draftWidth, y: draftPoint.y / draftHeight } }));
      return;
    }
    if (draftPicking && toolMode === "erase") {
      const index = pickDraft(draftPicking, draftPoint, 8 / (engineeringUnit ? zoom : 1));
      if (index >= 0) applyErase(index);
      return;
    }
    addPointAt(resolvePoint(sp, draftPoint).p);
  };

  /** Adds a measuring point (stage px, already snapped). */
  const addPointAt = (p: DimensionPoint, hitIndex?: number) => {
    if (draft || pendingCalibPts) return;
    // 0..1 of the stage
    const normX = engineeringUnit ? p.x / STAGE_W : Math.max(0, Math.min(1, p.x / STAGE_W));
    const normY = engineeringUnit ? p.y / STAGE_H : Math.max(0, Math.min(1, p.y / STAGE_H));
    if(hatchTool){
      if(!engineeringUnit){setNote(tr("اختر وحدة الرسم أولاً"));return;}
      const index=draftPicking?pickDraft(draftPicking,p,8/viewRef.current.zoom,false,
        i=>["circle","rect","polyline"].includes(drawnElements[i].type)):-1;
      const id=drawnElements[index]?.id;
      if(!id){setNote(tr("انقر محيط دائرة أو مستطيل أو مسار مغلق"));return;}
      setHatchIds(prev=>{
        const next=new Set(prev);
        if(next.has(id)) next.delete(id);else next.add(id);
        return next;
      });
      return;
    }
    if(blockTool){
      if(!engineeringUnit){setNote(tr("اختر وحدة الرسم أولاً"));return;}
      const base={x:normX,y:normY};
      if(toolMode==="block"){
        const selected=visibleDrawnElements.filter(el=>windowIds.size?el.id && windowIds.has(el.id):el===drawnElements[selectedDrawnIndex??-1]);
        const def=makeBlock(blockName,selected,base);
        if(!def || !onDefineBlock(def)){setNote(tr("تحقق من الاسم والتحديد وحدود التداخل"));return;}
        setBlockChoice(def.name);setBlockName("");setSelectedDrawnIndex(null);
        pickTool("insert");return;
      }
      const item=chosenBlock && blockInstance(chosenBlock.name,base,Number(blockScale),Number(blockRotation));
      if(!item || !blockRotation.trim() || !validBlocks(definitions??[],[...drawnElements,item])){
        setNote(tr("تحقق من البلوك والمقياس والدوران وحدود الرسم"));return;
      }
      setDrawnElements(prev=>[...prev,item]);pickTool("select");setSelectedDrawnIndex(null);return;
    }
    if (dimensionTool) {
      if (!engineeringUnit) { setNote(tr("حدد وحدة الرسم لاستخدام الإدخال الرقمي.")); return; }
      const at={x:normX,y:normY,endpoint:p.endpoint};
      if (dimensionTool==="dimAngular") {
        if(angleReady){
          const item=placeAngular(angleSources,at,dimPrecision,dimStyle);
          if(!item){setNote(tr("اختر موضعاً بعيداً عن الرأس"));return;}
          setDrawnElements(prev=>[...prev,item]);
          setActivePoints([]);setHover(null);setPreviewPt(null);return;
        }
        const index=draftPicking?pickDraft(draftPicking,p,8/viewRef.current.zoom,false,i=>{
          const el=drawnElements[i];
          return el.type==="line" ? el.id!==angleSources[0]?.id : !angleSources.length && el.type==="arc";
        }):-1;
        const source=drawnElements[index];
        if(!source?.id){setNote(tr(angleSources.length?"اختر خطاً ثانياً غير موازٍ":"اختر خطاً أو قوساً ظاهراً"));return;}
        const candidates=[...angleSources,source];
        if((source.type==="arc" || angleSources.length) &&
          ![at,{x:at.x+.01,y:at.y}].some(pos=>placeAngular(candidates,pos,dimPrecision,dimStyle))){
          setNote(tr("تعذر قياس الزاوية، تحقق من المراجع"));return;
        }
        setActivePoints([...activePoints,{...at,curveId:source.id}]);setHover(null);return;
      }
      if (dimensionTool==="dimRadius" || dimensionTool==="dimDiameter") {
        if (!activePoints.length) {
          const index=draftPicking ? pickDraft(draftPicking,p,8/viewRef.current.zoom,true) : -1;
          const curve=drawnElements[index];
          if (!curve?.id || !placeRadial(dimensionTool,curve,at,at,dimPrecision,dimStyle)) {
            setNote(tr("اختر محيط دائرة أو قوس ظاهر")); return;
          }
          setActivePoints([{x:normX,y:normY,curveId:curve.id}]);
          setHover(null);
          return;
        }
        const item=placeRadial(dimensionTool,radialSource,activePoints[0],{x:normX,y:normY},dimPrecision,dimStyle);
        if (item) setDrawnElements(prev=>[...prev,item]);
        else setNote(tr("أعد اختيار المنحنى بعد التعديل"));
        setActivePoints([]);setHover(null);setPreviewPt(null);return;
      }
      if (activePoints.length<2) {
        if (activePoints.length && Math.hypot(normX-activePoints[0].x,normY-activePoints[0].y)<1e-12) {
          setNote(tr("اختر نقطتين مختلفتين")); return;
        }
        setActivePoints([...activePoints,at]); setPreviewPt(null); return;
      }
      const item=placeDimension(dimensionTool,activePoints,at,dimPrecision,dimStyle,dimAxis);
      if (!item) { setNote(tr("إسقاط صفري")); return; }
      setDrawnElements(prev=>[...prev,item]);
      setActivePoints([]); setPreviewPt(null); setHover(null); return;
    }

    if (toolMode === "point") {
      const pageX = Math.max(0, Math.min(1, (p.x - imgOx) / imgW));
      const pageY = Math.max(0, Math.min(1, (p.y - imgOy) / imgH));
      const coordinates = engineeringUnit
        ? { ...stageToEngineering({ x: normX, y: normY }, engineeringUnit), unit: unitLabel(engineeringUnit) }
        : dxfTool
        ? { ...dxfTool.toWorld(p.x, p.y), unit: UNIT_LABEL[drawingUnitCode() ?? 0] || td("وحدة الرسم") }
        : sheet.fileType === "pdf" && sheet.pdfVector
          ? { x: pageX * sheet.pdfVector.pageWidthPt, y: pageY * sheet.pdfVector.pageHeightPt, unit: "pt" }
          : { x: pageX * imgW, y: pageY * imgH, unit: "px" };
      onAddMeasurementPin({
        id: `pin-${Date.now()}`,
        sheetId: sheet.id,
        type: "point",
        label: tr("إحداثيات"),
        color: "#2563eb",
        points: [{ x: normX, y: normY }],
        calculatedValue: 0,
        unit: coordinates.unit,
        coordinates,
        pageNumber: sheet.fileType === "pdf" ? pageNumber : undefined,
      });
      setSelectedPinId(null);
      setActivePoints([]);
      setPreviewPt(null);
      return;
    }

    if (toolMode === "calibrate") {
      const nextPoints = [...activePoints, { x: normX, y: normY }];
      if (nextPoints.length === 2) {
        setPendingCalibPts(nextPoints);
        setActivePoints([]);
      } else {
        setActivePoints(nextPoints);
      }
      setPreviewPt(null);
      return;
    }

    // Click-to-select drawn elements
    if (toolMode === "select" && drawnElements.length > 0) {
      let found = hitIndex ?? -1;
      for (let i = hitIndex === undefined ? drawnElements.length - 1 : -1; i >= 0; i--) {
        const el = drawnElements[i];
        if (el.type === "line") {
          const ax = el.points[0].x, ay = el.points[0].y;
          const bx = el.points[1].x, by = el.points[1].y;
          const dx = bx - ax, dy = by - ay;
          const t = Math.max(0, Math.min(1, ((normX - ax) * dx + (normY - ay) * dy) / (dx * dx + dy * dy || 1)));
          const px = ax + t * dx, py = ay + t * dy;
          const d = Math.hypot(normX - px, normY - py);
          if (d < 0.02) { found = i; break; }
        } else if (el.type === "rect") {
          const x1 = Math.min(el.points[0].x, el.points[1].x);
          const y1 = Math.min(el.points[0].y, el.points[1].y);
          const x2 = Math.max(el.points[0].x, el.points[1].x);
          const y2 = Math.max(el.points[0].y, el.points[1].y);
          if (normX >= x1 - 0.02 && normX <= x2 + 0.02 && normY >= y1 - 0.02 && normY <= y2 + 0.02) {
            // check if near border
            const nearBorder = normX <= x1 + 0.02 || normX >= x2 - 0.02 || normY <= y1 + 0.02 || normY >= y2 - 0.02;
            if (nearBorder) { found = i; break; }
          }
        } else if (el.type === "circle") {
          const r = Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y);
          const d = Math.abs(Math.hypot(normX - el.points[0].x, normY - el.points[0].y) - r);
          if (d < 0.02) { found = i; break; }
        } else if (el.type === "dimLinear" && el.points.length >= 2) {
          const ax = el.points[0].x, ay = el.points[0].y;
          const bx = el.points[1].x, by = el.points[1].y;
          const ddx = bx - ax, ddy = by - ay;
          const t = Math.max(0, Math.min(1, ((normX - ax) * ddx + (normY - ay) * ddy) / (ddx * ddx + ddy * ddy || 1)));
          const px = ax + t * ddx, py = ay + t * ddy;
          if (Math.hypot(normX - px, normY - py) < 0.03) { found = i; break; }
        } else if (el.type === "mtext" && el.points.length >= 1) {
          if (Math.hypot(normX - el.points[0].x, normY - el.points[0].y) < 0.03) { found = i; break; }
        } else if (el.type === "leader" && el.points.length >= 2) {
          const ax = el.points[0].x, ay = el.points[0].y;
          const bx = el.points[1].x, by = el.points[1].y;
          const ddx = bx - ax, ddy = by - ay;
          const t = Math.max(0, Math.min(1, ((normX - ax) * ddx + (normY - ay) * ddy) / (ddx * ddx + ddy * ddy || 1)));
          const px = ax + t * ddx, py = ay + t * ddy;
          if (Math.hypot(normX - px, normY - py) < 0.03) { found = i; break; }
        }
      }
      if (found >= 0) {
        setSelectedDrawnIndex(found);
        if (isTemporaryDrawing && pendingModify && pendingModify !== "offset") {
          const mode = pendingModify;
          setPendingModify(null);
          startNativeTransform(mode, found);
          return;
        }
        if (pendingModify === "move") { setPendingModify(null); setShowMoveDialog(true); return; }
        if (pendingModify === "copy") { setPendingModify(null); setShowCopyDialog(true); return; }
        if (pendingModify === "rotate") { setPendingModify(null); setShowRotateDialog(true); return; }
        if (pendingModify === "scale") { setPendingModify(null); setShowScaleDialog(true); return; }
        if (pendingModify === "mirror") { setPendingModify(null); pickTool("mirror"); setActivePoints([]); return; }
        if (pendingModify === "erase") { setPendingModify(null); applyErase(found); return; }
        if (pendingModify === "offset") { setPendingModify(null); beginOffset(found); return; }
        return;
      }
      setSelectedDrawnIndex(null);
    }

    if (toolMode === "drawLine" || toolMode === "drawRect" || toolMode === "drawCircle") {
      setSelectedPinId(null);
      if (activePoints.length === 0) {
        setActivePoints([{ x: normX, y: normY }]);
      } else if (activePoints.length === 1) {
        const start = activePoints[0];
        const end = { x: normX, y: normY };
        if (toolMode === "drawLine") {
          if (!onCreateLine(start, end)) {
            onNote?.(tr("اختر نقطتين مختلفتين لرسم الخط."));
            return;
          }
        } else {
          const element: DrawnElement = { type: toolMode === "drawRect" ? "rect" : "circle", points: [start, end], color: "#0d9488" };
          setDrawnElements((prev) => [...prev, element]);
        }
        setActivePoints([]);
      }
      setPreviewPt(null);
      return;
    }

    if (toolMode === "drawArc" || toolMode === "drawEllipse") {
      setSelectedPinId(null);
      if (activePoints.length === 0) {
        setActivePoints([{ x: normX, y: normY }]);
      } else if (activePoints.length === 1) {
        setActivePoints((prev) => [...prev, { x: normX, y: normY }]);
      } else if (activePoints.length === 2) {
        const pts = [activePoints[0], activePoints[1], { x: normX, y: normY }];
        const newEl = { type: toolMode === "drawArc" ? "arc" as const : "ellipse" as const, points: pts, color: "#0d9488" };
        setDrawnElements((prev) => [...prev, newEl]);
        setActivePoints([]);
      }
      setPreviewPt(null);
      return;
    }

    if (toolMode === "mirror") {
      setSelectedPinId(null);
      const nextPoints = [...activePoints, { x: normX, y: normY }];
      setActivePoints(nextPoints);
      setPreviewPt(null);
      if (nextPoints.length >= 2) {
        applyMirror(nextPoints[0], nextPoints[1]);
        setActivePoints([]);
      }
      return;
    }

    if (toolMode === "erase" && drawnElements.length > 0) {
      setSelectedPinId(null);
      let found = -1;
      for (let i = drawnElements.length - 1; i >= 0; i--) {
        const el = drawnElements[i];
        let hit = false;
        if (el.type === "line") {
          const ax = el.points[0].x, ay = el.points[0].y;
          const bx = el.points[1].x, by = el.points[1].y;
          const dx = bx - ax, dy = by - ay;
          const t = Math.max(0, Math.min(1, ((normX - ax) * dx + (normY - ay) * dy) / (dx * dx + dy * dy || 1)));
          const px = ax + t * dx, py = ay + t * dy;
          if (Math.hypot(normX - px, normY - py) < 0.02) hit = true;
        } else if (el.type === "rect") {
          const x1 = Math.min(el.points[0].x, el.points[1].x);
          const y1 = Math.min(el.points[0].y, el.points[1].y);
          const x2 = Math.max(el.points[0].x, el.points[1].x);
          const y2 = Math.max(el.points[0].y, el.points[1].y);
          if (normX >= x1 - 0.02 && normX <= x2 + 0.02 && normY >= y1 - 0.02 && normY <= y2 + 0.02) {
            const nearBorder = normX <= x1 + 0.02 || normX >= x2 - 0.02 || normY <= y1 + 0.02 || normY >= y2 - 0.02;
            if (nearBorder) hit = true;
          }
        } else if (el.type === "circle") {
          const r = Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y);
          if (Math.abs(Math.hypot(normX - el.points[0].x, normY - el.points[0].y) - r) < 0.02) hit = true;
        } else if (el.type === "arc") {
          const cx = el.points[0].x;
          const cy = el.points[0].y;
          const r = Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y);
          if (Math.abs(Math.hypot(normX - cx, normY - cy) - r) < 0.02) hit = true;
        } else if (el.type === "ellipse") {
          const cx = el.points[0].x;
          const cy = el.points[0].y;
          const rx = Math.abs(el.points[1].x - el.points[0].x);
          const ry = Math.abs(el.points[2].y - el.points[0].y);
          const d = Math.hypot((normX - cx) / rx, (normY - cy) / ry);
          if (Math.abs(d - 1) < 0.02) hit = true;
        } else if (el.type === "polyline") {
          for (let j = 1; j < el.points.length; j++) {
            const ax = el.points[j - 1].x, ay = el.points[j - 1].y;
            const bx = el.points[j].x, by = el.points[j].y;
            const ddx = bx - ax, ddy = by - ay;
            const t = Math.max(0, Math.min(1, ((normX - ax) * ddx + (normY - ay) * ddy) / (ddx * ddx + ddy * ddy || 1)));
            const px = ax + t * ddx, py = ay + t * ddy;
            if (Math.hypot(normX - px, normY - py) < 0.02) { hit = true; break; }
          }
        } else if (el.type === "dimLinear" && el.points.length >= 2) {
          const ax = el.points[0].x, ay = el.points[0].y;
          const bx = el.points[1].x, by = el.points[1].y;
          const ddx = bx - ax, ddy = by - ay;
          const t = Math.max(0, Math.min(1, ((normX - ax) * ddx + (normY - ay) * ddy) / (ddx * ddx + ddy * ddy || 1)));
          const px = ax + t * ddx, py = ay + t * ddy;
          if (Math.hypot(normX - px, normY - py) < 0.03) hit = true;
        } else if (el.type === "mtext" && el.points.length >= 1) {
          if (Math.hypot(normX - el.points[0].x, normY - el.points[0].y) < 0.03) hit = true;
        } else if (el.type === "leader" && el.points.length >= 2) {
          const ax = el.points[0].x, ay = el.points[0].y;
          const bx = el.points[1].x, by = el.points[1].y;
          const ddx = bx - ax, ddy = by - ay;
          const t = Math.max(0, Math.min(1, ((normX - ax) * ddx + (normY - ay) * ddy) / (ddx * ddx + ddy * ddy || 1)));
          const px = ax + t * ddx, py = ay + t * ddy;
          if (Math.hypot(normX - px, normY - py) < 0.03) hit = true;
        }
        if (hit) { found = i; break; }
      }
      if (found >= 0) {
        setSelectedDrawnIndex(found);
        applyErase();
      }
      return;
    }

    if (toolMode === "drawPolyline") {
      setSelectedPinId(null);
      setActivePoints((prev) => [...prev, { x: normX, y: normY }]);
      setPreviewPt(null);
      return;
    }

    if (toolMode === "dimLinear") {
      setSelectedPinId(null);
      if (activePoints.length === 0) {
        setActivePoints([{ x: normX, y: normY }]);
        setDimText("");
        setPreviewPt(null);
        return;
      }
      const p0 = activePoints[0], p1 = { x: normX, y: normY };
      const lenM = Math.hypot((p1.x - p0.x) * STAGE_W, (p1.y - p0.y) * STAGE_H) * metersPerPixel;
      const nativeVal = valueToNative("length", lenM);
      const unit = nativeUnitLabel("length");
      const newEl = { type: "dimLinear" as const, points: [p0, p1], color: "#0d9488", text: `${nativeVal.toFixed(2)} ${unit}` };
      setDrawnElements((prev) => [...prev, newEl]);
      setActivePoints([]);
      setDimText("");
      setPreviewPt(null);
      return;
    }

    if (toolMode === "numberText") {
      if (!isTemporaryDrawing || sequenceError || !Number.isFinite(normX) || !Number.isFinite(normY)) return;
      const label:DrawnElement={type:"mtext",points:[{x:normX,y:normY}],color:"#0d9488",text:sequenceLabel,textStyle:sequenceStyle};
      setDrawnElements(prev=>[...prev,label]);
      setNextTextNumber(String(Number(sequenceNumber)+1).padStart(sequenceNumber.length,"0"));
      return;
    }
    if (toolMode === "singleText") {
      setEditingText({type:"mtext", points:[{x:normX,y:normY}], color:"#0d9488"});
      return;
    }
    if (toolMode === "mtext") {
      setSelectedPinId(null);
      if (isTemporaryDrawing) {
        setEditingText({type:"mtext",points:[{x:normX,y:normY}],color:"#0d9488",
          textStyle:{height:16,angle:0,align:"left",paragraph:{width:240,spacing:1.5}}});
        return;
      }
      const newEl = { type: "mtext" as const, points: [{ x: normX, y: normY }], color: "#0d9488", text: dimText.trim() || tr("نص") };
      setDrawnElements((prev) => [...prev, newEl]);
      setDimText("");
      setPreviewPt(null);
      return;
    }

    if (toolMode === "leader") {
      setSelectedPinId(null);
      if (activePoints.length === 0) {
        setActivePoints([{ x: normX, y: normY }]);
        setDimText("");
        setPreviewPt(null);
        return;
      }
      const newEl = { type: "leader" as const, points: [activePoints[0], { x: normX, y: normY }], color: "#0d9488", text: dimText.trim() || tr("ملاحظة") };
      setDrawnElements((prev) => [...prev, newEl]);
      setActivePoints([]);
      setDimText("");
      setPreviewPt(null);
      return;
    }

    if (toolMode === "dimAligned") {
      setSelectedPinId(null);
      if (activePoints.length === 0) {
        setActivePoints([{ x: normX, y: normY }]);
        setDimText("");
        setPreviewPt(null);
        return;
      }
      const p0 = activePoints[0], p1 = { x: normX, y: normY };
      const lenM = Math.hypot((p1.x - p0.x) * STAGE_W, (p1.y - p0.y) * STAGE_H) * metersPerPixel;
      const nativeVal = valueToNative("length", lenM);
      const unit = nativeUnitLabel("length");
      const newEl = { type: "dimAligned" as const, points: [p0, p1], color: "#0d9488", text: `${nativeVal.toFixed(2)} ${unit}` };
      setDrawnElements((prev) => [...prev, newEl]);
      setActivePoints([]);
      setDimText("");
      setPreviewPt(null);
      return;
    }

    if (toolMode === "dimDiameter") {
      setSelectedPinId(null);
      if (activePoints.length === 0) {
        setActivePoints([{ x: normX, y: normY }]);
        setDimText("");
        setPreviewPt(null);
        return;
      }
      const c = activePoints[0], e = { x: normX, y: normY };
      const r = Math.hypot((e.x - c.x) * STAGE_W, (e.y - c.y) * STAGE_H) * metersPerPixel;
      const d = 2 * r;
      const nativeVal = valueToNative("length", d);
      const unit = nativeUnitLabel("length");
      const newEl = { type: "dimDiameter" as const, points: [c, e], color: "#0d9488", text: `Ø${nativeVal.toFixed(2)} ${unit}` };
      setDrawnElements((prev) => [...prev, newEl]);
      setActivePoints([]);
      setDimText("");
      setPreviewPt(null);
      return;
    }

    if (toolMode === "dimArc") {
      setSelectedPinId(null);
      if (activePoints.length < 3) {
        setActivePoints((prev) => [...prev, { x: normX, y: normY }]);
        setPreviewPt(null);
        return;
      }
      const p0 = activePoints[0], p1 = activePoints[1], p2 = activePoints[2];
      const r = Math.hypot((p1.x - p0.x) * STAGE_W, (p1.y - p0.y) * STAGE_H);
      const start = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const end = Math.atan2(p2.y - p0.y, p2.x - p0.x);
      let sweep = end - start;
      while (sweep < 0) sweep += 2 * Math.PI;
      while (sweep > 2 * Math.PI) sweep -= 2 * Math.PI;
      const arcLenM = (r * sweep / STAGE_W) * metersPerPixel;
      const nativeVal = valueToNative("length", arcLenM);
      const unit = nativeUnitLabel("length");
      const newEl = { type: "dimArc" as const, points: [p0, p1, p2], color: "#0d9488", text: `${nativeVal.toFixed(2)} ${unit}` };
      setDrawnElements((prev) => [...prev, newEl]);
      setActivePoints([]);
      setDimText("");
      setPreviewPt(null);
      return;
    }

    if (toolMode === "dimRadius") {
      setSelectedPinId(null);
      if (activePoints.length === 0) {
        setActivePoints([{ x: normX, y: normY }]);
        setDimText("");
        setPreviewPt(null);
        return;
      }
      const c = activePoints[0], e = { x: normX, y: normY };
      const r = Math.hypot((e.x - c.x) * STAGE_W, (e.y - c.y) * STAGE_H) * metersPerPixel;
      const nativeVal = valueToNative("length", r);
      const unit = nativeUnitLabel("length");
      const newEl = { type: "dimRadius" as const, points: [c, e], color: "#0d9488", text: `${nativeVal.toFixed(2)} ${unit}` };
      setDrawnElements((prev) => [...prev, newEl]);
      setActivePoints([]);
      setDimText("");
      setPreviewPt(null);
      return;
    }

    if (toolMode === "info") {
      setSelectedPinId(null);
      let found = -1;
      for (let i = drawnElements.length - 1; i >= 0; i--) {
        const el = drawnElements[i];
        if (hiddenDraftLayers.has(el.layerId ?? "0")) continue;
        let hit = false;
        if (el.type === "line" || el.type === "dimLinear" || el.type === "dimAligned" || el.type === "dimDiameter") {
          const ax = el.points[0].x, ay = el.points[0].y;
          const bx = el.points[1].x, by = el.points[1].y;
          const ddx = bx - ax, ddy = by - ay;
          const t = Math.max(0, Math.min(1, ((normX - ax) * ddx + (normY - ay) * ddy) / (ddx * ddx + ddy * ddy || 1)));
          const px = ax + t * ddx, py = ay + t * ddy;
          if (Math.hypot(normX - px, normY - py) < 0.03) { hit = true; }
        } else if (el.type === "circle") {
          const r = Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y);
          if (Math.abs(Math.hypot(normX - el.points[0].x, normY - el.points[0].y) - r) < 0.02) hit = true;
        } else if (el.type === "arc") {
          const cx = el.points[0].x, cy = el.points[0].y;
          const r = Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y);
          if (Math.abs(Math.hypot(normX - cx, normY - cy) - r) < 0.02) hit = true;
        } else if (el.type === "rect") {
          const x1 = Math.min(el.points[0].x, el.points[1].x);
          const y1 = Math.min(el.points[0].y, el.points[1].y);
          const x2 = Math.max(el.points[0].x, el.points[1].x);
          const y2 = Math.max(el.points[0].y, el.points[1].y);
          if (normX >= x1 - 0.02 && normX <= x2 + 0.02 && normY >= y1 - 0.02 && normY <= y2 + 0.02) hit = true;
        } else if (el.type === "dimRadius" || el.type === "dimArc") {
          const cx = el.points[0].x, cy = el.points[0].y;
          const r = Math.hypot(el.points[1].x - el.points[0].x, el.points[1].y - el.points[0].y);
          if (Math.abs(Math.hypot(normX - cx, normY - cy) - r) < 0.02) hit = true;
        } else if (el.type === "mtext" && el.points.length >= 1) {
          if (Math.hypot(normX - el.points[0].x, normY - el.points[0].y) < 0.03) hit = true;
        } else if (el.type === "leader" && el.points.length >= 2) {
          const ax = el.points[0].x, ay = el.points[0].y;
          const bx = el.points[1].x, by = el.points[1].y;
          const ddx = bx - ax, ddy = by - ay;
          const t = Math.max(0, Math.min(1, ((normX - ax) * ddx + (normY - ay) * ddy) / (ddx * ddx + ddy * ddy || 1)));
          const px = ax + t * ddx, py = ay + t * ddy;
          if (Math.hypot(normX - px, normY - py) < 0.03) hit = true;
        } else if (el.type === "ellipse") {
          const cx = el.points[0].x, cy = el.points[0].y;
          const rx = Math.abs(el.points[1].x - el.points[0].x);
          const ry = Math.abs(el.points[2].y - el.points[0].y);
          const d = Math.hypot((normX - cx) / rx, (normY - cy) / ry);
          if (Math.abs(d - 1) < 0.02) hit = true;
        } else if (el.type === "polyline") {
          for (let j = 1; j < el.points.length; j++) {
            const ax = el.points[j - 1].x, ay = el.points[j - 1].y;
            const bx = el.points[j].x, by = el.points[j].y;
            const ddx = bx - ax, ddy = by - ay;
            const t = Math.max(0, Math.min(1, ((normX - ax) * ddx + (normY - ay) * ddy) / (ddx * ddx + ddy * ddy || 1)));
            const px = ax + t * ddx, py = ay + t * ddy;
            if (Math.hypot(normX - px, normY - py) < 0.02) { hit = true; break; }
          }
        }
        if (hit) { found = i; break; }
      }
      setSelectedDrawnIndex(found >= 0 ? found : null);
      setToolMode("select");
      setPreviewPt(null);
      return;
    }

    if (toolMode === "count" || toolMode === "length" || toolMode === "area" || toolMode === "angle" || toolMode === "radius") {
      setSelectedPinId(null);
      if (toolMode === "length" && activePoints.length >= 1) {
        const points = [...activePoints, { x: normX, y: normY }];
        setActivePoints(points);
        setPreviewPt(null);
        finishMeasure(points);
        return;
      }
      setActivePoints((prev) => [...prev, { x: normX, y: normY }]);
      if (toolMode === "area") setActiveBulges((prev) => [...prev, 0]);
      setPreviewPt(null);
      return;
    }
  };

  const undoDraw = () => {
    if (!canUndoDrawing) return;
    onUndoDrawing();
    setActiveGrip(undefined);
    setSelectedDrawnIndex(null);
    setWindowIds(new Set());
    setBoundaryId(undefined);
    setBoundaryError(false);
    setConnectionPick(undefined);
    setConnectionError("");
  };

  const explodeSelection=()=>{
    const ids=new Set(windowIds);
    if(!ids.size && selectedDrawnIndex!==null){
      const id=drawnElements[selectedDrawnIndex]?.id;
      if(id) ids.add(id);
    }
    const selected=visibleDrawnElements.filter(e=>e.type==="insert" && e.id && ids.has(e.id));
    if(!selected.length){onNote?.(tr("حدّد بلوكاً ظاهراً أو أكثر أولاً"));return;}
    if(!onExplodeBlocks(ids)){onNote?.(tr("تعذر التفكيك ضمن حدود الرسم والحفظ، لم يتغير المخطط"));return;}
    pickTool("select");
    setSelectedDrawnIndex(null);
    onNote?.(tr("تم تفكيك {0} من البلوكات",[selected.length]));
  };

  const transformSelection = (command: DrawingTransform, index = selectedDrawnIndex) => {
    const ids = new Set(windowIds);
    const single = index === null ? undefined : drawnElements[index]?.id;
    if (single) ids.add(single);
    if (!onModifyDrawing(ids, command)) return false;
    setActiveGrip(undefined);
    setHover(null);
    if (command.type === "erase") {
      setSelectedDrawnIndex(null);
      setWindowIds(new Set());
      setToolMode("select");
    }
    return true;
  };

  const startNativeTransform = (mode: DrawingTransformMode, index = selectedDrawnIndex) => {
    if (index === null && !windowCount) {
      pickTool("select");
      setPendingModify(mode);
      onNote?.(tr("حدد العناصر التي تريد تعديلها."));
      return;
    }
    if (mode === "erase") transformSelection({ type: "erase" }, index);
    else setTransformMode(mode);
  };

  const moveDrawnBy = (dx: number, dy: number) => {
    if (selectedDrawnIndex === null) return;
    const el = drawnElements[selectedDrawnIndex];
    const moved = toDrawnElement(applyModifyToEntity(toCadEntity(el), "move", { dx, dy })[0], el.color, el.text);
    setDrawnElements((prev) => prev.map((e, i) => (i === selectedDrawnIndex ? { ...moved, id: e.id } : e)));
  };

  const applyCopy = () => {
    const dx = parseFloat(copyDx) || 0;
    const dy = parseFloat(copyDy) || 0;
    if (selectedDrawnIndex === null) return;
    const el = drawnElements[selectedDrawnIndex];
    const copy = toDrawnElement(applyModifyToEntity(toCadEntity(el), "copy", { dx, dy })[1], el.color, el.text);
    setDrawnElements((prev) => [...prev, copy]);
    const newIndex = drawnElements.length;
    setSelectedDrawnIndex(newIndex);
    setShowCopyDialog(false);
    setCopyDx("0");
    setCopyDy("0");
  };

  const beginBoundary = (mode: BoundaryOperation) => {
    const selected = selectedDrawnIndex === null ? undefined : drawnElements[selectedDrawnIndex];
    pickTool(mode);
    setBoundaryId(selected?.type === "line" && !hiddenDraftLayers.has(selected.layerId ?? "0") ? selected.id : undefined);
  };

  const beginOffset = (index = selectedDrawnIndex) => {
    if (index === null) {
      pickTool("select");
      setPendingModify("offset");
      onNote?.(tr("اضغط على العنصر المراد إزاحته موازياً"));
      return;
    }
    const entity = drawnElements[index];
    if (isTemporaryDrawing && (!entity || !["line", "circle", "arc"].includes(entity.type))) {
      onNote?.(tr("تدعم الإزاحة الخط والدائرة والقوس."));
      return;
    }
    setOffsetError(false);
    setShowOffsetDialog(true);
  };

  const applyOffset = () => {
    const distance = parseDrawingNumber(offsetDistance);
    if (selectedDrawnIndex === null) return;
    const el = drawnElements[selectedDrawnIndex];
    if (isTemporaryDrawing) {
      if (distance === null || !el?.id || !onPrecisionEdit({ type: "offset", targetId: el.id, distance })) {
        setOffsetError(true);
        return;
      }
    } else {
      const offsetted = toDrawnElement(applyModifyToEntity(toCadEntity(el), "offset", { offsetDist: distance ?? 0 })[1], el.color, el.text);
      setDrawnElements((prev) => [...prev, offsetted]);
    }
    setShowOffsetDialog(false);
    setOffsetDistance("0");
  };

  const applyMove = () => {
    const dx = parseFloat(moveDx) || 0;
    const dy = parseFloat(moveDy) || 0;
    moveDrawnBy(dx, dy);
    setShowMoveDialog(false);
    setMoveDx("0");
    setMoveDy("0");
  };

  const centerOf = (el: { points: { x: number; y: number }[] }) => {
    const cx = el.points.reduce((s, p) => s + p.x, 0) / el.points.length;
    const cy = el.points.reduce((s, p) => s + p.y, 0) / el.points.length;
    return { x: cx, y: cy };
  };

  const rotatePoint = (p: { x: number; y: number }, c: { x: number; y: number }, angle: number) => {
    const co = Math.cos(angle);
    const si = Math.sin(angle);
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    return { x: c.x + dx * co - dy * si, y: c.y + dx * si + dy * co };
  };

  const scalePoint = (p: { x: number; y: number }, c: { x: number; y: number }, f: number) => ({
    x: c.x + (p.x - c.x) * f,
    y: c.y + (p.y - c.y) * f,
  });

  const reflectPoint = (p: { x: number; y: number }, p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const t = ((p.x - p1.x) * dx + (p.y - p1.y) * dy) / (dx * dx + dy * dy || 1);
    const proj = { x: p1.x + t * dx, y: p1.y + t * dy };
    return { x: 2 * proj.x - p.x, y: 2 * proj.y - p.y };
  };

  const applyRotate = (angleDeg: number) => {
    if (selectedDrawnIndex === null) return;
    const el = drawnElements[selectedDrawnIndex];
    const c = centerOf(el);
    const angle = (angleDeg * Math.PI) / 180;
    const rotated = { ...el, points: el.points.map((p) => rotatePoint(p, c, angle)) };
    setDrawnElements((prev) => prev.map((e, i) => (i === selectedDrawnIndex ? rotated : e)));
    setShowRotateDialog(false);
    setRotateAngle("0");
  };

  const applyScale = (factor: number) => {
    if (selectedDrawnIndex === null) return;
    const el = drawnElements[selectedDrawnIndex];
    const c = centerOf(el);
    const scaled = { ...el, points: el.points.map((p) => scalePoint(p, c, factor)) };
    setDrawnElements((prev) => prev.map((e, i) => (i === selectedDrawnIndex ? scaled : e)));
    setShowScaleDialog(false);
    setScaleFactor("1");
  };

  const applyMirror = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    if (selectedDrawnIndex === null) return;
    const el = drawnElements[selectedDrawnIndex];
    const mirrored = { ...el, points: el.points.map((p) => reflectPoint(p, p1, p2)) };
    setDrawnElements((prev) => prev.map((e, i) => (i === selectedDrawnIndex ? mirrored : e)));
    setToolMode("select");
    setActivePoints([]);
  };

  const applyErase = (index = selectedDrawnIndex) => {
    if (isTemporaryDrawing) { transformSelection({ type: "erase" }, index); return; }
    if (index === null) return;
    setDrawnElements((prev) => prev.filter((_, i) => i !== index));
    setSelectedDrawnIndex(null);
    setToolMode("select");
  };

  const exportCadEntitiesDxf = async () => {
    const unsupported=drawnElements.filter(({type})=>!["line","rect","circle","polyline","arc","ellipse","insert","hatch","mtext","dimLinear","dimAligned","dimRadius","dimDiameter","dimAngular"].includes(type));
    if (isTemporaryDrawing && unsupported.length) {
      onNote?.(tr("توقف تصدير DXF. عناصر غير مدعومة ({0})، الأنواع {1}",[unsupported.length,[...new Set(unsupported.map(e=>e.type))].join(", ")]));
      return;
    }
    const layers = drawingLayers && drawingLayers.layers.length > 1 ? drawingLayers.layers : undefined;
    if(isTemporaryDrawing && (definitions?.length || drawnElements.some(e=>e.type==="insert" || e.type==="hatch" || e.type==="mtext" || e.type.startsWith("dim")))){
      if(!engineeringUnit || !drawingLayers){onNote?.(tr("اختر وحدة الرسم أولاً"));return;}
      try {
        const {blockDxf}=await import("../cad/blockDxf");
        downloadDrawingDxf(blockDxf(drawnElements,definitions??[],drawingLayers.layers,engineeringUnit));
      } catch (error) {
        const invalidText=error instanceof Error && error.message==="dxf-text";
        const invalidDimension=error instanceof Error && error.message==="dxf-dimension";
        onNote?.(tr(invalidDimension
          ? "تعذر تصدير البعد إلى DXF. تحقق من مراجعه وقيمة القياس."
          : invalidText
          ? "تعذر تصدير النص إلى DXF. تحقق من خصائصه وأزل المحارف غير المدعومة."
          : "تعذر تصدير الرسم. تحقق من المراجع والهندسة وحدود حجم DXF."));
      }
      return;
    }
    const layerNames = new Map(layers?.map(({ id, name }) => [id, name]));
    const entities = drawnElements.map((el) => {
      if (!isTemporaryDrawing) return toCadEntity(el);
      const points = engineeringUnit ? el.points.map((point) => stageToEngineering(point, engineeringUnit))
        : el.points.map(({ x, y }) => ({ x, y: -y }));
      const entity = toCadEntity({ ...el, points });
      return { ...entity, layer: layerNames.get(el.layerId ?? "0") ?? entity.layer };
    });
    if (isTemporaryDrawing && entities.some((entity) =>
      ((entity.type === "circle" || entity.type === "arc") && !entity.radius) ||
      (entity.type === "ellipse" && !entity.axisRatio))) {
      onNote?.(tr("تحقق من الإحداثيات والأبعاد وحدود الشكل."));
      return;
    }
    const dxfText = buildDxfFromEntities(entities, engineeringUnit ? drawingUnitCode() : undefined, layers);
    downloadDrawingDxf(dxfText);
  };
  const downloadDrawingDxf=(dxfText:string)=>{
    const blob = new Blob([dxfText], { type: "application/dxf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(sheet.fileName || "drawing").replace(/\.[^.]+$/, "")}_cad.dxf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const redoDraw = () => {
    if (!canRedoDrawing) return;
    onRedoDrawing();
    setActiveGrip(undefined);
    setSelectedDrawnIndex(null);
    setWindowIds(new Set());
    setBoundaryId(undefined);
    setBoundaryError(false);
    setConnectionPick(undefined);
    setConnectionError("");
  };

  const pickTool = (mode: ToolMode) => {
    setNumericPanelClosed(false);
    if (mode === "calibrate" && engineeringUnit) {
      onNote?.(tr("يعتمد هذا المخطط على وحدة الرسم المحددة."));
      return;
    }
    if (mode === "dimsettings") { setShowDimensionSettings(true); return; }
    windowStart.current = null;
    setActiveGrip(undefined);
    setConnectionPick(undefined);
    setConnectionError("");
    if (isConnectionTool(mode)) setSelectedDrawnIndex(null);
    setBoundaryId(undefined);
    setBoundaryError(false);
    if(mode==="hatch"){
      if(!fillPitch) setFillPitch(pitchDefault);
      const single=selectedDrawnIndex===null?undefined:drawnElements[selectedDrawnIndex]?.id;
      setHatchIds(new Set(windowIds.size?windowIds:single?[single]:[]));
      setSelectedDrawnIndex(null);
    }
    if(mode!=="block") setWindowIds(new Set());
    if (mode === "windowSelect") setSelectedDrawnIndex(null);
    setToolMode(mode); setActivePoints([]); setActiveBulges([]); setDraft(null); setSelectedPinId(null); setSmart(null); setSmartMsg(""); setPicked(null);
    setHover(null); setTextDraft(null); setPreviewPt(null); setZoomWindow(null); setWindowSelect(null);
    if (mode !== "select") setPendingModify(null);
  };

  const commandMatches = (query: string, exact = false) => {
    const term = query.toLowerCase().trim();
    return cadCommands.filter(([name, alias, label]) =>
      [name, alias, label, tr(label), name === "rectang" ? "rectangle" : name === "pline" ? "polyline" : name]
        .some(value => exact ? value.toLowerCase() === term : value.toLowerCase().startsWith(term)));
  };
  const executeCommand = (cmd: string) => {
    const entry = isTemporaryDrawing && commandMatches(cmd, true)[0];
    const lower = entry ? entry[0] : cmd.toLowerCase().trim();
    const addHist = (c: string) => setCommandHistory((h) => [...h.filter((x) => x !== c), c]);
    const addOut = (msg: string) => setCommandOutput((o) => [...o.slice(-99), msg]);
    addHist(cmd);
    if (entry) {
      setShowCommandLine(false);
      setCommandInput("");
      setRibbon("view");
      if (lower==="explode"){explodeSelection();return;}
      if (entry[4]) { pickTool(entry[4]); return; }
    }
    if (isTemporaryDrawing && isConnectionTool(lower)) {
      setRibbon("view");
      pickTool(lower);
      return;
    }
    if (isTemporaryDrawing && (lower === "trim" || lower === "extend" || lower === "offset")) {
      setRibbon("view");
      if (lower === "offset") beginOffset();
      else beginBoundary(lower);
      return;
    }
    const transformCommands: readonly string[] = ["move", "copy", "rotate", "scale", "mirror", "erase"];
    if (isTemporaryDrawing && transformCommands.includes(lower)) {
      startNativeTransform(lower as DrawingTransformMode);
      return;
    }
    if (lower === "zoom" || lower === "z") { setRibbon("view"); addOut(tr("أمر ZOOM: استخدم عجلة الماوس أو زر تكبير/تصغير")); }
    else if (lower === "pan" || lower === "p") { setRibbon("view"); pickTool("select"); addOut(tr("أمر PAN: اضغط زر الماوس الأوسط أو Shift+سحب")); }
    else if (lower === "zoomwindow" || lower === "zw") { pickTool("zoomWindow"); addOut(tr("أمر ZOOMWINDOW: اسحب مستطيلاً للتكبير")); }
    else if (lower === "zoomextents" || lower === "ze" || lower === "fit") { fitView(); addOut(tr("أمر ZOOMEXTENTS: عرض الكل")); }
    else if (lower === "regen" || lower === "redraw") { regenView(); addOut(tr("إعادة توليد العرض: تم تحديث احتواء المخطط.")); }
    else if (lower === "snap") { toggleSnap(); addOut(tr("التقاط: {0}", [snapOn ? tr("إيقاف") : tr("تشغيل")])); }
    else if (lower === "ortho") { toggleOrtho(); addOut(tr("متعامد: {0}", [orthoOn ? tr("إيقاف") : tr("تشغيل")])); }
    else if (lower === "polar" && isTemporaryDrawing) togglePolar();
    else if (lower === "grid") { addOut(tr("أمر GRID: غير مدعوم في هذا الإصدار")); }
    else if (lower === "layer" || lower === "la") { setRibbon("view"); setShowLayersDropdown(true); addOut(tr("أمر LAYER: فتح لوحة الطبقات")); }
    else if (lower === "measure" || lower === "dist" || lower === "di") { setRibbon("measure"); pickTool("length"); addOut(tr("أمر DIST: قياس مسافة")); }
    else if (lower === "area") { setRibbon("measure"); pickTool("area"); addOut(tr("أمر AREA: قياس مساحة")); }
    else if (lower === "angle") { setRibbon("measure"); pickTool("angle"); addOut(tr("أمر ANGLE: قياس زاوية")); }
    else if (lower === "calibrate" || lower === "cal") { setRibbon("measure"); pickTool("calibrate"); addOut(tr("أمر CALIBRATE: معايرة المقياس")); }
    else if (lower === "properties" || lower === "pr" || lower === "props") { setShowProperties(!showProperties); addOut(tr("لوحة الخصائص: {0}", [showProperties ? tr("إخفاء") : tr("إظهار")])); }
    else if (lower === "entity" || lower === "ent") { setShowProperties(true); addOut(tr("حدد عنصراً من المخطط لعرض خصائصه.")); }
    else if (lower === "measurements" || lower === "meas") { setShowMeasurements(!showMeasurements); addOut(tr("لوحة القياسات: {0}", [showMeasurements ? tr("إخفاء") : tr("إظهار")])); }
    else if (lower === "coord" || lower === "coordinate") {
      const coordinates = coordRef.current?.textContent?.trim();
      addOut(coordinates && coordinates !== "X —  Y —" ? tr("إحداثيات المؤشر: {0}", [coordinates]) : tr("حرّك المؤشر على الرسم ثم أعد أمر COORD."));
    }
    else if (lower === "stats" || lower === "statistics") {
      if (dxfStats) { setRibbon("view"); setShowStatistics(true); addOut(tr("تم فتح إحصائيات المخطط.")); }
      else addOut(tr("الإحصائيات متاحة بعد تحميل ملف DXF."));
    }
    else if (lower === "status") { addOut(coordinator.summarizeState()); }
    else if (lower === "audit") { addOut(auditEngineeringContext(agentContext).map((finding) => `- ${finding.message}`).join("\n")); }
    else if (lower === "confirm") { coordinator.requestConfirmation("manual", { cmd }); addOut(tr("تم تسجيل طلب المراجعة؛ لم تُعدّل بيانات المشروع.")); }
    else if (lower === "pending") { const p = coordinator.getPendingChanges(); addOut(tr("تغييرات معلقة: {0}", [p.length])); }
    else if (lower === "clearpending") { coordinator.clearPendingChanges(); addOut(tr("تم مسح التغييرات المعلقة")); }
    else if (lower === "help" || lower === "?") { addOut(tr("أوامر: ZOOM PAN ZOOMWINDOW ZOOMEXTENTS REGEN SNAP ORTHO LAYER DIST AREA ANGLE CALIBRATE ENTITY COORD STATS PROPERTIES MEASUREMENTS STATUS AUDIT CONFIRM PENDING CLEARPENDING HELP")); }
    else if (lower === "clear") { setCommandOutput([]); }
    else { addOut(tr("أمر غير معروف: {0}. اكتب HELP للمساعدة", [cmd])); }
  };

  // Snap lookup, built when a point tool is in use (a large DWG takes a fraction of a second, once).
  const pointTool = POINT_MODES.includes(toolMode);
  const snapIdx = useMemo(() => (snapOn && pointTool && toolGeom ? buildSnapIndex(toolGeom) : null), [toolGeom, snapOn, pointTool]);

  // Keys as in CAD programs: Esc cancels, Enter finishes, F3 snap, F8 ortho, Ctrl+Z / Backspace takes back the last
  // point, Ctrl+F finds text, F1 help, Ctrl+1 properties, Ctrl+2 measurements, Ctrl+~ command line. Listened in the capture phase so the app's own Ctrl+Z (project undo) waits its turn.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (e: KeyboardEvent) => {
    if (editingText || comparisonOpen) return;
    if (e.key==="Enter" && (e.target as HTMLElement | null)?.closest(".cad-panel-close")) return;
    if (e.isComposing || (e.target as HTMLElement | null)?.closest('input,textarea,select,[contenteditable=true]')) return;
    if (e.key === "Escape" && activeGrip) { setActiveGrip(undefined); setHover(null); return; }
    if (e.key === "Escape" && isConnectionTool(toolMode)) { setSelectedDrawnIndex(null); pickTool("select"); return; }
    if (e.key === "Escape" && showOffsetDialog) { setShowOffsetDialog(false); return; }
    if (e.key === "Escape" && pendingModify) { setPendingModify(null); pickTool("select"); return; }
    if (e.key === "Escape" && (toolMode === "trim" || toolMode === "extend")) { setSelectedDrawnIndex(null); pickTool("select"); return; }
    if (transformMode) return;
    const k = e.key.toLowerCase();
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if ((e.ctrlKey || e.metaKey) && k === "s" && onSaveNativeFile) { stop(); onSaveNativeFile(); }
    else if ((e.ctrlKey || e.metaKey) && k==="k") {stop();setShowCommandLine(true);}
    else if (e.key === "F1") { stop(); setCommandOutput((prev) => [...prev, tr("اختصارات: F1=مساعدة F3=التقاط F8=متعامد F11=شاشة كاملة Ctrl+1=خصائص Ctrl+2=قياسات Ctrl+`=أوامر Esc=إلغاء")]); }
    else if (e.key === "F3") { stop(); toggleSnap(); }
    else if (e.key === "F8") { stop(); toggleOrtho(); }
    else if (e.key === "F10" && isTemporaryDrawing) { stop(); togglePolar(); }
    else if (e.key === "F11") { stop(); toggleFull(); }
    else if ((e.ctrlKey || e.metaKey) && k === "1") { stop(); setShowProperties(!showProperties); }
    else if ((e.ctrlKey || e.metaKey) && k === "2") { stop(); setShowMeasurements(!showMeasurements); }
    else if ((e.ctrlKey || e.metaKey) && k === "`") { stop(); setShowCommandLine(!showCommandLine); }
    else if ((e.ctrlKey || e.metaKey) && k === "f") { stop(); setSearchOpen(true); }
    else if (e.key === "Escape") {
      if (textDraft) setTextDraft(null);
      else if (searchOpen) setSearchOpen(false);
      else if (draft) setDraft(null);
      else if (showCommandLine) { setShowCommandLine(false); setCommandInput(""); }
      else if (activePoints.length || smart || picked || pendingCalibPts) { setActivePoints([]); setActiveBulges([]); setSmart(null); setPicked(null); setPendingCalibPts(null); setPreviewPt(null); }
      else { setSelectedDrawnIndex(null); pickTool("select"); }
    }
    else if (e.key === "Enter" && !draft) {
      if(hatchTool){stop();applyHatch();return;}
      if (dimensionTool) { stop(); return; }
      if (toolMode === "drawPolyline" && activePoints.length >= 2) {
        stop();
        const newEl = { type: "polyline" as const, points: [...activePoints], color: "#0d9488" };
        setDrawnElements((prev) => [...prev, newEl]);
        setActivePoints([]);
        return;
      }
      if (e.target === containerRef.current && hover && isTemporaryDrawing && DRAFT_POINT_MODES.includes(toolMode)) {
        stop();
        addPointAt(hover.p);
        return;
      }
      finishMeasure();
    }
    else if (((e.ctrlKey || e.metaKey) && k === "z" && !e.shiftKey) || e.key === "Backspace") {
      if (activePoints.length) { stop(); setActivePoints((p) => p.slice(0, -1)); }
      else { stop(); undoDraw(); }
    }
    else if ((e.ctrlKey || e.metaKey) && k === "y") { stop(); redoDraw(); }
    else if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === "z") { stop(); redoDraw(); }
      else if (e.key === "Delete") {
        if (selectedPinId) { stop(); onRemoveMeasurementPin(selectedPinId); setSelectedPinId(null); }
        else if (selectedDrawnIndex !== null || windowCount > 0) { stop(); applyErase(); }
      }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (!document.querySelector("[data-plot-dialog][open], .cad-settings[open]")) keyRef.current(e); };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);

  // Find text on the sheet (CAD texts of a DWG/DXF, or the words of a PDF page).
  const searchTokens = useMemo(
    () => (dxfTool ? dxfTool.searchTokens : (sheet.visualTokens || []).filter((t) => t.source === "pdf_text")) as { x: number; y: number; w: number; h: number; text: string }[],
    [dxfTool, sheet.visualTokens],
  );
  const searchHits = useMemo(() => {
    const searchKey=(value:string)=>value.normalize("NFKC")
      .replace(/[\s\u0640\u064b-\u065f\u0670]/gu,"")
      .replace(/[٠-٩۰-۹]/gu,digit=>String(digit.charCodeAt(0)&15))
      .toUpperCase();
    const q=searchKey(searchQ);
    if (!q) return [];
    return searchTokens.filter(t=>searchKey(t.text).includes(q)).slice(0,2000);
  }, [searchQ, searchTokens]);
  // The item opened from the list: its written marks (C2, IPE220 …) light up on this sheet, so the engineer sees what was counted.
  const focusMarks = useMemo(() => {
    return [];
  }, []);
  const focusHits = useMemo(() => [], []);
  const tokBox = (t: { x: number; y: number; w: number; h: number }) => ({ x: imgOx + t.x * imgW, y: imgOy + t.y * imgH, w: t.w * imgW, h: t.h * imgH });
  const goToHit = (i: number) => {
    if (!searchHits.length) return;
    const n = ((i % searchHits.length) + searchHits.length) % searchHits.length;
    setSearchIdx(n);
    const b = tokBox(searchHits[n]);
    // Letters about 22 px tall, the whole text still on screen.
    const nz = Math.min(22 / Math.max(Math.min(b.w, b.h), 1e-3), (0.8 * Math.min(size.w, size.h)) / Math.max(b.w, b.h, 1e-3));
    centreOn({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, nz);
  };
  useEffect(() => { setSearchIdx(0); if (searchHits.length) goToHit(0); }, [searchHits]);

  // Export: a sharp picture of the sheet with its measurements and markups.
  const [plotJob,setPlotJob] = useState<PlotJob>();
  const exportSheet = async (how: "png" | "print" | "share" | "pdf") => {
    const printing = how === "print" || how === "pdf";
    const image = imgRef.current;
    const textRuns: CanvasTextRun[] = [];
    const liveDrawing = printing ? draftSvgRef.current : null;
    const drawingOverlay = liveDrawing?.cloneNode(true) as SVGSVGElement | undefined;
    const ink = isTemporaryDrawing && liveDrawing?.querySelector("text") ? liveDrawing.getBBox() : undefined;
    if (drawingOverlay) {
      // Print the actual pitch even if zoomed out on screen.
      drawingOverlay.querySelectorAll("pattern[data-pitch]").forEach(p=>p.setAttribute("height",p.getAttribute("data-pitch")!));
      const x = dxfView || !image?.naturalWidth ? 0 : imgOx * size.w / STAGE_W;
      const y = dxfView || !image?.naturalWidth ? 0 : imgOy * size.h / STAGE_H;
      const w = dxfView || !image?.naturalWidth ? draftWidth : imgW * draftWidth / STAGE_W;
      const h = dxfView || !image?.naturalWidth ? draftHeight : imgH * draftHeight / STAGE_H;
      let left = x, top = y, right = x + w, bottom = y + h;
      if (engineeringUnit && !visiblePins.length && !markups.length) {
        for (const { bounds } of draftPicking?.shapes ?? []) {
          left = Math.min(left, bounds.minX - 20); top = Math.min(top, bounds.minY - 20);
          right = Math.max(right, bounds.maxX + 20); bottom = Math.max(bottom, bounds.maxY + 20);
        }
      }
      drawingOverlay.setAttribute("viewBox", `${left} ${top} ${right - left} ${bottom - top}`);
      drawingOverlay.setAttribute("preserveAspectRatio", "none");
    }
    const c = renderSheetForExport({
      dark: printing ? false : cadDark,
      dxf: dxfView ? (sheet.dxfRawSummary as ParsedDxfResult) : undefined,
      layerState: renderDxfLayerState,
      img: image,
      imgBox: { ox: imgOx, oy: imgOy, w: imgW, h: imgH },
      pins: visiblePins.filter((pin) => pin.type !== "point"),
      markups,
      blank: printing && isTemporaryDrawing,
      collectText: printing ? (run) => textRuns.push(run) : undefined,
    });
    if (!c) { setNote(tr("هذه لوحة عرض تجريبي: ارفع ملفاً لتصديره")); return; }
    const blob = await canvasToBlob(c);
    const name = `${(sheet.code || "sheet").replace(/[\\/:*?"<>|]/g, "-")}.png`;
    if (how === "png") { downloadBlob(blob, name); setNote(tr("حُفظت صورة اللوحة")); }
    else if (printing) {
      const view=drawingOverlay?.viewBox.baseVal;
      const native=Boolean(engineeringUnit && view && view.width>0 && view.height>0);
      const pixelM=dxfView && !dxfSummary?.unitInfo?.guessed && dxfSummary?.unitInfo?.code===Number(dxfSummary?.parsedData?.header?.$INSUNITS)?dxfMetersPerCanvasPixel(dxfSummary,STAGE_W,STAGE_H):0;
      setPlotJob({blob,title:sheet.title,width:c.width,
        height:native && view?c.width*view.height/view.width:c.height,
        language:isRtl?"ar":"en",textRuns,drawingOverlay,fitCadLabels:dxfView,ink,native,
        mmPerPixel:pixelM>0 && Number.isFinite(pixelM)?pixelM*1000*STAGE_W/c.width:null,
        directName:how==="pdf"?name.replace(/\.png$/, ".pdf"):undefined});
    }
    else { const r = await shareBlob(blob, name, sheet.title); setNote(r === "saved" ? tr("المشاركة غير متاحة هنا: حُفظت الصورة بدلاً منها") : r === "shared" ? tr("تمت المشاركة") : ""); }
  };

  // Generate quantities summary for export
  const getQuantitiesSummary = () => {
    const pins = visiblePins.filter((pin) => pin.type !== "point");
    const hasCalibration = scaleState !== "none";
    const itemsByCategory: Record<string, Array<{ label: string; value: number; unit: string; type: string; color: string }>> = {};
    
    for (const pin of pins) {
      const cat = pin.category || tr("غير مصنف");
      if (!itemsByCategory[cat]) itemsByCategory[cat] = [];
      itemsByCategory[cat].push({
        label: pin.label,
        value: pin.calculatedValue ?? 0,
        unit: pin.unit,
        type: typeLabel(pin.type),
        color: pin.color || "#0d9488",
      });
    }
    
    const totalItems = pins.length;
    const totalLength = pins.filter(p => p.type === "length").reduce((sum, p) => sum + (p.calculatedValue ?? 0), 0);
    const totalArea = pins.filter(p => p.type === "area").reduce((sum, p) => sum + (p.calculatedValue ?? 0), 0);
    const totalCount = pins.filter(p => p.type === "count").reduce((sum, p) => sum + (p.calculatedValue ?? 0), 0);
    const totalAngles = pins.filter(p => p.type === "angle").length;
    
    return {
      hasCalibration,
      totalItems,
      totalLength,
      totalArea,
      totalCount,
      totalAngles,
      itemsByCategory,
      lengthUnit: nativeUnitLabel("length"),
      areaUnit: nativeUnitLabel("area"),
    };
  };
  
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(""), 4000); return () => clearTimeout(t); }, [note]);

  // Magnifier under a finger: the drawing around the point, 3× larger, with a crosshair where the point will go.
  const LOUPE = 128, LOUPE_K = 3;
  useEffect(() => {
    const c = loupeCanvasRef.current;
    if (!loupe || !c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = LOUPE * dpr; c.height = LOUPE * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = cadDark ? DXF_DARK_BG : MODEL_LIGHT_BG;
    ctx.fillRect(0, 0, c.width, c.height);
    const at = screenOf(loupe.p);
    const src = dxfCanvasRef.current;
    if (dxfView && src) {
      const sd = src.width / Math.max(1, size.w); // canvas px per screen px
      const half = LOUPE / 2 / LOUPE_K;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(src, (at.x - half) * sd, (at.y - half) * sd, 2 * half * sd, 2 * half * sd, 0, 0, c.width, c.height);
    } else if (imgRef.current && imgRef.current.naturalWidth) {
      const { zoom: z, pan: p, rot: q } = viewRef.current;
      const [cs, sn] = CS[q];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(LOUPE / 2, LOUPE / 2);
      ctx.scale(LOUPE_K, LOUPE_K);
      ctx.translate(-at.x, -at.y);
      ctx.translate(p.x, p.y);
      ctx.scale(z, z);
      ctx.transform(cs, sn, -sn, cs, 0, 0);
      if (cadDark) ctx.filter = "invert(0.9) hue-rotate(180deg)";
      ctx.drawImage(imgRef.current, stageOx + imgOx, stageOy + imgOy, imgW, imgH);
      ctx.filter = "none";
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = loupe.kind && loupe.kind !== "ortho" ? "#22c55e" : "#f59e0b";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(LOUPE / 2, 8); ctx.lineTo(LOUPE / 2, LOUPE - 8); ctx.moveTo(8, LOUPE / 2); ctx.lineTo(LOUPE - 8, LOUPE / 2);
    ctx.stroke();
    if (loupe.kind && loupe.kind !== "ortho") ctx.strokeRect(LOUPE / 2 - 6, LOUPE / 2 - 6, 12, 12);
  }, [loupe, cadDark, dxfView, size.w]);

  const lastPt = activePoints[activePoints.length - 1];
  const seg = hover && lastPt && (toolMode === "length" || toolMode === "area" || toolMode === "calibrate")
    ? (() => {
        const dx = hover.p.x - lastPt.x * STAGE_W, dy = hover.p.y - lastPt.y * STAGE_H;
        let ang = (Math.atan2(-dy, dx) * 180) / Math.PI;
        if (ang < 0) ang += 360;
        return { len: Math.hypot(dx, dy) * metersPerPixel, dx: dx * metersPerPixel, dy: -dy * metersPerPixel, ang };
      })()
    : (toolMode === "angle" && activePoints.length === 2 && hover
      ? (() => {
          const angle = calculateAngle(activePoints[0], activePoints[1], { x: hover.p.x / STAGE_W, y: hover.p.y / STAGE_H });
          return { len: 0, dx: 0, dy: 0, ang: angle };
        })()
      : null);
  const rbBtn = (on: boolean) =>
    `flex h-[36px] md:h-[40px] min-w-[40px] md:min-w-[44px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[10px] md:text-[11px] font-bold leading-none whitespace-nowrap qto-btn-press qto-transition ${on ? "cad-tool-on" : "text-text-muted hover:bg-surface-panel hover:text-text border-transparent"}`;
  const rbGroup = (caption: string, children: React.ReactNode, key?: string) => (
    <div key={key || caption} role="group" aria-label={caption} data-panel={key} className="cad-panel">
      <div className="cad-panel-tools">{children}</div>
      <div className="cad-panel-name">{caption}</div>
    </div>
  );
  const cursor=(loupe ?? hover)?.p;
  const placement=cursor && {x:cursor.x/STAGE_W,y:cursor.y/STAGE_H};
  const insertPreview=toolMode==="insert" && chosenBlock && engineeringUnit && placement && blockRotation.trim()
    ? blockInstance(chosenBlock.name,placement,Number(blockScale),Number(blockRotation)):null;
  const dimensionPreview=!placement || !dimensionTool ? null :
    dimensionTool==="dimAngular" ? placeAngular(angleSources,placement,dimPrecision,dimStyle) :
    dimensionTool==="dimRadius" || dimensionTool==="dimDiameter"
      ? (activePoints.length ? placeRadial(dimensionTool,radialSource,activePoints[0],placement,dimPrecision,dimStyle) : null)
      : activePoints.length===2 ? placeDimension(dimensionTool,activePoints,placement,dimPrecision,dimStyle,dimAxis) : null;
  // Camera and cursor updates reuse the same SVG entities until geometry or rendering inputs change.
  const renderDraft = useMemo(() => (el: DrawnElement, i: number) => {
    if (hiddenDraftLayers.has(el.layerId ?? "0")) return null;
    const isSelected = i === selectedDrawnIndex || (el.id && windowIds.has(el.id));
    if(el.hatch) return <HatchGraphics key={i} element={el} zoom={zoom} selected={!!isSelected}/>;
    if(el.type==="insert") return <g key={i} data-block={el.block}><BlockGraphics members={blockParts.get(i)??[]} width={draftWidth} height={draftHeight} highlight={isSelected?"#f59e0b":undefined}/></g>;
    const sw = isSelected ? 4 : 2;
    const color = isSelected ? "#f59e0b" : el.color;
    if ((el.dimension || el.radial || el.angular) && engineeringUnit) return <DrawingDimension key={i} element={el} unit={engineeringUnit} color={color}/>;
    if (el.type === "line") {
      return <line key={i} x1={el.points[0].x * draftWidth} y1={el.points[0].y * draftHeight} x2={el.points[1].x * draftWidth} y2={el.points[1].y * draftHeight} stroke={color} strokeWidth={sw} />;
    }
    if (el.type === "rect") {
      const x = Math.min(el.points[0].x, el.points[1].x) * draftWidth;
      const y = Math.min(el.points[0].y, el.points[1].y) * draftHeight;
      const w = Math.abs(el.points[1].x - el.points[0].x) * draftWidth;
      const h = Math.abs(el.points[1].y - el.points[0].y) * draftHeight;
      return <rect key={i} x={x} y={y} width={w} height={h} stroke={color} fill="none" strokeWidth={sw} />;
    }
    if (el.type === "circle") {
      const cx = el.points[0].x * draftWidth;
      const cy = el.points[0].y * draftHeight;
      const [center, edge] = el.points;
      const r = Math.hypot((edge.x - center.x) * draftWidth, (edge.y - center.y) * draftHeight);
      return <circle key={i} cx={cx} cy={cy} r={r} stroke={color} fill="none" strokeWidth={sw} />;
    }
    if (el.type === "arc") {
      const [center, start, end] = el.points.map(({ x, y }) => ({ x: x * draftWidth, y: y * draftHeight }));
      const arc = draftArc(center, start, end, 1);
      return <path key={i} data-plot-arc={[center.x,center.y,arc.radius,arc.angle,arc.sweep].join(" ")} d={`M ${arc.start.x} ${arc.start.y} A ${arc.radius} ${arc.radius} 0 ${arc.sweep > Math.PI ? 1 : 0} 0 ${arc.end.x} ${arc.end.y}`} stroke={color} fill="none" strokeWidth={sw} />;
    }
    if (el.type === "ellipse") {
      if (el.oriented) {
        const { center, u, v } = ellipseAxes(el.points.map(({ x, y }) => ({ x: x * draftWidth, y: y * draftHeight })), true);
        const { major, minor, theta } = ellipsePrincipalAxes(u, v);
        return <ellipse key={i} cx={center.x} cy={center.y} rx={major} ry={minor}
          transform={`rotate(${theta * 180 / Math.PI} ${center.x} ${center.y})`} stroke={color} fill="none" strokeWidth={sw} />;
      }
      const cx = el.points[0].x * draftWidth;
      const cy = el.points[0].y * draftHeight;
      const rx = Math.abs(el.points[1].x - el.points[0].x) * draftWidth;
      const ry = Math.abs(el.points[2].y - el.points[0].y) * draftHeight;
      return <ellipse key={i} cx={cx} cy={cy} rx={rx} ry={ry} stroke={color} fill="none" strokeWidth={sw} />;
    }
    if (el.type === "polyline") {
      const pts = el.points.map((p) => `${p.x * draftWidth},${p.y * draftHeight}`).join(" ");
      return <polyline key={i} points={pts} stroke={color} fill="none" strokeWidth={sw} />;
    }
    if (el.type === "dimLinear" && el.points.length >= 2) {
      const x0 = el.points[0].x * draftWidth, y0 = el.points[0].y * draftHeight;
      const x1 = el.points[1].x * draftWidth, y1 = el.points[1].y * draftHeight;
      const dx = x1 - x0, dy = y1 - y0;
      const dist = Math.hypot(dx, dy);
      if (dist < 2) return null;
      const ux = dx / dist, uy = dy / dist;
      const nx = -uy, ny = ux;
      const off = 14 / zoom;
      const ex0x = x0 + nx * off, ex0y = y0 + ny * off;
      const ex1x = x1 + nx * off, ex1y = y1 + ny * off;
      const tx = (x0 + x1) / 2 + nx * (off + 6 / zoom);
      const ty = (y0 + y1) / 2 + ny * (off + 6 / zoom);
      const arrow = (ax: number, ay: number, bx: number, by: number) => {
        const adx = bx - ax, ady = by - ay;
        const alen = Math.hypot(adx, ady) || 1;
        const uax = adx / alen, uay = ady / alen;
        const aw = 7 / zoom;
        return <path key="arr" d={`M${ax} ${ay}L${bx - uax * aw + uay * (aw * 0.5)} ${by - uay * aw - uax * (aw * 0.5)}L${bx - uax * aw - uay * (aw * 0.5)} ${by - uay * aw + uax * (aw * 0.5)}Z`} fill={color} />;
      };
      return (
        <g key={i}>
          <line x1={ex0x} y1={ex0y} x2={x0} y2={y0} stroke={color} strokeWidth={sw} vectorEffect="non-scaling-stroke" />
          <line x1={ex1x} y1={ex1y} x2={x1} y2={y1} stroke={color} strokeWidth={sw} vectorEffect="non-scaling-stroke" />
          <line x1={ex0x} y1={ex0y} x2={ex1x} y2={ex1y} stroke={color} strokeWidth={sw} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {arrow(ex0x, ex0y, ex1x, ex1y)}
          {arrow(ex1x, ex1y, ex0x, ex0y)}
          <text x={tx} y={ty} fill={color} fontSize={(12 / zoom)} fontFamily="monospace" textAnchor="middle" dominantBaseline="middle" pointerEvents="none">{el.text || ""}</text>
        </g>
      );
    }
    if (el.type === "mtext" && el.points.length >= 1) {
      const tx = el.points[0].x * draftWidth, ty = el.points[0].y * draftHeight;
      const lines = (el.text || "").split("\n");
      if (el.textStyle) {
        const {height, angle, align} = el.textStyle;
        const paragraph=el.textStyle.paragraph;
        if (paragraph) {
          const fontSize=height*draftHeight/STAGE_H;
          const width=paragraph.width*draftHeight/STAGE_H;
          const x=tx+(align==="center" ? width/2 : align==="right" ? width : 0);
          return <g key={i} transform={`rotate(${-angle} ${tx} ${ty})`}>
            {paragraphRows(el.text ?? "",paragraph.width/height).map(({value,direction,paragraph:idx},row)=>
              <text key={row} data-mtext={i} data-paragraph={idx} x={x} y={ty+row*fontSize*paragraph.spacing}
                fill={color} direction={direction} fontFamily={paragraphFont} fontSize={fontSize}
                textAnchor={align==="center" ? "middle" : (align==="right")===(direction==="rtl") ? "start" : "end"}
                style={{unicodeBidi:"isolate",whiteSpace:"pre"}}>{value}</text>)}
          </g>;
        }
        const direction = cadTextDirection(el.text || "");
        const anchor = align === "center" ? "middle" : (align === "right") === (direction === "rtl") ? "start" : "end";
        return <text key={i} data-single-text={i} x={tx} y={ty} fill={color} direction={direction}
          textAnchor={anchor} transform={`rotate(${-angle} ${tx} ${ty})`} fontSize={height * draftHeight / STAGE_H}
          fontFamily={paragraphFont} style={{unicodeBidi:"isolate",whiteSpace:"pre"}}>{el.text}</text>;
      }
      return (
        <g key={i}>
          {lines.map((ln, li) => {
            const direction = cadTextDirection(ln);
            return (
              <text key={li} data-mtext={i} x={tx} y={ty + li * (14 / zoom)} fill={color} fontSize={12 / zoom}
                fontFamily={paragraphFont} dominantBaseline="alphabetic" direction={direction}
                textAnchor={direction === "rtl" ? "end" : "start"} style={{ unicodeBidi: "isolate" }} pointerEvents="none">{ln}</text>
            );
          })}
        </g>
      );
    }
    if (el.type === "leader" && el.points.length >= 2) {
      const sx = el.points[0].x * draftWidth, sy = el.points[0].y * draftHeight;
      const ex = el.points[1].x * draftWidth, ey = el.points[1].y * draftHeight;
      const dx = ex - sx, dy = ey - sy;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist, uy = dy / dist;
      const aw = 8 / zoom;
      const direction = cadTextDirection(el.text || "");
      return (
        <g key={i}>
          <line x1={sx} y1={sy} x2={ex} y2={ey} stroke={color} strokeWidth={sw} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path d={`M${sx} ${sy}L${sx + ux * aw - uy * (aw * 0.5)} ${sy + uy * aw + ux * (aw * 0.5)}L${sx + ux * aw + uy * (aw * 0.5)} ${sy + uy * aw - ux * (aw * 0.5)}Z`} fill={color} />
          <text x={ex + 4 / zoom} y={ey} fill={color} fontSize={12 / zoom}
            fontFamily="Segoe UI, Tahoma, Arial, sans-serif" dominantBaseline="middle" direction={direction}
            textAnchor={direction === "rtl" ? "end" : "start"} style={{ unicodeBidi: "isolate" }} pointerEvents="none">{el.text || ""}</text>
          </g>
      );
    }
    if (el.type === "dimAligned" && el.points.length >= 2) {
      const x0 = el.points[0].x * draftWidth, y0 = el.points[0].y * draftHeight;
      const x1 = el.points[1].x * draftWidth, y1 = el.points[1].y * draftHeight;
      const dx = x1 - x0, dy = y1 - y0;
      const dist = Math.hypot(dx, dy);
      if (dist < 2) return null;
      const ux = dx / dist, uy = dy / dist;
      const nx = -uy, ny = ux;
      const off = 14 / zoom;
      const ex0x = x0 + nx * off, ex0y = y0 + ny * off;
      const ex1x = x1 + nx * off, ex1y = y1 + ny * off;
      const tx = (x0 + x1) / 2 + nx * (off + 6 / zoom);
      const ty = (y0 + y1) / 2 + ny * (off + 6 / zoom);
      const arrow = (ax: number, ay: number, bx: number, by: number) => {
        const adx = bx - ax, ady = by - ay;
        const alen = Math.hypot(adx, ady) || 1;
        const uax = adx / alen, uay = ady / alen;
        const aw = 7 / zoom;
        return <path key="arr" d={`M${ax} ${ay}L${bx - uax * aw + uay * (aw * 0.5)} ${by - uay * aw - uax * (aw * 0.5)}L${bx - uax * aw - uay * (aw * 0.5)} ${by - uay * aw + uax * (aw * 0.5)}Z`} fill={color} />;
      };
      return (
        <g key={i}>
          <line x1={ex0x} y1={ex0y} x2={ex1x} y2={ex1y} stroke={color} strokeWidth={sw} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {arrow(ex0x, ex0y, ex1x, ex1y)}
          {arrow(ex1x, ex1y, ex0x, ex0y)}
          <text x={tx} y={ty} fill={color} fontSize={(12 / zoom)} fontFamily="monospace" textAnchor="middle" dominantBaseline="middle" pointerEvents="none">{el.text || ""}</text>
        </g>
      );
    }
    if (el.type === "dimDiameter" && el.points.length >= 2) {
      const cx = el.points[0].x * draftWidth, cy = el.points[0].y * draftHeight;
      const ex = el.points[1].x * draftWidth, ey = el.points[1].y * draftHeight;
      const r = Math.hypot(ex - cx, ey - cy);
      return (
        <g key={i}>
          <circle cx={cx} cy={cy} r={r} stroke={color} fill="none" strokeWidth={sw} vectorEffect="non-scaling-stroke" />
          <line x1={cx} y1={cy} x2={ex} y2={ey} stroke={color} strokeWidth={sw} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path d={`M${ex - 3 * (ex - cx) / Math.max(r, 1)} ${ey - 3 * (ey - cy) / Math.max(r, 1)}L${ex} ${ey}L${ex - 3 * (ey - cy) / Math.max(r, 1)} ${ey + 3 * (ex - cx) / Math.max(r, 1)}Z`} fill={color} />
          <text x={ex + 4 / zoom} y={ey} fill={color} fontSize={(12 / zoom)} fontFamily="monospace" dominantBaseline="middle" pointerEvents="none">{el.text || ""}</text>
        </g>
      );
    }
    if (el.type === "dimRadius" && el.points.length >= 2) {
      const cx = el.points[0].x * draftWidth, cy = el.points[0].y * draftHeight;
      const ex = el.points[1].x * draftWidth, ey = el.points[1].y * draftHeight;
      const r = Math.hypot(ex - cx, ey - cy);
      return (
        <g key={i}>
          <circle cx={cx} cy={cy} r={r} stroke={color} fill="none" strokeWidth={sw} vectorEffect="non-scaling-stroke" />
          <line x1={cx} y1={cy} x2={ex} y2={ey} stroke={color} strokeWidth={sw} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path d={`M${ex - 3 * (ex - cx) / Math.max(r, 1)} ${ey - 3 * (ey - cy) / Math.max(r, 1)}L${ex} ${ey}L${ex - 3 * (ey - cy) / Math.max(r, 1)} ${ey + 3 * (ex - cx) / Math.max(r, 1)}Z`} fill={color} />
          <text x={ex + 4 / zoom} y={ey - 8 / zoom} fill={color} fontSize={(12 / zoom)} fontFamily="monospace" dominantBaseline="middle" pointerEvents="none">{el.text || ""}</text>
        </g>
      );
    }
    if (el.type === "dimArc" && el.points.length >= 3) {
      const cx = el.points[0].x * draftWidth, cy = el.points[0].y * draftHeight;
      const r = Math.hypot(el.points[1].x * draftWidth - cx, el.points[1].y * draftHeight - cy);
      const start = Math.atan2(el.points[1].y * draftHeight - cy, el.points[1].x * draftWidth - cx);
      const end = Math.atan2(el.points[2].y * draftHeight - cy, el.points[2].x * draftWidth - cx);
      let sweep = end - start;
      while (sweep < 0) sweep += 2 * Math.PI;
      while (sweep > 2 * Math.PI) sweep -= 2 * Math.PI;
      const x1 = cx + r * Math.cos(start), y1 = cy + r * Math.sin(start);
      const x2 = cx + r * Math.cos(end), y2 = cy + r * Math.sin(end);
      const largeArc = sweep > Math.PI ? 1 : 0;
      const midAngle = start + sweep / 2;
      const mx = cx + r * Math.cos(midAngle) * 0.6, my = cy + r * Math.sin(midAngle) * 0.6;
      return (
        <g key={i}>
          <path d={`M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 0 ${x2} ${y2}`} stroke={color} fill="none" strokeWidth={sw} vectorEffect="non-scaling-stroke" />
          <text x={mx} y={my} fill={color} fontSize={(12 / zoom)} fontFamily="monospace" textAnchor="middle" dominantBaseline="middle" pointerEvents="none">{el.text || ""}</text>
        </g>
      );
    }
    return null;
  }, [blockParts, hiddenDraftLayers, selectedDrawnIndex, windowIds, draftWidth, draftHeight, engineeringUnit, zoom]);
  const draftGeometry = useMemo(() => drawnElements.map(renderDraft), [drawnElements, renderDraft]);
  const draftPreviewTypes = { drawRect: "rect", drawCircle: "circle", drawArc: "arc", drawEllipse: "ellipse", drawPolyline: "polyline" } as const;
  const previewType = nativePreviewMode ? draftPreviewTypes[toolMode as keyof typeof draftPreviewTypes] : undefined;
  const previewPoints = placement ? [...activePoints, placement] : [];
  const preview = !isDragging && previewType && previewPoints.length >= 2
    ? renderDraft({ type: previewPoints.length === 2 && (previewType === "arc" || previewType === "ellipse") ? "line" : previewType,
      points: previewPoints, color: cadDark ? "#8ff7ed" : "#006c66" }, -1)
    : null;
  const paintOrder=useMemo(()=>drawnElements.some(el=>el.hatch)
    ? [...draftGeometry.filter((_,i)=>drawnElements[i].hatch),...draftGeometry.filter((_,i)=>!drawnElements[i].hatch)]
    : draftGeometry,[draftGeometry,drawnElements]);
  const svgContent = "";
  const [toolGroups, setToolGroups] = useState<HTMLElement[]>([]);

  return (
    <div ref={rootRef} className="flex flex-col flex-1 h-full w-full overflow-hidden relative" style={{ background: "var(--surface)" }}>

      {focusMarks.length > 0 && (
        <div className="border-b border-slate-300 px-4 py-1.5 flex items-center justify-between gap-2 text-xs text-slate-700 z-10">
          <span className="min-w-0 truncate">
            {tr("البحث عن علامات البند غير متاح في وضع الرسم")} 
          </span>
        </div>
      )}

      {/* Active Visual Search Highlight Banner */}
      {highlightedTokens.length > 0 && (
        <div className="border-b border-slate-300 px-4 py-1.5 flex items-center justify-between text-xs text-slate-700 z-10">
          <div className="flex items-center gap-2">
            <ScanSearch className="w-4 h-4 text-amber-600" />
            <span>
              {tr("تم تحديد")} <strong>{highlightedTokens.length}</strong> {tr("تطابق بصري لـ{0}", [" "])}
              <strong className="text-amber-700">"{highlightLabel}"</strong> {tr("على المخطط")}
            </span>
          </div>
          {onClearHighlights && (
            <button
              onClick={onClearHighlights}
              className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 text-slate-700"
            >
              <X className="w-3 h-3" />
              <span>{tr("مسح التحديد")}</span>
            </button>
          )}
        </div>
      )}

      {/* Top Toolbar (main drawing/measurement/annotation/export ribbon) */}
      <div className="studio-viewer-ribbon shrink-0 z-20" data-folded={folded} dir={dir()}>
         <div className="flex min-w-0 items-start gap-1 overflow-x-auto border-b border-border-subtle bg-surface-panel px-4 rib-toolbar" dir={dir()} role="toolbar" aria-label={tr("أشرطة الأدوات")} style={{ scrollPadding: "0 2rem" }}>
          {onBack && (
            <button
              onClick={onBack}
              aria-label={tr("العودة")}
              title={tr("العودة")}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-2.5 py-1 text-xs font-bold text-text hover:bg-surface-hover transition-colors dir-aware"
              dir={dir()}
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${dir() === "rtl" ? "rotate-180" : ""}`} />
              <span className="whitespace-nowrap">{tr("رجوع")}</span>
            </button>
          )}
          <div className="cad-quick" role="group" aria-label={tr("وصول سريع")}>
            <span className="cad-wordmark" dir="ltr"><img src="/icon.svg?v=15" alt=""/>CAD <b className="brand-studio">Studio</b></span>
            {draftSaveStatus && <button title={tr("حفظ ملف المخطط")+" · Ctrl+S"} aria-label={tr("حفظ ملف المخطط")} onClick={onSaveNativeFile}><Download/></button>}
            <button disabled={!canUndoDrawing} title={tr("تراجع عن الرسم")+" · Ctrl+Z"} aria-label={tr("تراجع عن الرسم")} onClick={undoDraw}><Undo2/></button>
            <button disabled={!canRedoDrawing} title={tr("إعادة الرسم")+" · Ctrl+Y"} aria-label={tr("إعادة الرسم")} onClick={redoDraw}><Redo2/></button>
          </div>
           <div className="flex shrink-0 items-end gap-0.5 pt-1" role="tablist" aria-label={tr("أشرطة الأدوات")}>
            {RIBBONS.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={ribbon === k} aria-controls="viewer-ribbon-tools" tabIndex={ribbon===k?0:-1} onClick={() => {setFolded(false);setRibbon(k);}}
                onKeyDown={e=>{
                  if(!["ArrowRight","ArrowLeft","Home","End"].includes(e.key)) return;
                  e.preventDefault();e.stopPropagation();
                  const tabs=RIBBONS.map(([id])=>id);
                  const step=(e.key==="ArrowRight")!==isRtl?1:-1;
                  const n=e.key==="Home"?0:e.key==="End"?tabs.length-1:(tabs.indexOf(k)+step+tabs.length)%tabs.length;
                  setFolded(false);setRibbon(tabs[n]);
                  e.currentTarget.parentElement?.querySelectorAll("button")[n]?.focus();
                }}
                className="qto-ribbon-tab h-8 rounded-t-lg border border-b-0 px-2.5 sm:px-3.5 text-[13px] font-bold -mb-px"
              >{label}</button>
            ))}
          </div>
          <div className="cad-utilities ms-auto flex shrink-0 items-center gap-1 py-1 text-xs">
            <button className="cad-command" aria-keyshortcuts="Control+K Meta+K" title={tr("سطر الأوامر")+" · Ctrl+K"} aria-label={tr("سطر الأوامر")} aria-pressed={showCommandLine} aria-expanded={showCommandLine} aria-controls={showCommandLine?"cad-command-panel":undefined} onClick={()=>setShowCommandLine(v=>!v)}><Terminal/><span>{tr("سطر الأوامر")}</span></button>
            <button title={tr("الطبقات")} aria-label={tr("الطبقات")} aria-pressed={showLayersDropdown} onClick={()=>setShowLayersDropdown(v=>!v)}><LayersIcon/></button>
            <button title={tr("عرض الكل")} aria-label={tr("عرض الكل")} onClick={handleResetView}><Expand/></button>
            <button data-fold-ribbon aria-controls="viewer-ribbon-tools" aria-expanded={!folded} aria-label={tr(folded?"توسيع الشريط":"طي الشريط")} title={tr(folded?"توسيع الشريط":"طي الشريط")} onClick={()=>setFolded(v=>!v)}>{folded?<ChevronDown/>:<ChevronUp/>}</button>
            {sheet.fileType === "pdf" && (sheet.pdfTotalPages || 0) > 1 && (
              <>
              <div className="flex shrink-0 items-center gap-1 rounded-lg border border-border-subtle px-1" aria-label={tr("التنقل بين صفحات PDF")}>
                <button onClick={() => void changePdfPage(pageNumber - 1)} disabled={pageNumber <= 1 || isChangingPdfPage} className="grid h-7 w-7 place-items-center rounded-md text-text-muted hover:bg-surface-panel disabled:opacity-40" aria-label={tr("الصفحة السابقة")}><ChevronLeft className="w-4 h-4" /></button>
                <span className="min-w-[58px] text-center font-mono text-text" dir="ltr">{pageNumber} / {sheet.pdfTotalPages}</span>
                <button onClick={() => void changePdfPage(pageNumber + 1)} disabled={pageNumber >= (sheet.pdfTotalPages || 1) || isChangingPdfPage} className="grid h-7 w-7 place-items-center rounded-md text-text-muted hover:bg-surface-panel disabled:opacity-40" aria-label={tr("الصفحة التالية")}><ChevronRight className="w-4 h-4" /></button>
              </div>
              <div dir={isRtl ? 'rtl' : 'ltr'} className="flex items-center gap-1.5 shrink-0 ml-2 border-l border-border-subtle/40 pl-2" aria-label={tr("وضع عرض الصفحات")}>
                <button
                  type="button"
                  onClick={() => setPageDisplayMode('single')}
                  className={`px-2 py-1 text-xs rounded border ${pageDisplayMode === 'single' ? 'bg-blue-600 text-white border-blue-500' : 'bg-zinc-800 text-zinc-200 border-zinc-700'}`}
                >
                  {isRtl ? 'صفحة واحدة' : 'Single Page'}
                </button>
                <button
                  type="button"
                  onClick={() => setPageDisplayMode('all_sheets')}
                  className={`px-2 py-1 text-xs rounded border ${pageDisplayMode === 'all_sheets' ? 'bg-blue-600 text-white border-blue-500' : 'bg-zinc-800 text-zinc-200 border-zinc-700'}`}
                >
                  {isRtl ? 'كل الصفحات' : 'All Pages'}
                </button>
              </div>
            </>
            )}
            <button
              onClick={() => { setRibbon("measure"); pickTool("calibrate"); }}
              disabled={Boolean(engineeringUnit)}
              className={`flex h-7 min-w-0 items-center gap-1.5 rounded-lg border px-2 text-[11.5px] font-bold ${scaleState === "none" ? "border-amber-500 text-amber-800" : "border-border-subtle text-text-muted"}`}
              title={tr(engineeringUnit ? "يعتمد هذا المخطط على وحدة الرسم المحددة." : "معايرة مقياس الرسم بنقطتين معلومتي المسافة")}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{engineeringUnit ? tr("وحدة الرسم: {0}", [unitLabel(engineeringUnit)]) : scaleState === "manual" ? tr("المقياس: معاير ✓") : scaleState === "auto" ? (dxfSummary ? tr("المقياس من الملف ({0})", [dxfUnitShort(dxfSummary)]) : tr("المقياس 1:{0} (من الرسم)", [Number((pdfScaleDenominator(sheet.pdfVector) || 0).toFixed(1))])) : staleScale(sheet.pdfVector) && sheet.pdfVector?.detectedDenominator ? tr("مقياس قديم: أعد رفع الملف أو عايره") : tr("المقياس غير معاير")}</span>
            </button>
            <button onClick={handleZoomOut} className="hidden sm:grid h-7 w-7 place-items-center rounded-lg border border-border-subtle text-text-muted hover:bg-surface-panel hover:text-accent-primary transition-colors" title={tr("تصغير")} aria-label={tr("تصغير")}><ZoomOut className="w-4 h-4" /></button>
            <button onClick={handleResetView} className="h-7 min-w-[2.75rem] px-1 rounded-lg border border-border-subtle font-mono font-bold text-text hover:bg-surface-panel hover:text-accent-primary transition-colors" title={tr("عرض الكل")}>{Math.round(renderScale * 100)}%</button>
            <button onClick={handleZoomIn} className="hidden sm:grid h-7 w-7 place-items-center rounded-lg border border-border-subtle text-text-muted hover:bg-surface-panel hover:text-accent-primary transition-colors" title={tr("تكبير")} aria-label={tr("تكبير")}><ZoomIn className="w-4 h-4" /></button>
          </div>
        </div>
        {!folded && <details key={ribbon} className="px-2 py-1 text-xs text-text"
          onToggle={e => {
            if (e.currentTarget.open) setToolGroups(Array.from(toolsRef.current?.querySelectorAll<HTMLElement>("[data-panel]") ?? []));
          }}>
          <summary className="cursor-pointer">{tr("قائمة الأدوات")}</summary>
          <div className="flex flex-wrap gap-1 py-1">
            {toolGroups.map(group =>
              <button type="button" key={group.dataset.panel} className="btn btn-outline"
                onClick={e => {
                  group.scrollIntoView({ block: "nearest", inline: "start" });
                  group.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
                  e.currentTarget.closest("details")?.removeAttribute("open");
                }}>{group.getAttribute("aria-label")}</button>
            )}
          </div>
        </details>}
        <div className="cad-scroll" hidden={folded}>
          <button className="cad-page" data-page="start" disabled={!overflow.start} aria-label={tr("الأدوات السابقة")} onClick={()=>scrollTools(false)}>{isRtl?<ChevronRight/>:<ChevronLeft/>}</button>
        <div ref={toolsRef} id="viewer-ribbon-tools" data-ribbon={ribbon} dir={dir()} className="flex flex-nowrap items-start gap-1 min-w-0 px-4 py-1 rib-toolbar overflow-x-auto scroll-smooth" role="toolbar" aria-label={RIBBONS.find((r) => r[0] === ribbon)?.[1]} style={{ scrollPadding: "0 2rem" }}>
          {ribbon === "view" && [
            rbGroup(tr("رسم"), <>
              {dxfView && onEditableCopy && <button data-cad-copy onClick={()=>onEditableCopy(renderDxfLayerState)} className={rbBtn(false)}><Copy className="w-4 h-4"/>{tr("نسخة للتحرير")}</button>}
              <button onClick={() => pickTool("drawLine")} className={rbBtn(toolMode === "drawLine")} aria-pressed={toolMode === "drawLine"}><svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none"><path d="M5 19L19 5"/><rect x="2" y="17" width="4" height="4"/><rect x="17" y="2" width="4" height="4"/></svg>{tr("خط")}</button>
              <button onClick={() => pickTool("drawRect")} className={rbBtn(toolMode === "drawRect")} aria-pressed={toolMode === "drawRect"}><Square className="w-4 h-4" />{tr("مستطيل")}</button>
              <button onClick={() => pickTool("drawCircle")} className={rbBtn(toolMode === "drawCircle")} aria-pressed={toolMode === "drawCircle"}><Circle className="w-4 h-4" />{tr("دائرة")}</button>
              <button onClick={() => pickTool("drawArc")} className={rbBtn(toolMode === "drawArc")} aria-pressed={toolMode === "drawArc"}><Spline className="w-4 h-4" />{tr("قوس")}</button>
              <button onClick={() => pickTool("drawEllipse")} className={rbBtn(toolMode === "drawEllipse")} aria-pressed={toolMode === "drawEllipse"}><svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="10" ry="6" transform="rotate(-28 12 12)" stroke="currentColor" fill="none" strokeWidth="1.8"/></svg>{tr("ناقص")}</button>
              <button onClick={() => pickTool("drawPolyline")} className={rbBtn(toolMode === "drawPolyline")} aria-pressed={toolMode === "drawPolyline"}><svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none"><path d="M2 19L8 5L15 16L22 4"/></svg>{tr("متعدد")}</button>
            </>, "draw"),
            rbGroup(tr("تعديل"), <>
              <button aria-label={isTemporaryDrawing ? tr("نقل التحديد") : undefined} onClick={() => { if (isTemporaryDrawing) { startNativeTransform("move"); return; } if (selectedDrawnIndex === null) { setPendingModify("move"); pickTool("select"); onNote?.(tr("اضغط على العنصر المراد تحريكه")); } else { setShowMoveDialog(true); } }} className={rbBtn(toolMode === "move" || pendingModify === "move")} aria-pressed={toolMode === "move" || pendingModify === "move" ? true : undefined}><Move className="w-4 h-4" />{tr(isTemporaryDrawing ? "نقل" : "تحريك")}</button>
              <button aria-label={isTemporaryDrawing ? tr("نسخ التحديد") : undefined} onClick={() => { if (isTemporaryDrawing) { startNativeTransform("copy"); return; } if (selectedDrawnIndex === null) { setPendingModify("copy"); pickTool("select"); onNote?.(tr("اضغط على العنصر المراد نسخه")); } else { setShowCopyDialog(true); } }} className={rbBtn(toolMode === "copy" || pendingModify === "copy")} aria-pressed={toolMode === "copy" || pendingModify === "copy" ? true : undefined}><Copy className="w-4 h-4" />{tr("نسخ")}</button>
              <button aria-label={isTemporaryDrawing ? tr("تدوير التحديد") : undefined} onClick={() => { if (isTemporaryDrawing) { startNativeTransform("rotate"); return; } if (selectedDrawnIndex === null) { setPendingModify("rotate"); pickTool("select"); onNote?.(tr("اضغط على العنصر المراد تدويره")); } else { setShowRotateDialog(true); } }} className={rbBtn(toolMode === "rotate" || pendingModify === "rotate")} aria-pressed={toolMode === "rotate" || pendingModify === "rotate" ? true : undefined}><RotateCw className="w-4 h-4" />{tr("تدوير")}</button>
              <button aria-label={isTemporaryDrawing ? tr("تحجيم التحديد") : undefined} onClick={() => { if (isTemporaryDrawing) { startNativeTransform("scale"); return; } if (selectedDrawnIndex === null) { setPendingModify("scale"); pickTool("select"); onNote?.(tr("اضغط على العنصر المراد تغيير حجمه")); } else { setShowScaleDialog(true); } }} className={rbBtn(toolMode === "scale" || pendingModify === "scale")} aria-pressed={toolMode === "scale" || pendingModify === "scale" ? true : undefined}><Scaling className="w-4 h-4" />{tr("تحجيم")}</button>
              <button aria-label={isTemporaryDrawing ? tr("عكس التحديد") : undefined} onClick={() => { if (isTemporaryDrawing) { startNativeTransform("mirror"); return; } if (selectedDrawnIndex === null) { setPendingModify("mirror"); pickTool("select"); onNote?.(tr("اضغط على العنصر المراد عكسه")); } else { pickTool("mirror"); setActivePoints([]); } }} className={rbBtn(toolMode === "mirror" || pendingModify === "mirror")} aria-pressed={toolMode === "mirror" || pendingModify === "mirror" ? true : undefined}><FlipVertical2 className="w-4 h-4" />{tr("مرآة")}</button>
              <button aria-label={isTemporaryDrawing ? tr("حذف العناصر المحددة") : undefined} onClick={() => { if (isTemporaryDrawing) { startNativeTransform("erase"); return; } if (selectedDrawnIndex === null) { setPendingModify("erase"); pickTool("select"); onNote?.(tr("اضغط على العنصر المراد حذفه")); } else { applyErase(); } }} className={rbBtn(toolMode === "erase" || pendingModify === "erase")} aria-pressed={toolMode === "erase" || pendingModify === "erase" ? true : undefined}><Trash2 className="w-4 h-4" />{tr(isTemporaryDrawing ? "حذف" : "مسح")}</button>
              {isTemporaryDrawing && <>
                <button onClick={() => beginBoundary("trim")} className={rbBtn(toolMode === "trim")} aria-pressed={toolMode === "trim"}><Scissors/>{tr("قص خط")}</button>
                <button onClick={() => beginBoundary("extend")} className={rbBtn(toolMode === "extend")} aria-pressed={toolMode === "extend"}><MoveUpRight/>{tr("تمديد خط")}</button>
                {(["fillet", "chamfer", "break", "join"] as const).map((mode) => (
                  <button key={mode} onClick={() => pickTool(mode)} className={rbBtn(toolMode === mode)} aria-pressed={toolMode === mode}>{mode==="fillet"?<CornerUpRight/>:mode==="chamfer"?<Slash/>:mode==="break"?<SquareSplitHorizontal/>:<Combine/>}{tr(connectionLabel[mode])}</button>
                ))}
              </>}
              <button onClick={() => beginOffset()} className={rbBtn(showOffsetDialog || pendingModify === "offset")} aria-pressed={showOffsetDialog || pendingModify === "offset"}><RotateCw className="w-4 h-4" />{tr("الإزاحة الموازية")}</button>
            </>, "modify"),
            isTemporaryDrawing && rbGroup(tr("النص والتهشير"), <>
              {isTemporaryDrawing && <button onClick={() => pickTool("singleText")} className={rbBtn(toolMode === "singleText")} aria-pressed={toolMode === "singleText"} title="TEXT · DT"><Type className="w-4 h-4"/><span>{tr("نص مفرد")}</span></button>}
              {isTemporaryDrawing && <button onClick={()=>pickTool("numberText")} className={rbBtn(toolMode==="numberText")} aria-pressed={toolMode==="numberText"}><Hash size={16}/>{tr("ترقيم النص")}</button>}
              {isTemporaryDrawing && <button onClick={() => pickTool("mtext")} className={rbBtn(toolMode==="mtext")} aria-pressed={toolMode==="mtext"} title="MTEXT · MT"><ListTodo className="w-4 h-4"/>{tr("نص متعدد الأسطر")}</button>}
                <button onClick={()=>pickTool("hatch")} className={rbBtn(hatchTool)} aria-pressed={hatchTool} title="HATCH · H"><Square className="w-4 h-4 fill-current"/>{tr("تهشير")}</button>
            </>, "notes"),
            isTemporaryDrawing && rbGroup(tr("البلوكات"), <>
                <button onClick={()=>pickTool("block")} className={rbBtn(toolMode==="block")} title="BLOCK · B"><Boxes className="w-4 h-4"/>{tr("تعريف بلوك")}</button>
                <button onClick={()=>pickTool("insert")} className={rbBtn(toolMode==="insert")} title="INSERT · I"><Box className="w-4 h-4"/>{tr("إدراج بلوك")}</button>
                <button onClick={explodeSelection} className={rbBtn(false)} title="EXPLODE · X"><Expand className="w-4 h-4"/>{tr("تفكيك البلوكات")}</button>
            </>, "blocks"),
            rbGroup(tr("تنقل"), <>
              <button onClick={() => pickTool("select")} className={rbBtn(toolMode === "select")} aria-pressed={toolMode === "select"}><Hand className="w-4 h-4" />{tr(drawingLayers ? "تحديد وتحريك" : "تحريك")}</button>
              <button onClick={() => pickTool("windowSelect")} className={rbBtn(toolMode === "windowSelect")} aria-pressed={toolMode === "windowSelect"}><BoxSelect className="w-4 h-4" />{tr("تحديد نافذة")}</button>
              <button onClick={rotateView} className={rbBtn(rot !== 0)}><RotateCw className="w-4 h-4" />{tr("تدوير العرض {0}", [rot ? `${rot * 90}°` : ""])}</button>
              <button disabled={!canUndoDrawing} onClick={undoDraw} className={`${rbBtn(false)} disabled:opacity-40`}><Undo2 className="w-4 h-4" />{tr("تراجع عن الرسم")}</button>
              <button disabled={!canRedoDrawing} onClick={redoDraw} className={`${rbBtn(false)} disabled:opacity-40`}><Redo2 className="w-4 h-4" />{tr("إعادة الرسم")}</button>
            </>, "nav"),
            rbGroup(tr("مقياس العرض"), <>
              <button onClick={() => fitView()} className={rbBtn(false)}><Expand className="w-4 h-4" />{tr("عرض الكل")}</button>
              <button onClick={handleZoomIn} className={rbBtn(false)}><ZoomIn className="w-4 h-4" />{tr("تكبير")}</button>
              <button onClick={handleZoomOut} className={rbBtn(false)}><ZoomOut className="w-4 h-4" />{tr("تصغير")}</button>
              <button onClick={() => pickTool("zoomWindow")} className={rbBtn(toolMode === "zoomWindow")} aria-pressed={toolMode === "zoomWindow"}><ScanSearch className="w-4 h-4" />{tr("تكبير نافذة")}</button>
            </>, "zoom"),
            rbGroup(tr("العرض"), <>
              <button type="button" onClick={()=>setWorkspaceSettingsOpen(true)} className={rbBtn(false)}><SlidersHorizontal size={16}/>{tr("إعدادات الرسم")}</button>
              {isTemporaryDrawing && drawingLayers && <button type="button" onClick={() => setComparisonOpen(true)} className={rbBtn(false)}><LayersIcon size={16}/>{tr("مقارنة المخطط")}</button>}
              <button onClick={() => setShowLayersDropdown(!showLayersDropdown)} className={rbBtn(showLayersDropdown)}><LayersIcon className="w-4 h-4" />{tr("الطبقات")}</button>
              <button onClick={() => setShowProperties(!showProperties)} className={rbBtn(showProperties)}><Info className="w-4 h-4" />{tr("الخصائص")}</button>
              <button onClick={() => setShowMeasurements(!showMeasurements)} className={rbBtn(showMeasurements)}><ListTodo className="w-4 h-4" />{tr("القياسات")}</button>
              <button onClick={() => setShowCommandLine(!showCommandLine)} className={rbBtn(showCommandLine)}><Calculator className="w-4 h-4" />{tr("سطر الأوامر")}</button>
              {dxfStats && <button onClick={() => setShowStatistics(!showStatistics)} className={rbBtn(showStatistics)}><BarChart3 className="w-4 h-4" />{tr("الإحصائيات")}</button>}
              <button onClick={() => setShowMiniMap(!showMiniMap)} className={rbBtn(showMiniMap)}><MiniMapIcon className="w-4 h-4" />{tr("مصغرة")}</button>
              <button onClick={() => setCadDark((v) => !v)} className={rbBtn(false)} title={tr("تبديل خلفية الرسم")}><Contrast className="w-4 h-4" />{cadDark ? tr("خلفية داكنة") : tr("خلفية فاتحة")}</button>
              <button onClick={() => setSearchOpen((v) => !v)} className={rbBtn(searchOpen)}><Search className="w-4 h-4" />{tr("بحث نص")}</button>
              <button onClick={regenView} className={rbBtn(false)}><RotateCw className="w-4 h-4" />{tr("إعادة توليد")}</button>
              <button onClick={() => { const el = picked || (selectedDrawnIndex !== null ? drawnElements[selectedDrawnIndex] : null); setEntityData(el ? [JSON.stringify(el, null, 2)] : [tr("لا يوجد عنصر محدد")]); setShowEntityInspector(true); }} className={rbBtn(false)}><Info className="w-4 h-4" />{tr("فحص العنصر")}</button>
              <button onClick={toggleFull} className={rbBtn(isFull)}>{isFull ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}{isFull ? tr("خروج") : tr("ملء الشاشة")}</button>
              <button onClick={() => setShowGrid((v) => !v)} className={rbBtn(showGrid)} title={tr("شبكة رسم")} aria-pressed={showGrid}><LayoutGrid className="w-4 h-4" />{tr("شبكة")}</button>
            </>, "display"),
            rbGroup(tr("وضع الالتقاط"), <>
              {([
                ["end","التقاط النهاية",Square],["mid","التقاط المنتصف",Triangle],
                ["center","التقاط المركز",Circle],["intersection","التقاط التقاطع",Crosshair],
              ] as const).map(([mode,label,Icon])=>
                <button key={mode} onClick={()=>setSnapModes(s=>({...s,[mode]:!s[mode]}))} className={rbBtn(snapModes[mode])}
                  title={tr(label)} aria-label={tr(label)} aria-pressed={snapModes[mode]}><Icon/>{tr(label)}</button>)}
              {isTemporaryDrawing && <button onClick={()=>setSnapModes(s=>({...s,quadrant:!s.quadrant}))}
                className={rbBtn(snapModes.quadrant)} aria-label={tr("التقاط ربع المنحنى")} aria-pressed={snapModes.quadrant}>
                <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"><path d="M12 3l9 9-9 9-9-9z"/></svg>{tr("التقاط ربع المنحنى")}
              </button>}
              <button onClick={toggleOrtho} className={rbBtn(orthoOn)} title="F8" aria-pressed={orthoOn}><CornerDownLeft className="w-4 h-4" />{tr("متعامد")}</button>
              {isTemporaryDrawing && <button onClick={togglePolar} className={rbBtn(polarOn)} aria-pressed={polarOn}><Crosshair/>{tr("تتبع قطبي")}</button>}
            </>, "snap"),
          ]}
          {ribbon === "measure" && [
            rbGroup(tr("الخطي والمساحة"), <>
              {(([
                ["select", tr("تصفح"), MousePointer],
                ["length", tr("مسافة"), Ruler],
                ["area", tr("مساحة شاملة الأقواس"), Square],
                ["count", tr("عدّ"), Hash],
                ["calibrate", tr("معايرة"), Crosshair],
                ["dimAligned", tr("البعد المائل"), Ruler],
              ] as [ToolMode, string, React.ComponentType<{ className?: string }>][])).map(([mode, label, Icon]) => (
                <button key={mode} onClick={() => pickTool(mode)} className={rbBtn(toolMode === mode)} aria-pressed={toolMode === mode}><Icon className="w-4 h-4" />{label}</button>
              ))}
            </>, "linear-area"),
            rbGroup(tr("الزوايا والإحداثيات"), <>
              {(([
                ["angle", tr("زاوية"), Triangle],
                ["radius", tr("نصف قطر"), Circle],
                ["point", tr("إحداثيات"), MapPin],
                ["dimDiameter", tr("نصف القطر والقطر"), Circle],
                ["dimArc", tr("طول القوس"), Activity],
              ] as [ToolMode, string, React.ComponentType<{ className?: string }>][])).map(([mode, label, Icon]) => (
                <button key={mode} onClick={() => pickTool(mode)} className={rbBtn(toolMode === mode)} aria-pressed={toolMode === mode}><Icon className="w-4 h-4" />{label}</button>
              ))}
            </>, "angles-coords"),
            rbGroup(tr("الأبعاد"), <>
              <button key="dimsettings" onClick={() => pickTool("dimsettings")} className={rbBtn(toolMode === "dimsettings")} aria-pressed={toolMode === "dimsettings"}><SlidersHorizontal className="w-4 h-4" />{tr("إعدادات الأبعاد")}</button>
              <button onClick={() => pickTool("dimLinear")} className={rbBtn(toolMode === "dimLinear")} aria-pressed={toolMode === "dimLinear"}><Ruler className="w-4 h-4" />{tr("البعد الخطي")}</button>
              <button onClick={() => pickTool("dimAligned")} className={rbBtn(toolMode === "dimAligned")} aria-pressed={toolMode === "dimAligned"}><Ruler className="w-4 h-4" />{tr("البعد المائل")}</button>
              {isTemporaryDrawing && <button onClick={()=>pickTool("dimAngular")} className={rbBtn(angularTool)} aria-pressed={angularTool}><Triangle className="w-4 h-4"/>{tr("بعد زاوي")}</button>}
              <button onClick={() => pickTool("dimRadius")} className={rbBtn(toolMode === "dimRadius")} aria-pressed={toolMode === "dimRadius"}><Circle className="w-4 h-4" />{tr("نصف القطر")}</button>
              <button onClick={() => pickTool("dimDiameter")} className={rbBtn(toolMode === "dimDiameter")} aria-pressed={toolMode === "dimDiameter"}><Circle className="w-4 h-4" />{tr("القطر")}</button>
              <button onClick={() => pickTool("dimArc")} className={rbBtn(toolMode === "dimArc")} aria-pressed={toolMode === "dimArc"}><Activity className="w-4 h-4" />{tr("طول القوس")}</button>
              <div className="flex items-center gap-1" title={tr("وضع الالتقاط")} aria-label={tr("وضع الالتقاط")}>
                <button onClick={() => setSnapModes((s) => ({ ...s, end: !s.end }))} className={rbBtn(snapModes.end)} title="F3" aria-pressed={snapModes.end}><MapPin className="w-3 h-3" /></button>
                <button onClick={() => setSnapModes((s) => ({ ...s, mid: !s.mid }))} className={rbBtn(snapModes.mid)} aria-pressed={snapModes.mid}><Minus className="w-3 h-3" /></button>
                <button onClick={() => setSnapModes((s) => ({ ...s, center: !s.center }))} aria-pressed={snapModes.center}><Circle className="w-3 h-3" /></button>
                <button onClick={() => setSnapModes((s) => ({ ...s, intersection: !s.intersection }))} aria-pressed={snapModes.intersection}><Crosshair className="w-3 h-3" /></button>
              </div>
              <button onClick={toggleOrtho} className={rbBtn(orthoOn)} title="F8" aria-pressed={orthoOn}><CornerDownLeft className="w-4 h-4" />{tr("متعامد")}</button>
            </>, "dimensions"),
          ]}
          {ribbon === "markup" && [
            rbGroup(tr("تعليقات توضيحية"), <>
              {MARKUP_TOOLS.map(([k, label, Icon]) => (
                <button key={k} onClick={() => { pickTool("markup"); setMarkupKind(k); }} className={rbBtn(toolMode === "markup" && markupKind === k)} aria-pressed={toolMode === "markup" && markupKind === k}><Icon className="w-4 h-4" />{label}</button>
              ))}
              <button key="mtext" onClick={() => pickTool("mtext")} className={rbBtn(toolMode === "mtext")} aria-pressed={toolMode === "mtext"}><ListTodo className="w-4 h-4" />{tr("نص متعدد الأسطر")}</button>
            </>, "annotations"),
            rbGroup(tr("مؤشرات"), <>
              <button key="leader" onClick={() => pickTool("leader")} className={rbBtn(toolMode === "leader")} aria-pressed={toolMode === "leader"}><Activity className="w-4 h-4" />{tr("قائد")}</button>
            </>, "callouts"),
            rbGroup(tr("النمط والسجل"), <>
              <div className="grid grid-cols-3 gap-1 px-1">
                {MARKUP_COLOURS.map((c) => (
                  <button key={c} onClick={() => setMarkupColor(c)} aria-label={tr("لون {0}", [c])} aria-pressed={markupColor === c}
                    className={`h-[22px] w-[22px] rounded-full border-2 ${markupColor === c ? "border-teal-600 ring-2 ring-teal-300" : "border-border-subtle"}`} style={{ backgroundColor: c }} />
                ))}
              </div>
              <button disabled={!markups.length} onClick={() => saveMarkups(markups.slice(0, -1))} className={`${rbBtn(false)} disabled:opacity-40`}><Undo2 className="w-4 h-4" />{tr("تراجع")}</button>
              <button className={`${rbBtn(false)}`}><Redo2 className="w-4 h-4" />{tr("إعادة")}</button>
              <button disabled={!markups.length} onClick={() => { if (window.confirm(tr("حذف كل التعليقات ({0}) من هذه اللوحة؟", [markups.length]))) saveMarkups([]); }} className={`${rbBtn(false)} disabled:opacity-40`}><X className="w-4 h-4" />{tr("حذف الكل")}</button>
            </>, "style-history"),
          ]}
          {ribbon === "export" && [
            rbGroup(tr("المخرجات"), <>
              {dxfView && dxfTool && <button disabled={!searchTokens.length} onClick={()=>{
                const content=searchTokens.map(({text})=>text).join("\r\n");
                downloadBlob(new Blob([content],{type:"text/plain;charset=utf-8"}),"drawing-text.txt");
              }} className={rbBtn(false)}><Type className="w-4 h-4" />{tr("استخراج نص DXF")}</button>}
              {sheet.fileType==="pdf" && <button data-page-pdf onClick={()=>void exportSheet("pdf")} className={rbBtn(false)}><Download className="w-4 h-4"/>{tr("تصدير الصفحة المعدلة PDF")}</button>}
              {(isTemporaryDrawing || dxfView) && <button onClick={() => void exportSheet("pdf")} className={rbBtn(false)}><Download className="w-4 h-4" />{tr("تصدير PDF قابل للبحث")}</button>}
              <button onClick={() => void exportSheet("png")} className={rbBtn(false)}><ImageDown className="w-4 h-4" />{tr("حفظ صورة")}</button>
              <button onClick={() => void exportSheet("print")} className={rbBtn(false)}><Printer className="w-4 h-4" />{tr("طباعة / حفظ PDF")}</button>
              <button onClick={() => void exportSheet("share")} className={rbBtn(false)}><Share2 className="w-4 h-4" />{tr("مشاركة")}</button>
              {dxfView && <button onClick={() => {
                const data=sheet.dxfData;
                if(!data) return;
                if(data.entityCounts?.HATCH || data.parsedData?.entities?.some((e:{type:string})=>e.type==="HATCH")){
                  onNote?.(tr("توقّف تصدير الملف المستورد لحماية التهشير من الفقد. احتفظ بملف DXF الأصلي أو صدّر نسخة PDF."));
                  return;
                }
                if(drawnElements.length || visiblePins.length || markups.length){
                  onNote?.(tr("صدّر الإضافات مع اللوحة إلى PDF، أو عدّل نسخة هندسية لتصدير DXF."));return;
                }
                onEditableCopy?.(renderDxfLayerState,true);
              }} disabled={!sheet.dxfData} className={`${rbBtn(false)} disabled:opacity-40`}><Download className="w-4 h-4" />{tr("تصدير DXF")}</button>}
              {isTemporaryDrawing && <button data-cad-export title="AutoCAD DXF" onClick={exportCadEntitiesDxf} disabled={drawnElements.length === 0} className={`${rbBtn(false)} disabled:opacity-40`}><Download className="w-4 h-4" />{tr("تصدير عناصر الرسم")}</button>}
              <button onClick={onExportSheetState} disabled={!onExportSheetState} className={`${rbBtn(false)} disabled:opacity-40`}><Download className="w-4 h-4" />{tr("تصدير الحالة")}</button>
              <button onClick={onImportSheetState} disabled={!onImportSheetState} className={`${rbBtn(false)} disabled:opacity-40`}><Upload className="w-4 h-4" />{tr("استيراد الحالة")}</button>
              <button onClick={() => setShowExportQuantities(true)} className={rbBtn(false)}><FileText className="w-4 h-4" />{tr("تصدير الكميات من المخطط")}</button>
            </>, "deliverables"),
          ]}
        </div>
          <button className="cad-page" data-page="end" disabled={!overflow.end} aria-label={tr("الأدوات التالية")} onClick={()=>scrollTools(true)}>{isRtl?<ChevronLeft/>:<ChevronRight/>}</button>
        </div>
      </div>

      {draftSaveStatus && (
        <div className="cad-document flex shrink-0 items-center gap-2 px-3 text-xs">
          <strong title={sheet.title}><FileText/><bdi>{sheet.title}</bdi></strong>
          <span role="status" className={draftSaveStatus === "error" || draftSaveStatus === "conflict" ? "text-amber-600 dark:text-amber-300" : "text-text-muted"}>
            {tr(DRAFT_SAVE_LABELS[draftSaveStatus])}
          </span>
          <div className="ms-auto flex items-center gap-2">
            <label className="inline-flex items-center gap-2">
              {tr("وحدة الرسم الهندسي")}
              <select className="rounded border border-border-subtle bg-surface-panel px-2 py-1 text-text"
                value={drawingUnits} onChange={(e) => onDrawingUnitsChange(e.target.value as EngineeringUnit)}>
                <option value="unitless" disabled>{tr("بلا وحدة هندسية")}</option>
                {(["mm", "cm", "m"] as const).map((unit) => <option key={unit} value={unit}>{unitLabel(unit)}</option>)}
              </select>
            </label>
            {draftSaveStatus === "error" && <button type="button" className="btn btn-outline" onClick={onRetryDraft}>{tr("أعد محاولة الحفظ")}</button>}
            <button type="button" className="btn btn-outline" onClick={onSaveNativeFile} aria-keyshortcuts="Control+S Meta+S">
              <Download className="w-4 h-4" aria-hidden="true" /> {tr("حفظ ملف المخطط")}
            </button>
          </div>
        </div>
      )}

      {(toolMode === "singleText" || (isTemporaryDrawing && toolMode==="mtext")) && <div role="status" className="bg-slate-800 px-4 py-2 text-xs text-teal-100">{tr("اضغط مكان وضع النص على اللوحة")}</div>}
      {toolMode==="numberText" && <div className="cad-numeric-panel" aria-label={tr("ترقيم النص")}>
        <label>{tr("بادئة الترقيم")}<input maxLength={32} value={numberPrefix} onChange={e=>setNumberPrefix(e.target.value)}/></label>
        <label>{tr("الرقم التالي")}<input dir="ltr" inputMode="numeric" value={nextTextNumber} onChange={e=>setNextTextNumber(e.target.value)}/></label>
        <span role="status">{sequenceError ? tr(sequenceError) : <><bdi>{sequenceLabel}</bdi> · {tr("اضغط مكان وضع النص على اللوحة")}</>}</span>
      </div>}
      {hatchTool && <div data-hatch-controls className="flex flex-wrap items-center gap-3 bg-slate-800 px-4 py-2 text-xs text-slate-100">
        <b className="text-teal-300">HATCH</b>
        <select data-hatch-mode aria-label={tr("نمط التعبئة")} className="rounded bg-slate-700 p-1" value={linearFill?"linear":"solid"} onChange={e=>setLinearFill(e.target.value==="linear")}>
          <option value="solid">{tr("تعبئة مصمتة")}</option>
          <option value="linear">{tr("تهشير خطي")}</option>
        </select>
        {linearFill && <>
          <label>{tr("زاوية التهشير")} ° <input data-hatch-angle className="w-16 rounded bg-slate-700 p-1" dir="ltr" value={fillAngle} onChange={e=>setFillAngle(e.target.value)}/></label>
          <label>{tr("تباعد الخطوط")} {engineeringUnit} <input data-hatch-spacing className="w-20 rounded bg-slate-700 p-1" dir="ltr" value={fillPitch} onChange={e=>setFillPitch(e.target.value)}/></label>
        </>}
        <label className="flex items-center gap-2">{tr("لون التعبئة")}<input type="color" className="h-7 w-9 cursor-pointer" value={hatchColor} onChange={e=>setHatchColor(e.target.value)}/></label>
        <label className="flex items-center gap-2">{tr("شفافية التعبئة")}<input type="range" min={0} max={99} value={transparency} className="w-24 accent-teal-400" onChange={e=>setTransparency(Number(e.target.value))}/>{transparency}%</label>
        <span role="status">{!engineeringUnit?tr("اختر وحدة الرسم أولاً"):linearFill && !hatchLines?tr("تحقق من الزاوية والتباعد الموجب"):!hatchIds.size?tr("انقر محيط دائرة أو مستطيل أو مسار مغلق"):!hatchInfo?tr("تحقق من الإغلاق والتقاطعات وحدود الحجم"):tr("المساحة الصافية")} {hatchInfo && <b data-hatch-area dir="ltr">{Number(hatchInfo.area.toPrecision(9))} {engineeringUnit}²</b>}</span>
        <button className="rounded bg-teal-700 px-3 py-1.5 disabled:opacity-40" data-apply-hatch disabled={!hatchPreview} onClick={applyHatch}>{tr("تطبيق التعبئة")}</button>
        <button onClick={()=>setHatchIds(new Set())}>{tr("مسح التحديد")}</button>
        <button onClick={()=>pickTool("select")}>{tr("إلغاء")}</button>
      </div>}
      {blockTool && <div data-block-controls className="flex flex-wrap items-center gap-3 bg-slate-800 px-4 py-2 text-xs text-slate-100 [&_input]:rounded [&_input]:bg-slate-700 [&_input]:p-1">
        <b className="text-teal-300">{toolMode==="block"?"BLOCK":"INSERT"}</b>
        {!engineeringUnit ? tr("اختر وحدة الرسم أولاً") : toolMode==="block"?<>
          <input data-block-name aria-label={tr("اسم البلوك")} placeholder={tr("اسم البلوك")} maxLength={80} value={blockName} onChange={e=>setBlockName(e.target.value)}/>
          <span role="status">{tr(windowCount || selectedDrawnIndex!==null?"سمّ البلوك ثم انقر نقطة الأساس":"حدّد العناصر أولاً ثم شغّل BLOCK")}</span>
          <span className="text-slate-300">{tr("خطوط ومسارات ومستطيلات ودوائر وأقواس وبلوكات حتى 8 مستويات")}</span>
        </>:chosenBlock?<>
          <select className="rounded bg-slate-700 p-1" aria-label={tr("اسم البلوك")} value={chosenBlock.name} onChange={e=>setBlockChoice(e.target.value)}>
            {definitions?.map(d=><option key={d.name}>{d.name}</option>)}
          </select>
          <label>{tr("المقياس")} <input data-block-scale className="w-20" type="number" min=".001" max="1000" step="any" value={blockScale} onChange={e=>setBlockScale(e.target.value)}/></label>
          <label>{tr("الدوران")} ° <input data-block-angle className="w-20" type="number" step="any" value={blockRotation} onChange={e=>setBlockRotation(e.target.value)}/></label>
          <span role="status">{tr("انقر موضع الإدراج على الطبقة النشطة")}</span>
        </>:tr("عرّف بلوكاً أولاً")}
        <button className="ms-auto rounded px-2 py-1 hover:bg-slate-700" onClick={()=>pickTool("select")}>{tr("إلغاء")}</button>
      </div>}
      {dimensionTool && <div data-dimension-controls className="flex flex-wrap items-center gap-3 bg-slate-800 px-4 py-2 text-xs text-slate-100">
        <b className="text-teal-300">{{dimLinear:"DLI",dimAligned:"DAL",dimRadius:"DRA",dimDiameter:"DDI",dimAngular:"DAN"}[dimensionTool]}</b>
        <span role="status">{tr(!engineeringUnit?"اختر وحدة الرسم أولاً":angularTool?(angleReady?"حدد قطاع الزاوية وموضع النص":angleSources.length?"اختر خطاً ثانياً غير موازٍ":"اختر خطاً أو قوساً ظاهراً"):radialTool?(activePoints.length?"حدد موضع القائد والنص":"اختر محيط دائرة أو قوس ظاهر"):activePoints.length===0?"حدد نقطة القياس الأولى":activePoints.length===1?"حدد نقطة القياس الثانية":"حدد موضع خط البعد")}</span>
        {!radialTool && !angularTool && <>
        <button type="button" aria-pressed={snapModes.end} className="rounded bg-slate-700 px-2 py-1 aria-pressed:bg-teal-700"
          onClick={()=>setSnapModes(s=>({...s,end:!s.end}))}>{tr("التقاط النهاية")}</button>
        <span>{tr("نقاط مرتبطة")} {activePoints.filter(p=>p.endpoint).length}/2</span>
        </>}
        {dimensionTool==="dimLinear" && <select aria-label={tr("محور البعد")} className="rounded bg-slate-700 p-1" value={dimAxis} onChange={e=>setDimAxis(e.target.value==="x"?"x":"y")}>
          <option value="x">{tr("أفقي")}</option><option value="y">{tr("رأسي")}</option>
        </select>}
        <label>{tr("منازل عشرية")} <select data-dim-precision className="rounded bg-slate-700 p-1" value={dimPrecision} onChange={e=>setDimPrecision(Number(e.target.value))}>
          {[0,1,2,3,4].map(n=><option key={n}>{n}</option>)}</select></label>
        <select data-dim-style aria-label={tr("نمط البعد")} className="rounded bg-slate-700 p-1" value={dimStyle} onChange={e=>setDimStyle(e.target.value==="ticks"?"ticks":"arrows")}>
          <option value="arrows">{tr("أسهم")}</option><option value="ticks">{tr("شرطات مائلة")}</option>
        </select>
        <button onClick={()=>pickTool("select")}>{tr("إلغاء")}</button>
      </div>}
      {gripEntity?.type==="mtext" && !hiddenDraftLayers.has(gripEntity.layerId ?? "0") && <div className="flex items-center gap-3 bg-slate-800 px-4 py-1 text-sm text-white">
        <button className="rounded bg-teal-700 px-3 py-1" onClick={() => setEditingText(gripEntity)}>{tr("خصائص النص")}</button>
        {gripEntity.textStyle && <bdi>{gripEntity.textStyle.height} · {gripEntity.textStyle.angle}°</bdi>}
        <bdi className="truncate">{gripEntity.text}</bdi>
      </div>}
      {editingText && <DrawingTextEditor element={editingText} engineering={!!engineeringUnit} close={() => setEditingText(undefined)}
        save={next => {
          setDrawnElements(prev => next.id ? prev.map(el => el.id === next.id ? next : el) : [...prev, next]);
          setEditingText(undefined);
          setSelectedDrawnIndex(null);
          pickTool("select");
        }} />}
      {isTemporaryDrawing && toolMode === "drawLine" && !numericPanelClosed && (
        <form className="cad-numeric-panel"
          aria-label={tr("رسم خط بالإحداثيات")} onSubmit={(event) => {
            event.preventDefault();
            if (!linePreview || !onCreateLine(linePreview.start, linePreview.end)) { setLineInputError(true); return; }
            fitAfterLine.current = true;
            setActivePoints([]);
            setPreviewPt(null);
            setLineInputError(false);
          }}>
          <label className="grid gap-1">{tr("البداية X,Y")}
            <input type="text" dir="ltr" className="w-32 rounded border border-border-subtle bg-surface-panel px-2 py-1 text-text"
              placeholder="0,0" value={lineStartInput} onChange={(e) => { setLineStartInput(e.target.value); setLineInputError(false); }} />
          </label>
          <label className="grid gap-1">{tr("النهاية X,Y أو @dX,dY")}
            <input type="text" dir="ltr" className="w-36 rounded border border-border-subtle bg-surface-panel px-2 py-1 text-text"
              placeholder="@300,400" value={lineEndInput} onChange={(e) => { setLineEndInput(e.target.value); setLineInputError(false); }} />
          </label>
          <button type="submit" className="btn btn-primary" disabled={!engineeringUnit}>{tr("رسم خط رقمي")}</button>
          <button type="button" className="cad-panel-close" aria-label={tr("إغلاق الإدخال الرقمي")} title={tr("إغلاق الإدخال الرقمي")}
            onClick={()=>setNumericPanelClosed(true)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();setNumericPanelClosed(true);}}}><X aria-hidden="true" size={16}/></button>
          {!engineeringUnit && <span>{tr("حدد وحدة الرسم لاستخدام الإدخال الرقمي.")}</span>}
          {lineInputError && <span role="alert">{tr("أدخل نقطتين مختلفتين وصالحتين بصيغة X,Y.")}</span>}
          {engineeringUnit && lastEngineeringLength !== undefined && (
            <output className="qto-nums" aria-label={tr("طول آخر خط")}>
              {tr("طول آخر خط")}{" "}<bdi>{Number(lastEngineeringLength.toPrecision(12))} {unitLabel(engineeringUnit)}</bdi>
            </output>
          )}
        </form>
      )}
      {isTemporaryDrawing && numericShape && !numericPanelClosed && <NumericShapeForm key={`${sheet.id}:${numericShape}`} type={numericShape} unit={engineeringUnit}
        onClose={()=>setNumericPanelClosed(true)}
        onCreate={(shape) => {
          setDrawnElements((previous) => [...previous, shape]);
          fitAfterLine.current = true;
          setActivePoints([]);
          setPreviewPt(null);
        }} />}
      {(toolMode === "trim" || toolMode === "extend") && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-subtle bg-surface-panel px-3 py-2 text-xs">
          <span role="status">{tr(!boundaryId ? "اختر خط الحد." : toolMode === "trim" ? "انقر على جزء الخط الذي تريد قصّه." : "انقر قرب طرف الخط الذي تريد تمديده.")}</span>
          {boundaryError && <span role="alert" className="text-red-600">{tr(boundaryId ? "اختر خطًا آخر يتقاطع مع الحد الفعلي في الاتجاه المطلوب." : "اختر خطًا ظاهرًا ليكون الحد.")}</span>}
          <button type="button" className="btn btn-outline" onClick={() => { setSelectedDrawnIndex(null); pickTool("select"); }}>{tr("إلغاء")}</button>
        </div>
      )}
      {isConnectionTool(toolMode) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-subtle bg-surface-panel px-3 py-2 text-xs" data-connection-tool={toolMode}>
          {(toolMode === "fillet" || toolMode === "chamfer") && (
            <label className="inline-flex flex-wrap items-center gap-2">
              {tr(toolMode === "fillet" ? "نصف قطر التدوير" : "مسافة الشطف على كل خط")}
              <bdi>{engineeringUnit ? unitLabel(engineeringUnit) : tr("وحدات اللوحة")}</bdi>
              <input dir="ltr" inputMode="decimal" value={connectionSize} onChange={(e) => { setConnectionSize(e.target.value); setConnectionError(""); }}
                className="w-24 rounded border border-border-subtle bg-surface-panel px-2 py-1 text-text" />
            </label>
          )}
          <span role="status">{tr(toolMode === "break" ? "انقر على موضع التقسيم داخل الخط." :
            toolMode === "join" ? (connectionPick ? "اختر العنصر الثاني." : "اختر العنصر الأول.") :
            connectionPick ? "انقر على الجانب الذي تريد إبقاءه من الخط الثاني." : "انقر على الجانب الذي تريد إبقاءه من الخط الأول.")}</span>
          {connectionError && <span role="alert" className="text-red-600">{connectionError}</span>}
          <button type="button" className="btn btn-outline" onClick={() => { setSelectedDrawnIndex(null); pickTool("select"); }}>{tr("إلغاء")}</button>
        </div>
      )}
      {dxfImportReport && (
        <details className="shrink-0 border-b border-border-subtle bg-surface-panel px-3 py-1 text-xs" data-dxf-import-report>
          <summary className="cursor-pointer text-text-muted">
            {tr("تقرير قراءة DXF")} · {tr("{0} عنصر مقروء", [dxfImportReport.entityCount])}
          </summary>
          <div className="flex flex-wrap gap-x-4 gap-y-1 py-1">
            {dxfImportReport.version && <bdi>{dxfImportReport.version}</bdi>}
            <bdi>{dxfSummary?.sourceEncoding}</bdi>
            <span>{tr("{0} عنصر تعذر قراءته", [sumReport(dxfImportReport.skipped)])}</span>
            <span>{tr("{0} عنصر غير مدعوم", [sumReport(dxfImportReport.unsupported)])}</span>
            {dxfImportReport.truncated && <span>{tr("الملف غير مكتمل؛ عُرضت العناصر التي أمكن قراءتها.")}</span>}
            {dxfImportReport.repairs.length > 0 && <span>{tr("أُعيدت مزامنة القراءة أو تعذر إكمال بعض الأقسام.")}</span>}
          </div>
        </details>
      )}

      {/* Main Interactive Stage */}
      <div
        ref={containerRef}
        data-model-space={isTemporaryDrawing ? (cadDark?"dark":"light"):undefined}
        role="region"
        tabIndex={0}
        aria-label={tr("لوحة الرسم")}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onLostPointerCapture={e=>{if(middleDrag.current?.id===e.pointerId)endPointer(e);}}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") { setHover(null); setPreviewPt(null); } }}
        onClick={handleContainerClick}
        onAuxClick={e=>{if(e.button===1)e.preventDefault();}}
        // The zoomed drawing overflows this box; focusing a field inside it (layer search) must not scroll it sideways.
        onScroll={(e) => { e.currentTarget.scrollLeft = 0; e.currentTarget.scrollTop = 0; }}
        style={{ touchAction: "none", backgroundColor: cadDark ? DXF_DARK_BG : dxfView || isTemporaryDrawing ? MODEL_LIGHT_BG : undefined }}
        className={`flex-1 relative w-full h-full overflow-hidden select-none ${
          isDragging && middleDrag.current ? "cursor-grabbing"
          : toolMode === "select" ? (isDragging ? "cursor-grabbing" : "cursor-grab")
          : toolMode === "zoomWindow" ? "cursor-crosshair"
          : draftCrosshair || (POINT_MODES.includes(toolMode) && hover) ? "cursor-none" : "cursor-crosshair"
        }`}
      >
        {preview && <svg data-shape-preview aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 h-full w-full"
          style={engineeringOverlayStyle} strokeDasharray="5 3">{preview}</svg>}
        {(draftCrosshair || nativeLineStart || shapeAnchor) && <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 h-full w-full">
          {shapeAnchor && <rect x={shapeAnchor.x - 3} y={shapeAnchor.y - 3} width="6" height="6" fill="none" stroke={cadDark ? "#8ff7ed" : "#006c66"}/>}
          {nativeLineStart && <>
            {nativeLineEnd && <line data-draft-line-preview x1={nativeLineStart.x} y1={nativeLineStart.y} x2={nativeLineEnd.x} y2={nativeLineEnd.y} stroke={cadDark ? "#65e2db" : "#087f79"} strokeDasharray="5 3"/>}
            <rect x={nativeLineStart.x - 3} y={nativeLineStart.y - 3} width="6" height="6" fill="none" stroke={cadDark ? "#65e2db" : "#087f79"}/>
          </>}
          {draftCrosshair && <path data-draft-crosshair transform={`translate(${draftCrosshair.x} ${draftCrosshair.y})`}
            d="M-18 0H-3M3 0H18M0 -18V-3M0 3V18M-1 0H1" fill="none" strokeWidth="1.5" stroke={cadDark ? "#ffffff" : "#152b40"}/>}
        </svg>}
        {draftingHints && nativePreviewMode && <p className="pointer-events-none absolute bottom-2 end-2 z-20 rounded bg-surface-panel px-2 py-1 text-xs text-text">
          {tr(activePoints.length ? "حرّك المؤشر واضغط لتثبيت النقطة التالية." : "اضغط على اللوحة لتحديد نقطة البداية.")}
        </p>}
      {showLayersDropdown && drawingLayers && (
        <section aria-label={tr("طبقات المخطط")} className="cad-layer-palette" data-native-layer-palette onPointerDown={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()} onPointerMove={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold">{tr("طبقات المخطط")}</h2>
            <button type="button" onClick={() => setShowLayersDropdown(false)} aria-label={tr("إغلاق")} className="cad-panel-close"><X aria-hidden="true" className="h-4 w-4" /></button>
          </div>
          <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => {
            event.preventDefault();
            const name = layerName.trim();
            if (!validDrawingLayerName(name) || drawingLayers.layers.some((layer) => layer.name.toLowerCase() === name.toLowerCase())) {
              setLayerNameError(true);
              return;
            }
            changeDraftLayer({ type: "add", id: crypto.randomUUID(), name });
            setLayerName("");
            setLayerNameError(false);
          }}>
            <input aria-label={tr("اسم الطبقة")} value={layerName} maxLength={80} placeholder={tr("اسم الطبقة")}
              onChange={(event) => { setLayerName(event.target.value); setLayerNameError(false); }}
              className="rounded border border-border-subtle bg-surface-panel px-2 py-1 text-text" />
            <button type="submit" disabled={drawingLayers.layers.length >= MAX_DRAWING_LAYERS} className="btn btn-primary">{tr("إضافة طبقة")}</button>
            {layerNameError && <span role="alert">{tr("أدخل اسم طبقة صالحًا وغير مستخدم.")}</span>}
          </form>
          <ul className="mt-2 grid max-h-32 gap-1 overflow-y-auto">
            {drawingLayers.layers.map((layer) => {
              const active = layer.id === drawingLayers.activeLayerId;
              const visible = layer.visible !== false;
              return <li key={layer.id} data-drawing-layer={layer.name} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border-subtle px-2 py-1">
                <bdi className="break-all font-medium">{layer.name}</bdi>
                <div className="flex gap-2">
                  <button type="button" aria-pressed={active} disabled={active || !visible} onClick={() => changeDraftLayer({ type: "activate", id: layer.id })} className="btn btn-outline">
                    {tr(active ? "طبقة نشطة" : "تعيين كطبقة نشطة")}
                  </button>
                  <button type="button" disabled={active} aria-label={tr(visible ? "إخفاء {0}" : "إظهار {0}", [layer.name])}
                    title={active ? tr("عيّن طبقة أخرى قبل إخفاء الطبقة النشطة.") : undefined}
                    onClick={() => changeDraftLayer({ type: "toggle", id: layer.id })} className="btn btn-outline">
                    {tr(visible ? "إخفاء {0}" : "إظهار {0}", [layer.name])}
                  </button>
                </div>
              </li>;
            })}
          </ul>
        </section>
      )}
        {isTemporaryDrawing && <>
          {showGrid && <div className="cad-model-grid" aria-hidden="true" style={(()=>{
            const origin=rotP({x:size.w/2,y:size.h/2},rot);
            const spacing=engineeringUnit?zoom*10**Math.ceil(Math.log10(12/zoom)):20;
            return {backgroundPosition:(engineeringUnit?pan.x+origin.x*zoom:size.w/2)+"px "+(engineeringUnit?pan.y+origin.y*zoom:size.h/2)+"px",backgroundSize:[spacing,spacing,5*spacing,5*spacing].map(n=>n+"px "+n+"px").join(",")};
          })()}/>}
          <svg aria-hidden="true" className="cad-ucs" viewBox="0 0 86 86" direction="ltr">
            <g transform={`rotate(${engineeringUnit?rot*90:0} 43 43)`} strokeWidth="1.6" fill="none">
              <path stroke="#e96660" d="M43 43H74m-6-4 6 4-6 4"/>
              <path stroke="#37be8c" d="M43 43V12m-4 6 4-6 4 6"/>
              <rect x="40" y="40" width="6" height="6" stroke="currentColor"/>
              <g fill="currentColor" fontSize="10"><text x="77" y="47">X</text><text x="40" y="10">Y</text></g>
            </g>
          </svg>
        </>}
        {dxfView && <canvas ref={dxfCanvasRef} className="absolute inset-0 pointer-events-none" style={{ width: "100%", height: "100%" }} />}
              {windowCount > 0 && <output className="pointer-events-none absolute end-3 top-3 z-20 rounded border border-border-subtle bg-surface-panel px-2 py-1 text-xs">
          {tr("عدد العناصر المحددة {0}", [windowCount])}
        </output>}
        {windowSelect && drawingLayers && (() => {
          const { x, y } = localPoint(windowSelect.x, windowSelect.y);
          return <div className="pointer-events-none absolute z-20 border border-sky-500 bg-sky-500/15" data-selection-window
            style={{ left: x, top: y, width: windowSelect.w, height: windowSelect.h }} />;
        })()}
        {snapMarker && <svg data-draft-snap={snapMarker.kind} className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2"
          width={20} height={20} viewBox="0 0 20 20" style={{ left: snapMarker.at.x, top: snapMarker.at.y }} aria-hidden="true">
          <g fill="none" stroke="#16a34a" strokeWidth={2.5}>
            {snapMarker.kind === "end" && <rect x={4} y={4} width={12} height={12} />}
            {snapMarker.kind === "mid" && <path d="M10 3 17 16H3Z" />}
            {snapMarker.kind === "center" && <circle cx={10} cy={10} r={6} />}
            {snapMarker.kind === "intersection" && <path d="M4 4L16 16M4 16L16 4" />}
            {snapMarker.kind === "quadrant" && <path d="M10 2L18 10L10 18L2 10Z" />}
            {snapMarker.kind === "ortho" && <path d="M4 4V16H16" stroke="#d97706" />}
            {snapMarker.kind === "polar" && <path d="M3 17L17 3M3 17H11" stroke="#0ea5e9" />}
          </g>
        </svg>}
        {drawnElements.length > 0 && (
          <svg ref={draftSvgRef} data-draft-geometry className="absolute inset-0 pointer-events-none" style={{ width: "100%", height: "100%", ...engineeringOverlayStyle }}>
            {paintOrder}
          </svg>
        )}
        {hatchTool && engineeringUnit && <svg data-hatch-preview className="absolute inset-0 pointer-events-none" style={{width:"100%",height:"100%",...engineeringOverlayStyle}}>
          {hatchPreview && <HatchGraphics element={hatchPreview} zoom={zoom}/>}
          {visibleDrawnElements.filter(el=>el.id && hatchIds.has(el.id)).map(el=>{
            const ring=makeHatch([el],hatchColor,100);
            return ring?.hatch?<path key={el.id} d={hatchGeometry(ring.points,ring.hatch,"mm").path} fill="none" stroke="#f59e0b" strokeDasharray="5 3" strokeWidth={2/zoom}/>:null;
          })}
        </svg>}
        {insertPreview && chosenBlock && <svg data-block-preview className="absolute inset-0 pointer-events-none" style={{width:"100%",height:"100%",...engineeringOverlayStyle}}>
          <BlockGraphics members={blockGeometry(blockLibrary,insertPreview)} width={draftWidth} height={draftHeight} highlight="#0284c7"/>
        </svg>}
        {dimensionTool && engineeringUnit && activePoints.length>0 &&
          <svg className="absolute inset-0 pointer-events-none" style={{width:"100%",height:"100%",...engineeringOverlayStyle}}>
            {activePoints.map((p,i)=><circle key={i} cx={p.x*STAGE_W} cy={p.y*STAGE_H} r={4/zoom} fill={p.endpoint?"#0d9488":"#f59e0b"}/>)}
            {dimensionPreview && <DrawingDimension element={dimensionPreview} unit={engineeringUnit} color="#0284c7"/>}
          </svg>}
        {gripEntity?.id && gripPoints.map((point, index) => {
          if (index > 2 && index === gripPoints.length - 1 && point.x === gripPoints[0].x && point.y === gripPoints[0].y) return null;
          let position = point;
          if (gripEntity.type === "arc" && index === 2) {
            const [center, start, end] = gripPoints.map(({ x, y }) => ({ x: x * draftWidth, y: y * draftHeight }));
            const arc = draftArc(center, start, end, 1);
            position = { x: arc.end.x / draftWidth, y: arc.end.y / draftHeight };
          }
          const { x, y } = gripPosition(position);
          if (x < 0 || y < 0 || x > size.w || y > size.h) return null;
          const active = activeGrip?.id === gripEntity.id && activeGrip?.index === index;
          return <button key={index} type="button" data-grip={index} aria-pressed={active}
            aria-label={tr("مقبض تحرير {0}", [index + 1])}
            className={`absolute z-30 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-white shadow ${active ? "bg-orange-500" : "bg-blue-600"}`}
            style={{ left: x, top: y }} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
              event.stopPropagation();
              setActiveGrip(active ? undefined : { id: gripEntity.id!, index });
              setHover(null);
            }} />;
        })}
        {activeGrip && <output role="status" className="pointer-events-none absolute start-3 top-3 z-20 rounded border border-border-subtle bg-surface-panel px-2 py-1 text-xs">
          {tr("انقر لاختيار موضع المقبض الجديد.")}
        </output>}
        <div
          className={`absolute inset-0 ${dxfView ? "" : "transition-transform"} origin-top-left flex items-center justify-center pointer-events-auto`}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rot * 90}deg)`,
          }}
        >
          {showGrid && !isTemporaryDrawing && (
            <svg className="absolute inset-0 z-5 pointer-events-none" width={STAGE_W} height={STAGE_H} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} style={{ filter: cadDark ? "invert(0.9) hue-rotate(180deg)" : undefined }}>
              <defs>
                <pattern id="grid" x="0" y="0" width={Math.max(20, 40 / zoom)} height={Math.max(20, 40 / zoom)} patternUnits="userSpaceOnUse">
                  <path d="M 20 0 L 0 0 0 20" fill="none" stroke={cadDark ? "#334155" : "#cbd5e1"} strokeWidth={1 / zoom} />
                </pattern>
              </defs>
              <rect width={STAGE_W} height={STAGE_H} fill="url(#grid)" />
            </svg>
          )}
          {sheet.imageUrl ? (
            <img
              ref={imgRef}
              src={sheet.imageUrl}
              alt={sheet.title}
              className="max-w-none max-h-none shrink-0 pointer-events-none"
              style={{ width: `${STAGE_W}px`, height: `${STAGE_H}px`, objectFit: "contain", filter: cadDark ? "invert(0.9) hue-rotate(180deg)" : undefined }}
              onLoad={(e) => { const im = e.currentTarget; if (im.naturalWidth && im.naturalHeight) setLoadedImage({ url: sheet.imageUrl, aspect: im.naturalWidth / im.naturalHeight }); }}
            />
          ) : sheet.fileType === "dxf" && sheet.dxfRawSummary ? (
            <div style={{ width: STAGE_W, height: STAGE_H, flexShrink: 0 }} />
          ) : (
            <div
              className="w-[1000px] h-[700px]"
              style={{ filter: cadDark ? "invert(0.9) hue-rotate(180deg)" : undefined }}
              dangerouslySetInnerHTML={{ __html: svgContent }}
            />
          )}

          <div className="absolute pointer-events-none" style={{ left: stageOx, top: stageOy, width: STAGE_W, height: STAGE_H }}>
          {/* Visual Search Highlight Boxes */}
          {highlightedTokens.map((tok) => (
            <div
              key={tok.id}
              className="absolute z-20 pointer-events-none border-2 border-cyan-400 bg-cyan-400/25 rounded-sm shadow-[0_0_12px_rgba(34,211,238,0.8)] animate-pulse"
              style={{
                left: `${tok.x * STAGE_W}px`,
                top: `${tok.y * STAGE_H}px`,
                width: `${Math.max(24, tok.w * STAGE_W)}px`,
                height: `${Math.max(18, tok.h * STAGE_H)}px`,
              }}
            />
          ))}


          {/* Measurements: saved ones and the one being drawn */}
          <svg className="absolute inset-0 z-10 pointer-events-none" width={STAGE_W} height={STAGE_H} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}>
            {visiblePins.map((pin) => {
              if (pin.type === "count") return null;
              if (pin.type === "angle" && pin.points.length < 3) return null;
              if ((pin.type === "length" || pin.type === "area") && pin.points.length < 2) return null;
              if (pin.type === "radius" && pin.points.length < 3) return null;
              const pts = pin.points.map((q) => `${q.x * STAGE_W},${q.y * STAGE_H}`).join(" ");
              const on = pin.id === selectedPinId;
              return pin.type === "area"
                ? <path key={pin.id} d={areaPath(pin.points, pin.bulges)} fill={pin.color} fillOpacity={on ? 0.35 : 0.2} stroke={pin.color} strokeWidth={(on ? 4 : 2.5) / zoom} vectorEffect="non-scaling-stroke" />
                : pin.type === "radius"
                  ? (() => {
                      const circle = circleThroughThreePoints(pin.points);
                      return circle ? <circle key={pin.id} cx={circle.x} cy={circle.y} r={circle.radius} fill="none" stroke={pin.color} strokeWidth={(on ? 5 : 3.5) / zoom} vectorEffect="non-scaling-stroke" /> : null;
                    })()
                : pin.type === "point"
                  ? <circle key={pin.id} cx={pin.points[0].x * STAGE_W} cy={pin.points[0].y * STAGE_H} r={(on ? 7 : 5) / zoom} fill={pin.color} stroke="white" strokeWidth={2 / zoom} vectorEffect="non-scaling-stroke" />
                : pin.type === "angle"
                  ? <React.Fragment key={pin.id}>
                      <polyline points={pin.points.slice(0, 3).map((q) => `${q.x * STAGE_W},${q.y * STAGE_H}`).join(" ")} fill="none" stroke={pin.color} strokeWidth={(on ? 5 : 3.5) / zoom} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                      <path d={`M${pin.points[1].x * STAGE_W} ${pin.points[1].y * STAGE_H}L${pin.points[0].x * STAGE_W} ${pin.points[0].y * STAGE_H}M${pin.points[1].x * STAGE_W} ${pin.points[1].y * STAGE_H}L${pin.points[2].x * STAGE_W} ${pin.points[2].y * STAGE_H}`} fill="none" stroke={pin.color} strokeWidth={(on ? 4 : 2.5) / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} vectorEffect="non-scaling-stroke" />
                    </React.Fragment>
                  : <polyline key={pin.id} points={pts} fill="none" stroke={pin.color} strokeWidth={(on ? 5 : 3.5) / zoom} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />;
            })}
            {!dimensionTool && activePoints.length >= 2 && (toolMode === "area"
              ? <path d={areaPath(activePoints, activeBulges)} fill="#14b8a6" fillOpacity={0.18} stroke="#0d9488" strokeWidth={(3) / zoom} strokeDasharray={`${8 / zoom} ${5 / zoom}`} vectorEffect="non-scaling-stroke" />
              : toolMode === "length"
                ? <polyline points={activePoints.map((q) => `${q.x * STAGE_W},${q.y * STAGE_H}`).join(" ")} fill="none" stroke="#0d9488" strokeWidth={(3.5) / zoom} strokeDasharray={`${8 / zoom} ${5 / zoom}`} vectorEffect="non-scaling-stroke" />
                : toolMode === "radius" && activePoints.length >= 3
                  ? (() => {
                      const circle = circleThroughThreePoints(activePoints);
                      return circle ? <circle cx={circle.x} cy={circle.y} r={circle.radius} fill="none" stroke="#0d9488" strokeWidth={3 / zoom} strokeDasharray={`${8 / zoom} ${5 / zoom}`} vectorEffect="non-scaling-stroke" /> : null;
                    })()
                : toolMode === "angle" && activePoints.length >= 3
                  ? <>
                      <polyline points={activePoints.slice(0, 3).map((q) => `${q.x * STAGE_W},${q.y * STAGE_H}`).join(" ")} fill="none" stroke="#d97706" strokeWidth={(3.5) / zoom} strokeDasharray={`${8 / zoom} ${5 / zoom}`} vectorEffect="non-scaling-stroke" />
                      <path d={`M${activePoints[1].x * STAGE_W} ${activePoints[1].y * STAGE_H}L${activePoints[0].x * STAGE_W} ${activePoints[0].y * STAGE_H}M${activePoints[1].x * STAGE_W} ${activePoints[1].y * STAGE_H}L${activePoints[2].x * STAGE_W} ${activePoints[2].y * STAGE_H}`} fill="none" stroke="#d97706" strokeWidth={(2.5) / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} vectorEffect="non-scaling-stroke" />
                    </>
                  : toolMode === "dimLinear" && activePoints.length >= 2
                    ? <polyline points={activePoints.map((q) => `${q.x * STAGE_W},${q.y * STAGE_H}`).join(" ")} fill="none" stroke="#0d9488" strokeWidth={(3) / zoom} strokeDasharray={`${8 / zoom} ${5 / zoom}`} vectorEffect="non-scaling-stroke" />
                    : toolMode === "leader" && activePoints.length >= 2
                      ? <polyline points={activePoints.map((q) => `${q.x * STAGE_W},${q.y * STAGE_H}`).join(" ")} fill="none" stroke="#0d9488" strokeWidth={(3) / zoom} strokeDasharray={`${8 / zoom} ${5 / zoom}`} vectorEffect="non-scaling-stroke" />
                      : null)}
            {picked && toolMode === "select" && <path d={picked.d} fill={picked.closed ? "#22d3ee" : "none"} fillOpacity={0.15} stroke="#22d3ee" strokeWidth={(3.5) / zoom} vectorEffect="non-scaling-stroke" />}
            {smart?.segs && <path d={smart.segs} fill="none" stroke="#f59e0b" strokeWidth={(3) / zoom} strokeOpacity={0.85} vectorEffect="non-scaling-stroke" />}
            {smart?.poly && <polygon points={smart.poly.map((q) => `${q.x * STAGE_W},${q.y * STAGE_H}`).join(" ")} fill="#f59e0b" fillOpacity={0.25} stroke="#d97706" strokeWidth={(2.5) / zoom} vectorEffect="non-scaling-stroke" />}
            {smart && !smart.poly && smart.points.map((q, i) => (
              <g key={i}>
                <circle cx={q.x * STAGE_W} cy={q.y * STAGE_H} r={5 / zoom} fill="none" stroke="#d97706" strokeWidth={(2.5) / zoom} vectorEffect="non-scaling-stroke" />
                <circle cx={q.x * STAGE_W} cy={q.y * STAGE_H} r={1 / zoom} fill="#d97706" vectorEffect="non-scaling-stroke" />
              </g>
            ))}
            {/* Smart result badges on every matched item */}
            {smart && smart.points.length > 0 && smart.points.map((q, i) => (
              <div key={`badge-${i}`} className="absolute z-20 pointer-events-none" style={{ left: q.x * STAGE_W, top: (q.y * STAGE_H - 20), transform: `translate(-50%, 0) rotate(${-rot * 90}deg) scale(${1 / zoom})`, whiteSpace: "nowrap" }}>
                <div className="bg-orange-500/90 text-white rounded-[3px] px-1 py-0.5 text-[9px] font-bold shadow-sm">
                  {smart.points.length > 1 ? i + 1 : smart.value.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                </div>
              </div>
            ))}
            {/* Smart result value badges on canvas */}
            {smart && smart.points.length > 0 && (
              <div className="absolute z-20 pointer-events-none" style={{ left: smart.points[0].x * STAGE_W, top: (smart.points[0].y * STAGE_H - 24), transform: `translate(-50%, 0) rotate(${-rot * 90}deg) scale(${1 / zoom})`, whiteSpace: "nowrap" }}>
                <div className="bg-surface/95 backdrop-blur border border-border-subtle rounded-lg px-1.5 py-0.5 shadow-sm text-[10px] font-bold text-text font-mono qto-nums">
                  {smart.value.toLocaleString("en-US", { maximumFractionDigits: 2 })} <span className="text-xs text-text-muted">{nativeUnitLabel(smart.type)}</span>
                </div>
              </div>
            )}
            {focusHits.map((t, i) => {
              const b = tokBox(t), pad = 4 / zoom;
              return <rect key={`f${i}`} x={b.x - pad} y={b.y - pad} width={b.w + 2 * pad} height={b.h + 2 * pad} rx={3 / zoom} fill="#14b8a6" fillOpacity={0.22} stroke="#0d9488" strokeWidth={2 / zoom} />;
            })}
            {searchOpen && searchHits.map((t, i) => {
              const b = tokBox(t), on = i === searchIdx, pad = 3 / zoom;
              return <rect key={`s${i}`} x={b.x - pad} y={b.y - pad} width={b.w + 2 * pad} height={b.h + 2 * pad} fill="#facc15" fillOpacity={on ? 0.35 : 0.15} stroke={on ? "#f59e0b" : "#facc15"} strokeWidth={(on ? 2.5 : 1.2) / zoom} />;
            })}
            {[...markups, ...(mkDraft ? [mkDraft] : [])].map((m) => m.kind === "text"
              ? <text key={m.id} x={m.points[0].x * STAGE_W} y={m.points[0].y * STAGE_H} fill={m.color} fontSize={m.size || 14} fontWeight={700} fontFamily="sans-serif" direction="ltr" textAnchor="start" style={{ direction: "ltr" }}>{m.text}</text>
              : <path key={m.id} d={markupPath(m, STAGE_W, STAGE_H, m.size || 14, m.size || 18)} fill="none" stroke={m.color} strokeWidth={2.5 / zoom} strokeLinejoin="round" strokeLinecap="round" />)}
            {textDraft && <circle cx={textDraft.p.x * STAGE_W} cy={textDraft.p.y * STAGE_H} r={4 / zoom} fill={markupColor} />}
            {(() => {
              const h = loupe || hover;
              if (!h || !POINT_MODES.includes(toolMode)) return null;
              const last = activePoints[activePoints.length - 1], first = activePoints[0];
              const w = 1.5 / zoom, r = 7 / zoom, { x, y } = h.p;
              return (
                <g>
                  {last && toolMode !== "count" && toolMode !== "angle" && <line x1={last.x * STAGE_W} y1={last.y * STAGE_H} x2={x} y2={y} stroke="#14b8a6" strokeWidth={2 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} />}
                  {toolMode === "angle" && activePoints.length === 1 && <line x1={activePoints[0].x * STAGE_W} y1={activePoints[0].y * STAGE_H} x2={x} y2={y} stroke="#d97706" strokeWidth={2 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} />}
                  {toolMode === "angle" && activePoints.length === 2 && (
                    <g>
                      <line x1={activePoints[0].x * STAGE_W} y1={activePoints[0].y * STAGE_H} x2={activePoints[1].x * STAGE_W} y2={activePoints[1].y * STAGE_H} stroke="#d97706" strokeWidth={2 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} />
                      <line x1={activePoints[1].x * STAGE_W} y1={activePoints[1].y * STAGE_H} x2={x} y2={y} stroke="#d97706" strokeWidth={2 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} />
                    </g>
                  )}
                  {first && toolMode === "area" && activePoints.length >= 2 && <line x1={first.x * STAGE_W} y1={first.y * STAGE_H} x2={x} y2={y} stroke="#14b8a6" strokeOpacity={0.5} strokeWidth={1.5 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} />}
                  {!drawingLayers && h.kind === "end" && <rect x={x - r} y={y - r} width={2 * r} height={2 * r} fill="none" stroke="#22c55e" strokeWidth={2 * w} />}
                  {!drawingLayers && h.kind === "mid" && <path d={`M${x} ${y - r * 1.2}L${x + r * 1.1} ${y + r * 0.8}L${x - r * 1.1} ${y + r * 0.8}Z`} fill="none" stroke="#22c55e" strokeWidth={2 * w} />}
                  {h.kind === "near" && <path d={`M${x - r} ${y - r}L${x + r} ${y + r}L${x - r} ${y + r}L${x + r} ${y - r}Z`} fill="none" stroke="#22c55e" strokeWidth={2 * w} />}
                  {!h.kind || h.kind === "ortho" ? <circle cx={x} cy={y} r={3 / zoom} fill="#f59e0b" /> : null}
                </g>
              );
            })()}
            {/* Zoom window rectangle */}
            {zoomWindow && (
              <rect x={zoomWindow.x - pan.x} y={zoomWindow.y - pan.y} width={zoomWindow.w} height={zoomWindow.h}
                fill="rgba(14, 165, 233, 0.15)" stroke="#0ea5e9" strokeWidth={2 / zoom} strokeDasharray={`${8 / zoom} ${4 / zoom}`} vectorEffect="non-scaling-stroke" />
            )}
          </svg>

          {!dimensionTool && !nativeLineStart && !nativePreviewMode && activePoints.map((pt, idx) => (
            <div key={`a${idx}`} className="absolute z-20 w-3.5 h-3.5 rounded-full bg-teal-500 ring-2 ring-white pointer-events-none" style={{ left: pt.x * STAGE_W, top: pt.y * STAGE_H, transform: `translate(-50%, -50%) rotate(${-rot * 90}deg) scale(${1 / zoom})` }} />
          ))}

          {/* Live preview rubber-band line (from last point to hovered/snapped position) */}
          {!dimensionTool && !nativeLineStart && !nativePreviewMode && previewPt && toolMode !== "count" && activePoints.length > 0 && (
            <div className="absolute z-10 pointer-events-none" style={{ left: previewPt.x * STAGE_W, top: previewPt.y * STAGE_H, transform: `translate(-50%, -50%) rotate(${-rot * 90}deg) scale(${1 / zoom})` }}>
              <svg width={STAGE_W} height={STAGE_H} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} className="absolute inset-0 pointer-events-none">
                {toolMode === "radius" && activePoints.length === 2
                  ? (() => {
                      const circle = circleThroughThreePoints([...activePoints, previewPt]);
                      return circle
                        ? <circle cx={circle.x} cy={circle.y} r={circle.radius} fill="none" stroke="#0d9488" strokeWidth={2.5 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} vectorEffect="non-scaling-stroke" />
                        : <polyline points={[activePoints[activePoints.length - 1], previewPt].map((q) => `${q.x * STAGE_W},${q.y * STAGE_H}`).join(" ")} fill="none" stroke="#0d9488" strokeWidth={2.5 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} vectorEffect="non-scaling-stroke" />;
                    })()
                  : toolMode === "angle" && activePoints.length === 2
                  ? <>
                      <polyline points={[
                        { x: activePoints[0].x * STAGE_W, y: activePoints[0].y * STAGE_H },
                        { x: activePoints[1].x * STAGE_W, y: activePoints[1].y * STAGE_H },
                        { x: previewPt.x * STAGE_W, y: previewPt.y * STAGE_H }
                      ].map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke="#d97706" strokeWidth={2.5 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} vectorEffect="non-scaling-stroke" />
                      <line x1={activePoints[1].x * STAGE_W} y1={activePoints[1].y * STAGE_H} x2={previewPt.x * STAGE_W} y2={previewPt.y * STAGE_H} stroke="#d97706" strokeWidth={2 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} vectorEffect="non-scaling-stroke" />
                    </>
                  : <polyline points={[{ x: activePoints[activePoints.length - 1].x * STAGE_W, y: activePoints[activePoints.length - 1].y * STAGE_H }, { x: previewPt.x * STAGE_W, y: previewPt.y * STAGE_H }].map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke="#14b8a6" strokeWidth={2.5 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} vectorEffect="non-scaling-stroke" />}
              </svg>
              </div>
            )}

          {/* Value labels for saved measurement pins on canvas */}
          {visiblePins.map((pin) => {
            if (!pin.points?.length) return null;
            if (pin.type === "angle" && pin.points.length < 3) return null;
            if (pin.type === "point" && pin.coordinates) {
              const labelPoint = pin.points[0];
              return (
                <div key={`val-${pin.id}`} className="absolute z-20 pointer-events-none" style={{ left: labelPoint.x * STAGE_W, top: (labelPoint.y * STAGE_H - 22), transform: `translate(-50%, 0) rotate(${-rot * 90}deg) scale(${1 / zoom})`, whiteSpace: "nowrap" }}>
                  <div className="bg-surface/95 backdrop-blur border border-border-subtle rounded-lg px-1.5 py-0.5 shadow-sm text-[10px] font-bold text-text font-mono qto-nums" dir="ltr">
                    X {pin.coordinates.x.toLocaleString("en-US", { maximumFractionDigits: 2 })} · Y {pin.coordinates.y.toLocaleString("en-US", { maximumFractionDigits: 2 })} {pin.coordinates.unit}
                  </div>
                </div>
              );
            }
            // For angle, show label at the vertex (second point), otherwise at first point
            const labelPoint = pin.type === "angle" ? pin.points[1] : pin.points[0];
            const val = pin.calculatedValue != null ? pin.calculatedValue.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "0";
            return (
              <div key={`val-${pin.id}`} className="absolute z-20 pointer-events-none" style={{ left: labelPoint.x * STAGE_W, top: (labelPoint.y * STAGE_H - 22), transform: `translate(-50%, 0) rotate(${-rot * 90}deg) scale(${1 / zoom})`, whiteSpace: "nowrap" }}>
                <div className="bg-surface/95 backdrop-blur border border-border-subtle rounded-lg px-1.5 py-0.5 shadow-sm text-[10px] font-bold text-text font-mono qto-nums">
                  {val} <span className="text-xs text-text-muted">{td(pin.unit)}</span>
                </div>
              </div>
            );
          })}

          {visiblePins.map((pin) => {
            if (!pin.points?.length) return null;
            // For angle, show all 3 points as clickable pins; for others, just the first point (or all for count)
            const pts = pin.type === "count" ? pin.points : pin.type === "angle" || pin.type === "radius" ? pin.points.slice(0, 3) : [pin.points[0]];
            return pts.map((q, i) => (
              <button
                key={`${pin.id}-${i}`}
                onClick={(e) => { e.stopPropagation(); setToolMode("select"); setActivePoints([]); setSelectedPinId(pin.id === selectedPinId ? null : pin.id); }}
                className={`absolute z-20 grid place-items-center rounded-full text-white shadow-lg ring-2 pointer-events-auto ${pin.id === selectedPinId ? "ring-teal-300 w-7 h-7" : "ring-white/80 w-4 h-4"}`}
                style={{ left: q.x * STAGE_W, top: q.y * STAGE_H, transform: `translate(-50%, -50%) rotate(${-rot * 90}deg) scale(${1 / zoom})`, backgroundColor: pin.color || "#0d9488", minHeight: 0 }}
                aria-label={td(pin.label)}
              >
                <MapPin className="w-3 h-3" />
              </button>
            ));
          })}
          </div>
        </div>

        {/* MiniMap - bottom right of canvas */}
        {showMiniMap && sheet.imageUrl && (
          <MiniMap
            imageUrl={sheet.imageUrl}
            stageW={STAGE_W}
            stageH={STAGE_H}
            containerW={size.w}
            containerH={size.h}
            zoom={zoom}
            pan={pan}
            rot={rot}
            onNavigate={(newPan) => setPan(newPan)}
          />
        )}

        {/* Statistics Panel - top right when DXF is loaded */}
        {showStatistics && dxfStats && (
          <StatisticsPanel
            stats={dxfStats}
          />
        )}

        {searchOpen && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-40 flex w-[min(420px,calc(100%-16px))] items-center gap-1 rounded-xl border border-border-subtle p-1 shadow-xl" dir={dir()} style={{ background: "var(--surface)" }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <Search className="mx-1 w-4 h-4 shrink-0 text-text-muted" />
            <input autoFocus value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder={tr("ابحث عن نص في اللوحة (مثل C2)")}
              onKeyDown={(e) => { if (e.key === "Enter") goToHit(searchIdx + (e.shiftKey ? -1 : 1)); if (e.key === "Escape") setSearchOpen(false); }}
              className="h-9 min-w-0 flex-1 bg-transparent text-[14px] outline-none text-text" />
            <span className="shrink-0 font-mono text-[12px] text-text-muted">{searchQ.trim() ? (searchHits.length ? `${searchIdx + 1}/${searchHits.length}` : "0") : ""}</span>
            <button disabled={!searchHits.length} onClick={() => goToHit(searchIdx - 1)} aria-label={tr("السابق")} className="grid h-9 w-9 place-items-center rounded-lg qto-btn-surface disabled:opacity-40"><ChevronUp className="w-4 h-4" /></button>
            <button disabled={!searchHits.length} onClick={() => goToHit(searchIdx + 1)} aria-label={tr("التالي")} className="grid h-9 w-9 place-items-center rounded-lg qto-btn-surface disabled:opacity-40"><ChevronDown className="w-4 h-4" /></button>
            <button onClick={() => setSearchOpen(false)} aria-label={tr("إغلاق البحث")} className="grid h-9 w-9 place-items-center rounded-lg qto-btn-surface"><X className="w-4 h-4" /></button>
          </div>
        )}
        {loupe && (
          <canvas ref={loupeCanvasRef} className="absolute z-40 pointer-events-none rounded-full border-2 border-teal-500 shadow-2xl"
            style={{ width: LOUPE, height: LOUPE, left: Math.min(Math.max(loupe.cx - LOUPE / 2, 4), size.w - LOUPE - 4), top: loupe.cy - LOUPE - 36 < 4 ? loupe.cy + 36 : loupe.cy - LOUPE - 36 }} />
        )}

        {note && (
          <div className="absolute top-2 start-2 z-40 rounded-xl bg-slate-900/90 px-3 py-2 text-[13px] font-bold text-white shadow-xl" dir={dir()}>{note}</div>
        )}

        {/* Calibration Modal Overlay */}
        {pendingCalibPts && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 bg-text/20 flex items-center justify-center p-4"
          >
            <div className="qto-panel rounded-xl p-5 max-w-sm w-full shadow-xl" style={{ background: "var(--surface)" }}>
              <h3 className="text-sm font-bold text-text flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-amber-700" />
                <span>{tr("أدخل المسافة الحقيقية بين النقطتين")}</span>
              </h3>
              <p className="text-xs text-text-muted">
                {tr("أدخل البعد الحقيقي بالمتر (مثال: المسافة بين محورين = 5.0 م) لمعايرة جميع القياسات على هذه اللوحة.")}
              </p>
              <div className="flex items-center gap-2">
                <NumInput
                  inputMode="decimal" dir="ltr"
                  step="0.01"
                  value={calibMetersInput}
                  onChange={(e) => setCalibMetersInput(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-border-subtle font-mono text-sm text-text qto-input-surface"
                  autoFocus
                />
                <span className="text-xs font-bold text-text-muted">{tr("متر")}</span>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  onClick={() => setPendingCalibPts(null)}
                  className="qto-btn-surface px-3 py-1.5 rounded-lg text-xs"
                >
                  {tr("إلغاء")}
                </button>
                <button
                  onClick={confirmCalibration}
                  className="qto-cta px-4 py-1.5 rounded-lg text-xs font-bold"
                >
                  {tr("اعتماد المعايرة")}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Export Quantities Modal Overlay */}
        {showExportQuantities && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 bg-text/20 flex items-center justify-center p-4"
          >
            <div className="qto-panel rounded-xl p-5 max-w-2xl w-full max-h-[80vh] overflow-y-auto shadow-xl" style={{ background: "var(--surface)" }}>
              {(() => {
                const summary = getQuantitiesSummary();
                const pins = visiblePins.filter((pin) => pin.type !== "point");
                
                if (!summary.hasCalibration) {
                  return (
                    <div className="text-center py-4">
                      <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-amber-100 flex items-center justify-center">
                        <AlertTriangle className="w-8 h-8 text-amber-600" />
                      </div>
                      <h3 className="text-lg font-bold text-text mb-2">{tr("المقياس غير معاير")}</h3>
                      <p className="text-sm text-text-muted mb-4">{tr("لا يمكن تصدير الكميات بدقة لأن مقياس الرسم غير معاير. القيم المعروضة تقريبية.")}</p>
                      <button
                        onClick={() => { setShowExportQuantities(false); setToolMode("calibrate"); setActivePoints([]); }}
                        className="qto-cta px-4 py-2 rounded-lg text-sm font-bold"
                      >
                        {tr("معايرة المقياس أولاً")}
                      </button>
                      <button
                        onClick={() => setShowExportQuantities(false)}
                        className="ml-2 qto-btn-surface px-4 py-2 rounded-lg text-sm"
                      >
                        {tr("إلغاء")}
                      </button>
                    </div>
                  );
                }
                
                if (pins.length === 0) {
                  return (
                    <div className="text-center py-4">
                      <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-slate-100 flex items-center justify-center">
                        <FileText className="w-8 h-8 text-slate-400" />
                      </div>
                      <h3 className="text-lg font-bold text-text mb-2">{tr("لا توجد قياسات")}</h3>
                      <p className="text-sm text-text-muted mb-4">{tr("أضف قياسات (مسافة، مساحة، عدّ، زاوية) على المخطط أولاً، ثم عد للتصدير.")}</p>
                      <button
                        onClick={() => setShowExportQuantities(false)}
                        className="qto-btn-surface px-4 py-2 rounded-lg text-sm"
                      >
                        {tr("إغلاق")}
                      </button>
                    </div>
                  );
                }
                
                return (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <h3 className="text-lg font-bold text-text flex items-center gap-2">
                        <FileText className="w-4 h-4 text-teal-600" />
                        <span>{tr("ملخص الكميات للتصدير")}</span>
                      </h3>
                      <button
                        onClick={() => setShowExportQuantities(false)}
                        className="grid h-8 w-8 place-items-center rounded-lg text-text-muted hover:bg-surface-panel"
                        aria-label={tr("إغلاق")}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    
                    {/* Totals */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 p-3 rounded-lg border border-border-subtle" style={{ background: "var(--surface-elevated)" }}>
                      <div className="text-center">
                        <div className="font-mono text-xl font-bold text-text">{summary.totalItems}</div>
                        <div className="text-xs text-text-muted">{tr("إجمالي القياسات")}</div>
                      </div>
                      <div className="text-center">
                        <div className="font-mono text-xl font-bold text-text">{summary.totalLength.toLocaleString("en-US", { maximumFractionDigits: 2 })} <span className="text-sm font-normal">{summary.lengthUnit}</span></div>
                        <div className="text-xs text-text-muted">{tr("إجمالي الأطوال")}</div>
                      </div>
                      <div className="text-center">
                        <div className="font-mono text-xl font-bold text-text">{summary.totalArea.toLocaleString("en-US", { maximumFractionDigits: 2 })} <span className="text-sm font-normal">{summary.areaUnit}</span></div>
                        <div className="text-xs text-text-muted">{tr("إجمالي المساحات")}</div>
                      </div>
                      <div className="text-center">
                        <div className="font-mono text-xl font-bold text-text">{summary.totalCount} {tr("عدد")}</div>
                        <div className="text-xs text-text-muted">{tr("إجمالي العدّ")}</div>
                      </div>
                    </div>
                    
                    {/* By Category */}
                    <div className="space-y-3 max-h-[50vh] overflow-y-auto">
                      {Object.entries(summary.itemsByCategory).map(([category, items]) => (
                        <div key={category} className="border border-border-subtle rounded-lg overflow-hidden" style={{ background: "var(--surface-elevated)" }}>
                          <div className="px-3 py-2 font-bold text-sm text-text border-b border-border-subtle flex items-center justify-between" style={{ background: "var(--surface-panel)" }}>
                            <span>{category}</span>
                            <span className="font-mono text-xs text-text-muted">{items.length} {tr("بند")}</span>
                          </div>
                          <div className="p-3 space-y-1">
                            {items.map((item, idx) => (
                              <div key={`${category}-${idx}`} className="flex items-center justify-between gap-2 text-sm py-1 px-2 rounded hover:bg-surface-panel transition-colors">
                                <span className="truncate font-medium text-text">{item.label}</span>
                                <span className="font-mono text-text shrink-0">{item.value.toLocaleString("en-US", { maximumFractionDigits: 2 })} <span className="font-normal text-text-muted">{item.unit}</span></span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded text-text-muted" style={{ background: item.color + "20" }}>{item.type}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    
                    {/* Export Actions */}
                    <div className="mt-4 flex justify-end gap-2 pt-3 border-t border-border-subtle">
                      <button
                        onClick={() => {
                          // Copy to clipboard as CSV-like text
                          let csv = `${tr("الصنف")},${tr("القيمة")},${tr("الوحدة")},${tr("النوع")},${tr("الفئة")}\n`;
                          for (const [cat, items] of Object.entries(summary.itemsByCategory)) {
                            for (const item of items) {
                              csv += `"${item.label}",${item.value},"${item.unit}","${item.type}","${cat}"\n`;
                            }
                          }
                          navigator.clipboard.writeText(csv);
                          setNote(tr("تم نسخ جدول الكميات إلى الحافظة"));
                          setShowExportQuantities(false);
                        }}
                        className="qto-cta px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2"
                      >
                        <Copy className="w-4 h-4" />
                        {tr("نسخ كجدول (CSV)")}
                      </button>
                      <button
                        onClick={() => setShowExportQuantities(false)}
                        className="qto-btn-surface px-4 py-2 rounded-lg text-sm"
                      >
                        {tr("إغلاق")}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* Bottom dock: what to do next, then the tools (always labelled, phone first) */}
        <div className="qto-measurement-dock absolute inset-x-0 bottom-0 md:inset-x-auto md:start-0 md:w-[440px] z-30 flex flex-col gap-2 p-2.5 pointer-events-none" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          {(() => {
            const card = "qto-measurement-card pointer-events-auto rounded-2xl border p-3.5 shadow-xl text-start";
            const pin = visiblePins.find((q) => q.id === selectedPinId);
            if (draft) {
              const quick = QUICK[draft.type];
              return (
                <div className={card} style={{ background: "var(--surface)" }}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13px] font-bold" style={{ color: "var(--text-muted)" }}>{typeLabel(draft.type)}{draft.type !== "count" && scaleState === "none" ? tr(" (المقياس غير معاير: تقريبي)") : ""}</span>
                    <span className="font-mono text-2xl font-extrabold" style={{ color: "var(--text-primary)" }}>{valueToNative(draft.type, draft.value).toLocaleString("en-US")} <span className="text-sm" style={{ color: "var(--text-muted)" }}>{nativeUnitLabel(draft.type)}</span></span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {quick.map((q) => (
                      <button key={q.name} onClick={() => { setDraftName(q.name); setDraftCat(q.category); }}
                        className="rounded-full border px-3 py-1.5 text-[13px] font-bold"
                        style={draftName === q.name
                          ? { borderColor: "var(--accent-primary)", background: "var(--accent-bg)", color: "var(--accent-primary)" }
                          : { borderColor: "var(--border-subtle)", background: "var(--surface-elevated)", color: "var(--text-primary)" }}>{q.name}</button>
                    ))}
                  </div>
                  <input value={draftName} onChange={(e) => { setDraftName(e.target.value); setDraftCat(""); }} placeholder={tr("أو اكتب اسم البند")}
                    className="mt-2.5 w-full rounded-xl border px-3 py-2.5 text-[15px]"
                    style={{ background: "var(--surface-elevated)", color: "var(--text-primary)", borderColor: "var(--border-subtle)" }} />
                  <div className="mt-2.5 grid grid-cols-[1fr_auto] gap-2">
                    <button onClick={saveDraft} className="qto-cta h-12 rounded-xl text-[15px] flex items-center justify-center gap-2"><PlusCircle className="w-4 h-4" /> {tr("إضافة للجدول")}</button>
                    <button onClick={() => setDraft(null)} className="h-12 rounded-xl border px-4 text-sm font-bold" style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}>{tr("رجوع")}</button>
                  </div>
                </div>
              );
            }
            if (pin && toolMode === "select") {
              return (
                <div className={card} style={{ background: "var(--surface)" }}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-extrabold truncate" style={{ color: "var(--text-primary)" }}>{td(pin.label)}</span>
                    {pin.type === "point" && pin.coordinates ? (
                      <span className="font-mono text-sm font-extrabold" dir="ltr" style={{ color: "var(--text-primary)" }}>X {pin.coordinates.x.toLocaleString("en-US", { maximumFractionDigits: 2 })} · Y {pin.coordinates.y.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>
                    ) : (
                      <span className="font-mono text-lg font-extrabold" style={{ color: "var(--text-primary)" }}>{pin.calculatedValue} <span className="text-sm" style={{ color: "var(--text-muted)" }}>{td(pin.unit)}</span></span>
                    )}
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <button onClick={() => { onRemoveMeasurementPin(pin.id); setSelectedPinId(null); }} className="h-11 rounded-xl border text-sm font-bold" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>{tr("حذف")}</button>
                  </div>
                </div>
              );
            }
            if (picked && toolMode === "select") {
              const sq = (v: number | undefined) => v == null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
              return (
                <div className={card} style={{ background: "var(--surface)" }}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[12px] font-bold" style={{ color: "var(--text-muted)" }}>{tr("الطبقة")}</div>
                      <div className="truncate font-extrabold" dir="ltr" style={{ textAlign: "right", color: "var(--text-primary)" }}>{picked.layer}</div>
                    </div>
                    <div className="text-end font-mono shrink-0">
                      <div className="text-lg font-extrabold" style={{ color: "var(--text-primary)" }}>{sq(picked.length)} <span className="text-xs" style={{ color: "var(--text-muted)" }}>{td("م")}</span></div>
                      {picked.closed && <div className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>{sq(picked.area)} <span className="text-xs" style={{ color: "var(--text-muted)" }}>{td("م²")}</span></div>}
                    </div>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2">
                    <button onClick={() => { isolateLayer(picked.layer); }} className="h-10 rounded-xl border text-[13px] font-bold" style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}>{tr("عزل الطبقة")}</button>
                    <button onClick={() => { toggleLayer(picked.layer); setPicked(null); }} className="h-10 rounded-xl border text-[13px] font-bold" style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}>{tr("إخفاء الطبقة")}</button>
                    <button onClick={() => setPicked(null)} className="h-10 rounded-xl border text-[13px] font-bold" style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}>{tr("إغلاق")}</button>
                  </div>
                </div>
              );
            }
            if (textDraft) {
              return (
                <div className={card} style={{ background: "var(--surface)" }}>
                  <div className="text-[13px] font-bold" style={{ color: "var(--text-muted)" }}>{tr("نص التعليق")}</div>
                  <input autoFocus value={textDraft.text} onChange={(e) => setTextDraft({ ...textDraft, text: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter" && textDraft.text.trim()) { saveMarkups([...markups, { id: `mk-${Date.now()}`, kind: "text", color: markupColor, points: [textDraft.p], text: textDraft.text.trim(), size: 16 / zoom }]); setTextDraft(null); } }}
                    placeholder={tr("مثال: يراجع مع المصمم")} className="mt-2 w-full rounded-xl border px-3 py-2.5 text-[15px]"
                    style={{ background: "var(--surface-elevated)", color: "var(--text-primary)", borderColor: "var(--border-subtle)" }} />
                  <div className="mt-2.5 grid grid-cols-[1fr_auto] gap-2">
                    <button disabled={!textDraft.text.trim()} onClick={() => { saveMarkups([...markups, { id: `mk-${Date.now()}`, kind: "text", color: markupColor, points: [textDraft.p], text: textDraft.text.trim(), size: 16 / zoom }]); setTextDraft(null); }} className="qto-cta h-11 rounded-xl text-sm disabled:opacity-40">{tr("إضافة التعليق")}</button>
                    <button onClick={() => setTextDraft(null)} className="h-11 rounded-xl border px-4 text-sm font-bold" style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}>{tr("إلغاء")}</button>
                  </div>
                </div>
              );
            }
            if (toolMode === "markup") {
              const hint = markupKind === "text" ? tr("اضغط مكان التعليق ثم اكتب نصه") : markupKind === "eraser" ? tr("اضغط على تعليق لحذفه") : markupKind === "pen" ? tr("ارسم بإصبعك أو بالفأرة") : tr("اسحب على اللوحة لرسم الشكل");
              return (
                <div className={`${card} flex items-center gap-2`} style={{ background: "var(--surface)" }}>
                  <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: markupColor }} />
                  <span className="flex-1 text-[13.5px] font-bold text-slate-800 leading-6">{hint}{onSaveMarkups ? "" : tr(" (لا يُحفظ هنا)")}</span>
                  <button onClick={() => pickTool("select")} className="h-10 rounded-xl border border-slate-300 px-3.5 text-sm font-bold text-slate-700">{tr("إنهاء")}</button>
                </div>
              );
            }
            if (toolMode === "calibrate") {
              return (
                <div className={`${card} flex flex-col gap-2`} style={{ background: "var(--surface)" }}>
                  <span className="flex-1 text-[13.5px] font-bold leading-6" style={{ color: "var(--text-primary)" }}>{activePoints.length === 0 ? tr("عاير المقياس: اضغط طرفي بُعد مكتوب على اللوحة (مثلاً 28.00 م)") : tr("الآن اضغط الطرف الثاني")}</span>
                  {scaleState === "auto" && autoMpp > 0 && (
                    <div className="flex items-center gap-2 border border-amber-100 bg-amber-50 rounded-xl p-2">
                      <span className="text-xs font-bold text-amber-800">{tr("مقياس مكتشف تلقائياً من الملف")}</span>
                      <span className="flex-1 text-sm text-amber-700 truncate">
                        {dxfSummary ? tr("الوحدة: {0}", [dxfUnitShort(dxfSummary)]) : tr("المقياس 1:{0}", [Number((pdfScaleDenominator(sheet.pdfVector) || 0).toFixed(1))])}
                      </span>
                      <button onClick={() => { setToolMode("select"); setActivePoints([]); onCalibrateSheet({ metersPerPixel: autoMpp, referenceMeters: autoMpp * STAGE_W, p1: { x: 0, y: 0 }, p2: { x: 1, y: 0 }, calibratedAt: new Date().toISOString() }, sheet.fileType === "pdf" ? pageNumber : undefined); }} className="h-8 rounded-lg border border-amber-300 px-2 text-xs font-bold text-amber-800 hover:bg-amber-100">{tr("استخدمه")}</button>
                    </div>
                  )}
                  <button onClick={() => { setToolMode("select"); setActivePoints([]); }} className="h-10 rounded-xl border px-3.5 text-sm font-bold" style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}>{tr("إلغاء")}</button>
                </div>
              );
            }
            if (toolMode === "select") return null;
            if (SMART_MODES.includes(toolMode)) {
              const mode = toolMode as SmartMode;
              const isLengthMode = mode === "lines";
              return (
                <div className={card} style={{ background: "var(--surface)" }}>
                  {!smart ? (
                    <div className="text-[13.5px] font-bold leading-6" style={{ color: "var(--text-primary)" }}>{smartMsg || SMART_HINT[mode]}</div>
                  ) : (
                    <>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[13px] font-bold" style={{ color: "var(--text-muted)" }}>{smart.note}</span>
                        <span className="font-mono text-2xl font-extrabold shrink-0" style={{ color: "var(--text-primary)" }}>{fmt2(valueToNative(smart.type, smart.value))} <span className="text-sm" style={{ color: "var(--text-muted)" }}>{nativeUnitLabel(smart.type)}</span></span>
                      </div>
                      {(mode === "symbols" || mode === "lines") && (
                        <div className="mt-2.5 flex items-center gap-2 border-t border-border-subtle pt-2">
                          <label className="text-xs font-bold text-text-muted">{tr("تحمل")}</label>
                          <input
                            type="range"
                            min="1"
                            max="50"
                            step="1"
                            value={smartTol}
                            onChange={(e) => {
                              const nextTolerance = parseInt(e.target.value, 10);
                              setSmartTol(nextTolerance);
                              if (lastTapRef.current) runSmart(mode, lastTapRef.current, sameDir, nextTolerance, refLength);
                            }}
                            className="flex-1 h-1.5 bg-surface-rounded accent-accent-primary appearance-none cursor-pointer"
                          />
                          <span className="text-[10px] font-mono text-text-muted w-[32px] text-right">{smartTol}%</span>
                        </div>
                      )}
                      {/* Reference length for Similar Lengths */}
                      {isLengthMode && (
                        <div className="mt-2.5 flex items-center gap-2 border-t border-border-subtle pt-2">
                          <label className="text-xs font-bold text-text-muted">{tr("الطول المرجعي")}</label>
                          <NumInput
                            inputMode="decimal" dir="ltr"
                            step="0.01"
                            value={refLength}
                            onChange={(e) => {
                              const nextLength = e.target.value;
                              setRefLength(nextLength);
                              if (lastTapRef.current) runSmart("lines", lastTapRef.current, sameDir, smartTol, nextLength);
                            }}
                            placeholder={tr("مثال: 5.0")}
                            className="flex-1 h-8 rounded-lg border border-border-subtle px-2 text-sm text-text qto-input-surface"
                          />
                          <span className="text-xs font-bold text-text-muted w-[48px] text-right">{nativeUnitLabel("length")}</span>
                        </div>
                      )}
                      {smart.type !== "count" && scaleState === "none" && (
                        <button onClick={() => { setToolMode("calibrate"); setActivePoints([]); setSmart(null); }} className="mt-1 text-[12px] font-bold text-amber-800 underline">{tr("المقياس غير معاير: الرقم تقريبي، عايره أولاً")}</button>
                      )}
                      {mode === "lines" && (
                        <label className="mt-2 flex items-center gap-2 text-[13px] font-bold" style={{ color: "var(--text-primary)" }}>
                          <input type="checkbox" checked={sameDir} onChange={(e) => { setSameDir(e.target.checked); if (lastTapRef.current) runSmart("lines", lastTapRef.current, e.target.checked, smartTol, refLength); }} className="h-4 w-4" />
                          {tr("نفس اتجاه الخط المضغوط فقط")}
                        </label>
                      )}
                      <p className="mt-1.5 text-[12px] leading-5" style={{ color: "var(--text-muted)" }}>{tr("ما عُدّ أو قيس ملوّن على اللوحة؛ راجعه قبل الإضافة. اضغط شيئاً آخر لتغيير الاختيار.")}</p>
                      <div className="mt-2.5 grid grid-cols-[1fr_auto] gap-2">
                        <button onClick={addSmart} className="qto-cta h-11 rounded-xl text-sm flex items-center justify-center gap-2"><PlusCircle className="w-4 h-4" /> {tr("سمِّ البند وأضفه")}</button>
                        <button onClick={() => setSmart(null)} className="h-11 rounded-xl border px-4 text-sm font-bold" style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}>{tr("مسح")}</button>
                      </div>
                    </>
                  )}
                </div>
              );
            }
            if (isTemporaryDrawing && (toolMode==="drawLine" || numericShape || toolMode==="mtext" || dimensionTool || blockTool || hatchTool)) return null;
            const n = activePoints.length;
            return (
              <div className={`${card} flex flex-col items-stretch gap-2 sm:flex-row sm:items-center`} style={{ background: "var(--surface)" }}>
                <div className="flex-1 min-w-0">
                <div className="text-[13px] font-bold leading-5" style={{ color: "var(--text-primary)" }}>
                    {toolMode === "point"
                      ? tr("اضغط نقطة لعرض إحداثياتها وحفظها")
                      : n === 0
                      ? toolMode === "length" ? tr("اضغط نقاط الخط على اللوحة (يمكن أن ينعطف)")
                      : toolMode === "area" ? tr("اضغط زوايا المساحة بالترتيب")
                      : toolMode === "angle" ? tr("اضغط 3 نقاط: البداية، الرأس، النهاية")
                      : toolMode === "radius" ? tr("اضغط 3 نقاط على الدائرة أو القوس")
                      : toolMode === "dimLinear" ? tr("اضغط نقطتي بداية ونهاية البعد الخطي")
                      : toolMode === "dimAligned" ? tr("اضغط نقطتي بداية ونهاية البعد المائل")
                      : toolMode === "dimRadius" ? tr("اضغط المركز ثم نقطة على المحيط")
                      : toolMode === "dimDiameter" ? tr("اضغط المركز ثم نقطة على المحيط للقطر")
                      : toolMode === "dimArc" ? tr("اضغط المركز، نقطة البداية، نقطة النهاية للقوس")
                      : toolMode === "mtext" ? tr("اضغط مكان وضع النص على اللوحة")
                      : toolMode === "leader" ? tr("اضغط نقطة بداية خط القائد")
                      : tr("اضغط على كل عنصر لتعدّ")
                      : toolMode === "count" ? tr("{0} عنصر", [n])
                      : (toolMode === "angle" || toolMode === "radius") && n < 3 ? tr("{0} نقطة من 3", [n])
                      : tr("{0} نقطة", [n])}
                  </div>
                  {n >= minPoints && <div className="font-mono text-xl font-extrabold" dir="ltr" style={{ color: "var(--text-primary)" }}>{valueToNative(toolMode as "length" | "area" | "count" | "angle" | "radius", liveValue()).toLocaleString("en-US", { maximumFractionDigits: 2 })} <span className="text-xs" style={{ color: "var(--text-muted)" }}>{nativeUnitLabel(toolMode as "length" | "area" | "count" | "angle" | "radius")}</span></div>}
                  {toolMode === "area" && n >= 2 && (
                    <div className="mt-1 flex items-center gap-1.5">
                      <span className="text-[11px] font-bold text-text-muted" style={{ textTransform: "uppercase", letterSpacing: "0.05em" }}>bulge (arc)</span>
                      <NumInput value={String(activeBulges[n - 2] ?? 0)} onChange={(e) => { const v = parseFloat(e.target.value); setActiveBulges((prev) => { const n2 = [...prev]; n2[n - 2] = Number.isFinite(v) ? v : 0; return n2; }); }} className="w-20" />
                    </div>
                  )}
                  {(toolMode === "mtext" || toolMode === "leader") && n >= 0 && (
                    <div className="mt-1 flex items-center gap-1.5">
                      <span className="text-[11px] font-bold text-text-muted" style={{ textTransform: "uppercase", letterSpacing: "0.05em" }}>{toolMode === "mtext" ? tr("محتوى النص") : tr("نص القائد")}</span>
                      <input
                        value={dimText}
                        onChange={(e) => setDimText(e.target.value)}
                        className="w-32 h-7 rounded border border-border-subtle bg-surface-panel text-text px-2 text-xs outline-none"
                        placeholder={toolMode === "mtext" ? tr("اكتب النص هنا…") : tr("اكتب نص القائد…")}
                        dir="auto"
                      />
                    </div>
                  )}
                  {(toolMode !== "count" && toolMode !== "angle" && toolMode !== "point") && scaleState === "none" && (
                    <button onClick={() => { setToolMode("calibrate"); setActivePoints([]); }} className="text-[12px] font-bold text-amber-800 underline">{tr("المقياس غير معاير: عايره أولاً")}</button>
                  )}
                </div>
                <div className="flex shrink-0 items-center justify-end gap-2">
                  {n > 0 && <button onClick={() => setActivePoints((p) => p.slice(0, -1))} aria-label={tr("تراجع")} className="grid h-11 w-11 place-items-center rounded-xl border" style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}><Undo2 className="w-4 h-4" /></button>}
                  {!["point", "dimLinear", "mtext", "leader"].includes(toolMode) && <button disabled={n < minPoints} onClick={() => finishMeasure()} className="qto-cta h-11 rounded-xl px-4 text-sm disabled:opacity-40">{tr("إنهاء")}</button>}
                </div>
              </div>
            );
          })()}

        </div>

        {showLayersDropdown && sheet.dxfLayers && sheet.dxfLayers.length > 0 && (
          <div className="absolute top-2 bottom-2 end-2 z-40 w-[min(300px,calc(100%-16px))] flex flex-col rounded-2xl border border-slate-200 shadow-xl text-xs" style={{ background: "var(--surface)" }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5">
              <span className="text-[13px] font-extrabold text-slate-900">{tr("الطبقات ({0}/{1})", [sheet.dxfLayers.filter((l) => renderDxfLayerState[l.name] !== false).length, sheet.dxfLayers.length])}</span>
              <button onClick={() => setShowLayersDropdown(false)} aria-label={tr("إغلاق")} className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex items-center gap-1.5 px-2.5 pt-2.5">
              <label className="flex flex-1 items-center gap-1.5 rounded-lg border border-slate-300 px-2">
                <Search className="w-3.5 h-3.5 text-slate-400" />
                <input value={layerQuery} onChange={(e) => setLayerQuery(e.target.value)} placeholder={tr("ابحث عن طبقة")} className="h-8 w-full bg-transparent text-xs outline-none" />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-1.5 px-2.5 py-2">
              <button onClick={() => setAllLayers(true)} className="h-8 rounded-lg border border-slate-300 font-bold text-slate-700">{tr("إظهار الكل")}</button>
              <button onClick={() => setAllLayers(false)} className="h-8 rounded-lg border border-slate-300 font-bold text-slate-700">{tr("إخفاء الكل")}</button>
              <button onClick={() => updateDxfLayerState(Object.fromEntries((sheet.dxfLayers || []).map((l) => [l.name, true])))} className="h-8 rounded-lg border border-slate-300 font-bold text-slate-700">{tr("إعادة التعيين")}</button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-1.5 pb-1.5">
              {sheet.dxfLayers.filter((l) => !layerQuery.trim() || l.name.toLowerCase().includes(layerQuery.trim().toLowerCase())).map((l) => {
                const on = dxfLayerState[l.name] !== false;
                const frozen = frozenLayerState[l.name] === true;
                return (
                  <div key={l.name} className="group flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-slate-100">
                    <button onClick={() => toggleLayer(l.name)} aria-label={on ? tr("إخفاء {0}", [l.name]) : tr("إظهار {0}", [l.name])} className="grid h-7 w-7 shrink-0 place-items-center rounded-md">
                      {on ? <Eye className="w-3.5 h-3.5 text-teal-700" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
                    </button>
                    <span className="h-3 w-3 shrink-0 rounded-sm border border-slate-300" style={{ backgroundColor: getLayerColor(l.name, sheet.dxfLayers || [], cadDark) }} />
                    <span className={`flex-1 truncate font-mono ${on ? "text-slate-800" : "text-slate-400"}`} dir="ltr" style={{ textAlign: "right" }} title={l.name}>{l.name}</span>
                    <span className="font-mono text-[10px] text-slate-400">{l.entityCount}</span>
                    <button onClick={() => updateFrozenLayerState(l.name)} aria-label={frozen ? tr("إلغاء تجميد {0}", [l.name]) : tr("تجميد {0}", [l.name])} aria-pressed={frozen} className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${frozen ? "bg-sky-100 text-sky-700" : "text-slate-400 hover:bg-slate-100"}`} title={frozen ? tr("إلغاء التجميد") : tr("تجميد الطبقة")}><Snowflake className="w-3.5 h-3.5" /></button>
                    <button onClick={() => isolateLayer(l.name)} className="h-7 rounded-md px-1.5 text-[11px] font-bold text-teal-800 hover:bg-teal-50" title={tr("إظهار هذه الطبقة وحدها")}>{tr("عزل")}</button>
                  </div>
                );
              }              )}
            </div>
          </div>
        )}
      </div>

      {/* Right-side Properties Panel */}
      {showProperties && (
        <PropertiesPanel
          entity={(picked ? {
            type: picked.type,
            layer: picked.layer,
            color: picked.color || "#000000",
            lineType: picked.lineType || "Continuous",
            lineWeight: picked.lineWeight || "Default",
            length: picked.length,
            area: picked.area,
            closed: picked.closed,
            vertices: picked.vertices,
            blockName: picked.blockName,
            text: picked.text,
            textHeight: picked.textHeight,
            rotation: picked.rotation,
            bounds: picked.bounds,
            handle: picked.handle,
          } : selectedPinId ? {
            type: "MEASUREMENT",
            layer: "Measurements",
            color: "#14b8a6",
            lineType: "Continuous",
            lineWeight: "Default",
            length: visiblePins.find(p => p.id === selectedPinId)?.calculatedValue,
            area: undefined,
            closed: false,
            vertices: visiblePins.find(p => p.id === selectedPinId)?.points.length,
            bounds: undefined,
          } : null)}
          onClose={() => setShowProperties(false)}
          unit={picked ? "م" : visiblePins.find((pin) => pin.id === selectedPinId)?.unit || "م"}
          dark={cadDark}
        />
      )}

      {/* Right-side Measurements Panel */}
      {showMeasurements && (
        <div className="absolute top-0 bottom-0 end-0 z-30 w-[min(320px,calc(100%-16px))] flex flex-col rounded-tl-2xl border-l border-slate-200 shadow-xl" style={{ background: "var(--surface)" }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5">
            <span className="text-[13px] font-extrabold text-slate-900">{tr("القياسات ({0})", [visiblePins.length])}</span>
            <button onClick={() => setShowMeasurements(false)} aria-label={tr("إغلاق")} className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><PanelClose className="w-4 h-4" /></button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-2">
            {visiblePins.length ? (
              visiblePins.map((pin) => (
                <div key={pin.id} className={`rounded-lg border p-2 ${pin.id === selectedPinId ? "border-teal-400 bg-teal-50" : "border-slate-200"}`} onClick={() => setSelectedPinId(pin.id === selectedPinId ? null : pin.id)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 truncate">{td(pin.label)}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: pin.color + "20", color: pin.color }}>{typeLabel(pin.type)}</span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    {pin.type === "point" && pin.coordinates ? (
                      <span className="font-mono text-[12px] font-bold text-slate-900" dir="ltr">X {pin.coordinates.x.toLocaleString("en-US", { maximumFractionDigits: 2 })} · Y {pin.coordinates.y.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>
                    ) : (
                      <>
                        <span className="font-mono text-lg font-extrabold text-slate-900">{pin.calculatedValue?.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>
                        <span className="text-xs text-slate-500">{pin.unit}</span>
                      </>
                    )}
                  </div>
                  {pin.category && <div className="mt-1 text-[11px] text-slate-500 truncate">{pin.category}</div>}
                </div>
              ))
            ) : (
              <div className="text-center text-slate-500 py-8 text-sm">{tr("لا توجد قياسات بعد")}</div>
            )}
          </div>
          <div className="border-t border-slate-200 px-3 py-2">
            <button onClick={() => { if (window.confirm(tr("حذف كل القياسات ({0})؟", [visiblePins.length]))) { onRemoveMeasurementPin("__all__"); setSelectedPinId(null); } }} className="w-full h-9 rounded-xl border border-rose-300 text-sm font-bold text-rose-700" disabled={!visiblePins.length}>{tr("حذف جميع القياسات")}</button>
          </div>
        </div>
      )}

      {/* Command Line Panel */}
      {plotJob && <PlotDialog job={plotJob} presets={drawingLayers?.presets} save={onSavePresets} close={()=>setPlotJob(undefined)}/>}
      {transformMode && <DrawingTransformDialog mode={transformMode} unit={engineeringUnit ?? "mm"}
        unitLabel={engineeringUnit ? unitLabel(engineeringUnit) : tr("وحدات اللوحة")}
        onApply={transformSelection} onClose={() => setTransformMode(null)} />}
      {showMoveDialog && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-surface-panel rounded-xl p-4 shadow-xl w-72" dir={dir()}>
            <h3 className="text-sm font-bold mb-3">{tr("تحريك العنصر")}</h3>
            <div className="flex gap-2 mb-3">
              <label className="flex-1 text-xs">
                dX
                <input type="text" lang="en" inputMode="decimal" dir="ltr" value={moveDx} onChange={(e) => setMoveDx(e.target.value)} className="w-full h-8 rounded border px-2 text-sm" />
              </label>
              <label className="flex-1 text-xs">
                dY
                <input type="text" lang="en" inputMode="decimal" dir="ltr" value={moveDy} onChange={(e) => setMoveDy(e.target.value)} className="w-full h-8 rounded border px-2 text-sm" />
              </label>
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowMoveDialog(false)} className="px-3 py-1 rounded border text-xs">{tr("إلغاء")}</button>
              <button onClick={applyMove} className="px-3 py-1 rounded bg-accent text-white text-xs">{tr("تطبيق")}</button>
            </div>
          </div>
        </div>
      )}
      {showCopyDialog && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-surface-panel rounded-xl p-4 shadow-xl w-72" dir={dir()}>
            <h3 className="text-sm font-bold mb-3">{tr("نسخ العنصر")}</h3>
            <div className="flex gap-2 mb-3">
              <label className="flex-1 text-xs">
                dX
                <input type="text" lang="en" inputMode="decimal" dir="ltr" value={copyDx} onChange={(e) => setCopyDx(e.target.value)} className="w-full h-8 rounded border px-2 text-sm" />
              </label>
              <label className="flex-1 text-xs">
                dY
                <input type="text" lang="en" inputMode="decimal" dir="ltr" value={copyDy} onChange={(e) => setCopyDy(e.target.value)} className="w-full h-8 rounded border px-2 text-sm" />
              </label>
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowCopyDialog(false)} className="px-3 py-1 rounded border text-xs">{tr("إلغاء")}</button>
              <button onClick={applyCopy} className="px-3 py-1 rounded bg-accent text-white text-xs">{tr("تطبيق")}</button>
            </div>
          </div>
        </div>
      )}
      {showOffsetDialog && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40">
          <form role="dialog" aria-label={tr("الإزاحة الموازية")} aria-modal="true" onSubmit={(event) => { event.preventDefault(); applyOffset(); }}
            className="bg-surface-panel rounded-xl p-4 shadow-xl w-72" dir={dir()}>
            <h3 className="text-sm font-bold mb-3">{tr("الإزاحة الموازية")}</h3>
            <div className="flex gap-2 mb-3">
              <label className="flex-1 text-xs">
                {tr("مسافة الإزاحة")} {isTemporaryDrawing && <bdi>{engineeringUnit ? unitLabel(engineeringUnit) : tr("وحدات اللوحة")}</bdi>}
                <input type="text" inputMode="decimal" dir="ltr" autoFocus value={offsetDistance} onChange={(e) => { setOffsetDistance(e.target.value); setOffsetError(false); }} className="w-full h-8 rounded border px-2 text-sm" />
              </label>
            </div>
            {isTemporaryDrawing && <p className="mb-2 text-xs text-text-muted">{tr("الموجب يسار اتجاه الخط أو للخارج، والسالب يمين الخط أو للداخل.")}</p>}
            {offsetError && <p role="alert" className="mb-2 text-xs text-red-600">{tr("أدخل إزاحة صالحة وغير صفرية ضمن حدود الشكل.")}</p>}
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setShowOffsetDialog(false)} className="px-3 py-1 rounded border text-xs">{tr("إلغاء")}</button>
              <button type="submit" className="px-3 py-1 rounded bg-accent text-white text-xs">{tr("تطبيق")}</button>
            </div>
          </form>
        </div>
      )}
      {showRotateDialog && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-surface-panel rounded-xl p-4 shadow-xl w-72" dir={dir()}>
            <h3 className="text-sm font-bold mb-3">{tr("تدوير العنصر")}</h3>
            <div className="flex gap-2 mb-3">
              <label className="flex-1 text-xs">
                {tr("الزاوية (درجة)")}
                <input type="text" lang="en" inputMode="decimal" dir="ltr" value={rotateAngle} onChange={(e) => setRotateAngle(e.target.value)} className="w-full h-8 rounded border px-2 text-sm" />
              </label>
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowRotateDialog(false)} className="px-3 py-1 rounded border text-xs">{tr("إلغاء")}</button>
              <button onClick={() => applyRotate(parseFloat(rotateAngle) || 0)} className="px-3 py-1 rounded bg-accent text-white text-xs">{tr("تطبيق")}</button>
            </div>
          </div>
        </div>
      )}
      {showScaleDialog && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-surface-panel rounded-xl p-4 shadow-xl w-72" dir={dir()}>
            <h3 className="text-sm font-bold mb-3">{tr("تحجيم العنصر")}</h3>
            <div className="flex gap-2 mb-3">
              <label className="flex-1 text-xs">
                {tr("معامل القياس")}
                <input type="text" lang="en" inputMode="decimal" dir="ltr" value={scaleFactor} onChange={(e) => setScaleFactor(e.target.value)} className="w-full h-8 rounded border px-2 text-sm" />
              </label>
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowScaleDialog(false)} className="px-3 py-1 rounded border text-xs">{tr("إلغاء")}</button>
              <button onClick={() => applyScale(parseFloat(scaleFactor) || 1)} className="px-3 py-1 rounded bg-accent text-white text-xs">{tr("تطبيق")}</button>
            </div>
          </div>
        </div>
      )}
      {showEntityInspector && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-surface-panel rounded-xl p-4 shadow-xl w-80 max-w-[90vw]" dir={dir()}>
            <h3 className="text-sm font-bold mb-3">{tr("فحص العنصر")}</h3>
            <div className="overflow-y-auto max-h-64 text-xs font-mono text-text mb-3 bg-surface p-2 rounded border border-border-subtle">
              {entityData.map((line, i) => (
                <div key={i} className="break-all text-left">{line}</div>
              ))}
            </div>
            <button onClick={() => setShowEntityInspector(false)} className="px-3 py-1 rounded border text-xs">{tr("إغلاق")}</button>
          </div>
        </div>
      )}
      {comparisonOpen && drawingLayers && <DrawingComparisonDialog document={drawingLayers} close={() => setComparisonOpen(false)}/>}
      {workspaceSettingsOpen && <SettingsDialog title={tr("إعدادات الرسم")} close={()=>setWorkspaceSettingsOpen(false)}>
        <label><input type="checkbox" checked={cadDark} onChange={e=>setCadDark(e.target.checked)}/>{tr("خلفية داكنة")}</label>
        <label><input type="checkbox" checked={showGrid} onChange={e=>setShowGrid(e.target.checked)}/>{tr("شبكة رسم")}</label>
        <label><input type="checkbox" checked={snapOn} onChange={toggleSnap}/>{tr("التقاط")}</label>
        <label><input type="checkbox" checked={orthoOn} onChange={toggleOrtho}/>{tr("متعامد")}</label>
        {isTemporaryDrawing && <label><input type="checkbox" checked={polarOn} onChange={togglePolar}/>{tr("تتبع قطبي")}</label>}
        <label><input type="checkbox" checked={showCommandLine} onChange={e=>setShowCommandLine(e.target.checked)}/>{tr("سطر الأوامر")}</label>
        <button type="button" className={rbBtn(false)} onClick={()=>{setWorkspaceSettingsOpen(false);setShowDimensionSettings(true);}}>{tr("إعدادات الأبعاد")}</button>
      </SettingsDialog>}
      {showDimensionSettings && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-surface-panel rounded-xl p-4 shadow-xl w-72" dir={dir()}>
            <h3 className="text-sm font-bold mb-3">{tr("إعدادات الأبعاد")}</h3>
            <div className="flex gap-2 mb-3 flex-col">
              <label className="text-xs">{tr("وحدة القياس")}</label>
              {isTemporaryDrawing ? <select value={drawingUnits} onChange={e=>onDrawingUnitsChange(e.target.value as EngineeringUnit)} className="w-full h-8 rounded border px-2 text-sm">
                <option value="unitless" disabled>{tr("بلا وحدة هندسية")}</option>
                {(["mm","cm","m"] as const).map(u=><option key={u} value={u}>{unitLabel(u)}</option>)}
              </select> : <select value={dimUnit} onChange={(e) => setDimUnit(e.target.value)} className="w-full h-8 rounded border px-2 text-sm">
                <option value="m">{tr("متر")}</option>
                <option value="mm">{tr("مليمتر")}</option>
                <option value="cm">{tr("سنتيمتر")}</option>
                <option value="ft">{tr("قدم")}</option>
                <option value="in">{tr("بوصة")}</option>
              </select>}
            </div>
            <div className="flex gap-2 mb-3 flex-col">
              <label className="text-xs">{tr("الدقة (الأرقام العشرية)")}</label>
              <select value={dimPrecision} onChange={(e) => setDimPrecision(parseInt(e.target.value))} className="w-full h-8 rounded border px-2 text-sm">
                {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowDimensionSettings(false)} className="px-3 py-1 rounded border text-xs">{tr("إغلاق")}</button>
              <button onClick={() => { setShowDimensionSettings(false); setCommandOutput((o) => [...o.slice(-99), tr("تم تحديث إعدادات الأبعاد: الوحدة {0}، الدقة {1} رقم عشري", [isTemporaryDrawing ? drawingUnits : dimUnit, dimPrecision])]); }} className="px-3 py-1 rounded bg-accent text-white text-xs">{tr("تطبيق")}</button>
            </div>
          </div>
        </div>
      )}
      {showCommandLine && (
        <aside id="cad-command-panel" data-command-panel aria-labelledby="cad-command-heading" className="cad-command-panel shadow-xl" onKeyDown={e=>{
          if(e.key==="Escape"){e.stopPropagation();setShowCommandLine(false);setCommandInput("");rootRef.current?.querySelector<HTMLButtonElement>(".cad-command")?.focus();}
        }}>
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
            <h2 id="cad-command-heading" className="text-sm font-bold">{tr("سطر الأوامر")}</h2>
            <div className="flex items-center gap-1">
              <button onClick={() => setCommandOutput([])} className="h-7 w-7 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100" title={tr("مسح")}><Trash2 className="w-3.5 h-3.5" /></button>
              <button aria-label={tr("إغلاق")} onClick={() => { setShowCommandLine(false); setCommandInput(""); }} className="h-7 w-7 grid place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><PanelClose className="w-3.5 h-3.5" /></button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-1 text-[11px] font-mono">
            {(!isTemporaryDrawing || !commandInput.trim()) && [...commandOutput].reverse().map((line, i) => (
              <div key={i} className="text-slate-700">{line}</div>
            ))}
            {isTemporaryDrawing && <div className="grid gap-1">
              {commandMatches(commandInput).map(([name, alias, label, scope]) => (
                <button key={name} data-cad-command={name} onClick={() => executeCommand(name)}
                  className="flex items-center gap-2 rounded border border-slate-600 bg-slate-800 px-2 py-1 text-start text-slate-100 hover:bg-slate-700 focus-visible:ring-2 focus-visible:ring-teal-400">
                  <kbd dir="ltr" className="min-w-8 rounded bg-teal-950 p-1 text-center font-bold text-teal-200">{alias}</kbd>
                  <span className="font-sans"><b>{tr(label)}</b> <bdi className="text-teal-200">{name.toUpperCase()}</bdi>
                    <span className="block text-slate-300">{tr(scope)}</span></span>
                </button>
              ))}
            </div>}
          </div>
          <div className="flex items-center gap-2 border-t border-slate-200 px-3 py-2">
            <kbd className="text-[10px] text-slate-400 px-1.5 py-0.5 rounded bg-slate-100">:</kbd>
            <input
              value={commandInput}
              aria-label={tr("سطر الأوامر")}
              dir="auto"
              onChange={(e) => setCommandInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowUp") { const h = commandHistory; if (h.length) setCommandInput(h[h.length - 1]); }
                else if (e.key === "ArrowDown") setCommandInput("");
                else if (e.key === "Enter" && commandInput.trim()) { e.preventDefault(); executeCommand(commandInput.trim()); setCommandInput(""); }
              }}
              placeholder={tr("اكتب أمراً (HELP للمساعدة)...")}
              className="flex-1 h-8 rounded-lg border border-slate-300 px-2 text-sm outline-none qto-input-surface"
              autoFocus={window.innerWidth>760}
            />
          </div>
        </aside>
      )}

      {/* Status bar (as in CAD programs): the model tab, pointer coordinates in the drawing's units, snap and ortho
          toggles, the segment being drawn, zoom, scale and the active tool. */}
      <div className="qto-toolbar-bottom h-8 shrink-0 flex items-center gap-2 border-t border-border-subtle px-2 text-[11px] text-text-muted overflow-x-auto" dir="ltr">
        <span className="shrink-0 rounded-md border border-border-subtle px-2 py-0.5 font-sans font-bold text-text bg-surface-elevated">{tr("النموذج")}</span>
        <span ref={coordRef} className="min-w-[150px] shrink-0 font-mono text-text">{`X —  Y —`}</span>
        <button onClick={toggleSnap} aria-pressed={snapOn} title="F3" className={`shrink-0 rounded-md px-2 py-0.5 font-sans font-bold ${snapOn ? "bg-teal-500 text-white" : "qto-btn-surface"}`}>{tr("التقاط")}</button>
        <button onClick={toggleOrtho} aria-pressed={orthoOn} title="F8" className={`shrink-0 rounded-md px-2 py-0.5 font-sans font-bold ${orthoOn ? "bg-teal-500 text-white" : "qto-btn-surface"}`}>{tr("متعامد")}</button>
        {isTemporaryDrawing && <>
          <button onClick={togglePolar} aria-pressed={polarOn} title="F10" className={`shrink-0 rounded-md px-2 py-0.5 font-sans font-bold ${polarOn ? "bg-teal-500 text-white" : "qto-btn-surface"}`}>{tr("تتبع قطبي")}</button>
          {polarOn && <select aria-label={tr("تدرج زاوية التتبع القطبي")} value={polarIncrement} onChange={(e) => setPolarIncrement(Number(e.target.value))}
            className="shrink-0 rounded border border-border-subtle bg-surface-panel text-text">
            {[15, 30, 45, 90].map((degrees) => <option key={degrees} value={degrees}>{degrees}°</option>)}
          </select>}
        </>}
        {seg && <span className="shrink-0 font-mono text-text">{`L ${seg.len.toFixed(2)} m  ∠ ${seg.ang.toFixed(1)}°  ΔX ${seg.dx.toFixed(2)}  ΔY ${seg.dy.toFixed(2)}`}</span>}
        {(hover || loupe)?.kind && <span className="shrink-0 font-sans font-bold text-green-600">{SNAP_NAME[(hover || loupe)!.kind!]}</span>}
        {showCommandLine && <span className="shrink-0 font-sans font-bold text-amber-600">{tr("أمر:")} <kbd className="text-[10px] px-1 py-0.5 rounded bg-amber-100">:</kbd></span>}
        <span className="shrink-0 font-mono text-text">{Math.round(renderScale * 100)}%</span>
        <span className="hidden sm:inline shrink-0 font-mono text-text-muted">{engineeringUnit ? `${tr("الوحدة")}: ${unitLabel(engineeringUnit)}` : dxfSummary ? `${tr("الوحدة")}: ${dxfUnitShort(dxfSummary)}` : scaleState !== "none" ? tr("1 بكسل = {0} م", [metersPerPixel.toPrecision(3)]) : tr(isTemporaryDrawing ? "بلا وحدة هندسية" : "المقياس غير معاير")}</span>
        {sheet.dxfLayers && sheet.dxfLayers.length > 0 && <span className="hidden sm:inline shrink-0 font-mono text-text-muted">{tr("الطبقات ({0}/{1})", [sheet.dxfLayers.filter((l) => renderDxfLayerState[l.name] !== false).length, sheet.dxfLayers.length])}</span>}
        <span className="ml-auto shrink-0 font-sans font-bold text-text" dir={dir()}>{String(toolMode === "markup" ? tr("تعليق: {0}", [MARKUP_TOOLS.find((t) => t[0] === markupKind)?.[1] ?? ""]) : (({ select: tr("تصفح"), calibrate: tr("معايرة"), count: tr("عدّ"), length: tr("مسافة"), area: tr("مساحة"), angle: tr("زاوية"), radius: tr("نصف قطر"), point: tr("إحداثيات"), zoomWindow: tr("تكبير نافذة"), symbols: tr("عدّ المتشابه"), lines: tr("أطوال متشابهة"), shape: tr("مساحة شكل"), text: tr("عدّ نص") } as Record<string, string>)[toolMode] ?? tr(cadCommands.find(entry=>entry[4]===toolMode)?.[2]??"تصفح")))}</span>
      </div>
    </div>
  );
};



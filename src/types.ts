export type DisciplineType =
  | "إنشائي"
  | "معماري"
  | "صحي وتغذية"
  | "كهرباء وإنارة"
  | "ميكانيك وتكييف"
  | "تشطيبات وديكور"
  | "أعمال الموقع العام";

export type TradeCategory =
  | "أعمال الحفر والردم والأساسات"
  | "أعمال خرسانية مسلحة وعادية"
  | "أعمال حديد التسليح"
  | "أعمال الهياكل المعدنية والهناجر"
  | "أعمال الساندوتش بانل والكلادينج"
  | "أعمال المباني والبلوك"
  | "أعمال العزل المائي والحراري"
  | "أعمال البياض والتشطيبات الداخلية"
  | "أعمال الأرضيات والرخام والبورسلين"
  | "أعمال الدهانات والديكورات"
  | "أعمال الأبواب والشبابيك والألمنيوم"
  | "أعمال التغذية والصرف الصحي"
  | "أعمال التمديدات الكهربائية والإنارة"
  | "أعمال التكييف والتهوية"
  | "أعمال متنوعة أخرى";

export type ReviewStatus =
  | "draft"
  | "extracted"
  | "needs_review"
  | "reviewed"
  | "approved"
  | "rejected";

export interface AuditEntry {
  timestamp: string;
  action: string;
  by?: string;
  reason?: string;
  previousQty?: number;
  newQty?: number;
  status?: ReviewStatus;
}

export type DimensionType = "volume" | "area" | "linear" | "count";

export interface VisualSearchToken {
  id: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  source: "pdf_text" | "dxf_text" | "dxf_block" | "svg_text" | "ocr_text";
  layer?: string;
}

export interface ExtractedCadQuantity {
  id: string;
  type: DimensionType;
  layer: string;
  name: string;
  value: number;
  unit: string;
  formula: string;
  count: number;
  length?: number;
  width?: number;
  height?: number;
  suggestedCategory: TradeCategory | string;
  entityCount: number;
  description: string;
  selected?: boolean;
}

export interface TakeoffItem {
  id: string;
  sheetId: string;
  sheetCode?: string;
  sheetTitle?: string;
  itemCode: string;
  description: string;
  category: TradeCategory | string;
  dimensionType?: DimensionType;
  location: string;
  count: number;
  length?: number;
  width?: number;
  height?: number;
  formula?: string;
  deduction?: number;
  wastagePercent?: number;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
  notes?: string;
  isVerified?: boolean;
  reviewStatus?: ReviewStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  lastModifiedReason?: string;
  auditLog?: AuditEntry[];
  version?: number;
  extractionSource?: "cad_geometry" | "pdf_vector" | "visual_search" | "manual_pin" | "manual_input" | "excel_import" | "ai_vision" | "structural_model";
  sourceEvidence?: string;
  restoredDeduplicatedId?: string;
  reviewFlags?: string[];
  sourceDetails?: {
    layer?: string;
    blockName?: string;
    entityType?: string;
    measurementPinId?: string;
    sourceKey?: string;
    pageNumber?: number;
    rawDimensionText?: string;
    marks?: string[];
  };
}

export interface DrawingEntityProperties {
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

export type MarkupKind = "cloud" | "rect" | "line" | "arrow" | "ellipse" | "pen" | "text";
export interface SheetMarkup {
  id: string;
  kind: MarkupKind;
  color: string;
  points: { x: number; y: number }[];
  text?: string;
  size?: number;
}

export interface MeasurementPin {
  id: string;
  sheetId: string;
  type: "count" | "length" | "area" | "angle" | "radius" | "point";
  label: string;
  color: string;
  points: { x: number; y: number }[];
  bulges?: number[];
  calculatedValue: number;
  unit: string;
  coordinates?: { x: number; y: number; unit: string };
  pageNumber?: number;
  linkedItemId?: string;
  category?: string;
}

export interface SheetCalibration {
  metersPerPixel: number;
  referenceMeters: number;
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  calibratedAt: string;
}

export interface DxfLayerInfo {
  name: string;
  color?: string;
  entityCount: number;
  visible: boolean;
  lineLength?: number;
  areaSum?: number;
  closedPolylinesCount?: number;
  closedPerimeterSum?: number;
  pairedLineFraction?: number;
}

export interface PdfVectorGroupSummary {
  id: string;
  label: string;
  layer?: string;
  color: string;
  lineWidthMm: number;
  pathCount: number;
  lengthPt: number;
  closedCount: number;
  areaPt2: number;
  rectCount: number;
  filledCount: number;
  sizeClusters: { wPt: number; hPt: number; count: number }[];
  maxPathPt: number;
  preview?: number[];
}

export interface PdfVectorSummary {
  pageWidthPt: number;
  pageHeightPt: number;
  pageRotate?: number;
  userUnit: number;
  groups: PdfVectorGroupSummary[];
  excluded: { frame: number; duplicates: number; background: number; hairline: number };
  warnings: string[];
  truncated: boolean;
  textScale?: number;
  detectedDenominator?: number;
  scaleConfidence: "high" | "medium" | "low";
  scaleMessage: string;
  dimensionNumbers: number[];
  purlinLines?: { orientation: "v" | "h"; count: number; pitchPt: number; coveragePt: number };
  labelledMembers?: { section: string; labels: number; matched: number; lines: number; lengthPt: number }[];
  labelledBeams?: { section: string; labels: number; matched: number; lines: number; lengthPt: number }[];
  markedRects?: { mark: string; labels: number; sizes: Record<string, number> }[];
  parallelFamily?: { orientation: "v" | "h"; count: number; pitchPt: number; totalPt: number; coveragePt: number };
}

export interface BlueprintSheet {
  id: string;
  sourceKey?: string;
  code: string;
  title: string;
  discipline: DisciplineType;
  fileType: "pdf" | "dxf" | "image";
  fileName: string;
  fileSize?: string;
  scale: string;
  imageUrl?: string;
  pdfPageNumber?: number;
  pdfTotalPages?: number;
  markupsByPage?: Record<string, SheetMarkup[]>;
  pdfTextContent?: string;
  pdfVector?: PdfVectorSummary;
  pdfIsScanned?: boolean;
  visualTokens?: VisualSearchToken[];
  dxfLayers?: DxfLayerInfo[];
  dxfRawSummary?: any;
  dxfData?: any;
  calibration?: SheetCalibration;
  calibrationByPage?: Record<string, SheetCalibration | null>;
  status: "new" | "analyzing" | "completed" | "review";
  summary?: string;
  measurementPins: MeasurementPin[];
  markups?: SheetMarkup[];
  createdAt: string;
}

export interface ProjectMetadata {
  projectName: string;
  projectCode: string;
  clientName: string;
  contractorName: string;
  consultantName: string;
  currency: "SAR" | "AED" | "USD" | "EGP" | "QAR" | "KWD";
  currencySymbol: string;
  date: string;
  taxRate: number;
  notes?: string;
  structural?: { storeyHeight?: number; slabThickness?: number; footingDepth?: number; steelBaseMark?: string; excavationDepth?: number; wallPlan?: number };
  priceTable?: "table" | "off";
}

export interface ProjectRecord {
  id: string;
  metadata: ProjectMetadata;
  sheets: BlueprintSheet[];
  takeoffItems: TakeoffItem[];
  quotation?: any;
  contract?: any;
  tables?: any[];
  phases?: any[];
  updatedAt: string;
  schemaVersion?: number;
}

export const PROJECT_SCHEMA_VERSION = 2;

export interface CompanyProfile {
  name: string;
  nameEn: string;
  address: string;
  phone: string;
  email: string;
  taxNumber: string;
  crNumber: string;
  logoDataUrl?: string;
  letterheadDataUrl?: string;
  stampDataUrl?: string;
  signatoryName: string;
  signatoryTitle: string;
  quotationPrefix: string;
  termsText: string;
  termsTextEn: string;
  letterheadTopCm: number;
  letterheadBottomCm: number;
  quotationLanguage: "ar" | "en";
}

export const EMPTY_COMPANY_PROFILE: CompanyProfile = {
  name: "", nameEn: "", address: "", phone: "", email: "", taxNumber: "", crNumber: "",
  signatoryName: "", signatoryTitle: "", quotationPrefix: "QT", termsText: "", termsTextEn: "",
  letterheadTopCm: 4, letterheadBottomCm: 2, quotationLanguage: "ar",
};

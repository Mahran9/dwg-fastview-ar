import { useState, useEffect, useCallback, useRef } from "react";
import {
  Upload,
  Plus,
  LayoutDashboard,
  Sun,
  Moon,
  Menu,
  FileText,
  Image,
  FileCode,
  Brain,
  Layers,
  Ruler,
  Home,
  Check,
  AlertTriangle,
  Info,
  ExternalLink,
  Globe,
} from "lucide-react";
import { BlueprintViewer } from "./components/BlueprintViewer";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { BOQAssistantPanel } from "./components/BOQAssistantPanel";
import { TakeoffTable } from "./components/TakeoffTable";
import { toggleTheme, effectiveTheme, initTheme } from "./theme";
import { t as tr, td, getLang, setLang, dir, applyLang, dateLocale, LANGUAGE_CHANGE_EVENT } from "./i18n";
import type { BlueprintSheet, DisciplineType, DrawingEntityProperties, MeasurementPin, SheetMarkup, TakeoffItem } from "./types";
import { dxfUnitSymbol, parseDxfContent } from "./utils/dxfParser";
import { decodeDxfBuffer, explainUnreadableDxf } from "./claude_merged/utils/dxfDecode";
import { measurementPinToTakeoffItem } from "./utils/measurementToTakeoff";
import { FileRibbon } from "./components/ribbon/FileRibbon";
import { LayersPanel } from "./components/sidebar/LayersPanel";
import { MeasurePanel } from "./components/sidebar/MeasurePanel";
import { NotesPanel } from "./components/sidebar/NotesPanel";
import { PropertiesSidebar } from "./components/sidebar/PropertiesSidebar";
import "./index.css";

applyLang();
initTheme();

function newSheetId() { return `sheet-${Date.now()}`; }

function isLayerState(value: unknown): value is Record<string, boolean> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.values(value).every((visible) => typeof visible === "boolean");
}

function loadLayerState(sheetId: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(`qto-layers-${sheetId}`);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return isLayerState(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

interface PersistedSheetState {
  measurementPins?: MeasurementPin[];
  markups?: SheetMarkup[];
  markupsByPage?: Record<string, SheetMarkup[]>;
  calibration?: BlueprintSheet["calibration"];
  calibrationByPage?: BlueprintSheet["calibrationByPage"];
  pdfPageNumber?: number;
  layerState?: Record<string, boolean>;
  frozenLayerState?: Record<string, boolean>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isMeasurementPin(value: unknown): value is MeasurementPin {
  if (!isRecord(value)) return false;
  const isPoint = (point: unknown) => isRecord(point)
    && typeof point.x === "number" && Number.isFinite(point.x)
    && typeof point.y === "number" && Number.isFinite(point.y);
  const validCoordinates = value.coordinates === undefined
    || (isRecord(value.coordinates) && isPoint(value.coordinates) && typeof value.coordinates.unit === "string");
  return typeof value.id === "string" && typeof value.sheetId === "string"
    && ["count", "length", "area", "angle", "radius", "point"].includes(String(value.type))
    && typeof value.label === "string" && typeof value.calculatedValue === "number"
    && Number.isFinite(value.calculatedValue) && typeof value.color === "string"
    && typeof value.unit === "string" && Array.isArray(value.points) && value.points.every(isPoint)
    && validCoordinates;
}

function isMarkup(value: unknown): value is SheetMarkup {
  if (!isRecord(value)) return false;
  const validPoint = (point: unknown) => isRecord(point)
    && typeof point.x === "number" && Number.isFinite(point.x)
    && typeof point.y === "number" && Number.isFinite(point.y);
  return typeof value.id === "string" && typeof value.color === "string"
    && ["cloud", "rect", "line", "arrow", "ellipse", "pen", "text"].includes(String(value.kind))
    && Array.isArray(value.points) && value.points.every(validPoint);
}

function isCalibration(value: unknown): value is NonNullable<BlueprintSheet["calibration"]> {
  if (!isRecord(value)) return false;
  const validPoint = (point: unknown) => isRecord(point)
    && typeof point.x === "number" && Number.isFinite(point.x)
    && typeof point.y === "number" && Number.isFinite(point.y);
  return typeof value.metersPerPixel === "number" && Number.isFinite(value.metersPerPixel) && value.metersPerPixel > 0
    && typeof value.referenceMeters === "number" && Number.isFinite(value.referenceMeters) && value.referenceMeters > 0
    && validPoint(value.p1) && validPoint(value.p2) && typeof value.calibratedAt === "string";
}

function validateImportedSheetState(state: Record<string, unknown>): void {
  if (!Array.isArray(state.measurementPins) || state.measurementPins.some((pin) => !isMeasurementPin(pin))) {
    throw new Error(tr("قائمة القياسات في ملف الحالة غير صالحة."));
  }
  if (state.markups !== undefined && (!Array.isArray(state.markups) || state.markups.some((markup) => !isMarkup(markup)))) {
    throw new Error(tr("قائمة التعليقات في ملف الحالة غير صالحة."));
  }
  if (state.markupsByPage !== undefined && (!isRecord(state.markupsByPage)
    || Object.entries(state.markupsByPage).some(([page, markups]) => !/^[1-9]\d*$/.test(page)
      || !Array.isArray(markups) || markups.some((markup) => !isMarkup(markup))))) {
    throw new Error(tr("تعليقات صفحات PDF في ملف الحالة غير صالحة."));
  }
  if (state.calibration !== undefined && !isCalibration(state.calibration)) {
    throw new Error(tr("بيانات معايرة المقياس في ملف الحالة غير صالحة."));
  }
  if (state.calibrationByPage !== undefined && (!isRecord(state.calibrationByPage)
    || Object.entries(state.calibrationByPage).some(([page, calibration]) => !/^[1-9]\d*$/.test(page)
      || (calibration !== null && !isCalibration(calibration))))) {
    throw new Error(tr("معايرة صفحات PDF في ملف الحالة غير صالحة."));
  }
  if (state.pdfPageNumber !== undefined
    && (typeof state.pdfPageNumber !== "number" || !Number.isInteger(state.pdfPageNumber) || state.pdfPageNumber < 1)) {
    throw new Error(tr("رقم صفحة PDF في ملف الحالة غير صالح."));
  }
  if ((state.layerState !== undefined && !isLayerState(state.layerState))
    || (state.frozenLayerState !== undefined && !isLayerState(state.frozenLayerState))) {
    throw new Error(tr("بيانات الطبقات في ملف الحالة غير صالحة."));
  }
}

function parsePersistedSheetState(parsed: unknown): PersistedSheetState | null {
  if (!isRecord(parsed)) return null;
  const state: PersistedSheetState = {};
  if (Array.isArray(parsed.measurementPins)) state.measurementPins = parsed.measurementPins.filter(isMeasurementPin);
  if (Array.isArray(parsed.markups)) state.markups = parsed.markups.filter(isMarkup);
  if (isRecord(parsed.markupsByPage)) {
    state.markupsByPage = Object.fromEntries(Object.entries(parsed.markupsByPage)
      .filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
      .map(([page, list]) => [page, list.filter(isMarkup)]));
  }
  if (typeof parsed.pdfPageNumber === "number" && Number.isInteger(parsed.pdfPageNumber) && parsed.pdfPageNumber > 0) {
    state.pdfPageNumber = parsed.pdfPageNumber;
  }
  if (isLayerState(parsed.layerState)) state.layerState = parsed.layerState;
  if (isLayerState(parsed.frozenLayerState)) state.frozenLayerState = parsed.frozenLayerState;
  if (isRecord(parsed.calibrationByPage)) {
    const calibrations: NonNullable<BlueprintSheet["calibrationByPage"]> = {};
    for (const [page, calibration] of Object.entries(parsed.calibrationByPage)) {
      if (calibration === null) calibrations[page] = null;
      else if (isCalibration(calibration)) calibrations[page] = calibration;
    }
    state.calibrationByPage = calibrations;
  }
  if (isCalibration(parsed.calibration)) state.calibration = parsed.calibration;
  return state;
}

function readPersistedSheetState(sourceKey?: string): PersistedSheetState | null {
  if (!sourceKey) return null;
  try {
    const raw = localStorage.getItem(`qto-sheet-state-${sourceKey}`);
    return raw ? parsePersistedSheetState(JSON.parse(raw)) : null;
  } catch (error) {
    console.error("Could not read persisted drawing state.", error);
    return null;
  }
}

function loadFrozenLayerState(sheetId: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(`qto-layers-frozen-${sheetId}`);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return isLayerState(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const CALIB_STORAGE_KEY = "qto-calib-";

const loadPersistedCalibration = (fileName: string, pageNumber = 1): any | null => {
  try {
    const raw = localStorage.getItem(`${CALIB_STORAGE_KEY}${fileName}:page:${pageNumber}`)
      || (pageNumber === 1 ? localStorage.getItem(`${CALIB_STORAGE_KEY}${fileName}`) : null);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const savePersistedCalibration = (fileName: string, calibration: any, pageNumber = 1): void => {
  try {
    const value = JSON.stringify(calibration);
    localStorage.setItem(`${CALIB_STORAGE_KEY}${fileName}:page:${pageNumber}`, value);
    if (pageNumber === 1) localStorage.setItem(`${CALIB_STORAGE_KEY}${fileName}`, value);
  } catch {
    /* private mode */
  }
};

function createBlankSheet(file: File, type: "pdf" | "dxf" | "image"): BlueprintSheet {
  const id = newSheetId();
  return {
    id,
    sourceKey: `${file.name}:${file.size}:${file.lastModified}`,
    code: `S-${(Date.now() % 10000).toString().padStart(4, "0")}`,
    title: file.name,
    discipline: tr("معماري") as DisciplineType,
    fileType: type,
    fileName: file.name,
    fileSize: (file.size / 1024).toFixed(1) + " " + tr("كيلوبايت"),
    scale: tr("غير معاير"),
    status: "new",
    measurementPins: [],
    markups: [],
    createdAt: new Date().toISOString(),
  };
}

type NavSection = "home" | "viewer" | "sheets" | "takeoff" | "pricing" | "boqAssistant";
type RibbonTab = "file" | "view";
type SidebarPanel = "layers" | "measurements" | "notes" | "properties" | null;

export default function App() {
  const appShellRef = useRef<HTMLDivElement>(null);
  const languageMenuRef = useRef<HTMLDivElement>(null);
  const sheetStateInputRef = useRef<HTMLInputElement>(null);
  const [sheets, setSheets] = useState<BlueprintSheet[]>([]);
  const [activeSheetId, setActiveSheetId] = useState<string>("");
  const [dragActive, setDragActive] = useState(false);
  const [dark, setDark] = useState(() => effectiveTheme() === "dark");
  const [langEn, setLangEn] = useState(getLang() === "en");
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: "info" | "success" | "error" } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => window.innerWidth < 1440);
  const [activeNav, setActiveNav] = useState<NavSection>("home");
  const [recentFiles, setRecentFiles] = useState<BlueprintSheet[]>([]);
  const [activeRibbon, setActiveRibbon] = useState<RibbonTab>("file");
  const [activeSidebar, setActiveSidebar] = useState<SidebarPanel>(null);
  const [showFileMenu, setShowFileMenu] = useState(false);
  const [takeoffItems, setTakeoffItems] = useState<TakeoffItem[]>(() => {
    try {
      const stored = localStorage.getItem("qto-takeoff-items");
      const parsed = stored ? JSON.parse(stored) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  });
  const [selectedEntity, setSelectedEntity] = useState<DrawingEntityProperties | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [layerStatesBySheet, setLayerStatesBySheet] = useState<Record<string, Record<string, boolean>>>({});
  const [frozenLayerStatesBySheet, setFrozenLayerStatesBySheet] = useState<Record<string, Record<string, boolean>>>({});

  const activeSheet = sheets.find((s) => s.id === activeSheetId) || sheets[0];
  const activeLayerState = activeSheet
    ? layerStatesBySheet[activeSheet.id] ?? loadLayerState(activeSheet.id)
    : {};
  const activeFrozenLayerState = activeSheet
    ? frozenLayerStatesBySheet[activeSheet.id] ?? loadFrozenLayerState(activeSheet.id)
    : {};
  const sheetCount = sheets.length;
  const activePageNumber = activeSheet?.pdfPageNumber || 1;
  const activePagePins = activeSheet?.measurementPins?.filter((pin) => (pin.pageNumber || 1) === activePageNumber) || [];
  const pinCount = activePagePins.length;

  useEffect(() => {
    const shell = appShellRef.current;
    const topBar = shell?.querySelector<HTMLElement>(".top-bar");
    const ribbon = shell?.querySelector<HTMLElement>(".ribbon-bar");
    if (!shell || !topBar || !ribbon) return;
    const updateChromeHeight = () => {
      shell.style.setProperty("--chrome-height", `${topBar.getBoundingClientRect().height + ribbon.getBoundingClientRect().height}px`);
    };
    const observer = new ResizeObserver(updateChromeHeight);
    observer.observe(topBar);
    observer.observe(ribbon);
    updateChromeHeight();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!languageMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !languageMenuRef.current?.contains(event.target)) {
        setLanguageMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLanguageMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [languageMenuOpen]);

  useEffect(() => {
    const syncLanguage = () => setLangEn(getLang() === "en");
    window.addEventListener(LANGUAGE_CHANGE_EVENT, syncLanguage);
    return () => window.removeEventListener(LANGUAGE_CHANGE_EVENT, syncLanguage);
  }, []);

  useEffect(() => {
    try { localStorage.setItem("qto-takeoff-items", JSON.stringify(takeoffItems)); } catch { /* private mode / quota */ }
  }, [takeoffItems]);

  useEffect(() => {
    for (const sheet of sheets) {
      const sourceKey = sheet.sourceKey || `id:${sheet.id}`;
      const state: PersistedSheetState = {
        measurementPins: sheet.measurementPins || [],
        markups: sheet.markups || [],
        markupsByPage: sheet.markupsByPage,
        calibration: sheet.calibration,
        calibrationByPage: sheet.calibrationByPage,
        ...(sheet.fileType === "pdf" ? { pdfPageNumber: sheet.pdfPageNumber || 1 } : {}),
        layerState: layerStatesBySheet[sheet.id] ?? loadLayerState(sheet.id),
        frozenLayerState: frozenLayerStatesBySheet[sheet.id] ?? loadFrozenLayerState(sheet.id),
      };
      try { localStorage.setItem(`qto-sheet-state-${sourceKey}`, JSON.stringify(state)); }
      catch (error) { console.error(`Could not persist drawing state for "${sheet.fileName}".`, error); }
    }
  }, [sheets, layerStatesBySheet, frozenLayerStatesBySheet]);

  useEffect(() => {
    setSelectedEntity(null);
    setSelectedPinId(null);
  }, [activeSheet?.id]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("qto-recent-files");
      if (stored) {
        const parsed = JSON.parse(stored);
        setRecentFiles(parsed.slice(0, 5));
      }
    } catch { /* ignore */ }
  }, []);

  const addToRecent = useCallback((sheet: BlueprintSheet) => {
    setRecentFiles(prev => {
      const filtered = prev.filter(s => s.id !== sheet.id);
      const updated = [sheet, ...filtered].slice(0, 5);
      try { localStorage.setItem("qto-recent-files", JSON.stringify(updated)); } catch { /* ignore */ }
      return updated;
    });
  }, []);

  const handleDragOver = (e: React.DragEvent) => { e.preventDefault(); setDragActive(true); };
  const handleDragLeave = (e: React.DragEvent) => { e.preventDefault(); setDragActive(false); };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileSelect(file);
  };

  const handleThemeToggle = () => { toggleTheme(); setDark(effectiveTheme() === "dark"); };
  const handleLanguageSelect = (next: "ar" | "en") => {
    setLang(next);
    setLangEn(next === "en");
    setLanguageMenuOpen(false);
  };

  const showToast = (msg: string, type: "info" | "success" | "error" = "info") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const handleFileSelect = async (file: File) => {
    const extension = file.name.split(".").pop()?.toLowerCase() || "";
    const type = extension === "pdf" ? "pdf"
      : extension === "dxf" || extension === "dwg" ? "dxf"
      : ["png", "jpg", "jpeg"].includes(extension) ? "image"
      : null;
    if (!type) {
      showToast(tr("صيغة الملف غير مدعومة: {0}", [extension || file.name]), "error");
      return;
    }
    const sheet = createBlankSheet(file, type);
    const persistedState = readPersistedSheetState(sheet.sourceKey);
    if (persistedState) {
      sheet.measurementPins = persistedState.measurementPins || [];
      sheet.markups = persistedState.markups || [];
      sheet.markupsByPage = persistedState.markupsByPage;
      sheet.calibration = persistedState.calibration;
      sheet.calibrationByPage = persistedState.calibrationByPage;
    }
    showToast(tr("جارٍ قراءة الملف…"), "info");
    try {
      const arrayBuffer = await file.arrayBuffer();
      if (type === "pdf") {
        const { renderPdfPage } = await import("./utils/pdfProcessor");
        const rendered = await renderPdfPage(arrayBuffer, persistedState?.pdfPageNumber || 1, 2);
        sheet.imageUrl = rendered.dataUrl;
        sheet.pdfPageNumber = rendered.pageNumber;
        sheet.pdfTotalPages = rendered.totalPages;
        sheet.pdfTextContent = rendered.extractedText;
        sheet.pdfVector = rendered.vector || undefined;
        sheet.pdfIsScanned = rendered.isScannedPdf;
        sheet.visualTokens = rendered.visualTokens;
        if (rendered.isScannedPdf) {
          showToast(tr("تم فتح PDF بلا طبقة نص قابلة للاستخراج؛ قد تظل هندسته المتجهة متاحة للتحليل."), "info");
        }
      } else if (type === "dxf") {
        if (file.size > 150 * 1024 * 1024) throw new Error(tr("ملف CAD كبير جداً (أكثر من 150 م.ب)."));
        let parsed;
        if (extension === "dwg") {
          const { readDwgFile } = await import("./utils/dwgReader");
          parsed = (await readDwgFile(arrayBuffer)).result;
        } else {
          const bytes = new Uint8Array(arrayBuffer);
          const unreadable = explainUnreadableDxf(bytes);
          if (unreadable) throw new Error(unreadable);
          parsed = parseDxfContent(decodeDxfBuffer(bytes).text);
        }
        if (!parsed.totalEntities || !parsed.parsedData?.entities?.length) {
          throw new Error(tr("لم يُعثر على عناصر رسم قابلة للعرض في الملف."));
        }
        sheet.dxfLayers = parsed.layers;
        sheet.dxfRawSummary = parsed;
        sheet.dxfData = parsed;
      } else if (type === "image") {
        sheet.imageUrl = URL.createObjectURL(file);
      }
      (sheet as any)._fileBuffer = arrayBuffer;
      (sheet as any)._file = file;
      if (persistedState?.layerState) {
        setLayerStatesBySheet((previous) => ({ ...previous, [sheet.id]: persistedState.layerState! }));
        try { localStorage.setItem(`qto-layers-${sheet.id}`, JSON.stringify(persistedState.layerState)); } catch { /* private mode / quota */ }
      }
      if (persistedState?.frozenLayerState) {
        setFrozenLayerStatesBySheet((previous) => ({ ...previous, [sheet.id]: persistedState.frozenLayerState! }));
        try { localStorage.setItem(`qto-layers-frozen-${sheet.id}`, JSON.stringify(persistedState.frozenLayerState)); } catch { /* private mode / quota */ }
      }
      setSheets((prev) => [...prev, sheet]);
      setActiveSheetId(sheet.id);
      setActiveNav("viewer");
      addToRecent(sheet);
      showToast(tr("تم تحميل الملف بنجاح"), "success");
    } catch (e) {
      console.error(e);
      showToast(tr("فشل تحميل الملف: ") + (e as Error).message, "error");
    }
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileSelect(file);
    e.target.value = "";
  };

  const handleAddMeasurementPin = (pin: MeasurementPin) => {
    setSheets(prev => prev.map(s => s.id === pin.sheetId ? { ...s, measurementPins: [...(s.measurementPins || []), pin] } : s));
    showToast(pin.type === "point" ? tr("تم حفظ الإحداثيات") : tr("تمت إضافة القياس"), "success");
  };

  const handleRemoveMeasurementPin = (pinId: string) => {
    if (!activeSheet) return;
    setSheets(prev => prev.map(s => s.id === activeSheet!.id ? {
      ...s,
      measurementPins: pinId === "__all__"
        ? (s.measurementPins || []).filter((pin) => (pin.pageNumber || 1) !== (s.pdfPageNumber || 1))
        : (s.measurementPins || []).filter(p => p.id !== pinId),
    } : s));
    if (pinId === "__all__" || pinId === selectedPinId) setSelectedPinId(null);
  };

  const handleConvertPinToItem = (pin: MeasurementPin) => {
    if (pin.type === "point") return;
    const existing = takeoffItems.find((item) => item.sourceDetails?.measurementPinId === pin.id);
    if (existing) {
      setSheets((previous) => previous.map((sheet) => sheet.id === pin.sheetId ? {
        ...sheet,
        measurementPins: sheet.measurementPins.map((savedPin) => savedPin.id === pin.id ? { ...savedPin, linkedItemId: existing.id } : savedPin),
      } : sheet));
      showToast(tr("هذا القياس مرتبط مسبقاً ببند الحصر."), "info");
      return;
    }
    const sourceSheet = sheets.find((sheet) => sheet.id === pin.sheetId);
    const item = measurementPinToTakeoffItem(pin, sourceSheet);
    setTakeoffItems((previous) => previous.some((saved) => saved.id === item.id) ? previous : [...previous, item]);
    setSheets((previous) => previous.map((sheet) => sheet.id === pin.sheetId ? {
      ...sheet,
      measurementPins: sheet.measurementPins.map((savedPin) => savedPin.id === pin.id ? { ...savedPin, linkedItemId: item.id } : savedPin),
    } : sheet));
    showToast(tr("تم ربط القياس ببند حصر يحتاج إلى مراجعة وتسعير: {0}", [td(pin.label)]), "success");
  };

  const handleUpdateTakeoffItem = (id: string, patch: Partial<TakeoffItem>) => {
    setTakeoffItems((previous) => previous.map((item) => item.id === id ? { ...item, ...patch } : item));
  };

  const handleRemoveTakeoffItem = (id: string) => {
    setTakeoffItems((previous) => previous.filter((item) => item.id !== id));
  };

  const handleAddTakeoffItems = (items: TakeoffItem[]) => {
    const sourceKeys = new Set(takeoffItems.map((item) => item.sourceDetails?.sourceKey).filter(Boolean));
    const itemIds = new Set(takeoffItems.map((item) => item.id));
    const newItems = items.filter((item) => {
      const sourceKey = item.sourceDetails?.sourceKey;
      if (itemIds.has(item.id) || (sourceKey && sourceKeys.has(sourceKey))) return false;
      itemIds.add(item.id);
      if (sourceKey) sourceKeys.add(sourceKey);
      return true;
    });
    if (!newItems.length) {
      showToast(tr("هذه المسودات موجودة مسبقاً في جدول الحصر."), "info");
      return;
    }
    setTakeoffItems((previous) => [...previous, ...newItems]);
    showToast(tr("أُضيفت {0} مسودة حصر من هندسة DXF؛ راجعها قبل التسعير.", [newItems.length]), "success");
  };

  const handleLayerStateChange = (next: Record<string, boolean>) => {
    if (!activeSheet) return;
    setLayerStatesBySheet((previous) => ({ ...previous, [activeSheet.id]: next }));
    try { localStorage.setItem(`qto-layers-${activeSheet.id}`, JSON.stringify(next)); } catch { /* private mode / quota */ }
  };

  const handleFrozenLayerStateChange = (next: Record<string, boolean>) => {
    if (!activeSheet) return;
    setFrozenLayerStatesBySheet((previous) => ({ ...previous, [activeSheet.id]: next }));
    try { localStorage.setItem(`qto-layers-frozen-${activeSheet.id}`, JSON.stringify(next)); } catch { /* private mode / quota */ }
  };

  const handleCalibrateSheet = (calibration: any, pageNumber?: number) => {
    if (!activeSheet) return;
    setSheets(prev => prev.map(s => {
      if (s.id !== activeSheet.id) return s;
      if (!pageNumber) return { ...s, calibration };
      return {
        ...s,
        calibration: pageNumber === 1 ? calibration : s.calibration,
        calibrationByPage: {
          ...(s.calibrationByPage ?? { "1": s.calibration || null }),
          [String(pageNumber)]: calibration,
        },
      };
    }));
    savePersistedCalibration(activeSheet.fileName, calibration, pageNumber);
    showToast(tr("تم اعتماد معايرة المقياس"), "success");
  };

  const handleSaveMarkups = (markups: SheetMarkup[], pageNumber?: number) => {
    if (!activeSheet) return;
    setSheets(prev => prev.map(s => s.id === activeSheet!.id ? {
      ...s,
      markups,
      ...(pageNumber ? {
        markupsByPage: {
          ...(s.markupsByPage ?? { "1": s.markups || [] }),
          [String(pageNumber)]: markups,
        },
      } : {}),
    } : s));
    showToast(tr("تم حفظ التعليقات"), "success");
  };

  const handlePdfPageChange = async (pageNumber: number): Promise<boolean> => {
    if (!activeSheet || activeSheet.fileType !== "pdf") return false;
    const fileBuffer = (activeSheet as BlueprintSheet & { _fileBuffer?: ArrayBuffer })._fileBuffer;
    if (!fileBuffer || typeof fileBuffer.slice !== "function") {
      showToast(tr("أعد فتح ملف PDF للتنقل بين صفحاته."), "error");
      return false;
    }
    try {
      const { renderPdfPage } = await import("./utils/pdfProcessor");
      const rendered = await renderPdfPage(fileBuffer, pageNumber, 2);
      setSheets((previous) => previous.map((sheet) => sheet.id === activeSheet.id ? {
        ...sheet,
        imageUrl: rendered.dataUrl,
        pdfPageNumber: rendered.pageNumber,
        pdfTotalPages: rendered.totalPages,
        pdfTextContent: rendered.extractedText,
        pdfVector: rendered.vector || undefined,
        pdfIsScanned: rendered.isScannedPdf,
        visualTokens: rendered.visualTokens,
      } : sheet));
      return true;
    } catch (error) {
      console.error("Could not render requested PDF page.", error);
      showToast(tr("تعذر تحميل صفحة PDF المطلوبة: {0}", [(error as Error).message]), "error");
      return false;
    }
  };

  const handleExportSheetState = () => {
    if (!activeSheet) return;
    const sourceKey = activeSheet.sourceKey || activeSheet.fileName;
    const state: PersistedSheetState = {
      measurementPins: activeSheet.measurementPins || [],
      markups: activeSheet.markups || [],
      markupsByPage: activeSheet.markupsByPage,
      calibration: activeSheet.calibration,
      calibrationByPage: activeSheet.calibrationByPage,
      ...(activeSheet.fileType === "pdf" ? { pdfPageNumber: activeSheet.pdfPageNumber || 1 } : {}),
      layerState: activeLayerState,
      frozenLayerState: activeFrozenLayerState,
    };
    const payload = {
      format: "dwg-fastview-sheet-state",
      version: 1,
      sourceKey,
      fileName: activeSheet.fileName,
      fileSize: activeSheet.fileSize,
      state,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${activeSheet.fileName.replace(/\.[^.]+$/, "")}.state.json`;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(tr("تم تصدير حالة المخطط"), "success");
  };

  const handleImportSheetState = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!activeSheet) {
      showToast(tr("افتح المخطط المطلوب أولاً."), "error");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast(tr("ملف الحالة أكبر من الحد المسموح (10 م.ب)."), "error");
      return;
    }
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isRecord(parsed) || parsed.format !== "dwg-fastview-sheet-state" || parsed.version !== 1 || !isRecord(parsed.state)) {
        throw new Error(tr("صيغة ملف الحالة غير مدعومة."));
      }
      const activeSourceKey = activeSheet.sourceKey || activeSheet.fileName;
      const sameSource = parsed.sourceKey === activeSourceKey
        || (parsed.fileName === activeSheet.fileName && parsed.fileSize === activeSheet.fileSize);
      if (!sameSource) {
        throw new Error(tr("ملف الحالة لا يطابق اسم الملف وحجمه للمخطط المفتوح."));
      }
      const rawState = parsed.state;
      validateImportedSheetState(rawState);
      const state = parsePersistedSheetState(rawState);
      if (!state?.measurementPins) throw new Error(tr("تعذر قراءة بيانات الحالة."));
      if (!window.confirm(tr("سيتم استبدال قياسات وتعليقات ومعايرة وحالة طبقات المخطط الحالي. هل تريد المتابعة؟"))) return;
      const fileBuffer = (activeSheet as BlueprintSheet & { _fileBuffer?: ArrayBuffer })._fileBuffer;
      if (activeSheet.fileType === "pdf" && state.pdfPageNumber
        && state.pdfPageNumber !== (activeSheet.pdfPageNumber || 1)
        && (!fileBuffer || typeof fileBuffer.slice !== "function")) {
        throw new Error(tr("أعد فتح ملف PDF الأصلي لتطبيق حالة صفحة مختلفة."));
      }
      const pins = state.measurementPins.map((pin) => ({ ...pin, sheetId: activeSheet.id }));
      if (fileBuffer && typeof fileBuffer.slice === "function" && activeSheet.fileType === "pdf" && state.pdfPageNumber) {
        const pageRendered = await handlePdfPageChange(state.pdfPageNumber);
        if (!pageRendered) throw new Error(tr("تعذر استعادة صفحة PDF من ملف الحالة."));
      }
      setSheets((previous) => previous.map((sheet) => sheet.id === activeSheet.id ? {
        ...sheet,
        measurementPins: pins,
        markups: state.markups || [],
        markupsByPage: state.markupsByPage,
        calibration: state.calibration,
        calibrationByPage: state.calibrationByPage,
      } : sheet));
      if (state.layerState) handleLayerStateChange(state.layerState);
      if (state.frozenLayerState) handleFrozenLayerStateChange(state.frozenLayerState);
      showToast(tr("تم استيراد حالة المخطط"), "success");
    } catch (error) {
      console.error("Could not import drawing state.", error);
      showToast((error as Error).message || tr("تعذر استيراد حالة المخطط."), "error");
    }
  };

  const handleDeleteSheet = () => {
    if (!activeSheet) return;
    if (!window.confirm(tr("هل تريد حذف المخطط «{0}»؟", [activeSheet.title]))) return;
    setSheets(prev => prev.filter(s => s.id !== activeSheet.id));
    setActiveSheetId(sheets.length > 1 ? (sheets.find(s => s.id !== activeSheet.id)?.id || "") : "");
    setActiveNav(sheets.length > 1 ? "viewer" : "home");
    showToast(tr("تم حذف المخطط"), "success");
  };

  const handleDuplicateSheet = () => {
    if (!activeSheet) return;
    const id = newSheetId();
    const copy = { ...activeSheet, id, sourceKey: `${activeSheet.sourceKey || activeSheet.fileName}:copy:${id}`, title: activeSheet.title + " " + tr("(نسخة)"), code: activeSheet.code + "-1" };
    setSheets(prev => [...prev, copy]);
    setActiveSheetId(copy.id);
    addToRecent(copy);
    showToast(tr("تم عمل نسخة من المخطط"), "success");
  };

  const handleOpenRecent = (sheet: BlueprintSheet) => {
    if (!sheets.find(s => s.id === sheet.id)) {
      const saved = readPersistedSheetState(sheet.sourceKey || `id:${sheet.id}`);
      const restored = saved ? {
        ...sheet,
        measurementPins: saved.measurementPins || sheet.measurementPins || [],
        markups: saved.markups || sheet.markups || [],
        markupsByPage: saved.markupsByPage || sheet.markupsByPage,
        calibration: saved.calibration || sheet.calibration,
        calibrationByPage: saved.calibrationByPage || sheet.calibrationByPage,
        pdfPageNumber: sheet.fileType === "pdf" && !(sheet as BlueprintSheet & { _fileBuffer?: ArrayBuffer })._fileBuffer
          ? 1 : saved.pdfPageNumber || sheet.pdfPageNumber,
      } : sheet;
      if (saved?.layerState) setLayerStatesBySheet((previous) => ({ ...previous, [sheet.id]: saved.layerState! }));
      if (saved?.frozenLayerState) setFrozenLayerStatesBySheet((previous) => ({ ...previous, [sheet.id]: saved.frozenLayerState! }));
      setSheets(prev => [restored, ...prev]);
    }
    setActiveSheetId(sheet.id);
    setActiveNav("viewer");
  };

  const handleNewFile = () => {
    document.getElementById('file-input')?.click();
  };

  useEffect(() => {
    if (!activeSheetId) return;
    const sheet = sheets.find((s) => s.id === activeSheetId);
    const pageNumber = sheet?.pdfPageNumber || 1;
    const hasPageCalibration = sheet?.fileType === "pdf" && sheet.calibrationByPage
      ? Object.prototype.hasOwnProperty.call(sheet.calibrationByPage, String(pageNumber))
      : pageNumber === 1 && !!sheet?.calibration;
    if (sheet && !hasPageCalibration) {
      const persisted = loadPersistedCalibration(sheet.fileName, pageNumber);
      if (persisted) {
        setSheets((prev) => prev.map((s) => s.id !== sheet.id ? s : sheet.fileType === "pdf"
          ? {
              ...s,
              calibration: pageNumber === 1 ? persisted : s.calibration,
              calibrationByPage: {
                ...(s.calibrationByPage ?? { "1": s.calibration || null }),
                [String(pageNumber)]: persisted,
              },
            }
          : { ...s, calibration: persisted }));
        showToast(tr("تم استعادة المعايرة المحفوظة"), "info");
      }
    }
  }, [activeSheetId, activeSheet?.pdfPageNumber, sheets]);

  const navItems: { id: NavSection; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: "home", label: tr("الرئيسية"), icon: <Home className="w-5 h-5" /> },
    { id: "viewer", label: tr("العارض"), icon: <LayoutDashboard className="w-5 h-5" />, badge: sheetCount },
    { id: "sheets", label: tr("المخططات"), icon: <FileText className="w-5 h-5" />, badge: sheetCount },
    { id: "takeoff", label: tr("حصر الكميات"), icon: <Image className="w-5 h-5" /> },
    { id: "pricing", label: tr("التسعير"), icon: <FileCode className="w-5 h-5" /> },
    { id: "boqAssistant", label: tr("المساعد الهندسي"), icon: <Brain className="w-5 h-5" /> },
  ];

  const ribbonTabs: { id: RibbonTab; label: string }[] = [
    { id: "file", label: tr("ملف") },
    { id: "view", label: tr("عرض اللوحة") },
  ];

  return (
    <ErrorBoundary>
      <div ref={appShellRef} className={`app-shell ${sidebarCollapsed ? "nav-collapsed" : ""} ${activeSidebar ? "has-side-panel" : ""}`} dir={dir()} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
        {/* Drag & Drop Overlay */}
        {dragActive && (
          <div className="drag-overlay" onClick={(e) => e.stopPropagation()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
            <div className="drag-card">
              <div className="drag-icon"><Plus className="w-8 h-8" /></div>
              <h3 className="drag-title">{tr("إسقاط الملف هنا")}</h3>
              <p className="drag-desc">{tr("أفلِت ملف PDF أو DXF أو DWG أو صورة لفتحه فوراً")}</p>
              <button onClick={() => { setDragActive(false); document.getElementById('file-input')?.click(); }} className="btn btn-primary">
                {tr("أو اختر ملفاً")}
              </button>
            </div>
          </div>
        )}

        {/* Toast Container */}
        <div className="toast-container">
          {toast && (
            <div className={`toast toast-${toast.type}`}>
              <div className="toast-icon">
                {toast.type === "success" ? <Check className="w-4 h-4" /> : toast.type === "error" ? <AlertTriangle className="w-4 h-4" /> : <Info className="w-4 h-4" />}
              </div>
              <span className="toast-message">{toast.msg}</span>
            </div>
          )}
        </div>

        {/* Top Bar */}
        <header className="top-bar">
          <div className="brand">
            <div className="brand-icon">
              <LayoutDashboard className="w-5 h-5" />
            </div>
            <div className="brand-text">
              <h1 className="brand-title">{tr("DWG FastView")}</h1>
              <p className="brand-subtitle">{tr("عارض المخططات الهندسية")}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-1 justify-end min-w-0">
            <button onClick={handleThemeToggle} aria-label={dark ? tr("الوضع النهاري") : tr("الوضع الليلي")} title={dark ? tr("الوضع النهاري") : tr("الوضع الليلي")} className="btn btn-icon">
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <div className="relative" ref={languageMenuRef}>
              <button
                type="button"
                onClick={() => setLanguageMenuOpen((open) => !open)}
                aria-label={tr("تغيير اللغة")}
                aria-haspopup="menu"
                aria-expanded={languageMenuOpen}
                title={tr("تغيير اللغة")}
                className="btn btn-icon"
              >
                <Globe className="h-4 w-4" aria-hidden="true" />
              </button>
              {languageMenuOpen && (
                <div role="menu" aria-label={tr("اللغة")} className="absolute end-0 top-full z-[100] mt-2 min-w-40 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={langEn}
                    onClick={() => handleLanguageSelect("en")}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm ${langEn ? "bg-teal-50 font-bold text-teal-800" : "text-slate-700 hover:bg-slate-50"}`}
                    dir="ltr"
                  >
                    <span>English</span>
                    <span className="text-xs font-semibold">EN</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={!langEn}
                    onClick={() => handleLanguageSelect("ar")}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm ${!langEn ? "bg-teal-50 font-bold text-teal-800" : "text-slate-700 hover:bg-slate-50"}`}
                    dir="rtl"
                    lang="ar"
                  >
                    <span>العربية</span>
                    <span className="text-xs font-semibold">AR</span>
                  </button>
                </div>
              )}
            </div>
            <button onClick={handleNewFile} className="btn btn-primary">
              <Plus className="w-4 h-4" /><span className="hidden sm:inline">{tr("فتح ملف")}</span>
            </button>
            <input type="file" id="file-input" hidden onChange={handleUpload} accept=".pdf,.dxf,.dwg,.png,.jpg,.jpeg" />
            <input ref={sheetStateInputRef} type="file" hidden onChange={handleImportSheetState} accept=".json,application/json" />
          </div>
        </header>

        {/* Ribbon Bar */}
        <div className="ribbon-bar" role="tablist" aria-label={tr("شريط الأدوات")}>
          <div className="ribbon-tabs" role="tablist">
            {ribbonTabs.map((tab) => (
              <button
                key={tab.id}
                role="tab"
                aria-selected={activeRibbon === tab.id}
                onClick={() => {
                  if (tab.id === "file" && activeRibbon === "file") setShowFileMenu((open) => !open);
                  else { setActiveRibbon(tab.id); setShowFileMenu(false); }
                }}
                className={`ribbon-tab ${activeRibbon === tab.id ? "active" : ""}`}
              >
                {tab.label}
              </button>
            ))}
            {activeRibbon === "file" && showFileMenu && (
              <div className="ribbon-file-menu" role="menu">
                <FileRibbon
                  onNewFile={handleNewFile}
                  onOpenFile={handleNewFile}
                  onSaveProject={() => showToast(tr("يُحفظ جدول الكميات تلقائياً على هذا الجهاز؛ حفظ نسخة كاملة من المخططات غير متاح حالياً."), "info")}
                  onSaveAs={handleDuplicateSheet}
                  onSettings={() => showToast(tr("لا توجد لوحة إعدادات متاحة حالياً."), "info")}
                  onHelp={() => showToast(tr("استخدم أدوات العارض والقياس من شريطه الداخلي."), "info")}
                  onCloseProject={handleDeleteSheet}
                  onPrint={() => window.print()}
                  onExportImage={() => { setActiveNav("viewer"); showToast(tr("استخدم زر التصدير داخل العارض لحفظ صورة المخطط."), "info"); }}
                  onExportShare={() => showToast(tr("المشاركة المباشرة غير متاحة؛ استخدم تصدير المخطط من العارض."), "info")}
                  onExportQuantities={() => setActiveNav("takeoff")}
                  hasActiveSheet={!!activeSheet}
                  hasMeasurements={pinCount > 0}
                />
              </div>
            )}
          </div>

          <div className="ribbon-content">
            {activeRibbon === "view" && activeSheet && (
              <div className="flex flex-wrap items-center gap-2 p-2" role="toolbar" aria-label={tr("لوحات المخطط")}>
                <button onClick={() => setActiveSidebar(activeSidebar === "layers" ? null : "layers")} disabled={!activeSheet.dxfLayers?.length} className="btn btn-secondary disabled:opacity-50">
                  <Layers className="h-4 w-4" /> {tr("الطبقات")}
                </button>
                <button onClick={() => setActiveSidebar(activeSidebar === "measurements" ? null : "measurements")} className="btn btn-secondary">
                  <Ruler className="h-4 w-4" /> {tr("القياسات ({0})", [pinCount])}
                </button>
                <button onClick={() => setActiveSidebar(activeSidebar === "properties" ? null : "properties")} disabled={!selectedEntity} className="btn btn-secondary disabled:opacity-50">
                  <Info className="h-4 w-4" /> {tr("خصائص العنصر المحدد")}
                </button>
                <span className="ms-auto text-xs text-text-muted">{tr("أدوات القياس والتعليق والتصدير متاحة داخل العارض.")}</span>
              </div>
            )}
          </div>
        </div>

        {/* Navigation Sidebar */}
        <aside className={`nav-sidebar ${sidebarCollapsed ? "collapsed" : "expanded"}`} role="navigation" aria-label={tr("التنقل الرئيسي")}>
          <div className="nav-header">
            <span className="nav-title">{tr("القائمة")}</span>
            <button
              onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              className="nav-toggle"
              aria-label={sidebarCollapsed ? tr("توسيع القائمة") : tr("طي القائمة")}
              aria-expanded={!sidebarCollapsed}
              aria-controls="app-navigation"
              title={sidebarCollapsed ? tr("توسيع القائمة") : tr("طي القائمة")}
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <nav id="app-navigation" className="nav-list" aria-label={tr("أقسام التطبيق")}>
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveNav(item.id)}
                className={`nav-item ${activeNav === item.id ? "active" : ""}`}
                aria-current={activeNav === item.id ? "page" : undefined}
                title={item.label}
              >
                <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                <span className="nav-label">{item.label}</span>
                {item.badge && item.badge > 0 && <span className="nav-badge">{item.badge}</span>}
              </button>
            ))}
          </nav>
        </aside>

        {/* Sidebar Panels */}
        <aside className={`sidebar-panels ${activeSidebar ? "open" : ""}`} aria-label={tr("لوحات جانبية")}>
          {activeSidebar === "layers" && activeSheet?.dxfLayers && (
            <LayersPanel
              layers={activeSheet.dxfLayers!.map(l => ({ name: l.name, entityCount: l.entityCount, color: l.color }))}
              layerState={activeLayerState}
              frozenState={activeFrozenLayerState}
              onToggleLayer={(name) => handleLayerStateChange({ ...activeLayerState, [name]: activeLayerState[name] === false ? true : false })}
              onToggleFreeze={(name) => handleFrozenLayerStateChange({ ...activeFrozenLayerState, [name]: !activeFrozenLayerState[name] })}
              onIsolateLayer={(name) => handleLayerStateChange(Object.fromEntries(activeSheet.dxfLayers!.map((layer) => [layer.name, layer.name === name])))}
              onShowAll={() => handleLayerStateChange(Object.fromEntries(activeSheet.dxfLayers!.map((layer) => [layer.name, true])))}
              onHideAll={() => handleLayerStateChange(Object.fromEntries(activeSheet.dxfLayers!.map((layer) => [layer.name, false])))}
              onReset={() => {
                handleLayerStateChange(Object.fromEntries(activeSheet.dxfLayers!.map((layer) => [layer.name, true])));
                handleFrozenLayerStateChange({});
              }}
              onSaveState={() => {
                try {
                  localStorage.setItem(`qto-layers-saved-${activeSheet.id}`, JSON.stringify(activeLayerState));
                  localStorage.setItem(`qto-layers-frozen-saved-${activeSheet.id}`, JSON.stringify(activeFrozenLayerState));
                }
                catch { showToast(tr("تعذر حفظ حالة الطبقات في هذا المتصفح."), "error"); }
              }}
              onRestoreState={() => {
                try {
                  const saved = localStorage.getItem(`qto-layers-saved-${activeSheet.id}`);
                  const frozenSaved = localStorage.getItem(`qto-layers-frozen-saved-${activeSheet.id}`);
                  if (!saved && !frozenSaved) { showToast(tr("لا توجد حالة طبقات محفوظة."), "info"); return; }
                  if (saved) {
                    const state: unknown = JSON.parse(saved);
                    if (!isLayerState(state)) throw new Error("Invalid layer state");
                    handleLayerStateChange(state);
                  }
                  if (frozenSaved) {
                    const state: unknown = JSON.parse(frozenSaved);
                    if (!isLayerState(state)) throw new Error("Invalid frozen layer state");
                    handleFrozenLayerStateChange(state);
                  }
                } catch {
                  showToast(tr("تعذر استعادة حالة الطبقات المحفوظة."), "error");
                }
              }}
              cadDark={dark}
              onClose={() => setActiveSidebar(null)}
            />
          )}
          {activeSidebar === "measurements" && (
            <MeasurePanel
              pins={activePagePins}
              selectedPinId={selectedPinId}
              onSelectPin={setSelectedPinId}
              onClearAll={() => { if (window.confirm(tr("حذف كل القياسات ({0})؟", [pinCount]))) { handleRemoveMeasurementPin("__all__"); } }}
              onClose={() => setActiveSidebar(null)}
            />
          )}
          {activeSidebar === "notes" && (
            <NotesPanel
              notes={[]}
              activeSheetId={activeSheetId}
              onAddNote={() => {}}
              onEditNote={() => {}}
              onDeleteNote={() => {}}
              onClose={() => setActiveSidebar(null)}
            />
          )}
          {activeSidebar === "properties" && (
            <PropertiesSidebar
              entity={selectedEntity}
              onClose={() => setActiveSidebar(null)}
              unit={td("م")}
              dark={dark}
            />
          )}
        </aside>

        {/* Main Content */}
        <main className="main-content">
          <div className="viewer-area">
            {activeNav === "home" && sheets.length === 0 && (
              <div className="welcome-screen">
                <div className="welcome-hero">
                  <div className="welcome-icon"><LayoutDashboard className="w-10 h-10" /></div>
                  <h2 className="welcome-title">{tr("مرحباً بك في DWG FastView")}</h2>
                  <p className="welcome-subtitle">
                    {tr("عارض مخططات هندسية يدعم PDF وDXF وDWG والصور، مع أدوات قياس وحصر ومراجعة بيانات الكميات.")}
                  </p>
                </div>

                <div className="welcome-actions">
                  <button onClick={handleNewFile} className="btn btn-primary" style={{ padding: "0.875rem 2rem", fontSize: "1rem" }}>
                    <Upload className="w-5 h-5" /> {tr("فتح مخطط جديد")}
                  </button>
                </div>

                <div className="welcome-quick-actions">
                  <button onClick={handleNewFile} className="quick-action-card">
                    <div className="quick-action-icon"><Upload className="w-6 h-6" /></div>
                    <span className="quick-action-title">{tr("فتح ملف مخطط")}</span>
                    <span className="quick-action-desc">{tr("PDF، DXF، DWG، PNG، JPG")}</span>
                  </button>
                  <button onClick={() => setActiveNav("takeoff")} className="quick-action-card">
                    <div className="quick-action-icon"><Image className="w-6 h-6" /></div>
                    <span className="quick-action-title">{tr("حصر الكميات")}</span>
                    <span className="quick-action-desc">{tr("قياسات المساحة والطول والعد")}</span>
                  </button>
                  <button onClick={() => setActiveNav("boqAssistant")} className="quick-action-card">
                    <div className="quick-action-icon"><Brain className="w-6 h-6" /></div>
                    <span className="quick-action-title">{tr("المساعد الهندسي")}</span>
                    <span className="quick-action-desc">{tr("مراجعة المخطط والقياسات وبنود BOQ")}</span>
                  </button>
                  <button onClick={() => setActiveNav("sheets")} className="quick-action-card">
                    <div className="quick-action-icon"><FileText className="w-6 h-6" /></div>
                    <span className="quick-action-title">{tr("جميع المخططات")}</span>
                    <span className="quick-action-desc">{tr("إدارة وعرض الملفات")}</span>
                  </button>
                </div>

                {recentFiles.length > 0 && (
                  <div className="welcome-recent">
                    <div className="welcome-recent-header">
                      <h3 className="welcome-recent-title">{tr("آخر الملفات المفتوحة")}</h3>
                    </div>
                    <div className="recent-list">
                      {recentFiles.map((sheet) => (
                        <button key={sheet.id} onClick={() => handleOpenRecent(sheet)} className="recent-item">
                          <div className="recent-icon"><FileText className="w-5 h-5" /></div>
                          <div className="recent-info">
                            <div className="recent-name">{sheet.title}</div>
                            <div className="recent-meta">{td(sheet.fileSize)} • {new Date(sheet.createdAt).toLocaleDateString(dateLocale())}</div>
                          </div>
                          <ExternalLink className="w-4 h-4 text-text-muted" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeNav === "home" && sheets.length > 0 && (
              <div className="welcome-screen">
                <div className="welcome-hero">
                  <div className="welcome-icon"><LayoutDashboard className="w-10 h-10" /></div>
                  <h2 className="welcome-title">{tr("اختر مخططاً للبدء")}</h2>
                  <p className="welcome-subtitle">
                    {tr("لديك {0} مخططاً محملاً. اختر واحداً من القائمة الجانبية أو من الأسفل.", [sheets.length])}
                  </p>
                </div>

                <div className="welcome-actions">
                  <button onClick={handleNewFile} className="btn btn-primary">
                    <Plus className="w-4 h-4" /> {tr("فتح ملف جديد")}
                  </button>
                </div>

                <div className="welcome-recent">
                  <div className="welcome-recent-header">
                    <h3 className="welcome-recent-title">{tr("المخططات الحالية")}</h3>
                  </div>
                  <div className="recent-list">
                    {sheets.map((sheet) => (
                      <button key={sheet.id} onClick={() => { setActiveSheetId(sheet.id); setActiveNav("viewer"); }} className="recent-item">
                        <div className="recent-icon"><FileText className="w-5 h-5" /></div>
                        <div className="recent-info">
                          <div className="recent-name">{sheet.title}</div>
                          <div className="recent-meta">{td(sheet.fileSize)} • {tr("القياسات")}: <span dir="ltr">{sheet.measurementPins?.length || 0}</span></div>
                        </div>
                        <ExternalLink className="w-4 h-4 text-text-muted" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {(activeNav === "viewer" || activeNav === "sheets") && (!sheets.length || !activeSheet) && (
              <div className="qto-viewer-enter absolute inset-0 flex items-center justify-center p-6" style={{ background: "var(--bg-app)" }}>
                <div className="w-full max-w-2xl text-center">
                  <div className="mb-6 flex justify-center">
                    <div className="grid h-20 w-20 place-items-center rounded-2xl" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                      <LayoutDashboard className="h-10 w-10" />
                    </div>
                  </div>
                  <h2 className="mb-2 text-2xl font-extrabold" style={{ color: "var(--text-primary)" }}>{tr("DWG FastView")}</h2>
                  <p className="mb-8 text-sm" style={{ color: "var(--text-muted)" }}>{tr("عارض ومقياس المخططات الهندسية (DWG/DXF/PDF)")}</p>
                  {sheets.length > 0 ? (
                    <div className="mb-6">
                      <p className="mb-3 text-sm font-bold" style={{ color: "var(--text-secondary)" }}>{tr("المخططات المحفوظة")}</p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {sheets.map((s) => (
                          <button key={s.id} onClick={() => { setActiveSheetId(s.id); setActiveNav("viewer"); }} className="flex items-center gap-3 rounded-xl border p-3 text-start transition hover:shadow-md" style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}>
                            <FileText className="h-8 w-8 shrink-0" style={{ color: "var(--accent)" }} />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold" style={{ color: "var(--text-primary)" }}>{s.title}</div>
                              <div className="text-xs" style={{ color: "var(--text-muted)" }}>{s.fileType.toUpperCase()} · {s.code}</div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <button onClick={handleNewFile} className="btn btn-primary mx-auto" style={{ padding: "12px 24px", fontSize: "16px" }}>
                    <Plus className="h-5 w-5" /> {tr("فتح ملف (DWG / DXF / PDF)")}
                  </button>
                  <p className="mt-4 text-xs" style={{ color: "var(--text-muted)" }}>{tr("أو اسحب ملفاً وأفلته هنا")}</p>
                </div>
              </div>
            )}

            {(activeNav === "viewer" || activeNav === "sheets") && sheets.length > 0 && activeSheet && (
              <div className="qto-viewer-enter absolute inset-0">
                <BlueprintViewer
                  sheet={activeSheet}
                  sheets={sheets}
                  onSheetChange={(id) => { setActiveSheetId(id); setActiveNav("viewer"); }}
                  onAddMeasurementPin={handleAddMeasurementPin}
                  onRemoveMeasurementPin={handleRemoveMeasurementPin}
                   onConvertPinToItem={handleConvertPinToItem}
                   onAddTakeoffItems={handleAddTakeoffItems}
                   onRemoveTakeoffItem={handleRemoveTakeoffItem}
                  onCalibrateSheet={handleCalibrateSheet}
                  onSaveMarkups={handleSaveMarkups}
                  onPdfPageChange={handlePdfPageChange}
                  onExportSheetState={handleExportSheetState}
                  onImportSheetState={() => sheetStateInputRef.current?.click()}
                  onNote={showToast}
                  takeoffItems={takeoffItems}
                  layerState={activeLayerState}
                  onLayerStateChange={handleLayerStateChange}
                  frozenLayerState={activeFrozenLayerState}
                  onFrozenLayerStateChange={handleFrozenLayerStateChange}
                  selectedPinId={selectedPinId}
                  onSelectedPinChange={setSelectedPinId}
                  onSelectedEntityChange={setSelectedEntity}
                />
              </div>
            )}

            {activeNav === "takeoff" && (
              <TakeoffTable items={takeoffItems} mode="takeoff" onOpenViewer={() => setActiveNav("viewer")} onUpdateItem={handleUpdateTakeoffItem} />
            )}

            {activeNav === "pricing" && (
              <TakeoffTable items={takeoffItems} mode="pricing" onOpenViewer={() => setActiveNav("viewer")} onUpdateItem={handleUpdateTakeoffItem} />
            )}

            {activeNav === "boqAssistant" && (
              <BOQAssistantPanel
                sheets={sheets}
                activeSheetId={activeSheetId}
                takeoffItems={takeoffItems}
                dxfLayers={activeSheet?.dxfLayers}
                onConvertPinToItem={handleConvertPinToItem}
                onAddTakeoffItems={handleAddTakeoffItems}
                onClose={() => setActiveNav("viewer")}
                unit={dxfUnitSymbol(activeSheet?.dxfRawSummary?.unitInfo?.code ?? 0)}
                selectedEntity={selectedEntity}
                dark={dark}
              />
            )}

          </div>
        </main>
      </div>
    </ErrorBoundary>
  );
}
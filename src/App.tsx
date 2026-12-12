import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Plus,
  LayoutDashboard,
  Sun,
  Moon,
  Menu,
  FileText,
  Home,
  Check,
  AlertTriangle,
  Info,
  Globe,
  ArrowLeft,
  Search,
  Settings,
  X,
} from "lucide-react";
import { BlueprintViewer, type NewDrawingTool } from "./components/BlueprintViewer";
import {
  appendDrawingLine,
  applyPrecisionEdit,
  createDrawingDocument,
  createDrawingLine,
  defineBlock,
  explodeBlocks,
  editDrawingLayers,
  modifyDrawing,
  projectDrawing,
  redoDrawing,
  setDrawingUnits,
  undoDrawing,
  updateDrawingFromStage,
  updatePresets,
  type DrawingDocument,
  type DrawnElement,
} from "./cad/drawingDocument";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { isRecord, isMeasurementPin, isMarkup, isCalibration } from "./utils/sheetStateValidation";
import { StudioHome } from "./screens/StudioHome";
import { decodeDrawingSnapshot, DRAWING_EXTENSION, DrawingSnapshotError, encodeDrawingSnapshot, MAX_SNAPSHOT_BYTES, type DrawingDraft } from "./cad/drawingSnapshot";
import { useDrawingDraftStorage } from "./cad/useDrawingDraftStorage";
import { downloadBlob } from "./utils/viewerExport";
import { catalog, initBuiltInTools } from "./cad/registry/toolCatalog";
import { toggleTheme, effectiveTheme, getPref, initTheme, setThemePreference, type ThemePref } from "./theme";
import { SettingsDialog } from "./components/SettingsDialog";
import { version as appVersion } from "../package.json";
import { t as tr, td, getLang, setLang, dir, applyLang, LANGUAGE_CHANGE_EVENT } from "./i18n";
import type { BlueprintSheet, DisciplineType, DrawingEntityProperties, MeasurementPin, SheetMarkup } from "./types";
import { dxfImportMessage, DXF_OPENED_EVENT, openDxfImport } from "./utils/cad/openDxfImport";
import { LayersPanel } from "./components/sidebar/LayersPanel";
import { MeasurePanel } from "./components/sidebar/MeasurePanel";
import { NotesPanel } from "./components/sidebar/NotesPanel";
import { PropertiesSidebar } from "./components/sidebar/PropertiesSidebar";
import "./index.css";

applyLang();
initTheme();
initBuiltInTools();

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

function createEmptyCanvasSheet(id = `drawing-${crypto.randomUUID()}`): BlueprintSheet {
  const code = id.slice(8, 16).toUpperCase();
  return {
    id,
    sourceKey: `blank:${id}`,
    code,
    title: tr("لوحة عمل فارغة"),
    discipline: tr("معماري") as DisciplineType,
    fileType: "dxf",
    fileName: `drawing-${code}.dxf`,
    fileSize: "0 " + tr("كيلوبايت"),
    scale: tr("غير معاير"),
    status: "new",
    measurementPins: [],
    markups: [],
    createdAt: new Date().toISOString(),
  };
}

type NavSection = "home" | "viewer" | "sheets";
type SidebarPanel = "layers" | "measurements" | "notes" | "properties" | null;

const EMPTY_DRAWING: DrawnElement[] = [];

export default function App() {
  const appShellRef = useRef<HTMLDivElement>(null);
  const languageMenuRef = useRef<HTMLDivElement>(null);
  const sheetStateInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [sheets, setSheets] = useState<BlueprintSheet[]>([]);
  const [activeSheetId, setActiveSheetId] = useState<string>("");
  const [drawingLaunch, setDrawingLaunch] = useState<{ sheetId: string; tool: NewDrawingTool }>();
  const dxfImportRef = useRef<AbortController | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const [loadingDxf, setLoadingDxf] = useState(false);
  const [drawingsBySheet, setDrawingsBySheet] = useState<Record<string, DrawingDocument>>({});
  const nativeIds = useRef(new Set<string>());
  const [dragActive, setDragActive] = useState(false);
  const [dark, setDark] = useState(() => effectiveTheme() === "dark");
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState("app");
  const [drawingGrid, setDrawingGrid] = useState(() => {
    try { return localStorage.getItem("cad-default-grid") !== "0"; } catch { return true; }
  });
  const [draftingHints, setDraftingHints] = useState(() => {
    try { return localStorage.getItem("cad-drafting-hints") === "1"; } catch { return false; }
  });
  useEffect(() => {
    try {
      localStorage.setItem("cad-default-grid", drawingGrid ? "1" : "0");
      localStorage.setItem("cad-drafting-hints", draftingHints ? "1" : "0");
    } catch { /* Storage is optional. */ }
  }, [drawingGrid, draftingHints]);
  const [themePreference, setThemeChoice] = useState(getPref);
  useEffect(()=>{
    const update=()=>{setDark(effectiveTheme()==="dark");setThemeChoice(getPref());};
    window.addEventListener("dwg-theme",update);
    return ()=>window.removeEventListener("dwg-theme",update);
  },[]);
  const [langEn, setLangEn] = useState(getLang() === "en");
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: "info" | "success" | "error" } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>("home");
  const [recentFiles, setRecentFiles] = useState<BlueprintSheet[]>([]);
  const [activeSidebar, setActiveSidebar] = useState<SidebarPanel>(null);
  const [selectedEntity, setSelectedEntity] = useState<DrawingEntityProperties | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [layerStatesBySheet, setLayerStatesBySheet] = useState<Record<string, Record<string, boolean>>>({});
  const [frozenLayerStatesBySheet, setFrozenLayerStatesBySheet] = useState<Record<string, Record<string, boolean>>>({});
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [commandResults, setCommandResults] = useState<ReturnType<typeof catalog.search> | null>(null);
  const [activeToolId, setActiveToolId] = useState<string>("");

  const restoreNative = useCallback((drafts: DrawingDraft[]) => {
    const additions = drafts.filter(({ document }) => {
      if (nativeIds.current.has(document.id)) return false;
      nativeIds.current.add(document.id);
      return true;
    });
    if (!additions.length) return;
    setSheets((previous) => [...previous, ...additions.map(({ document, sheet }) => ({
      ...createEmptyCanvasSheet(document.id),
      ...sheet,
    }))]);
    setDrawingsBySheet((previous) => ({
      ...previous,
      ...Object.fromEntries(additions.map(({ document }) => [document.id, document])),
    }));
  }, []);
  const nativeDrafts = useMemo(() => sheets.flatMap((sheet): DrawingDraft[] => {
    const document = drawingsBySheet[sheet.id];
    return sheet.sourceKey?.startsWith("blank:") && document ? [{ document, sheet }] : [];
  }), [sheets, drawingsBySheet]);
  const { statuses: draftStatuses, notice: draftNotice, retry: retryDraft, waitForRestore } = useDrawingDraftStorage(nativeDrafts, restoreNative);
  const activeSheet = sheets.find((s) => s.id === activeSheetId) || sheets[0];
  const drawingKey=activeSheet?.fileType==="pdf"?activeSheet.id+"-page-"+(activeSheet.pdfPageNumber||1):activeSheet?.id;
  const activeDrawing = drawingKey ? drawingsBySheet[drawingKey] : undefined;
  const drawnElements = useMemo(() => activeDrawing ? projectDrawing(activeDrawing) : EMPTY_DRAWING, [activeDrawing]);
  const hasTemporaryDrawings = Object.keys(draftStatuses).some((id) => draftStatuses[id] !== "saved")
    || Object.entries(drawingsBySheet).some(([id, { entities }]) => !nativeIds.current.has(id) && entities.length > 0);

  const updateActiveDrawing = (update: (document: DrawingDocument) => DrawingDocument) => {
    if (!activeSheet) return;
    const id=drawingKey!;
    setDrawingsBySheet((previous) => {
      const document = previous[id] ?? createDrawingDocument(id);
      const next = update(document);
      return next === document ? previous : { ...previous, [id]: next };
    });
  };

  useEffect(() => {
    if (!hasTemporaryDrawings) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [hasTemporaryDrawings]);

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

  const viewerExpanded = activeNav === "viewer" && !!activeSheet;

  const handleViewerBack = () => {
    setActiveSheetId("");
    setActiveNav("home");
  };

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
    const updateTitle = () => {
      document.title = getLang() === "ar" ? "CAD Studio — مُصمّم المخططات" : "CAD Studio";
    };
    updateTitle();
    window.addEventListener(LANGUAGE_CHANGE_EVENT, updateTitle);
    return () => window.removeEventListener(LANGUAGE_CHANGE_EVENT, updateTitle);
  }, []);

  useEffect(() => {
    for (const sheet of sheets) {
      if (sheet.sourceKey?.startsWith("blank:")) continue;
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
        setRecentFiles(parsed.filter((sheet: BlueprintSheet) => !sheet.sourceKey?.startsWith("blank:")).slice(0, 5));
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
    window.clearTimeout(toastTimer.current);
    setToast({ msg, type });
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  };

  const cancelDxfImport = () => {
    dxfImportRef.current?.abort();
    dxfImportRef.current = null;
    setLoadingDxf(false);
  };

  useEffect(() => () => {
    dxfImportRef.current?.abort();
    window.clearTimeout(toastTimer.current);
  }, []);

  const handleFileSelect = async (file: File) => {
    cancelDxfImport();
    const extension = file.name.split(".").pop()?.toLowerCase() || "";
    if (`.${extension}` === DRAWING_EXTENSION) {
      try {
        if (file.size > MAX_SNAPSHOT_BYTES) throw new DrawingSnapshotError("size");
        const decoded = decodeDrawingSnapshot(await file.text());
        await waitForRestore();
        const isCopy = nativeIds.current.has(decoded.document.id);
        const id = isCopy ? `drawing-${crypto.randomUUID()}` : decoded.document.id;
        const draft = isCopy ? {
          document: { ...decoded.document, id },
          sheet: {
            ...decoded.sheet,
            measurementPins: decoded.sheet.measurementPins.map((pin) => ({ ...pin, sheetId: id })),
          },
        } : decoded;
        restoreNative([draft]);
        setActiveSheetId(id);
        setActiveNav("viewer");
        showToast(tr(isCopy ? "فُتح الملف كنسخة مستقلة لحماية المخطط الموجود." : "تم فتح مخطط CAD Studio."), "success");
      } catch (error) {
        const reason = error instanceof DrawingSnapshotError ? error.reason : "invalid";
        showToast(tr(reason === "version" ? "إصدار ملف المخطط غير مدعوم."
          : reason === "size" ? "ملف المخطط أكبر من الحد المسموح (32 م.ب)."
          : "تعذر فتح المخطط. ملف CAD Studio غير صالح."), "error");
      }
      return;
    }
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
    const dxfImport = extension === "dxf" ? new AbortController() : null;
    if (dxfImport) {
      dxfImportRef.current = dxfImport;
      setLoadingDxf(true);
      setToast(null);
    } else {
      showToast(tr("جارٍ قراءة الملف…"), "info");
    }
    try {
      if (extension === "dwg" && file.size > 150 * 1024 * 1024) throw new Error(tr("ملف CAD كبير جداً (أكثر من 150 م.ب)."));
      const arrayBuffer = dxfImport ? undefined : await file.arrayBuffer();
      if (type === "pdf" && arrayBuffer) {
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
        let parsed;
        if (dxfImport) {
          parsed = await openDxfImport(file, dxfImport.signal);
          if (dxfImport.signal.aborted || dxfImportRef.current !== dxfImport) return;
        } else if (arrayBuffer) {
          const { readDwgFile } = await import("./utils/dwgReader");
          parsed = (await readDwgFile(arrayBuffer)).result;
        }
        if (!parsed?.totalEntities || !parsed.parsedData?.entities?.length) {
          throw new Error(tr("لم يُعثر على عناصر رسم قابلة للعرض في الملف."));
        }
        sheet.dxfLayers = parsed.layers;
        sheet.dxfRawSummary = parsed;
        sheet.dxfData = parsed;
      } else if (type === "image") {
        sheet.imageUrl = URL.createObjectURL(file);
      }
      if (arrayBuffer) (sheet as any)._fileBuffer = arrayBuffer;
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
      if (dxfImport) window.dispatchEvent(new CustomEvent(DXF_OPENED_EVENT, { detail: file }));
      const report = dxfImport ? sheet.dxfData?.loadReport : undefined;
      const hasWarnings = report && (report.truncated || report.repairs.length
        || Object.keys(report.skipped).length || Object.keys(report.unsupported).length);
      showToast(tr(hasWarnings ? "فُتح DXF مع ملاحظات. راجع تقرير القراءة." : "تم تحميل الملف بنجاح"), hasWarnings ? "info" : "success");
    } catch (e) {
      if (dxfImport) {
        if (!dxfImport.signal.aborted && dxfImportRef.current === dxfImport) showToast(dxfImportMessage(e), "error");
      } else {
        console.error(e);
        showToast(tr("فشل تحميل الملف: ") + (e as Error).message, "error");
      }
    } finally {
      if (dxfImport && dxfImportRef.current === dxfImport) cancelDxfImport();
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
    if (!activeSheet.sourceKey?.startsWith("blank:")) savePersistedCalibration(activeSheet.fileName, calibration, pageNumber);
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
    fileInputRef.current?.click();
  };

  const handleNewDrawing = (tool?: NewDrawingTool) => {
    cancelDxfImport();
    const sheet = createEmptyCanvasSheet();
    nativeIds.current.add(sheet.id);
    setDrawingsBySheet((previous) => ({ ...previous, [sheet.id]: createDrawingDocument(sheet.id) }));
    setDrawingLaunch(tool ? { sheetId: sheet.id, tool } : undefined);
    setSheets((prev) => [...prev, sheet]);
    setActiveSheetId(sheet.id);
    setActiveNav("viewer");
  };

  const openEditableCopy=async (visibility:Record<string,boolean>,exportOnly=false)=>{
    const data=activeSheet?.dxfData;
    if(!data)return;
    const declared=Number(data.parsedData?.header?.$INSUNITS);
    const factor=!data.unitInfo?.guessed && declared===1?25.4:!data.unitInfo?.guessed && declared===2?304.8:1;
    const known=data.unitInfo?.guessed?undefined:({1:"mm",2:"mm",4:"mm",5:"cm",6:"m"} as Record<number,string>)[declared];
    const unit=known??window.prompt(tr("أدخل وحدة الإحداثيات المؤكدة فقط (mm أو cm أو m). ألغِ إذا كانت مجهولة."))?.trim().toLowerCase();
    if(!unit)return;
    if(unit!=="mm" && unit!=="cm" && unit!=="m"){showToast(tr("اختر وحدة الرسم أولاً"),"error");return}
    try{
      const {editableCad}=await import("./cad/editableCad");
      const sheet=createEmptyCanvasSheet();
      const result=editableCad(sheet.id,data.parsedData.entities,unit,visibility,factor);
      const count=result.document.entities.length;
      if(!count){showToast(tr("لم توجد عناصر هندسية قابلة للنسخ."),"error");return}
      encodeDrawingSnapshot({document:result.document,sheet});
      if(!window.confirm(tr("إنشاء نسخة هندسية من {0} عنصر بوحدة {1}؟ لا تُنسخ التعليقات والأنماط وخصائص العرض. راجع تقرير القراءة. المستبعد من العناصر المقروءة: {2}",[count,unit,result.excluded||"0"])))return;
      if(exportOnly){
        const {blockDxf}=await import("./cad/blockDxf");
        const text=blockDxf(projectDrawing(result.document),[],result.document.layers,unit);
        downloadBlob(new Blob([text],{type:"application/dxf"}),(activeSheet.fileName||"drawing").replace(/\.(dwg|dxf)$/i,"")+"_model.dxf");
        return;
      }
      nativeIds.current.add(sheet.id);
      setDrawingsBySheet(previous=>({...previous,[sheet.id]:result.document}));
      setSheets(previous=>[...previous,sheet]);setActiveSheetId(sheet.id);
      setDrawingLaunch(undefined);
      showToast(tr("أُنشئت نسخة للتحرير والتصدير بصيغة DXF."),"success");
    }catch{showToast(tr("تعذر إنشاء نسخة سليمة. تحقق من الهندسة والطبقات وحجم الملف."),"error")}
  };

  const saveNativeFile = () => {
    if (!activeDrawing || !activeSheet) return;
    try {
      const snapshot = encodeDrawingSnapshot({ document: activeDrawing, sheet: activeSheet });
      downloadBlob(new Blob([snapshot], { type: "application/json" }), `drawing-${activeSheet.code}${DRAWING_EXTENSION}`);
      showToast(tr("تم تجهيز نسخة ملف المخطط للتنزيل."), "success");
    } catch {
      showToast(tr("تعذر تجهيز ملف المخطط للتنزيل."), "error");
    }
  };

  const handleCommandOpen = () => setCommandOpen(true);
  const handleCommandClose = () => { setCommandOpen(false); setCommandQuery(""); setCommandResults(null); };
  const handleCommandChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCommandQuery(e.target.value);
    const q = e.target.value.trim();
    if (!q) { setCommandResults(null); return; }
    setCommandResults(catalog.search(q));
  };
  const handleCommandSelect = (toolId: string) => {
    setActiveToolId(toolId);
    setCommandOpen(false);
    setCommandQuery("");
    setCommandResults(null);
    showToast(tr("تم تنفيذ الأمر"), "success");
  };

  useEffect(() => {
    if (!activeSheetId) return;
    const sheet = sheets.find((s) => s.id === activeSheetId);
    const pageNumber = sheet?.pdfPageNumber || 1;
    const hasPageCalibration = sheet?.fileType === "pdf" && sheet.calibrationByPage
      ? Object.prototype.hasOwnProperty.call(sheet.calibrationByPage, String(pageNumber))
      : pageNumber === 1 && !!sheet?.calibration;
      if (sheet && !sheet.sourceKey?.startsWith("blank:") && !hasPageCalibration) {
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
    { id: "viewer", label: tr("العارض"), icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: "sheets", label: tr("المخططات"), icon: <FileText className="w-5 h-5" />, badge: sheetCount },
  ];

  return (
    <ErrorBoundary>
      <div ref={appShellRef} className={`app-shell ${sidebarCollapsed ? "nav-collapsed" : ""} ${activeSidebar ? "has-side-panel" : ""} ${viewerExpanded ? "viewer-expanded" : ""}`} dir={dir()} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
        {/* Drag & Drop Overlay */}
        {dragActive && (
          <div className="drag-overlay" onClick={(e) => e.stopPropagation()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
            <div className="drag-card">
              <div className="drag-icon"><Plus className="w-8 h-8" /></div>
              <h3 className="drag-title">{tr("إسقاط الملف هنا")}</h3>
              <p className="drag-desc">{tr("أفلِت ملف PDF أو DXF أو DWG أو صورة لفتحه فوراً")}</p>
              <button onClick={() => { setDragActive(false); fileInputRef.current?.click(); }} className="btn btn-primary">
                {tr("أو اختر ملفاً")}
              </button>
            </div>
          </div>
        )}

        {/* Toast Container */}
        <div className="toast-container">
          {loadingDxf && (
            <div className="toast toast-info" role="status">
              <span className="toast-message">{tr("جارٍ تحليل DXF…")}</span>
              <button type="button" className="btn btn-outline" onClick={() => {
                cancelDxfImport();
                showToast(tr("أُلغيت قراءة DXF."));
              }}>{tr("إلغاء")}</button>
            </div>
          )}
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
        {!viewerExpanded && (
        <header className="top-bar">
          <div className="flex items-center gap-1.5 flex-1 justify-end min-w-0">
            <button onClick={handleThemeToggle} aria-label={dark ? tr("الوضع النهاري") : tr("الوضع الليلي")} title={dark ? tr("الوضع النهاري") : tr("الوضع الليلي")} className="btn btn-icon">
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button type="button" onClick={()=>setAppearanceOpen(true)} aria-label={tr("إعدادات المظهر")} title={tr("إعدادات المظهر")} className="btn btn-icon"><Settings size={16}/></button>
            {appearanceOpen && <SettingsDialog title={tr("إعدادات المظهر")} close={()=>setAppearanceOpen(false)}>
              <label>{tr("قسم الإعدادات")}
                <select value={settingsSection} onChange={e=>setSettingsSection(e.target.value)}>
                  <option value="app">{tr("إعدادات التطبيق")}</option>
                  <option value="tools">{tr("إعدادات الأدوات")}</option>
                  <option value="usage">{tr("دليل الاستخدام")}</option>
                  <option value="assistant">{tr("إعدادات المساعد الذكي")}</option>
                  <option value="about">{tr("حول التطبيق")}</option>
                  <option value="privacy">{tr("سياسة الخصوصية")}</option>
                </select>
              </label>
              {settingsSection === "app" && <>
              <label>
                {tr("مظهر التطبيق")}
                <select value={themePreference} onChange={e=>setThemePreference(e.target.value as ThemePref)}>
                  <option value="auto">{tr("حسب إعداد النظام")}</option>
                  <option value="light">{tr("الوضع النهاري")}</option>
                  <option value="dark">{tr("الوضع الليلي")}</option>
                </select>
              </label>
              <label>{tr("اللغة")}<select value={langEn ? "en" : "ar"} onChange={e=>handleLanguageSelect(e.target.value as "ar" | "en")}>
                <option value="ar">العربية</option><option value="en">English</option>
              </select></label></>}
              {settingsSection === "tools" && <label>
                <input type="checkbox" checked={drawingGrid} onChange={e=>setDrawingGrid(e.target.checked)}/>
                {tr("إظهار الشبكة عند فتح مساحة الرسم")}
              </label>}
              {settingsSection === "usage" && <p>{tr("اختر أداة رسم ثم عيّن النقاط على اللوحة. اسحب بزر العجلة للتحريك، ومرّر العجلة للتكبير، واضغط Esc لإلغاء العملية.")}</p>}
              {settingsSection === "assistant" && <>
                <label><input type="checkbox" checked={draftingHints} onChange={e=>setDraftingHints(e.target.checked)}/>{tr("إرشادات رسم سياقية")}</label>
                <p>{tr("تعمل الإرشادات محليًا. المساعد السحابي غير متاح في مساحة الرسم الحالية.")}</p>
              </>}
              {settingsSection === "about" && <p>CAD Studio · <bdi>{appVersion}</bdi></p>}
              {settingsSection === "privacy" && <p>{tr("تُقرأ ملفات الرسم وتُقارن داخل المتصفح. تُحفظ المسودات والإعدادات على هذا الجهاز. يمكنك حذفها من إعدادات بيانات الموقع في المتصفح.")}</p>}
            </SettingsDialog>}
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
                <div role="menu" aria-label={tr("اللغة")} className="language-menu absolute end-0 top-full z-[100] mt-2 min-w-40 overflow-hidden rounded-xl border p-1 shadow-xl">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={langEn}
                    onClick={() => handleLanguageSelect("en")}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm"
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
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm"
                    dir="rtl"
                    lang="ar"
                  >
                    <span>العربية</span>
                    <span className="text-xs font-semibold">AR</span>
                  </button>
                </div>
              )}
            </div>
            <button onClick={handleNewFile} className="btn cad-file-action" aria-label={tr("فتح ملف")}>
              <Plus className="w-4 h-4" /><span className="hidden sm:inline">{tr("فتح ملف")}</span>
            </button>
            <button onClick={handleCommandOpen} className="btn btn-icon" aria-label={tr("الأوامر السريعة")} title={tr("الأوامر السريعة")}>
              <Search className="w-4 h-4" />
            </button>
            <input type="file" ref={fileInputRef} hidden onChange={handleUpload} accept={`.pdf,.dxf,.dwg,.png,.jpg,.jpeg,${DRAWING_EXTENSION}`} />
            <input ref={sheetStateInputRef} type="file" hidden onChange={handleImportSheetState} accept=".json,application/json" />
          </div>
        </header>
        )}

        {/* Command Bar Overlay */}
        {commandOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={handleCommandClose}>
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={(e) => e.stopPropagation()} />
            <div className="relative w-full max-w-md mx-4 bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700" onClick={(e) => e.stopPropagation()}>
              <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <h2 className="text-lg font-semibold">{tr("الأوامر السريعة")}</h2>
                <button onClick={handleCommandClose} className="btn btn-icon"><X className="w-4 h-4" /></button>
              </div>
              <div className="p-4">
                <input
                  autoFocus
                  value={commandQuery}
                  onChange={handleCommandChange}
                  placeholder={tr("ابحث في الأدوات والأوامر…")}
                  className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-600 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 dark:bg-slate-800 dark:text-white"
                />
                {commandResults && commandResults.length > 0 ? (
                  <div className="mt-3 max-h-64 overflow-y-auto space-y-1">
                    {commandResults.map((def) => (
                      <button
                        key={def.toolId}
                        onClick={() => handleCommandSelect(def.toolId)}
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-teal-50 dark:hover:bg-teal-900/20 transition-colors text-sm"
                      >
                        <div className="font-medium">{def.label(getLang() === "en" ? "en" : "ar")}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{def.category}</div>
                        {def.tooltip && <div className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{def.tooltip(getLang() === "en" ? "en" : "ar")}</div>}
                      </button>
                    ))}
                  </div>
                ) : commandQuery.trim() ? (
                  <div className="mt-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800 text-sm text-slate-500 dark:text-slate-400">
                    {tr("لا نتائج")}
                  </div>
                ) : (
                  <div className="mt-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800 text-sm text-slate-500 dark:text-slate-400">
                    {tr("ابحث في الأدوات والأوامر…")}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Navigation Sidebar */}
        {!viewerExpanded && (
        <aside className={`nav-sidebar ${sidebarCollapsed ? "collapsed" : "expanded"}`} role="navigation" aria-label={tr("التنقل الرئيسي")}>
          <div className="nav-header">
            <div className="flex items-center justify-between w-full min-w-0 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="brand-icon">
                  <img src="/icon.svg?v=15" width="36" height="36" alt="" />
                </div>
                <div className="brand-text min-w-0">
                  <h1 className="brand-title truncate"><span dir="ltr">CAD <span className="brand-studio">Studio</span></span></h1>
                  <p className="brand-subtitle text-xs">{tr("عارض المخططات الهندسية")}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 min-w-0">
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
                {activeNav !== "home" && (
                  <button onClick={() => setActiveNav("home")} aria-label={tr("العودة للشاشة الرئيسية")} title={tr("العودة للشاشة الرئيسية")} className="btn btn-icon">
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
          <nav id="app-navigation" className="nav-list" aria-label={tr("أقسام التطبيق")}>
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => item.id==="viewer" && !activeSheet ? handleNewFile() : setActiveNav(item.id)}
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
        )}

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
            {(activeNav !== "viewer" || !activeSheet) && (
              <StudioHome key={activeNav} library={activeNav==="sheets"}
                sheets={sheets}
                recentFiles={recentFiles}
                draftStatuses={draftStatuses}
                draftNotice={draftNotice}
                onNewDrawing={handleNewDrawing}
                onOpenFile={handleNewFile}
                onOpenFormat={accept=>{
                  const input=fileInputRef.current;
                  if(!input)return;
                  const all=input.accept;
                  input.accept=accept;
                  try{input.click()}finally{input.accept=all}
                }}
                onOpenDrawing={handleOpenRecent}
              />
            )}

            {activeNav === "viewer" && sheets.length > 0 && activeSheet && (
              <div className="qto-viewer-enter absolute inset-0">
                <BlueprintViewer
                  key={drawingKey}
                  sheet={activeSheet}
                  onEditableCopy={openEditableCopy}
                  onSavePresets={activeSheet.sourceKey?.startsWith("blank:") && activeDrawing ? items=>{
                    const next=updatePresets(activeDrawing,items);
                    if(next===activeDrawing)return false;
                    try{encodeDrawingSnapshot({document:next,sheet:activeSheet})}catch{return false}
                    updateActiveDrawing(doc=>doc===activeDrawing?next:doc);
                    return true;
                  }:undefined}
                  initialDrawingTool={drawingLaunch?.sheetId === activeSheet.id ? drawingLaunch.tool : undefined}
                  onDrawingToolActivated={() => setDrawingLaunch(undefined)}
                  drawnElements={drawnElements}
                  onDrawnElementsChange={(update) => {
                    const transactionId = crypto.randomUUID();
                    updateActiveDrawing((document) => updateDrawingFromStage(document, transactionId, update));
                  }}
                  onCreateLine={(start, end) => {
                    const line = createDrawingLine(crypto.randomUUID(), start, end);
                    if (!line) return false;
                    updateActiveDrawing((document) => appendDrawingLine(document, document.revision, line));
                    return true;
                  }}
                  canUndoDrawing={!!activeDrawing?.undo.length}
                  drawingUnits={activeDrawing?.units ?? "unitless"}
                  drawingLayers={activeDrawing}
                  drawingGrid={drawingGrid}
                  draftingHints={draftingHints}
                  onExplodeBlocks={ids=>{
                    if(!activeDrawing) return false;
                    const next=explodeBlocks(activeDrawing,activeDrawing.revision,ids,crypto.randomUUID());
                    if(next===activeDrawing) return false;
                    // Verify the exact archive, including sheet metadata, before committing a large expansion.
                    try { encodeDrawingSnapshot({document:next,sheet:activeSheet}); }
                    catch { return false; }
                    updateActiveDrawing(doc=>doc===activeDrawing?next:doc);
                    return true;
                  }}
                  onDefineBlock={(definition)=>{
                    if(!activeDrawing) return false;
                    const next=defineBlock(activeDrawing,definition);
                    if(next===activeDrawing) return false;
                    updateActiveDrawing(doc=>doc===activeDrawing?next:doc);
                    return true;
                  }}
                  onPrecisionEdit={(command) => {
                    if (!activeDrawing) return false;
                    const revision = activeDrawing.revision;
                    const next = applyPrecisionEdit(activeDrawing, revision, command, crypto.randomUUID());
                    if (next === activeDrawing) return false;
                    updateActiveDrawing((document) => document.revision === revision ? next : document);
                    return true;
                  }}
                  onModifyDrawing={(ids, command) => {
                    if (!activeDrawing) return false;
                    const revision = activeDrawing.revision;
                    const next = modifyDrawing(activeDrawing, revision, ids, command, crypto.randomUUID());
                    if (next === activeDrawing) return false;
                    updateActiveDrawing((document) => document.revision === revision ? next : document);
                    return true;
                  }}
                  onEditDrawingLayers={(action) => updateActiveDrawing((document) => editDrawingLayers(document, action))}
                  onDrawingUnitsChange={(units) => updateActiveDrawing((document) => setDrawingUnits(document, units))}
                  canRedoDrawing={!!activeDrawing?.redo.length}
                  onUndoDrawing={() => updateActiveDrawing(undoDrawing)}
                  onRedoDrawing={() => updateActiveDrawing(redoDrawing)}
                  draftSaveStatus={draftStatuses[activeSheet.id]}
                  onRetryDraft={() => retryDraft(activeSheet.id)}
                  onSaveNativeFile={draftStatuses[activeSheet.id] ? saveNativeFile : undefined}
                  sheets={sheets}
                  onSheetChange={(id) => { setActiveSheetId(id); setActiveNav("viewer"); }}
                  onBack={handleViewerBack}
                  onAddMeasurementPin={handleAddMeasurementPin}
                  onRemoveMeasurementPin={handleRemoveMeasurementPin}
                  onCalibrateSheet={handleCalibrateSheet}
                  onSaveMarkups={handleSaveMarkups}
                  onPdfPageChange={handlePdfPageChange}
                  onExportSheetState={handleExportSheetState}
                  onImportSheetState={() => sheetStateInputRef.current?.click()}
                  onNote={showToast}
                  layerState={activeLayerState}
                  onLayerStateChange={handleLayerStateChange}
                  frozenLayerState={activeFrozenLayerState}
                  onFrozenLayerStateChange={handleFrozenLayerStateChange}
                  selectedPinId={selectedPinId}
                  onSelectedPinChange={setSelectedPinId}
                  onSelectedEntityChange={setSelectedEntity}
                  activeToolId={activeToolId}
                />
              </div>
            )}

          </div>
        </main>
      </div>
    </ErrorBoundary>
  );
}

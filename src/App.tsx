import { useState, useEffect, useCallback } from "react";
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
} from "lucide-react";
import { BlueprintViewer } from "./components/BlueprintViewer";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { BOQAssistantPanel } from "./components/BOQAssistantPanel";
import { TakeoffTable } from "./components/TakeoffTable";
import { toggleTheme, effectiveTheme, initTheme } from "./theme";
import { t as tr, getLang, setLang, dir, applyLang } from "./i18n";
import type { BlueprintSheet, DisciplineType, DrawingEntityProperties, MeasurementPin, SheetMarkup, TakeoffItem } from "./types";
import { parseDxfContent } from "./utils/dxfParser";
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

const CALIB_STORAGE_KEY = "qto-calib-";

const loadPersistedCalibration = (fileName: string): any | null => {
  try {
    const raw = localStorage.getItem(`${CALIB_STORAGE_KEY}${fileName}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const savePersistedCalibration = (fileName: string, calibration: any): void => {
  try {
    localStorage.setItem(`${CALIB_STORAGE_KEY}${fileName}`, JSON.stringify(calibration));
  } catch {
    /* private mode */
  }
};

function createBlankSheet(file: File, type: "pdf" | "dxf" | "image"): BlueprintSheet {
  const id = newSheetId();
  return {
    id,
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
  const [sheets, setSheets] = useState<BlueprintSheet[]>([]);
  const [activeSheetId, setActiveSheetId] = useState<string>("");
  const [dragActive, setDragActive] = useState(false);
  const [dark, setDark] = useState(() => effectiveTheme() === "dark");
  const [langEn, setLangEn] = useState(getLang() === "en");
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

  const activeSheet = sheets.find((s) => s.id === activeSheetId) || sheets[0];
  const activeLayerState = activeSheet
    ? layerStatesBySheet[activeSheet.id] ?? loadLayerState(activeSheet.id)
    : {};
  const sheetCount = sheets.length;
  const pinCount = activeSheet?.measurementPins?.length || 0;

  useEffect(() => {
    try { localStorage.setItem("qto-takeoff-items", JSON.stringify(takeoffItems)); } catch { /* private mode / quota */ }
  }, [takeoffItems]);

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
  const handleLangToggle = () => { const next = langEn ? "ar" : "en"; setLang(next); setLangEn(next !== "en"); };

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
    showToast(tr("جارٍ قراءة الملف…"), "info");
    try {
      const arrayBuffer = await file.arrayBuffer();
      if (type === "pdf") {
        const { renderPdfPage } = await import("./utils/pdfProcessor");
        const rendered = await renderPdfPage(arrayBuffer, 1, 2);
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
    showToast(tr("تمت إضافة القياس"), "success");
  };

  const handleRemoveMeasurementPin = (pinId: string) => {
    if (!activeSheet) return;
    setSheets(prev => prev.map(s => s.id === activeSheet!.id ? {
      ...s,
      measurementPins: pinId === "__all__" ? [] : (s.measurementPins || []).filter(p => p.id !== pinId),
    } : s));
    if (pinId === "__all__" || pinId === selectedPinId) setSelectedPinId(null);
  };

  const handleConvertPinToItem = (pin: MeasurementPin) => {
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
    showToast(tr("تم ربط القياس ببند حصر يحتاج إلى مراجعة وتسعير: {0}", [pin.label]), "success");
  };

  const handleUpdateTakeoffItem = (id: string, patch: Partial<TakeoffItem>) => {
    setTakeoffItems((previous) => previous.map((item) => item.id === id ? { ...item, ...patch } : item));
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

  const handleCalibrateSheet = (calibration: any) => {
    if (!activeSheet) return;
    setSheets(prev => prev.map(s => s.id === activeSheet!.id ? { ...s, calibration } : s));
    savePersistedCalibration(activeSheet.fileName, calibration);
    showToast(tr("تم اعتماد معايرة المقياس"), "success");
  };

  const handleSaveMarkups = (markups: SheetMarkup[]) => {
    if (!activeSheet) return;
    setSheets(prev => prev.map(s => s.id === activeSheet!.id ? { ...s, markups } : s));
    showToast(tr("تم حفظ التعليقات"), "success");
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
    const copy = { ...activeSheet, id: newSheetId(), title: activeSheet.title + " " + tr("(نسخة)"), code: activeSheet.code + "-1" };
    setSheets(prev => [...prev, copy]);
    setActiveSheetId(copy.id);
    addToRecent(copy);
    showToast(tr("تم عمل نسخة من المخطط"), "success");
  };

  const handleOpenRecent = (sheet: BlueprintSheet) => {
    if (!sheets.find(s => s.id === sheet.id)) {
      setSheets(prev => [sheet, ...prev]);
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
    if (sheet && !sheet.calibration) {
      const persisted = loadPersistedCalibration(sheet.fileName);
      if (persisted) {
        setSheets((prev) => prev.map((s) => (s.id === sheet.id ? { ...s, calibration: persisted } : s)));
        showToast(tr("تم استعادة المعايرة المحفوظة"), "info");
      }
    }
  }, [activeSheetId, sheets]);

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
    { id: "view", label: tr("عرض") },
  ];

  return (
    <ErrorBoundary>
      <div className={`app-shell ${sidebarCollapsed ? "nav-collapsed" : ""} ${activeSidebar ? "has-side-panel" : ""}`} dir={dir()} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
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
            <button onClick={handleLangToggle} aria-label={tr("تغيير اللغة")} title={tr("تغيير اللغة")} className="btn btn-icon">
              {langEn ? <span className="text-xs font-bold" lang="ar">العربية</span> : <span className="text-xs font-bold" lang="en">EN</span>}
            </button>
            <button onClick={handleNewFile} className="btn btn-primary">
              <Plus className="w-4 h-4" /><span className="hidden sm:inline">{tr("فتح ملف")}</span>
            </button>
            <input type="file" id="file-input" hidden onChange={handleUpload} accept=".pdf,.dxf,.dwg,.png,.jpg,.jpeg" />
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
              onToggleLayer={(name) => handleLayerStateChange({ ...activeLayerState, [name]: activeLayerState[name] === false ? true : false })}
              onIsolateLayer={(name) => handleLayerStateChange(Object.fromEntries(activeSheet.dxfLayers!.map((layer) => [layer.name, layer.name === name])))}
              onShowAll={() => handleLayerStateChange(Object.fromEntries(activeSheet.dxfLayers!.map((layer) => [layer.name, true])))}
              onHideAll={() => handleLayerStateChange(Object.fromEntries(activeSheet.dxfLayers!.map((layer) => [layer.name, false])))}
              onReset={() => handleLayerStateChange(Object.fromEntries(activeSheet.dxfLayers!.map((layer) => [layer.name, true])))}
              onSaveState={() => {
                try { localStorage.setItem(`qto-layers-saved-${activeSheet.id}`, JSON.stringify(activeLayerState)); }
                catch { showToast(tr("تعذر حفظ حالة الطبقات في هذا المتصفح."), "error"); }
              }}
              onRestoreState={() => {
                try {
                  const saved = localStorage.getItem(`qto-layers-saved-${activeSheet.id}`);
                  if (!saved) { showToast(tr("لا توجد حالة طبقات محفوظة."), "info"); return; }
                  const state: unknown = JSON.parse(saved);
                  if (!isLayerState(state)) throw new Error("Invalid layer state");
                  handleLayerStateChange(state);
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
              pins={activeSheet?.measurementPins || []}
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
              unit="م"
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
                            <div className="recent-meta">{sheet.fileSize} • {new Date(sheet.createdAt).toLocaleDateString(dir() === "rtl" ? "ar-SA" : "en-GB")}</div>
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
                          <div className="recent-meta">{sheet.fileSize} • {tr("القياسات")}: {sheet.measurementPins?.length || 0}</div>
                        </div>
                        <ExternalLink className="w-4 h-4 text-text-muted" />
                      </button>
                    ))}
                  </div>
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
                  onCalibrateSheet={handleCalibrateSheet}
                  onSaveMarkups={handleSaveMarkups}
                  onNote={showToast}
                  takeoffItems={takeoffItems}
                  layerState={activeLayerState}
                  onLayerStateChange={handleLayerStateChange}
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
                unit={activeSheet?.dxfRawSummary?.unitInfo?.name || "وحدة الرسم"}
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
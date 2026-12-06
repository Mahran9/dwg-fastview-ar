import { CadRibbonBar } from "./components/CadRibbonBar";
import { ClaudeEngineDrawer } from "./components/ClaudeEngineDrawer";
import { useState, useEffect, useCallback } from "react";
import {
  Upload,
  Plus,
  LayoutDashboard,
  Sun,
  Moon,
  Globe,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  Zap,
  Brain,
  Clock,
  X,
  Check,
  Alert,
  Info,
  Home,
  Image,
  FileCode,
  Settings,
  HelpCircle,
  ExternalLink,
} from "lucide-react";
import { BlueprintViewer } from "./components/BlueprintViewer";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { toggleTheme, effectiveTheme, initTheme } from "./theme";
import { t as tr, getLang, setLang, dir, applyLang } from "./i18n";
import type { BlueprintSheet, DisciplineType, MeasurementPin, SheetMarkup } from "./types";
import "./index.css";

applyLang();
initTheme();

function newSheetId() { return `sheet-${Date.now()}`; }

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

type NavSection = "home" | "viewer" | "sheets" | "takeoff" | "pricing" | "agent";

export default function App() {
  const [sheets, setSheets] = useState<BlueprintSheet[]>([]);
  const [activeSheetId, setActiveSheetId] = useState<string>("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [dark, setDark] = useState(() => effectiveTheme() === "dark");
  const [langEn, setLangEn] = useState(getLang() === "en");
  const [toast, setToast] = useState<{ msg: string; type: "info" | "success" | "error" } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>("home");
  const [recentFiles, setRecentFiles] = useState<BlueprintSheet[]>([]);

  // Load recent files from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem("qto-recent-files");
      if (stored) {
        const parsed = JSON.parse(stored);
        setRecentFiles(parsed.slice(0, 5));
      }
    } catch { /* ignore */ }
  }, []);

  // Save recent files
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

  const activeSheet = sheets.find((s) => s.id === activeSheetId) || sheets[0];

  const handleThemeToggle = () => { toggleTheme(); setDark(effectiveTheme() === "dark"); };
  const handleLangToggle = () => { const next = langEn ? "ar" : "en"; setLang(next); setLangEn(next !== "en"); };

  const showToast = (msg: string, type: "info" | "success" | "error" = "info") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const handleFileSelect = async (file: File) => {
    setUploadOpen(false);
    const type = file.name.toLowerCase().endsWith(".pdf") ? "pdf"
      : file.name.toLowerCase().endsWith(".dxf") ? "dxf"
      : "image";
    const sheet = createBlankSheet(file, type);
    showToast(tr("جارٍ قراءة الملف…"), "info");
    try {
      const arrayBuffer = await file.arrayBuffer();
      if (type === "pdf") {
        let pdfReadOk = false;
        try {
          const pdfjs = await import("pdfjs-dist");
          const { getDocument, GlobalWorkerOptions } = pdfjs;
          const pdfWorker = await import("pdfjs-dist/build/pdf.worker.min.mjs");
          const workerUrl =
            typeof pdfWorker?.default === "string"
              ? pdfWorker.default
              : new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;
          if (GlobalWorkerOptions) {
            GlobalWorkerOptions.workerSrc = workerUrl;
          }
          const loadingTask = getDocument({ data: new Uint8Array(arrayBuffer) });
          const pdf = await loadingTask.promise;
          const page = await pdf.getPage(1);
          const viewport = page.getViewport({ scale: 2.0 });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext("2d")!;
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          sheet.imageUrl = canvas.toDataURL("image/png");
          sheet.pdfPageNumber = 1;
          sheet.pdfTotalPages = pdf.numPages;
          pdfReadOk = true;
        } catch (pdfErr) {
          console.error("PDF read failed:", pdfErr);
          showToast(tr("فشل قراءة ملف PDF: ") + (pdfErr as Error).message, "error");
        }
        if (!pdfReadOk) return;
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
    if (!activeSheet) return;
    setSheets(prev => prev.map(s => s.id === activeSheet!.id ? { ...s, measurementPins: [...(s.measurementPins || []), pin] } : s));
    showToast(tr("تمت إضافة القياس"), "success");
  };

  const handleRemoveMeasurementPin = (pinId: string) => {
    if (!activeSheet) return;
    setSheets(prev => prev.map(s => s.id === activeSheet!.id ? { ...s, measurementPins: (s.measurementPins || []).filter(p => p.id !== pinId) } : s));
  };

  const handleConvertPinToItem = (pin: MeasurementPin) => {
    showToast(tr("تمت إضافة البند إلى الجدول: {0}", [pin.label]), "success");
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

  const handleClearAll = () => {
    if (!window.confirm(tr("هل تريد مسح جميع المخططات والبيانات؟"))) return;
    setSheets([]);
    setActiveSheetId("");
    setActiveNav("home");
    showToast(tr("تم مسح جميع البيانات"), "success");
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

  const sheetCount = sheets.length;
  const pinCount = activeSheet?.measurementPins?.length || 0;
  const markupCount = activeSheet?.markups?.length || 0;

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
    { id: "agent", label: tr("الوكيل الذكي"), icon: <Brain className="w-5 h-5" /> },
  ];

  return (
    <ErrorBoundary>
<CadRibbonBar />


      <div className="app-shell" dir={dir()} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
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
                {toast.type === "success" ? <Check className="w-4 h-4" /> : toast.type === "error" ? <Alert className="w-4 h-4" /> : <Info className="w-4 h-4" />}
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

        {/* Navigation Sidebar */}
        <aside className={`nav-sidebar ${sidebarCollapsed ? "collapsed" : "expanded"}`} role="navigation" aria-label={tr("التنقل الرئيسي")}>
          <div className="nav-header">
            <span className="nav-title">{tr("القائمة")}</span>
            <button onClick={() => setSidebarCollapsed(!sidebarCollapsed)} className="nav-toggle" aria-label={sidebarCollapsed ? tr("توسيع القائمة") : tr("طي القائمة")}>
              {dir() === "rtl" ? (sidebarCollapsed ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />) : (sidebarCollapsed ? <ChevronLeft className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />)}
            </button>
          </div>
          <nav className="nav-list" aria-label={tr("أقسام التطبيق")}>
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveNav(item.id)}
                className={`nav-item ${activeNav === item.id ? "active" : ""}`}
                aria-current={activeNav === item.id ? "page" : undefined}
              >
                <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                <span className="nav-label">{item.label}</span>
                {item.badge && item.badge > 0 && <span className="nav-badge">{item.badge}</span>}
              </button>
            ))}
          </nav>
        </aside>

        {/* Main Content */}
        <main className="main-content">
          {/* Viewer Area */}
          <div className="viewer-area">
            {activeNav === "home" && sheets.length === 0 && (
              <div className="welcome-screen">
                <div className="welcome-hero">
                  <div className="welcome-icon"><LayoutDashboard className="w-10 h-10" /></div>
                  <h2 className="welcome-title">{tr("مرحباً بك في DWG FastView")}</h2>
                  <p className="welcome-subtitle">
                    {tr("عارض مخططات هندسية احترافي يدعم PDF و DXF و DWG والصور. قياسات دقيقة، معايرة مقياس، حصر كميات، ووكيل ذكي لمساعدتك.")}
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
                  <button onClick={() => setActiveNav("agent")} className="quick-action-card">
                    <div className="quick-action-icon"><Brain className="w-6 h-6" /></div>
                    <span className="quick-action-title">{tr("الوكيل الذكي")}</span>
                    <span className="quick-action-desc">{tr("استشارة وتحليل المخططات")}</span>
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
                  onOpenVisualSearch={() => {}}
                  onSaveMarkups={handleSaveMarkups}
                  onNote={showToast}
                />
              </div>
            )}

            {activeNav === "takeoff" && (
              <div className="welcome-screen">
                <div className="welcome-hero">
                  <div className="welcome-icon"><Image className="w-10 h-10" /></div>
                  <h2 className="welcome-title">{tr("حصر الكميات")}</h2>
                  <p className="welcome-subtitle">
                    {tr("افتح مخططاً من القائمة الجانبية للبدء في القياس والحصر. الأدوات متاحة في العارض: مسافة، مساحة، عد، زاوية، حصر ذكي.")}
                  </p>
                </div>
                <div className="welcome-actions">
                  <button onClick={() => setActiveNav("viewer")} className="btn btn-primary">
                    <ExternalLink className="w-4 h-4" /> {tr("الذهاب للعارض")}
                  </button>
                  <button onClick={handleNewFile} className="btn btn-secondary">
                    <Upload className="w-4 h-4" /> {tr("فتح مخطط جديد")}
                  </button>
                  {activeSheet && activeSheet.measurementPins && activeSheet.measurementPins.length > 0 && (
                    <button onClick={() => setActiveNav("viewer")} className="btn btn-secondary">
                      <FileText className="w-4 h-4" /> {tr("تصدير الكميات من المخطط")}
                    </button>
                  )}
                </div>
                {activeSheet && activeSheet.measurementPins && activeSheet.measurementPins.length > 0 && (
                  <div className="welcome-quick-actions" style={{maxWidth: '400px', marginTop: '1.5rem'}}>
                    <div className="quick-action-card" style={{justifyContent: 'flex-start', textAlign: 'start', padding: '1rem 1.5rem'}}>
                      <div className="quick-action-icon"><FileText className="w-6 h-6" /></div>
                      <div>
                        <div className="quick-action-title">{tr("جاهز للتصدير")}</div>
                        <div className="quick-action-desc">
                          {tr("{0} قياس متاح للتصدير", [activeSheet.measurementPins.length])}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeNav === "pricing" && (
              <div className="welcome-screen">
                <div className="welcome-hero">
                  <div className="welcome-icon"><FileCode className="w-10 h-10" /></div>
                  <h2 className="welcome-title">{tr("التسعير والتقديرات")}</h2>
                  <p className="welcome-subtitle">
                    {tr("قم بحصر الكميات أولاً في العارض، ثم استخدم الوكيل الذكي لتوليد تقديرات التكلفة.")}
                  </p>
                </div>
                <div className="welcome-actions">
                  <button onClick={() => setActiveNav("viewer")} className="btn btn-primary">
                    <ExternalLink className="w-4 h-4" /> {tr("الذهاب للعارض")}
                  </button>
                  <button onClick={() => setActiveNav("agent")} className="btn btn-secondary">
                    <Brain className="w-4 h-4" /> {tr("استشارة الوكيل")}
                  </button>
                  {activeSheet && activeSheet.measurementPins && activeSheet.measurementPins.length > 0 && (
                    <button onClick={() => setActiveNav("viewer")} className="btn btn-secondary">
                      <FileText className="w-4 h-4" /> {tr("تصدير الكميات من المخطط")}
                    </button>
                  )}
                </div>
                {activeSheet && activeSheet.measurementPins && activeSheet.measurementPins.length > 0 && (
                  <div className="welcome-quick-actions" style={{maxWidth: '400px', marginTop: '1.5rem'}}>
                    <div className="quick-action-card" style={{justifyContent: 'flex-start', textAlign: 'start', padding: '1rem 1.5rem'}}>
                      <div className="quick-action-icon"><FileText className="w-6 h-6" /></div>
                      <div>
                        <div className="quick-action-title">{tr("الكميات متاحة للتسعير")}</div>
                        <div className="quick-action-desc">
                          {tr("{0} قياس يمكن استخدامه في التقديرات", [activeSheet.measurementPins.length])}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeNav === "agent" && (
              <div className="welcome-screen">
                <div className="welcome-hero">
                  <div className="welcome-icon"><Brain className="w-10 h-10" /></div>
                  <h2 className="welcome-title">{tr("الوكيل الذكي")}</h2>
                  <p className="welcome-subtitle">
                    {tr("ثلاثة وكلاء متخصصون: مخططات/قياس، حصر/تسعير، ومنسق. اكتب أمراً في سطر الأوامر أو اطرح سؤالاً.")}
                  </p>
                </div>
                <div className="welcome-actions">
                  <button onClick={() => setActiveNav("viewer")} className="btn btn-primary">
                    <ExternalLink className="w-4 h-4" /> {tr("فتح العارض")}
                  </button>
                  <button onClick={() => setActiveNav("viewer")} className="btn btn-secondary">
                    <Brain className="w-4 h-4" /> {tr("سطر الأوامر في العارض")}
                  </button>
                </div>
              </div>
            )}

            {/* File Upload Overlay */}
            {uploadOpen && (
              <div className="modal-overlay" onClick={() => setUploadOpen(false)}>
                <div className="modal" onClick={(e) => e.stopPropagation()}>
                  <div className="modal-header">
                    <div className="modal-icon"><Upload className="w-5 h-5" /></div>
                    <h3 className="modal-title">{tr("فتح ملف مخطط")}</h3>
                  </div>
                  <div className="modal-body">
                    <p className="modal-desc">{tr("يدعم الملفات: PDF، DXF، DWG، PNG، JPG. الحد الأقصى 50 ميجابايت.")}</p>
                    <div className="drop-zone" onClick={() => document.getElementById('file-input')?.click()}>
                      <div className="drop-zone-icon"><Upload className="w-6 h-6" /></div>
                      <span className="drop-zone-text">{tr("انقر لاختيار ملف")}</span>
                      <span className="drop-zone-hint">{tr("أو اسحب وأفلت الملف هنا")}</span>
                    </div>
                    <input id="file-input" type="file" hidden onChange={handleUpload} accept=".pdf,.dxf,.dwg,.png,.jpg,.jpeg" />
                  </div>
                  <div className="modal-footer">
                    <button onClick={() => setUploadOpen(false)} className="btn btn-secondary">{tr("إلغاء")}</button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Status Bar */}
          <footer className="status-bar">
            <span className="status-item">{tr("اللوحات")}: {sheetCount}</span>
            <span className="status-item">{tr("القياسات")}: {pinCount}</span>
            <span className="status-item">{tr("التعليقات")}: {markupCount}</span>
            <span className="ml-auto shrink-0 hidden sm:inline">{tr("الوضع")}: {dark ? tr("ليلي") : tr("نهاري")}</span>
            <span className="shrink-0 hidden sm:inline">{tr("اللغة")}: {langEn ? "English" : "العربية"}</span>
          </footer>
        </main>
      </div>
      <ClaudeEngineDrawer />
    </ErrorBoundary>
  );
}

// Small icon components for toast
function Check({ className }: { className?: string }) { return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7"/></svg>; }
function Alert({ className }: { className?: string }) { return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>; }
function Info({ className }: { className?: string }) { return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>; }
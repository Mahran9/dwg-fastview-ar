import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./index.css";
import { initTheme } from "./theme";
import { applyLang } from "./i18n";
import { DRAWING_EXTENSION } from "./cad/drawingSnapshot";
import { DXF_OPENED_EVENT } from "./utils/cad/openDxfImport";

applyLang();
initTheme();

// Numeric fields are text inputs (type=number is localised by the browser UI
// locale, which shows Arabic-Indic digits). Normalise typed Arabic-Indic /
// Persian digits and separators to Latin before React reads the value.
if (typeof window !== "undefined") {
  const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  window.addEventListener("input", (event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement) || !nativeValueSetter) return;
    if (el.inputMode !== "decimal" && el.inputMode !== "numeric") return;
    const normalised = el.value
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/٫/g, ".")
      .replace(/[٬،]/g, "");
    if (normalised !== el.value) nativeValueSetter.call(el, normalised);
  }, true);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);

/* === PERSIST LOADED DRAWINGS IN DRAWINGS SECTION === */
if (typeof window !== "undefined") {
  const DB_NAME = "dwg_fastview_ar_drawings_db";
  const STORE_NAME = "drawings";
  const META_KEY = "dwg_fastview_ar_saved_drawings_meta_v1";

  type SavedDrawingMeta = {
    id: string;
    name: string;
    size: number;
    type: string;
    savedAt: string;
  };
  type SavedDrawingRecord = SavedDrawingMeta & { blob: Blob };
  const isSavedDrawingMeta = (value: unknown): value is SavedDrawingMeta =>
    typeof value === "object" && value !== null &&
    "id" in value && typeof value.id === "string" &&
    "name" in value && typeof value.name === "string" &&
    "size" in value && typeof value.size === "number" &&
    "type" in value && typeof value.type === "string" &&
    "savedAt" in value && typeof value.savedAt === "string";
  const isSavedDrawingRecord = (value: unknown): value is SavedDrawingRecord =>
    isSavedDrawingMeta(value) && "blob" in value && value.blob instanceof Blob;

  const openDrawingsDb = (): Promise<IDBDatabase> =>
    new Promise<IDBDatabase>((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

  const readMetaList = (): SavedDrawingMeta[] => {
    try {
      const rawMeta = localStorage.getItem(META_KEY);
      const parsed: unknown = rawMeta ? JSON.parse(rawMeta) : [];
      return Array.isArray(parsed) ? parsed.filter(isSavedDrawingMeta) : [];
    } catch {
      return [];
    }
  };

  const writeMetaList = (list: SavedDrawingMeta[]) => {
    try {
      localStorage.setItem(META_KEY, JSON.stringify(list.slice(0, 50)));
    } catch {}
  };

  const saveDrawingFile = async (file: File) => {
    if (!file || !file.name) return;
    const savedAt = new Date().toISOString();
    const id = String(Date.now()) + "_" + encodeURIComponent(file.name);
    const record = {
      id,
      name: file.name,
      size: file.size || 0,
      type: file.type || "application/octet-stream",
      savedAt,
      blob: file
    };

    try {
      const db = await openDrawingsDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (error) {
      console.error("Could not save uploaded drawing to IndexedDB.", error);
      return;
    }

    const currentMeta = readMetaList().filter((item) => item.name !== file.name);
    currentMeta.unshift({
      id,
      name: file.name,
      size: file.size || 0,
      type: file.type || "application/octet-stream",
      savedAt
    });
    writeMetaList(currentMeta);
    renderSavedDrawingsPanel();
  };

  const loadSavedDrawingIntoApp = async (item: SavedDrawingMeta) => {
    try {
      let targetFile: File | null = null;
      const db = await openDrawingsDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(item.id);
        req.onsuccess = () => {
          const rec: unknown = req.result;
          if (isSavedDrawingRecord(rec)) {
            targetFile = new File([rec.blob], rec.name, {
              type: rec.type || rec.blob.type || "application/octet-stream",
              lastModified: Date.now()
            });
          }
          resolve();
        };
        req.onerror = () => reject(req.error);
      });

      if (!targetFile) {
        console.error(`Saved drawing "${item.name}" is missing or invalid in IndexedDB.`);
        return;
      }
      const input = document.querySelector<HTMLInputElement>("input[type='file']");
      if (input && typeof DataTransfer !== "undefined") {
        const dt = new DataTransfer();
        dt.items.add(targetFile);
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    } catch (error) {
      console.error(`Could not load saved drawing "${item.name}".`, error);
    }
  };

  const isDrawingsSectionActive = () => {
    const bodyText = (document.body.innerText || "");
    const activeEls = Array.from(document.querySelectorAll("aside [aria-current], aside .active, nav .active, [class*='sidebar'] .active"));
    const activeMatch = activeEls.some((el) => (el.textContent || "").includes("\u0627\u0644\u0645\u062E\u0637\u0637\u0627\u062A"));
    if (activeMatch) return true;
    return bodyText.includes("\u062C\u0645\u064A\u0639 \u0627\u0644\u0645\u062E\u0637\u0637\u0627\u062A") || bodyText.includes("\u0622\u062E\u0631 \u0627\u0644\u0645\u0644\u0641\u0627\u062A \u0627\u0644\u0645\u0641\u062A\u0648\u062D\u0629");
  };

  const renderSavedDrawingsPanel = () => {
    const list = readMetaList();
    let box = document.getElementById("dwg-saved-drawings-box");

    if (!isDrawingsSectionActive() || list.length === 0) {
      if (box) box.style.display = "none";
      return;
    }

    if (!box) {
      box = document.createElement("div");
      box.id = "dwg-saved-drawings-box";
      box.style.cssText = [
        "margin: 16px auto",
        "max-width: 780px",
        "width: calc(100% - 32px)",
        "padding: 14px 16px",
        "border-radius: 12px",
        "border: 1px solid rgba(148, 163, 184, 0.25)",
        "background: inherit",
        "color: inherit"
      ].join(";");
      document.body.appendChild(box);
    }

    box.style.display = "block";
    box.innerHTML = "";

    const heading = document.createElement("div");
    heading.textContent = "\u0627\u0644\u0645\u062E\u0637\u0637\u0627\u062A \u0627\u0644\u0645\u062D\u0641\u0648\u0638\u0629 \u0641\u064A \u0627\u0644\u062A\u0637\u0628\u064A\u0642 (" + String(list.length) + ")";
    heading.style.cssText = "font-weight: 700; font-size: 14px; margin-bottom: 10px;";
    box.appendChild(heading);

    const wrap = document.createElement("div");
    wrap.style.cssText = "display: flex; flex-direction: column; gap: 8px;";

    list.forEach((item) => {
      const row = document.createElement("div");
      row.style.cssText = [
        "display: flex",
        "align-items: center",
        "justify-content: space-between",
        "gap: 10px",
        "padding: 8px 12px",
        "border-radius: 10px",
        "border: 1px solid rgba(148, 163, 184, 0.2)"
      ].join(";");

      const nameEl = document.createElement("span");
      const kb = item.size ? " (" + String(Math.max(1, Math.round(item.size / 1024))) + " KB)" : "";
      nameEl.textContent = String(item.name) + kb;
      nameEl.style.cssText = "font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";

      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.textContent = "\u0641\u062A\u062D \u0641\u064A \u0627\u0644\u0639\u0627\u0631\u0636";
      openBtn.style.cssText = [
        "padding: 6px 12px",
        "border-radius: 8px",
        "border: 1px solid currentColor",
        "background: transparent",
        "color: inherit",
        "font-size: 12px",
        "font-weight: 600",
        "cursor: pointer",
        "flex-shrink: 0"
      ].join(";");
      openBtn.addEventListener("click", () => {
        loadSavedDrawingIntoApp(item);
      });

      row.appendChild(nameEl);
      row.appendChild(openBtn);
      wrap.appendChild(row);
    });

    box.appendChild(wrap);
  };

  document.addEventListener("change", (ev) => {
    const target = ev.target;
    if (target instanceof HTMLInputElement && target.type === "file" && target.files?.length) {
      Array.from(target.files).forEach((f) => {
        const name = f.name.toLowerCase();
        if (!name.endsWith(DRAWING_EXTENSION) && !name.endsWith(".dxf")) saveDrawingFile(f);
      });
    }
  }, true);

  window.addEventListener(DXF_OPENED_EVENT, (event) => {
    const file = (event as CustomEvent<File>).detail;
    if (file instanceof File) void saveDrawingFile(file);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderSavedDrawingsPanel);
  } else {
    renderSavedDrawingsPanel();
  }
  setInterval(renderSavedDrawingsPanel, 1000);
}

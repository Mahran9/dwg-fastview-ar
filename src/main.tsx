import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./index.css";
import { initTheme } from "./theme";
import { applyLang } from "./i18n";

applyLang();
initTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);







/* === SAFE SIDEBAR HEADER CONTROLS & NATIVE TOGGLE === */
if (typeof window !== "undefined") {
  const navHistory = ["\u0627\u0644\u0631\u0626\u064A\u0633\u064A\u0629"];

  const getSidebars = () =>
    Array.from(document.querySelectorAll("aside, nav, [class*='sidebar'], [class*='Sidebar'], [class*='drawer'], [class*='Drawer']"));

  const findNativeCollapseBtn = () => {
    const sidebars = getSidebars();
    for (const sb of sidebars) {
      const btns = Array.from(sb.querySelectorAll("button"));
      for (const b of btns) {
        if (b.closest("#app-persistent-topbar-controls")) continue;
        const txt = (b.innerText || "").trim();
        const aria = (b.getAttribute("aria-label") || "").toLowerCase();
        if (txt === "<" || txt === ">" || aria.includes("collapse") || aria.includes("toggle") || aria.includes("sidebar")) {
          return b;
        }
      }
      const firstBtn = sb.querySelector("button");
      if (firstBtn && !firstBtn.closest("#app-persistent-topbar-controls")) {
        return firstBtn;
      }
    }
    return null;
  };

  const syncCollapsedState = () => {
    const sb = getSidebars()[0];
    if (!sb) return;
    const w = sb.getBoundingClientRect().width;
    document.body.classList.toggle("app-rail-is-collapsed", w < 95);
  };

  const clickSidebarItemByText = (keywords) => {
    const items = document.querySelectorAll("aside button, aside a, nav button, nav a, [class*='sidebar'] button, [class*='Sidebar'] button");
    for (const item of items) {
      const txt = (item.textContent || "").trim();
      if (keywords.some((k) => txt.includes(k))) {
        item.click();
        return true;
      }
    }
    return false;
  };

  const findSidebarHeader = () => {
    const sidebar = getSidebars()[0];
    if (!sidebar) return null;
    const els = sidebar.querySelectorAll("div, header");
    for (const el of els) {
      const txt = (el.textContent || "").trim();
      if (txt.includes("\u0627\u0644\u0642\u0627\u0626\u0645\u0629") && txt.length < 35 && el.children.length <= 4) {
        return el;
      }
    }
    return sidebar.firstElementChild || sidebar;
  };

  const mountSidebarControls = () => {
    const header = findSidebarHeader();
    let bar = document.getElementById("app-persistent-topbar-controls");

    if (!bar) {
      bar = document.createElement("div");
      bar.id = "app-persistent-topbar-controls";

      const backBtn = document.createElement("button");
      backBtn.id = "app-back-inside-btn";
      backBtn.type = "button";
      backBtn.title = "\u0631\u062C\u0648\u0639 \u062F\u0627\u062E\u0644 \u0627\u0644\u062A\u0637\u0628\u064A\u0642";
      backBtn.textContent = "\u2192 \u0631\u062C\u0648\u0639";
      backBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (navHistory.length > 1) {
          navHistory.pop();
          const prevTab = navHistory[navHistory.length - 1];
          if (!clickSidebarItemByText([prevTab])) {
            clickSidebarItemByText(["\u0627\u0644\u0631\u0626\u064A\u0633\u064A\u0629", "Home"]);
          }
        } else {
          clickSidebarItemByText(["\u0627\u0644\u0631\u0626\u064A\u0633\u064A\u0629", "Home"]);
        }
      });

      const toggleBtn = document.createElement("button");
      toggleBtn.id = "app-toggle-sidebar-btn";
      toggleBtn.type = "button";
      toggleBtn.title = "\u0637\u064A \u0623\u0648 \u0625\u0638\u0647\u0627\u0631 \u0627\u0644\u0634\u0631\u064A\u0637 \u0627\u0644\u062C\u0627\u0646\u0628\u064A";
      toggleBtn.textContent = "\u2630";
      toggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nativeBtn = findNativeCollapseBtn();
        if (nativeBtn) {
          nativeBtn.click();
        }
        setTimeout(syncCollapsedState, 120);
      });

      bar.appendChild(backBtn);
      bar.appendChild(toggleBtn);
    }

    if (header && !header.contains(bar)) {
      header.appendChild(bar);
    }

    let reopenBtn = document.getElementById("app-reopen-rail-btn");
    if (!reopenBtn) {
      reopenBtn = document.createElement("button");
      reopenBtn.id = "app-reopen-rail-btn";
      reopenBtn.type = "button";
      reopenBtn.title = "\u0625\u0638\u0647\u0627\u0631 \u0627\u0644\u0634\u0631\u064A\u0637 \u0627\u0644\u062C\u0627\u0646\u0628\u064A";
      reopenBtn.textContent = "\u2630 \u0627\u0644\u0642\u0627\u0626\u0645\u0629";
      reopenBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nativeBtn = findNativeCollapseBtn();
        if (nativeBtn) {
          nativeBtn.click();
        }
        setTimeout(syncCollapsedState, 120);
      });
      document.body.appendChild(reopenBtn);
    }

    syncCollapsedState();
  };

  document.addEventListener("click", (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest("button, a, [role='button']") : null;
    if (!btn) return;
    if (btn.closest("aside, nav, [class*='sidebar'], [class*='Sidebar']")) {
      const txt = (btn.innerText || "").trim();
      const tabNames = ["\u0627\u0644\u0631\u0626\u064A\u0633\u064A\u0629", "\u0627\u0644\u0639\u0627\u0631\u0636", "\u0627\u0644\u0645\u062E\u0637\u0637\u0627\u062A", "\u062D\u0635\u0631 \u0627\u0644\u0643\u0645\u064A\u0627\u062A", "\u0627\u0644\u062A\u0633\u0639\u064A\u0631", "\u0627\u0644\u0648\u0643\u064A\u0644 \u0627\u0644\u0630\u0643\u064A"];
      const matched = tabNames.find((t) => txt.includes(t));
      if (matched && navHistory[navHistory.length - 1] !== matched) {
        navHistory.push(matched);
      }
      setTimeout(syncCollapsedState, 120);
    }
  }, true);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountSidebarControls);
  } else {
    mountSidebarControls();
  }
  setInterval(mountSidebarControls, 600);
}

/* === EMPTY VIEWER HELPER MONITOR === */
if (typeof window !== "undefined") {
  const triggerFilePicker = () => {
    const fileInput = document.querySelector("input[type='file']");
    if (fileInput) {
      fileInput.click();
      return true;
    }
    const btns = Array.from(document.querySelectorAll("button"));
    const openBtn = btns.find((b) => (b.innerText || "").includes("\u0641\u062A\u062D \u0645\u0644\u0641") || (b.innerText || "").includes("\u0641\u062A\u062D \u0645\u062E\u0637\u0637"));
    if (openBtn) {
      openBtn.click();
      return true;
    }
    return false;
  };

  const clickNavByText = (keywords) => {
    const items = Array.from(document.querySelectorAll("aside button, aside a, nav button, nav a, [class*='sidebar'] button, [class*='Sidebar'] button"));
    const match = items.find((el) => keywords.some((k) => (el.textContent || "").includes(k)));
    if (match) match.click();
  };

  const hasRenderedDrawing = () => {
    const drawables = Array.from(document.querySelectorAll("canvas, svg"));
    const hasDrawable = drawables.some((el) => {
      if (el.closest("#qto-empty-viewer-card") || el.closest("aside") || el.closest("nav")) return false;
      const r = el.getBoundingClientRect();
      return r.width > 140 && r.height > 140;
    });
    if (hasDrawable) return true;

    const statusText = (document.body.innerText || "");
    const sheetsMatch = statusText.match(/\u0627\u0644\u0644\u0648\u062D\u0627\u062A:\s*(\d+)/);
    if (sheetsMatch && parseInt(sheetsMatch[1], 10) > 0) return true;

    return false;
  };

  const ensureEmptyViewerCard = () => {
    let card = document.getElementById("qto-empty-viewer-card");
    if (!card) {
      card = document.createElement("div");
      card.id = "qto-empty-viewer-card";

      const title = document.createElement("h3");
      title.textContent = "\u0627\u0644\u0639\u0627\u0631\u0636 \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0645\u062E\u0637\u0637";

      const desc = document.createElement("p");
      desc.textContent = "\u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u062E\u0637\u0637 \u0645\u0641\u062A\u0648\u062D \u062D\u0627\u0644\u064A\u0627\u064B \u0641\u064A \u0627\u0644\u0639\u0627\u0631\u0636. \u064A\u0645\u0643\u0646\u0643 \u0641\u062A\u062D \u0645\u062E\u0637\u0637 \u062C\u062F\u064A\u062F \u0627\u0644\u0622\u0646 \u0623\u0648 \u0627\u0644\u0639\u0648\u062F\u0629 \u0625\u0644\u0649 \u062D\u0635\u0631 \u0627\u0644\u0643\u0645\u064A\u0627\u062A.";

      const actions = document.createElement("div");
      actions.className = "qto-card-actions";

      const openFileBtn = document.createElement("button");
      openFileBtn.type = "button";
      openFileBtn.className = "qto-primary-action";
      openFileBtn.id = "qto-card-open-file";
      openFileBtn.textContent = "\u0641\u062A\u062D \u0645\u062E\u0637\u0637 \u062C\u062F\u064A\u062F";
      openFileBtn.addEventListener("click", () => {
        triggerFilePicker();
      });

      const backQtoBtn = document.createElement("button");
      backQtoBtn.type = "button";
      backQtoBtn.id = "qto-card-back-qto";
      backQtoBtn.textContent = "\u0627\u0644\u0639\u0648\u062F\u0629 \u0644\u062D\u0635\u0631 \u0627\u0644\u0643\u0645\u064A\u0627\u062A";
      backQtoBtn.addEventListener("click", () => {
        clickNavByText(["\u062D\u0635\u0631 \u0627\u0644\u0643\u0645\u064A\u0627\u062A"]);
      });

      actions.appendChild(openFileBtn);
      actions.appendChild(backQtoBtn);
      card.appendChild(title);
      card.appendChild(desc);
      card.appendChild(actions);
      document.body.appendChild(card);
    }

    const activeItems = Array.from(document.querySelectorAll("aside [aria-current], aside .active, nav .active, [class*='sidebar'] .active"));
    const isViewerActive = activeItems.some((el) => (el.textContent || "").includes("\u0627\u0644\u0639\u0627\u0631\u0636"));

    if (isViewerActive && !hasRenderedDrawing()) {
      card.style.display = "block";
    } else {
      card.style.display = "none";
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ensureEmptyViewerCard);
  } else {
    ensureEmptyViewerCard();
  }
  setInterval(ensureEmptyViewerCard, 500);
}

/* === PERSIST LOADED DRAWINGS IN DRAWINGS SECTION === */
if (typeof window !== "undefined") {
  const DB_NAME = "dwg_fastview_ar_drawings_db";
  const STORE_NAME = "drawings";
  const META_KEY = "dwg_fastview_ar_saved_drawings_meta_v1";

  const openDrawingsDb = () =>
    new Promise((resolve, reject) => {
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

  const readMetaList = () => {
    try {
      const rawMeta = localStorage.getItem(META_KEY);
      const parsed = rawMeta ? JSON.parse(rawMeta) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const writeMetaList = (list) => {
    try {
      localStorage.setItem(META_KEY, JSON.stringify(list.slice(0, 50)));
    } catch {}
  };

  const saveDrawingFile = async (file) => {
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
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {}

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

  const loadSavedDrawingIntoApp = async (item) => {
    try {
      let targetFile = null;
      const db = await openDrawingsDb();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(item.id);
        req.onsuccess = () => {
          const rec = req.result;
          if (rec && rec.blob) {
            targetFile = new File([rec.blob], rec.name, {
              type: rec.type || rec.blob.type || "application/octet-stream",
              lastModified: Date.now()
            });
          }
          resolve();
        };
        req.onerror = () => resolve();
      });

      if (!targetFile) return;
      const input = document.querySelector("input[type='file']");
      if (input && typeof DataTransfer !== "undefined") {
        const dt = new DataTransfer();
        dt.items.add(targetFile);
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    } catch {}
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
    if (target && target.tagName === "INPUT" && target.type === "file" && target.files && target.files.length > 0) {
      Array.from(target.files).forEach((f) => {
        saveDrawingFile(f);
      });
    }
  }, true);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderSavedDrawingsPanel);
  } else {
    renderSavedDrawingsPanel();
  }
  setInterval(renderSavedDrawingsPanel, 1000);
}
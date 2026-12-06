import React, { useEffect, useState } from "react";
import { runEngineeredTool, getEngineeredTools } from "../claude_merged/realToolsDispatcher";
import { loadUnifiedContext } from "../claude_merged/unifiedPlatform";

interface CadRibbonBarProps {
  fileName?: string | null;
  onSelectMode?: (mode: string) => void;
  onOpenDrawerTab?: (tab: "takeoff" | "steel" | "pricing" | "agent") => void;
}

const RIBBON_TOOLS = [
  { id: "Scale", label: "مقياس Scale", techKey: "sheetScale" },
  { id: "Pan", label: "تحريك Pan" },
  { id: "LayerManager", label: "طبقات Layers", techKey: "dxfParser" },
  { id: "Distance", label: "مسافة Distance", techKey: "parallelLines" },
  { id: "Area", label: "مساحة Area", techKey: "smartTakeoff" },
  { id: "Coordinate", label: "إحداثيات Coord", techKey: "snap" },
  { id: "Angle", label: "زاوية Angle", techKey: "dxfGeometry" },
  { id: "Entity", label: "عنصر Entity", techKey: "labelledMembers" },
  { id: "GraphicalStats", label: "حصر الكميات", techKey: "smartTakeoff", tab: "takeoff" as const },
  { id: "SteelCalc", label: "أوزان الحديد", tab: "steel" as const },
  { id: "PricingBOQ", label: "التسعير", tab: "pricing" as const },
  { id: "AIHub", label: "الوكيل الذكي", tab: "agent" as const }
];

export function CadRibbonBar({ fileName, onSelectMode, onOpenDrawerTab }: CadRibbonBarProps) {
  const [active, setActive] = useState<string>("Distance");
  const [activeFile, setActiveFile] = useState<string>(fileName || "Sample.dwg");
  const [regenCount, setRegenCount] = useState<number>(0);
  const [ortho, setOrtho] = useState<boolean>(true);
  const [osnap, setOsnap] = useState<boolean>(true);

  useEffect(() => {
    const ctx = loadUnifiedContext();
    if (ctx.fileName) setActiveFile(ctx.fileName);
    const onCtx = () => {
      const latest = loadUnifiedContext();
      if (latest.fileName) setActiveFile(latest.fileName);
    };
    window.addEventListener("dwg-unified-context-updated", onCtx);
    return () => window.removeEventListener("dwg-unified-context-updated", onCtx);
  }, []);

  useEffect(() => {
    if (fileName) setActiveFile(fileName);
  }, [fileName]);

  const handleToolClick = (item: (typeof RIBBON_TOOLS)[number]) => {
    setActive(item.id);
    if (onSelectMode) onSelectMode(item.id);
    try {
      window.dispatchEvent(new CustomEvent("dwg-cad-mode-selected", { detail: { mode: item.id } }));
    } catch {}

    if (item.techKey) {
      const found = getEngineeredTools().find((t) => t.techKey === item.techKey);
      if (found) runEngineeredTool(found, { fileName: activeFile });
    }

    if (item.tab) {
      if (onOpenDrawerTab) onOpenDrawerTab(item.tab);
      try {
        window.dispatchEvent(new CustomEvent("dwg-open-drawer-tab", { detail: { tab: item.tab } }));
      } catch {}
    }
  };

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 6,
        padding: "6px 12px",
        background: "#111827",
        borderBottom: "1px solid #1f2937",
        color: "#f8fafc",
        fontSize: 11,
        direction: "rtl",
        width: "100%",
        boxSizing: "border-box"
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
        {RIBBON_TOOLS.map((item) => {
          const selected = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleToolClick(item)}
              style={{
                padding: "4px 8px",
                borderRadius: 6,
                border: selected ? "1px solid #38bdf8" : "1px solid rgba(148,163,184,0.2)",
                background: selected ? "rgba(56,189,248,0.22)" : "#1f2937",
                color: "#f8fafc",
                fontWeight: selected ? 700 : 500,
                fontSize: 11,
                cursor: "pointer"
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10.5 }}>
        <span style={{ color: "#94a3b8", maxWidth: 150, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {activeFile}
        </span>
        <button
          type="button"
          onClick={() => {
            setRegenCount((c) => c + 1);
            try {
              window.dispatchEvent(new CustomEvent("dwg-cad-mode-selected", { detail: { mode: "Regen" } }));
            } catch {}
          }}
          style={{
            padding: "2px 7px",
            borderRadius: 4,
            border: "1px solid #334155",
            background: "#1e293b",
            color: "#e0f2fe",
            cursor: "pointer"
          }}
        >
          Regen ({regenCount})
        </button>
        <button
          type="button"
          onClick={() => setOrtho((v) => !v)}
          style={{
            padding: "2px 6px",
            borderRadius: 4,
            border: "1px solid #334155",
            background: ortho ? "#0f766e" : "transparent",
            color: "#fff",
            cursor: "pointer"
          }}
        >
          ORTHO
        </button>
        <button
          type="button"
          onClick={() => setOsnap((v) => !v)}
          style={{
            padding: "2px 6px",
            borderRadius: 4,
            border: "1px solid #334155",
            background: osnap ? "#1d4ed8" : "transparent",
            color: "#fff",
            cursor: "pointer"
          }}
        >
          OSNAP
        </button>
      </div>
    </div>
  );
}

export default CadRibbonBar;

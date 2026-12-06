import React, { useEffect, useState } from "react";
import { loadUnifiedContext } from "../claude_merged/unifiedPlatform";

export function ViewerCadBridge() {
  const [activeMode, setActiveMode] = useState<string>("Distance");
  const [fileName, setFileName] = useState<string>("لم يتم فتح مخطط");
  const [regenCount, setRegenCount] = useState<number>(0);

  useEffect(() => {
    const ctx = loadUnifiedContext();
    if (ctx.fileName) setFileName(ctx.fileName);

    const onMode = (e: any) => {
      const m = e?.detail?.mode;
      if (m) {
        setActiveMode(m);
        if (m === "Regen") setRegenCount((c) => c + 1);
      }
    };

    const onCtx = () => {
      const latest = loadUnifiedContext();
      if (latest.fileName) setFileName(latest.fileName);
    };

    window.addEventListener("dwg-cad-mode-selected", onMode);
    window.addEventListener("dwg-unified-context-updated", onCtx);
    return () => {
      window.removeEventListener("dwg-cad-mode-selected", onMode);
      window.removeEventListener("dwg-unified-context-updated", onCtx);
    };
  }, []);

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        padding: "5px 12px",
        background: "#0f172a",
        borderBottom: "1px solid rgba(148,163,184,0.2)",
        color: "#cbd5e1",
        fontSize: 11,
        direction: "rtl",
        position: "relative",
        zIndex: 2
      }}
    >
      <div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        <strong>المخطط:</strong> {fileName} | <strong>الأداة:</strong> {activeMode}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ color: "#94a3b8" }}>Regen: {regenCount}</span>
        <button
          type="button"
          onClick={() => {
            setRegenCount((c) => c + 1);
            try {
              window.dispatchEvent(new CustomEvent("dwg-cad-mode-selected", { detail: { mode: "Regen" } }));
            } catch {}
          }}
          style={{
            padding: "2px 8px",
            borderRadius: 5,
            border: "1px solid rgba(56,189,248,0.5)",
            background: "rgba(56,189,248,0.14)",
            color: "#e0f2fe",
            fontWeight: 700,
            cursor: "pointer"
          }}
        >
          تحديث الرسم
        </button>
      </div>
    </div>
  );
}

export default ViewerCadBridge;

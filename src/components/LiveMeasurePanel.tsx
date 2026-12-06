import React, { useEffect, useState } from "react";
import { saveUnifiedContext } from "../claude_merged/unifiedPlatform";

interface MeasureRow {
  id: number;
  label: string;
  lengthM: number;
  areaM2: number;
  detail: string;
}

export function LiveMeasurePanel() {
  const [open, setOpen] = useState<boolean>(false);
  const [mode, setMode] = useState<string>("Distance");
  const [unit, setUnit] = useState<"m" | "cm" | "mm">("m");
  const [decimals, setDecimals] = useState<number>(2);

  const [lengthM, setLengthM] = useState<string>("12.0");
  const [arcMultiplier, setArcMultiplier] = useState<string>("1.0");
  const [wallHeightM, setWallHeightM] = useState<string>("3.5");
  const [openingsM2, setOpeningsM2] = useState<string>("4.0");
  const [blocks, setBlocks] = useState<string>("12");
  const [layerLenM, setLayerLenM] = useState<string>("120.0");

  const [rows, setRows] = useState<MeasureRow[]>([
    { id: 1, label: "عنصر إنشائي", lengthM: 12.0, areaM2: 0, detail: "قياس أساسي" }
  ]);

  useEffect(() => {
    const onMode = (e: any) => {
      const m = e?.detail?.mode;
      if (!m) return;
      setMode(m);
      if (["Distance", "Area", "Coordinate", "Angle", "Entity", "GraphicalStats", "Scale", "Regen"].includes(m)) {
        setOpen(true);
      }
    };
    window.addEventListener("dwg-cad-mode-selected", onMode);
    return () => window.removeEventListener("dwg-cad-mode-selected", onMode);
  }, []);

  const fmtLength = (mVal: number) => {
    const mult = unit === "cm" ? 100 : unit === "mm" ? 1000 : 1;
    return (mVal * mult).toFixed(decimals);
  };

  const fmtArea = (aVal: number) => {
    const mult = unit === "cm" ? 10000 : unit === "mm" ? 1000000 : 1;
    return (aVal * mult).toFixed(decimals);
  };

  const effLength = (parseFloat(lengthM) || 0) * (parseFloat(arcMultiplier) || 1);
  const netWallArea = Math.max(0, (parseFloat(lengthM) || 0) * (parseFloat(wallHeightM) || 0) - (parseFloat(openingsM2) || 0));

  const pushRow = (label: string, areaVal: number, detail: string) => {
    const next = [{ id: Date.now(), label, lengthM: effLength, areaM2: areaVal, detail }, ...rows];
    setRows(next);
    saveUnifiedContext({
      takeoffSummary: {
        mode,
        unit,
        decimals,
        count: next.length,
        totalLengthM: next.reduce((a, b) => a + b.lengthM, 0),
        totalAreaM2: next.reduce((a, b) => a + b.areaM2, 0),
        blocks: parseInt(blocks, 10) || 0,
        layerLenM: parseFloat(layerLenM) || 0
      }
    });
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          position: "fixed",
          bottom: 16,
          right: 16,
          zIndex: 9990,
          padding: "7px 12px",
          borderRadius: 8,
          border: "1px solid rgba(56,189,248,0.4)",
          background: "#0f172a",
          color: "#e0f2fe",
          fontWeight: 700,
          fontSize: 11.5,
          cursor: "pointer"
        }}
      >
        القياس والإحصاء ({rows.length})
      </button>
    );
  }

  const sumLen = rows.reduce((a, b) => a + b.lengthM, 0);
  const sumArea = rows.reduce((a, b) => a + b.areaM2, 0);

  return (
    <div
      style={{
        position: "fixed",
        bottom: 16,
        right: 16,
        width: "min(410px, calc(100vw - 32px))",
        maxHeight: "72vh",
        overflowY: "auto",
        zIndex: 9990,
        background: "#0f172a",
        color: "#f8fafc",
        border: "1px solid rgba(56,189,248,0.35)",
        borderRadius: 10,
        padding: 12,
        direction: "rtl",
        fontSize: 11.5,
        boxShadow: "0 12px 28px rgba(0,0,0,0.5)"
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <strong>القياس والإحصاء والأبعاد ({mode})</strong>
        <button
          type="button"
          onClick={() => setOpen(false)}
          style={{ padding: "2px 8px", borderRadius: 5, border: "1px solid #334155", background: "transparent", color: "#cbd5e1", cursor: "pointer" }}
        >
          إغلاق
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 8, padding: 6, borderRadius: 7, background: "#1e293b" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span>الوحدة:</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value as any)} style={{ background: "#0f172a", color: "#fff", border: "1px solid #475569", borderRadius: 4, padding: "2px 6px" }}>
            <option value="m">متر (m)</option>
            <option value="cm">سم (cm)</option>
            <option value="mm">مم (mm)</option>
          </select>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span>الكسور:</span>
          <select value={decimals} onChange={(e) => setDecimals(Number(e.target.value))} style={{ background: "#0f172a", color: "#fff", border: "1px solid #475569", borderRadius: 4, padding: "2px 6px" }}>
            <option value={0}>0</option>
            <option value={1}>1</option>
            <option value={2}>2</option>
            <option value={3}>3</option>
          </select>
        </label>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 8 }}>
        <label>
          طول العنصر (م):
          <input value={lengthM} onChange={(e) => setLengthM(e.target.value)} style={{ width: "100%", padding: 5, borderRadius: 5, background: "#1e293b", color: "#fff", border: "1px solid #334155", marginTop: 2 }} />
        </label>
        <label>
          معامل القوس:
          <input value={arcMultiplier} onChange={(e) => setArcMultiplier(e.target.value)} style={{ width: "100%", padding: 5, borderRadius: 5, background: "#1e293b", color: "#fff", border: "1px solid #334155", marginTop: 2 }} />
        </label>
        <label>
          ارتفاع الجدار (م):
          <input value={wallHeightM} onChange={(e) => setWallHeightM(e.target.value)} style={{ width: "100%", padding: 5, borderRadius: 5, background: "#1e293b", color: "#fff", border: "1px solid #334155", marginTop: 2 }} />
        </label>
        <label>
          خصم الفتحات (م²):
          <input value={openingsM2} onChange={(e) => setOpeningsM2(e.target.value)} style={{ width: "100%", padding: 5, borderRadius: 5, background: "#1e293b", color: "#fff", border: "1px solid #334155", marginTop: 2 }} />
        </label>
      </div>

      <div style={{ padding: 7, borderRadius: 7, background: "#020617", border: "1px solid #1e293b", marginBottom: 8 }}>
        <div>طول العنصر: <strong>{fmtLength(effLength)} {unit}</strong></div>
        <div>مساحة الواجهة الصافية: <strong>{fmtArea(netWallArea)} {unit}²</strong></div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
        <button
          type="button"
          onClick={() => pushRow("قياس عنصر/قوس", 0, "طول عنصر")}
          style={{ padding: "5px 9px", borderRadius: 6, border: "none", background: "#2563eb", color: "#fff", fontWeight: 700, cursor: "pointer" }}
        >
          حفظ قياس العنصر
        </button>
        <button
          type="button"
          onClick={() => pushRow("مساحة واجهة", netWallArea, "بعد خصم الفتحات")}
          style={{ padding: "5px 9px", borderRadius: 6, border: "none", background: "#059669", color: "#fff", fontWeight: 700, cursor: "pointer" }}
        >
          حفظ مساحة الواجهة
        </button>
        <button
          type="button"
          onClick={() => {
            try { window.dispatchEvent(new CustomEvent("dwg-open-drawer-tab", { detail: { tab: "pricing" } })); } catch {}
          }}
          style={{ padding: "5px 9px", borderRadius: 6, border: "1px solid #475569", background: "#1e293b", color: "#fde68a", fontWeight: 700, cursor: "pointer" }}
        >
          فتح التسعير
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 8 }}>
        <label>
          عدد البلوكات:
          <input value={blocks} onChange={(e) => setBlocks(e.target.value)} style={{ width: "100%", padding: 5, borderRadius: 5, background: "#1e293b", color: "#fff", border: "1px solid #334155", marginTop: 2 }} />
        </label>
        <label>
          أطوال الطبقات (م):
          <input value={layerLenM} onChange={(e) => setLayerLenM(e.target.value)} style={{ width: "100%", padding: 5, borderRadius: 5, background: "#1e293b", color: "#fff", border: "1px solid #334155", marginTop: 2 }} />
        </label>
      </div>

      <div style={{ padding: 7, borderRadius: 7, background: "rgba(30,41,59,0.7)", fontSize: 11 }}>
        <div>إجمالي الأطوال: <strong>{fmtLength(sumLen)} {unit}</strong> | إجمالي المساحات: <strong>{fmtArea(sumArea)} {unit}²</strong></div>
        <div>البلوكات: <strong>{blocks}</strong> | طول الطبقة: <strong>{fmtLength(parseFloat(layerLenM) || 0)} {unit}</strong></div>
      </div>
    </div>
  );
}

export default LiveMeasurePanel;

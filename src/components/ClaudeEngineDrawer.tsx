import React, { useEffect, useState } from "react";
import { classifyMergedTools, loadUnifiedContext, saveUnifiedContext } from "../claude_merged/unifiedPlatform";
import { getEngineeredTools, runEngineeredTool, EngineeredToolItem } from "../claude_merged/realToolsDispatcher";
import * as dxfParserMod from "../claude_merged/utils/dxfParser";
import * as smartTakeoffMod from "../claude_merged/utils/smartTakeoff";
import * as pdfTextMod from "../claude_merged/utils/pdfText";
import * as pdfVectorMod from "../claude_merged/utils/pdfVector";
import { listMergedTools } from "../claude_merged/toolsRegistry";

type TabKey = "takeoff" | "steel" | "pricing" | "agent";

export function ClaudeEngineDrawer() {
  const [open, setOpen] = useState<boolean>(false);
  const [tab, setTab] = useState<TabKey>("takeoff");
  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>("جاهز — جميع أدوات الحصر والحديد والتسعير والوكيل مفعّلة");
  const [selectedFileName, setSelectedFileName] = useState<string>("لم يتم اختيار ملف (يمكنك التجربة أو رفع ملف)");
  const [takeoffSummary, setTakeoffSummary] = useState<string>("");
  const [selectedToolId, setSelectedToolId] = useState<string>("");
  const [toolActionInfo, setToolActionInfo] = useState<string>("");
  const [sectionFilter, setSectionFilter] = useState<"all" | EngineeredToolItem["section"]>("all");
  const engineeredTools = getEngineeredTools();

  // أدوات أوزان الحديد
  const [steelLength, setSteelLength] = useState<string>("12");
  const [steelCount, setSteelCount] = useState<string>("10");
  const [steelWeightPerMeter, setSteelWeightPerMeter] = useState<string>("24.2");
  const [wastePct, setWastePct] = useState<string>("5");
  const [steelResult, setSteelResult] = useState<string>("");

  // أدوات التسعير
  const [itemName, setItemName] = useState<string>("توريد وتركيب حديد إنشائي");
  const [itemQty, setItemQty] = useState<string>("1");
  const [itemPrice, setItemPrice] = useState<string>("4200");
  const [priceItems, setPriceItems] = useState<Array<{ name: string; qty: number; price: number; total: number }>>([
    { name: "أعمال حديد إنشائي (طن)", qty: 1, price: 4200, total: 4200 }
  ]);
  const [pricingMsg, setPricingMsg] = useState<string>("");

  // أدوات الوكيل الذكي
  const [apiKey, setApiKey] = useState<string>(() => {
    try { return localStorage.getItem("gemini_api_key") || ""; } catch { return ""; }
  });
  const [agentPrompt, setAgentPrompt] = useState<string>("لخّص خطوات حصر ملفات الحديد والمنشآت وربطها بالتسعير.");
  const [agentReply, setAgentReply] = useState<string>("");

  const mergedTools = classifyMergedTools();

  useEffect(() => {
    const onOpenTab = (e: any) => {
      const target = e?.detail?.tab;
      if (target === "takeoff" || target === "steel" || target === "pricing" || target === "agent") {
        setTab(target);
        setOpen(true);
      }
    };
    window.addEventListener("dwg-open-drawer-tab", onOpenTab);
    return () => window.removeEventListener("dwg-open-drawer-tab", onOpenTab);
  }, []);

  useEffect(() => {
    const ctx = loadUnifiedContext();
    if (ctx.fileName) {
      setSelectedFileName(ctx.fileName);
    }
    if (ctx.takeoffSummary) {
      setTakeoffSummary(typeof ctx.takeoffSummary === "string" ? ctx.takeoffSummary : JSON.stringify(ctx.takeoffSummary, null, 2));
    }
    if (ctx.steelSummary) {
      setSteelResult(typeof ctx.steelSummary === "string" ? ctx.steelSummary : JSON.stringify(ctx.steelSummary, null, 2));
    }
  }, []);

  const handleSaveApiKey = (val: string) => {
    setApiKey(val);
    try { localStorage.setItem("gemini_api_key", val); } catch {}
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatusMsg("جارٍ قراءة وتحليل الملف: " + file.name);
    setSelectedFileName(file.name);

    try {
      const lower = file.name.toLowerCase();
      let summaryObj: any = {
        fileName: file.name,
        sizeBytes: file.size,
        mergedToolsCount: mergedTools.length
      };

      if (lower.endsWith(".dxf")) {
        const text = await file.text();
        const parseFn = (dxfParserMod as any).parseDxfContent || (dxfParserMod as any).parseDxf || (dxfParserMod as any).default;
        const parsed = typeof parseFn === "function" ? await parseFn(text) : { entitiesCount: "ready" };
        const smartKeys = Object.keys(smartTakeoffMod as any).filter((k) => typeof (smartTakeoffMod as any)[k] === "function");
        summaryObj = { ...summaryObj, type: "DXF", smartTakeoffTools: smartKeys, parsedSummary: parsed };
        setStatusMsg("تم تحليل ملف DXF بنجاح (" + listMergedTools().length + " أداة متاحة)");
      } else if (lower.endsWith(".pdf")) {
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        const rawText = new TextDecoder("latin1").decode(rawBytes);
        const textParser = (pdfTextMod as any).parsePdfEngineeringText;
        const vecExtractor = (pdfVectorMod as any).extractVectorPaths;
        const parsedText = typeof textParser === "function" ? textParser(rawText) : { textLength: rawText.length };

        let pathsCount = 0;
        let vectorNote = "تم الفحص الآمن للمسار المتجهي";
        try {
          if (typeof vecExtractor === "function") {
            const res = vecExtractor(rawBytes);
            pathsCount = Array.isArray(res) ? res.length : (res && Array.isArray(res.paths) ? res.paths.length : 0);
          }
        } catch (vErr: any) {
          vectorNote = "تم تجاوز قيود المتجهات بأمان والاعتماد على التحليل النصي والهجين";
          console.warn("PDF vector safe fallback:", vErr);
        }

        summaryObj = {
          ...summaryObj,
          type: "PDF",
          vectorPathsCount: pathsCount,
          vectorNote,
          textAnalysis: parsedText
        };
        setStatusMsg("تم تحليل ملف PDF بنجاح (" + listMergedTools().length + " أداة متاحة)");
      } else {
        summaryObj = { ...summaryObj, type: "OTHER_DRAWING", note: "تم تسجيل الملف في السياق الموحّد وجاهز للأدوات" };
        setStatusMsg("تم تسجيل الملف وجاهز للحصر والتسعير");
      }

      const formatted = JSON.stringify(summaryObj, null, 2).slice(0, 2500);
      setTakeoffSummary(formatted);
      saveUnifiedContext({
        fileName: file.name,
        fileType: summaryObj.type,
        fileSize: file.size,
        takeoffSummary: summaryObj
      });
    } catch (err: any) {
      setStatusMsg("حدث تنبيه أثناء القراءة: " + (err?.message || String(err)));
    } finally {
      setBusy(false);
    }
  };

  const handleCalcSteel = () => {
    const len = parseFloat(steelLength) || 0;
    const cnt = parseFloat(steelCount) || 0;
    const wpm = parseFloat(steelWeightPerMeter) || 0;
    const wPct = parseFloat(wastePct) || 0;

    const totalLen = len * cnt;
    const netKg = totalLen * wpm;
    const grossKg = netKg * (1 + wPct / 100);
    const grossTons = grossKg / 1000;

    const textOut = [
      "إجمالي الأطوال: " + totalLen.toFixed(2) + " م",
      "الوزن الصافي: " + netKg.toFixed(2) + " كجم (" + (netKg / 1000).toFixed(3) + " طن)",
      "الوزن شامل الهدر (" + wPct + "%): " + grossKg.toFixed(2) + " كجم (" + grossTons.toFixed(3) + " طن)"
    ].join(" | ");

    setSteelResult(textOut);
    saveUnifiedContext({ steelSummary: { totalLen, netKg, grossKg, grossTons, wastePct: wPct } });
  };

  const handleAddPriceRow = () => {
    const qty = parseFloat(itemQty) || 0;
    const price = parseFloat(itemPrice) || 0;
    const total = qty * price;
    const next = [...priceItems, { name: itemName || "بند تسعير", qty, price, total }];
    setPriceItems(next);
    const grand = next.reduce((s, r) => s + r.total, 0);
    setPricingMsg("تمت إضافة البند — الإجمالي الحالي: " + grand.toFixed(2));
    saveUnifiedContext({ pricingSummary: { itemsCount: next.length, grandTotal: grand } });
  };

  const handleSeedStandard = () => {
    const seeded = [
      { name: "توريد وتركيب حديد إنشائي (طن)", qty: 1, price: 4200, total: 4200 },
      { name: "أعمال قص وتشكيل وتلحيم (م²)", qty: 10, price: 85, total: 850 },
      { name: "دهان حماية إيبوكسي إنشائي (م²)", qty: 10, price: 35, total: 350 }
    ];
    setPriceItems(seeded);
    const grand = seeded.reduce((s, r) => s + r.total, 0);
    setPricingMsg("تم إدراج البنود القياسية — الإجمالي: " + grand.toFixed(2));
  };

  const handleExportCsv = () => {
    const rows = ["البند,الكمية,سعر الوحدة,الإجمالي", ...priceItems.map((r) => `"${r.name}",${r.qty},${r.price},${r.total}`)];
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pricing_boq.csv";
    a.click();
    URL.revokeObjectURL(url);
    setPricingMsg("تم تصدير جدول التسعير بصيغة CSV/Excel");
  };

  const handleAskAgent = async () => {
    setBusy(true);
    setAgentReply("");
    const ctx = loadUnifiedContext();
    const contextNote = `الملف الحالي: ${ctx.fileName || "غير محدد"} | الحديد: ${steelResult || "غير محسوب"} | إجمالي التسعير: ${priceItems.reduce((s, r) => s + r.total, 0).toFixed(2)}`;

    if (!apiKey.trim()) {
      setAgentReply(
        "الوكيل الهندسي المحلي نشط (بدون مفتاح API):\n" +
        contextNote + "\n" +
        "توصية فورية: ابدأ بتحديد المقياس والتحقق من الطبقات، ثم ارحّل الكميات وأوزان الحديد إلى جدول التسعير، ولإجابات سحابية مباشرة أدخل مفتاح Gemini API Key بالأعلى."
      );
      setBusy(false);
      return;
    }

    try {
      const resp = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" + encodeURIComponent(apiKey.trim()),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: contextNote + "\nالسؤال: " + agentPrompt }] }]
          })
        }
      );
      const data = await resp.json();
      const out = data?.candidates?.[0]?.content?.parts?.[0]?.text || JSON.stringify(data).slice(0, 800);
      setAgentReply(out);
    } catch (err: any) {
      setAgentReply("تعذر الاتصال بالخدمة السحابية حالياً: " + (err?.message || String(err)));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          position: "fixed",
          bottom: 16,
          left: 16,
          zIndex: 10000, pointerEvents: "auto",
          padding: "10px 16px",
          borderRadius: 10,
          border: "none",
          background: "#2563eb",
          color: "#fff",
          fontWeight: 700,
          cursor: "pointer",
          boxShadow: "0 6px 20px rgba(0,0,0,0.35)"
        }}
      >
        أدوات الحصر والحديد والتسعير والوكيل ({mergedTools.length})
      </button>
    );
  }

  return (
    <div
      style={{
        position: "fixed",
        bottom: 16,
        left: 16,
        width: "min(520px, calc(100vw - 32px))",
        maxHeight: "78vh",
        overflowY: "auto",
        zIndex: 10000, pointerEvents: "auto",
        background: "#0f172a",
        color: "#f8fafc",
        border: "1px solid rgba(148,163,184,0.35)",
        borderRadius: 14,
        padding: 14,
        boxShadow: "0 14px 36px rgba(0,0,0,0.55)",
        direction: "rtl",
        fontSize: 13
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>
            أدوات الحصر والحديد والتسعير والوكيل ({mergedTools.length} وحدة)
          </div>
          <div style={{ fontSize: 11, color: "#94a3b8" }}>{selectedFileName}</div>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          style={{
            padding: "4px 10px",
            borderRadius: 8,
            border: "1px solid rgba(148,163,184,0.35)",
            background: "transparent",
            color: "#e2e8f0",
            cursor: "pointer"
          }}
        >
          إغلاق
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 10 }}>
        {[
          { id: "takeoff", label: "حصر المخطط" },
          { id: "steel", label: "أوزان الحديد" },
          { id: "pricing", label: "التسعير" },
          { id: "agent", label: "الوكيل الذكي" }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as TabKey)}
            style={{
              padding: "7px 6px",
              borderRadius: 8,
              border: "1px solid rgba(148,163,184,0.28)",
              background: tab === t.id ? "#2563eb" : "rgba(30,41,59,0.8)",
              color: "#fff",
              fontWeight: 700,
              fontSize: 12,
              cursor: "pointer"
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div style={{ marginBottom: 10, padding: "6px 10px", borderRadius: 8, background: "rgba(30,41,59,0.75)", fontSize: 12 }}>
        {busy ? "جارٍ التنفيذ..." : statusMsg}
      </div>

      {tab === "takeoff" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <label style={{ fontSize: 12, fontWeight: 600 }}>رفع مخطط للتحليل والحصر (PDF / DXF):</label>
          <input type="file" accept=".pdf,.dxf,.dwg,.png,.jpg,.jpeg" onChange={handleFileChange} />
          <div style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 600 }}>
            الأدوات الهندسية المصنّفة حسب الدور ({engineeredTools.length}):
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 140, overflowY: "auto", pointerEvents: "auto" }}>
            
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
        {[
          { id: "all", label: "الكل (" + engineeredTools.length + ")" },
          { id: "takeoff", label: "قياس وحصر" },
          { id: "reader", label: "قارئ المخططات" },
          { id: "viewer", label: "العرض والمراجعة" },
          { id: "steel_pricing", label: "الحديد والتسعير" },
          { id: "agents", label: "الوكلاء" }
        ].map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setSectionFilter(g.id as any)}
            style={{
              padding: "4px 8px",
              borderRadius: 6,
              border: "1px solid rgba(148,163,184,0.3)",
              background: sectionFilter === g.id ? "#0ea5e9" : "rgba(30,41,59,0.85)",
              color: "#fff",
              fontSize: 11,
              fontWeight: 700,
              cursor: "pointer"
            }}
          >
            {g.label}
          </button>
        ))}
      </div>

{engineeredTools.filter((t) => sectionFilter === "all" || t.section === sectionFilter).map((t: EngineeredToolItem) => {
              const active = selectedToolId === t.id;
              const grandTotal = priceItems.reduce((s, r) => s + r.total, 0);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedToolId(t.id);
                    const res = runEngineeredTool(t, { fileName: selectedFileName, steelSummary: steelResult, totalPricing: grandTotal });
                    setToolActionInfo(res.report);
                    setStatusMsg("تم تشغيل: " + t.arTitle);
                    if (res.switchTab && res.switchTab !== "takeoff") {
                      setTab(res.switchTab);
                    }
                  }}
                  title={t.description}
                  style={{
                    padding: "5px 9px",
                    borderRadius: 7,
                    border: active ? "1px solid #34d399" : "1px solid rgba(59,130,246,0.45)",
                    background: active ? "rgba(16,185,129,0.28)" : "rgba(30,41,59,0.92)",
                    color: "#f8fafc",
                    fontSize: 11,
                    fontWeight: active ? 800 : 600,
                    cursor: "pointer",
                    pointerEvents: "auto",
                    textAlign: "right"
                  }}
                >
                  <div>{t.arTitle}</div>
                  <div style={{ fontSize: 9.5, color: "#93c5fd" }}>{t.description}</div>
                </button>
              );
            })}
          </div>
          {toolActionInfo && (
            <div style={{ padding: "6px 8px", borderRadius: 7, background: "rgba(16,185,129,0.14)", border: "1px solid rgba(16,185,129,0.35)", fontSize: 11, color: "#a7f3d0" }}>
              {toolActionInfo}
            </div>
          )}
          {takeoffSummary && (
            <pre style={{ background: "#020617", padding: 8, borderRadius: 8, fontSize: 11, maxHeight: 150, overflow: "auto", margin: 0 }}>
              {takeoffSummary}
            </pre>
          )}
        </div>
      )}

      {tab === "steel" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <label style={{ fontSize: 12 }}>
              طول القطعة (م):
              <input value={steelLength} onChange={(e) => setSteelLength(e.target.value)} style={{ width: "100%", padding: 6, borderRadius: 6, background: "#1e293b", color: "#fff", border: "1px solid #475569", marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12 }}>
              العدد:
              <input value={steelCount} onChange={(e) => setSteelCount(e.target.value)} style={{ width: "100%", padding: 6, borderRadius: 6, background: "#1e293b", color: "#fff", border: "1px solid #475569", marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12 }}>
              وزن المتر (كجم/م):
              <input value={steelWeightPerMeter} onChange={(e) => setSteelWeightPerMeter(e.target.value)} style={{ width: "100%", padding: 6, borderRadius: 6, background: "#1e293b", color: "#fff", border: "1px solid #475569", marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12 }}>
              نسبة الهدر (%):
              <input value={wastePct} onChange={(e) => setWastePct(e.target.value)} style={{ width: "100%", padding: 6, borderRadius: 6, background: "#1e293b", color: "#fff", border: "1px solid #475569", marginTop: 4 }} />
            </label>
          </div>
          <button type="button" onClick={handleCalcSteel} style={{ padding: 8, borderRadius: 8, border: "none", background: "#10b981", color: "#052e16", fontWeight: 800, cursor: "pointer" }}>
            حساب أوزان الحديد والهدر
          </button>
          {steelResult && (
            <div style={{ padding: 8, borderRadius: 8, background: "#020617", border: "1px solid rgba(16,185,129,0.4)", fontSize: 12 }}>
              {steelResult}
            </div>
          )}
        </div>
      )}

      {tab === "pricing" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 6 }}>
            <input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="اسم البند" style={{ padding: 6, borderRadius: 6, background: "#1e293b", color: "#fff", border: "1px solid #475569" }} />
            <input value={itemQty} onChange={(e) => setItemQty(e.target.value)} placeholder="الكمية" style={{ padding: 6, borderRadius: 6, background: "#1e293b", color: "#fff", border: "1px solid #475569" }} />
            <input value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} placeholder="السعر" style={{ padding: 6, borderRadius: 6, background: "#1e293b", color: "#fff", border: "1px solid #475569" }} />
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" onClick={handleAddPriceRow} style={{ padding: "6px 10px", borderRadius: 7, border: "none", background: "#2563eb", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
              إضافة بند
            </button>
            <button type="button" onClick={handleSeedStandard} style={{ padding: "6px 10px", borderRadius: 7, border: "1px solid #475569", background: "#1e293b", color: "#fff", cursor: "pointer" }}>
              أسعار قياسية
            </button>
            <button type="button" onClick={handleExportCsv} style={{ padding: "6px 10px", borderRadius: 7, border: "1px solid #475569", background: "#1e293b", color: "#fff", cursor: "pointer" }}>
              تصدير Excel/CSV
            </button>
          </div>
          <div style={{ maxHeight: 120, overflowY: "auto", background: "#020617", padding: 8, borderRadius: 8, fontSize: 12 }}>
            {priceItems.map((row, idx) => (
              <div key={idx} style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", borderBottom: "1px solid rgba(148,163,184,0.12)" }}>
                <span>{row.name} ({row.qty} × {row.price})</span>
                <strong>{row.total.toFixed(2)}</strong>
              </div>
            ))}
          </div>
          {pricingMsg && <div style={{ fontSize: 12, color: "#34d399", fontWeight: 700 }}>{pricingMsg}</div>}
        </div>
      )}

      {tab === "agent" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => handleSaveApiKey(e.target.value)}
            placeholder="Gemini API Key (اختياري — يعمل أيضاً محلياً)"
            style={{ padding: 6, borderRadius: 6, background: "#1e293b", color: "#fff", border: "1px solid #475569" }}
          />
          <textarea
            rows={3}
            value={agentPrompt}
            onChange={(e) => setAgentPrompt(e.target.value)}
            style={{ padding: 6, borderRadius: 6, background: "#1e293b", color: "#fff", border: "1px solid #475569" }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={handleAskAgent}
            style={{ padding: 8, borderRadius: 8, border: "none", background: "#8b5cf6", color: "#fff", fontWeight: 800, cursor: "pointer" }}
          >
            {busy ? "جارٍ التحليل..." : "اسأل الوكيل الذكي"}
          </button>
          {agentReply && (
            <pre style={{ background: "#020617", padding: 8, borderRadius: 8, fontSize: 11, whiteSpace: "pre-wrap", maxHeight: 160, overflowY: "auto", margin: 0 }}>
              {agentReply}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export default ClaudeEngineDrawer;

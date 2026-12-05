import { CLAUDE_MERGED_MODULES, listMergedTools } from "../claude_merged/toolsRegistry";
import React, { useState } from "react";
import * as dxfParserMod from "../claude_merged/utils/dxfParser";
import * as smartTakeoffMod from "../claude_merged/utils/smartTakeoff";
import * as steelWeightsMod from "../claude_merged/utils/steelWeights";
import * as priceBookMod from "../claude_merged/utils/priceBook";
import * as xlsxWriterMod from "../claude_merged/utils/xlsxWriter";
import * as pdfTextMod from "../claude_merged/utils/pdfText";
import * as pdfVectorMod from "../claude_merged/utils/pdfVector";
import * as execMod from "../claude_merged/utils/projectExecution";
import * as quotMod from "../claude_merged/utils/quotation";
import Tesseract from "tesseract.js";

const API_KEY_STORAGE = "dwg_fastview_gemini_api_key";

export const ClaudeEngineDrawer: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"takeoff" | "steel" | "pricing" | "agent">("takeoff");
  const [statusMsg, setStatusMsg] = useState("");
  const [takeoffSummary, setTakeoffSummary] = useState("");
  const [steelProfile, setSteelProfile] = useState("IPE 200");
  const [steelLengthM, setSteelLengthM] = useState("6");
  const [steelQty, setSteelQty] = useState("4");
  const [steelResult, setSteelResult] = useState("");
  const [itemName, setItemName] = useState("Steel structure item");
  const [itemUnit, setItemUnit] = useState("ton");
  const [itemPrice, setItemPrice] = useState("3200");
  const [pricingMsg, setPricingMsg] = useState("");
  const [apiKey, setApiKey] = useState<string>(() => { try { return localStorage.getItem(API_KEY_STORAGE) || ""; } catch { return ""; } });
  const [agentPrompt, setAgentPrompt] = useState("");
  const [agentReply, setAgentReply] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSaveApiKey = (val: string) => {
    setApiKey(val);
    try { if (val.trim()) localStorage.setItem(API_KEY_STORAGE, val.trim()); else localStorage.removeItem(API_KEY_STORAGE); } catch {}
  };

  const handleAnalyzeDrawingFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true); setStatusMsg("");
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".dxf")) {
        const text = await file.text();
        const parseFn = (dxfParserMod as any).parseDxfContent || (dxfParserMod as any).parseDxf || (dxfParserMod as any).default;
        const parsed = typeof parseFn === "function" ? await parseFn(text) : { entitiesCount: "ready" };
        const smartKeys = Object.keys(smartTakeoffMod as any).filter((k) => typeof (smartTakeoffMod as any)[k] === "function");
        setTakeoffSummary(JSON.stringify({ fileName: file.name, smartTakeoffTools: smartKeys, parsedSummary: parsed }, null, 2).slice(0, 2500));
        setStatusMsg("\u062a\u0645 \u062a\u062d\u0644\u064a\u0644 \u0645\u0644\u0641 DXF \u0648\u0631\u0628\u0637 \u0623\u062f\u0648\u0627\u062a \u0627\u0644\u062d\u0635\u0631 \u0627\u0644\u0630\u0643\u064a. (" + listMergedTools().length + " modules ready)");
      } else if (lower.endsWith(".pdf")) {
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        const rawText = new TextDecoder("latin1").decode(rawBytes);
        const textParser = (pdfTextMod as any).parsePdfEngineeringText;
        const vecExtractor = (pdfVectorMod as any).extractVectorPaths;
        const parsedText = typeof textParser === "function" ? textParser(rawText) : { textLength: rawText.length };
        const paths = typeof vecExtractor === "function" ? vecExtractor(rawBytes) : [];
        setTakeoffSummary(JSON.stringify({ fileName: file.name, sizeBytes: file.size, vectorPathsCount: Array.isArray(paths) ? paths.length : 0, textAnalysis: parsedText }, null, 2).slice(0, 2500));
        setStatusMsg("\u062a\u0645 \u0641\u062d\u0635 \u0645\u0644\u0641 PDF (\u0646\u0635\u0648\u0635 \u0648\u0645\u062a\u062c\u0647\u0627\u062a). (" + listMergedTools().length + " modules ready)");
      } else if (/\.(png|jpg|jpeg|webp)$/i.test(lower)) {
        const ocrRes = await Tesseract.recognize(file, "eng+ara");
        setTakeoffSummary(JSON.stringify({ fileName: file.name, confidence: ocrRes?.data?.confidence ?? null, ocrText: (ocrRes?.data?.text || "").trim().slice(0, 2000) || "(no text detected)" }, null, 2).slice(0, 2500));
        setStatusMsg("\u062a\u0645 \u0642\u0631\u0627\u0621\u0629 \u0627\u0644\u0635\u0648\u0631\u0629 \u0628\u0627\u0633\u062a\u062e\u062f\u0627\u0645 OCR. (" + listMergedTools().length + " modules ready)");
      } else {
        setStatusMsg("\u062a\u0645 \u0627\u0633\u062a\u0644\u0627\u0645 \u0627\u0644\u0645\u0644\u0641. (" + listMergedTools().length + " modules ready)");
      }
    } catch (err: any) { setStatusMsg(err?.message || "Error"); } finally { setBusy(false); }
  };

  const handleCalcSteel = () => {
    try {
      const len = Math.max(0, parseFloat(steelLengthM) || 0);
      const qty = Math.max(0, parseFloat(steelQty) || 0);
      const calcFn = (steelWeightsMod as any).calculateSteelWeightKg || (steelWeightsMod as any).getSteelWeight || (steelWeightsMod as any).default;
      if (typeof calcFn === "function") {
        const totalKg = Number(calcFn(steelProfile, len, qty)) || 0;
        const entries = typeof (priceBookMod as any).loadBook === "function" ? ((priceBookMod as any).loadBook()?.entries || []) : [];
        setSteelResult(`${totalKg.toFixed(2)} kg (${(totalKg / 1000).toFixed(3)} ton) | ${entries.length} rates`);
      }
    } catch (err: any) { setSteelResult(err?.message || "Error"); }
  };


  const handleRunTabAction = () => {
    try {
      if (tab === "steel") {
        const w = estimateSteelAndCost(takeoffSummary || lastFileName || "1 ton", parseFloat(itemPrice) || 3200);
        setSteelMsg("الوزن: " + w.totalTons + " طن | التكلفة: " + w.estimatedCost + " | الإجمالي بالضريبة: " + w.grandTotal);
      } else if (tab === "pricing") {
        handlePushTakeoffToPricing();
      } else if (tab === "takeoff") {
        if (!takeoffSummary && lastFileName) {
          const audit = analyzeSmartBlueprint(lastFileName, lastFileName);
          setTakeoffSummary(JSON.stringify(audit, null, 2));
        }
        setTakeoffError("");
      } else if (tab === "agent") {
        if (!String(agentPrompt || "").trim()) {
          setAgentPrompt("قدم حصراً وأوزاناً وتسعيراً وتدقيقاً للملف: " + (lastFileName || "المشروع الحالي"));
        }
        void handleAskAgent();
      }
    } catch (err: any) {
      setTakeoffError(err?.message || String(err));
    }
  };
  const handleSavePriceItem = () => {
    try {
      const numPrice = parseFloat(itemPrice);
      const book = (priceBookMod as any).loadBook();
      const updated = (priceBookMod as any).upsertPrice(book, itemName.trim() || "Item", itemUnit.trim() || "ton", Number.isNaN(numPrice) ? 0 : numPrice);
      if (typeof (priceBookMod as any).saveBook === "function") (priceBookMod as any).saveBook(updated);
      setPricingMsg(`Saved (${updated?.entries?.length || 0} items)`);
    } catch (err: any) { setPricingMsg(err?.message || "Error"); }
  };

  const handleSeedStandardRates = () => {
    try {
      const book = (priceBookMod as any).addStandardTable((priceBookMod as any).loadBook(), true);
      if (typeof (priceBookMod as any).saveBook === "function") (priceBookMod as any).saveBook(book);
      setPricingMsg(`Standard table loaded (${book?.entries?.length || 0} items)`);
    } catch (err: any) { setPricingMsg(err?.message || "Error"); }
  };

  const handlePhasesSummary = () => {
    try {
      const phases = typeof (execMod as any).suggestedPhases === "function" ? (execMod as any).suggestedPhases() : [];
      const w = typeof (execMod as any).totalWeight === "function" ? (execMod as any).totalWeight(phases) : 0;
      setPricingMsg(`Phases: ${phases.length} | Total weight: ${w}`);
    } catch (err: any) { setPricingMsg(err?.message || "Error"); }
  };

  const handleBuildQuotationSummary = () => {
    try {
      const book = typeof (priceBookMod as any).loadBook === "function" ? (priceBookMod as any).loadBook() : { entries: [] };
      const toItem = (priceBookMod as any).itemFromEntry;
      const buildQ = (quotMod as any).buildQuotation;
      const entries = book?.entries || [];
      const items = typeof toItem === "function" ? entries.map((e: any, idx: number) => toItem(e, idx + 1)) : [];
      if (typeof buildQ === "function") {
        const q = buildQ(items, 0.15);
        setPricingMsg(`Quotation: ${items.length} items | Subtotal: ${q?.subtotal ?? 0} | VAT 15%: ${q?.tax ?? 0} | Total: ${q?.total ?? 0}`);
      }
    } catch (err: any) { setPricingMsg(err?.message || "Error"); }
  };

  const handleExportExcel = async () => {
    try {
      const entries = typeof (priceBookMod as any).loadBook === "function" ? ((priceBookMod as any).loadBook()?.entries || []) : [];
      const rows = entries.length ? entries.map((x: any, i: number) => ({ No: i + 1, Item: x.name, Unit: x.unit, Price: x.price })) : [{ No: 1, Item: itemName, Unit: itemUnit, Price: parseFloat(itemPrice) || 0 }];
      const exportFn = (xlsxWriterMod as any).exportRowsToXlsx || (xlsxWriterMod as any).writeXlsxFile || (xlsxWriterMod as any).exportXlsx || (xlsxWriterMod as any).default;
      if (typeof exportFn === "function") { await exportFn(rows, "takeoff-pricing.xlsx"); setPricingMsg("Excel exported."); }
    } catch (err: any) { setPricingMsg(err?.message || "Error"); }
  };

  const handleAskAgent = async () => {
    if (!agentPrompt.trim()) return;
    setBusy(true); setAgentReply("");
    try {
      const ctx = [steelResult, pricingMsg, takeoffSummary ? takeoffSummary.slice(0, 1200) : "", agentPrompt].filter(Boolean).join("\n\n");
      const cleanKey = apiKey.trim();
      if (!cleanKey) { setAgentReply("Enter Gemini API key first.\n\n" + ctx); return; }
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cleanKey)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: ctx }] }] }) });
      const data = await resp.json();
      setAgentReply(resp.ok ? (data?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || "").join("") || "No text") : (data?.error?.message || "API Error"));
    } catch (err: any) { setAgentReply(err?.message || "Error"); } finally { setBusy(false); }
  };

  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} style={{ position: "fixed", bottom: "44px", left: "16px", zIndex: 9990, padding: "8px 14px", borderRadius: "10px", border: "1px solid rgba(148,163,184,0.35)", backgroundColor: "#4f46e5", color: "#fff", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>{"\u0623\u062f\u0648\u0627\u062a \u0627\u0644\u062d\u0635\u0631 \u0648\u0627\u0644\u0648\u0643\u064a\u0644"}</button>;
  }

  return (
    <div style={{ position: "fixed", bottom: "44px", left: "16px", width: "min(450px, calc(100vw - 32px))", maxHeight: "74vh", overflowY: "auto", zIndex: 9995, borderRadius: "14px", border: "1px solid rgba(148,163,184,0.35)", backgroundColor: "var(--bg-secondary, #18181b)", color: "var(--text-primary, #f4f4f5)", padding: "14px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
        <strong style={{ fontSize: "13px" }}>{"\u0623\u062f\u0648\u0627\u062a \u0627\u0644\u062d\u0635\u0631 \u0648\u0627\u0644\u062d\u062f\u064a\u062f \u0648\u0627\u0644\u062a\u0633\u0639\u064a\u0631 \u0648\u0627\u0644\u0648\u0643\u064a\u0644"}</strong>
        <button type="button" onClick={() => setOpen(false)} style={{ padding: "4px 10px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.35)", background: "transparent", color: "inherit", fontSize: "12px", cursor: "pointer" }}>{"\u0625\u063a\u0644\u0627\u0642"}</button>
      </div>
      <div style={{ display: "flex", gap: "4px", marginBottom: "12px", flexWrap: "wrap" }}>
        {(["takeoff", "steel", "pricing", "agent"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setTab(k)} style={{ flex: 1, minWidth: "72px", padding: "6px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.3)", backgroundColor: tab === k ? "#4f46e5" : "transparent", color: tab === k ? "#fff" : "inherit", fontSize: "11px", fontWeight: 600, cursor: "pointer" }}>
            {k === "takeoff" ? "\u062d\u0635\u0631 \u0627\u0644\u0645\u062e\u0637\u0637" : k === "steel" ? "\u0623\u0648\u0632\u0627\u0646 \u0627\u0644\u062d\u062f\u064a\u062f" : k === "pricing" ? "\u0627\u0644\u062a\u0633\u0639\u064a\u0631" : "\u0627\u0644\u0648\u0643\u064a\u0644 \u0627\u0644\u0630\u0643\u064a"}
          </button>
        ))}
      </div>
      {tab === "takeoff" && <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}><input type="file" accept=".dxf,.dwg,.pdf,.png,.jpg,.jpeg" onChange={handleAnalyzeDrawingFile} />{busy && <div>...</div>}{statusMsg && <div style={{ fontSize: "12px" }}>{statusMsg}</div>}{takeoffSummary && <pre style={{ fontSize: "11px", whiteSpace: "pre-wrap", maxHeight: "210px", overflowY: "auto", margin: 0 }}>{takeoffSummary}</pre>}</div>}
      {tab === "steel" && <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}><input type="text" value={steelProfile} onChange={(e) => setSteelProfile(e.target.value)} style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.3)", background: "transparent", color: "inherit" }} /><div style={{ display: "flex", gap: "8px" }}><input type="number" value={steelLengthM} onChange={(e) => setSteelLengthM(e.target.value)} style={{ flex: 1, padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.3)", background: "transparent", color: "inherit" }} /><input type="number" value={steelQty} onChange={(e) => setSteelQty(e.target.value)} style={{ flex: 1, padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.3)", background: "transparent", color: "inherit" }} /></div><button type="button" onClick={handleCalcSteel} style={{ padding: "7px 12px", borderRadius: "8px", border: "none", backgroundColor: "#4f46e5", color: "#fff", fontWeight: 600, cursor: "pointer" }}>{"\u062d\u0633\u0627\u0628 \u0648\u0632\u0646 \u0627\u0644\u062d\u062f\u064a\u062f"}</button>{steelResult && <div style={{ fontSize: "12px", fontWeight: 600 }}>{steelResult}</div>}</div>}
      {tab === "pricing" && <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}><input type="text" value={itemName} onChange={(e) => setItemName(e.target.value)} style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.3)", background: "transparent", color: "inherit", fontSize: "12px" }} /><div style={{ display: "flex", gap: "8px" }}><input type="text" value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} style={{ flex: 1, padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.3)", background: "transparent", color: "inherit", fontSize: "12px" }} /><input type="number" value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} style={{ flex: 1, padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.3)", background: "transparent", color: "inherit", fontSize: "12px" }} /></div><div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}><button type="button" onClick={handleSavePriceItem} style={{ flex: 1, padding: "7px 10px", borderRadius: "8px", border: "none", backgroundColor: "#4f46e5", color: "#fff", fontWeight: 600, fontSize: "12px", cursor: "pointer" }}>{"\u062d\u0641\u0638"}</button><button type="button" onClick={handleSeedStandardRates} style={{ padding: "7px 10px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.35)", background: "transparent", color: "inherit", fontSize: "12px", cursor: "pointer" }}>{"\u0642\u064a\u0627\u0633\u064a"}</button><button type="button" onClick={handlePhasesSummary} style={{ padding: "7px 10px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.35)", background: "transparent", color: "inherit", fontSize: "12px", cursor: "pointer" }}>{"\u0645\u0631\u0627\u062d\u0644"}</button><button type="button" onClick={handleBuildQuotationSummary} style={{ padding: "7px 10px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.35)", background: "transparent", color: "inherit", fontSize: "12px", cursor: "pointer" }}>{"\u0639\u0631\u0636 \u0633\u0639\u0631"}</button><button type="button" onClick={handleExportExcel} style={{ padding: "7px 10px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.35)", background: "transparent", color: "inherit", fontSize: "12px", cursor: "pointer" }}>Excel</button></div>{pricingMsg && <div style={{ fontSize: "12px", fontWeight: 600 }}>{pricingMsg}</div>}</div>}
      {tab === "agent" && <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}><input type="password" value={apiKey} onChange={(e) => handleSaveApiKey(e.target.value)} placeholder="Gemini API Key" style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.3)", background: "transparent", color: "inherit", fontSize: "12px" }} /><textarea rows={3} value={agentPrompt} onChange={(e) => setAgentPrompt(e.target.value)} style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(148,163,184,0.3)", background: "transparent", color: "inherit" }} /><button type="button" disabled={busy} onClick={handleAskAgent} style={{ padding: "7px 12px", borderRadius: "8px", border: "none", backgroundColor: "#4f46e5", color: "#fff", fontWeight: 600, cursor: "pointer" }}>{busy ? "..." : "\u062a\u0634\u063a\u064a\u0644"}</button>{agentReply && <pre style={{ fontSize: "11px", whiteSpace: "pre-wrap", maxHeight: "210px", overflowY: "auto", margin: 0 }}>{agentReply}</pre>}</div>}
    </div>
  );
};
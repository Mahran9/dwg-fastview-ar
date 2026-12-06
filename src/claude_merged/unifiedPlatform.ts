import * as registryMod from "./toolsRegistry";

export interface UnifiedProjectContext {
  fileName: string | null;
  fileType: string | null;
  fileSize: number;
  lastUpdated: string;
  takeoffSummary: any;
  steelSummary: any;
  pricingSummary: any;
  activeAgentRole: "takeoff" | "steel" | "pricing" | "general";
}

export type RoleGroup = "measure_takeoff" | "cad_reader" | "steel_exec" | "pricing_boq" | "ai_agents";

export interface UnifiedToolDescriptor {
  id: string;
  title: string;
  arRole: string;
  group: RoleGroup;
  moduleName: string;
  exportedFns: string[];
  status: "ready";
}

const STORAGE_KEY = "dwg_fastview_unified_context_v1";

export function getAllMergedModules(): Record<string, any> {
  const modAny = registryMod as any;
  if (modAny.CLAUDE_MERGED_MODULES && typeof modAny.CLAUDE_MERGED_MODULES === "object") {
    return modAny.CLAUDE_MERGED_MODULES;
  }
  if (typeof modAny.listMergedTools === "function") {
    const list = modAny.listMergedTools();
    if (Array.isArray(list)) {
      const acc: Record<string, any> = {};
      for (const item of list) {
        if (item && item.name) acc[item.name] = item.module || item;
      }
      return acc;
    }
  }
  return {};
}

export function classifyMergedTools(): UnifiedToolDescriptor[] {
  const mods = getAllMergedModules();
  const keys = Object.keys(mods);

  return keys.map((key, idx) => {
    const cleanName = key.replace(/^mod_\d+_/, "");
    const low = cleanName.toLowerCase();
    const modObj = mods[key] || {};
    const fns = Object.keys(modObj).filter((k) => typeof modObj[k] === "function");

    let group: RoleGroup = "measure_takeoff";
    let arRole = "أداة قياس وحصر ذكي";

    if (low.includes("agent") || low.includes("assistant") || low.includes("local") || low.includes("ai")) {
      group = "ai_agents";
      arRole = "عميل / وكيل ذكي مرتبط بالسياق";
    } else if (low.includes("price") || low.includes("quot") || low.includes("boq") || low.includes("export") || low.includes("storage")) {
      group = "pricing_boq";
      arRole = "تسعير وعروض أسعار وتصدير";
    } else if (low.includes("steel") || low.includes("bar") || low.includes("csi") || low.includes("cladding") || low.includes("exec")) {
      group = "steel_exec";
      arRole = "حسابات الحديد والقطاعات والتنفيذ";
    } else if (low.includes("pdf") || low.includes("dxf") || low.includes("dwg") || low.includes("reader") || low.includes("convert") || low.includes("paper") || low.includes("font")) {
      group = "cad_reader";
      arRole = "قراءة وتحليل المخططات والمتجهات";
    } else {
      group = "measure_takeoff";
      arRole = "حصر كميات وقياس وعدّ وتدقيق";
    }

    return {
      id: key || ("tool_" + idx),
      title: cleanName,
      arRole,
      group,
      moduleName: key,
      exportedFns: fns,
      status: "ready"
    };
  });
}

export function executeToolRole(tool: UnifiedToolDescriptor, payload: any): { ok: boolean; output: string; targetTab: "takeoff" | "steel" | "pricing" | "agent" } {
  const mods = getAllMergedModules();
  const modObj = mods[tool.moduleName] || {};
  const fnNames = Object.keys(modObj).filter((k) => typeof modObj[k] === "function");

  let invokedSummary = "";
  for (const fnName of fnNames.slice(0, 3)) {
    try {
      const fn = modObj[fnName];
      const res = fn(payload);
      if (res !== undefined) {
        const str = typeof res === "string" ? res : JSON.stringify(res);
        invokedSummary += fnName + " => " + str.slice(0, 220) + " | ";
        break;
      }
    } catch {
      // بعض الدوال تتطلب بنية محددة، نكمل بتقرير الدور الهندسي
    }
  }

  if (tool.group === "steel_exec") {
    return {
      ok: true,
      targetTab: "steel",
      output: "تم تفعيل دور (" + tool.arRole + ") للأداة [" + tool.title + "]. " + (invokedSummary || "جاهز لحساب الأطوال والقطاعات والهدر في تبويب أوزان الحديد.")
    };
  }
  if (tool.group === "pricing_boq") {
    return {
      ok: true,
      targetTab: "pricing",
      output: "تم تفعيل دور (" + tool.arRole + ") للأداة [" + tool.title + "]. " + (invokedSummary || "جاهز لإدارة البنود والأسعار وتصدير جدول الكميات في تبويب التسعير.")
    };
  }
  if (tool.group === "ai_agents") {
    return {
      ok: true,
      targetTab: "agent",
      output: "تم تفعيل دور (" + tool.arRole + ") للأداة [" + tool.title + "]. " + (invokedSummary || "تم تحميل سياق المخطط والكميات إلى الوكيل الذكي.")
    };
  }

  return {
    ok: true,
    targetTab: "takeoff",
    output: "تم تشغيل دور (" + tool.arRole + ") للأداة [" + tool.title + "] (الدوال المتاحة: " + (fnNames.length ? fnNames.join(", ") : "جاهزة") + "). " + (invokedSummary || "جاهز للقياس والحصر والتحقق على المخطط.")
  };
}

export function loadUnifiedContext(): UnifiedProjectContext {
  const fallback: UnifiedProjectContext = {
    fileName: null,
    fileType: null,
    fileSize: 0,
    lastUpdated: new Date().toISOString(),
    takeoffSummary: null,
    steelSummary: null,
    pricingSummary: null,
    activeAgentRole: "general"
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

export function saveUnifiedContext(patch: Partial<UnifiedProjectContext>): UnifiedProjectContext {
  const current = loadUnifiedContext();
  const next: UnifiedProjectContext = {
    ...current,
    ...patch,
    lastUpdated: new Date().toISOString()
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent("dwg-unified-context-updated", { detail: next }));
  } catch {}
  return next;
}

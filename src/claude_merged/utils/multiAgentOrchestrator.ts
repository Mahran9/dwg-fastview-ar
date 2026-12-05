export type AgentRoleId = "blueprint-takeoff" | "steel-weights" | "pricing-quotation" | "audit-compliance";

export interface SpecialistAgent {
  id: AgentRoleId;
  label: string;
  specialty: string;
  systemInstruction: string;
}

export const SPECIALIST_AGENTS: SpecialistAgent[] = [
  { id: "blueprint-takeoff", label: "Blueprint & Takeoff Agent", specialty: "Layers, entities, dimensions, areas, and BOQ", systemInstruction: "You are a senior quantity surveyor and CAD/PDF blueprint takeoff specialist. Focus on layers, entities, dimensions, areas, volumes, and structured BOQ quantities." },
  { id: "steel-weights", label: "Steel & Tonnage Agent", specialty: "Rebar/steel weights, tonnage, waste allowance, and specs", systemInstruction: "You are a structural steel and reinforcement weight specialist. Focus on ton/kg calculation, sections/diameters, waste factors, and weight verification." },
  { id: "pricing-quotation", label: "Pricing & Quotation Agent", specialty: "Unit rates, VAT 15%, commercial totals, and quotations", systemInstruction: "You are a construction pricing and quotation specialist. Focus on unit rates, subtotals, 15% VAT, margins, and clear commercial pricing breakdowns." },
  { id: "audit-compliance", label: "Audit & Risk Agent", specialty: "Duplicate detection, missing items, and takeoff verification", systemInstruction: "You are a technical takeoff auditor. Focus on spotting duplicates, missing items, unit mismatches, and potential risks before quoting." },
];

export function getSpecialistAgent(id?: string): SpecialistAgent {
  return SPECIALIST_AGENTS.find((a) => a.id === id) || SPECIALIST_AGENTS[0];
}

export function buildAgentPromptWithContext(roleId: string, userPrompt: string, contextText?: string): string {
  const agent = getSpecialistAgent(roleId);
  const cleanCtx = String(contextText || "").slice(0, 4000);
  return "[" + agent.label + "] " + agent.systemInstruction + "\n\nContext:\n" + cleanCtx + "\n\nRequest:\n" + String(userPrompt || "");
}
export function detectBestAgentRole(prompt: string): AgentRoleId {
  const q = String(prompt || "").toLowerCase();
  if (/audit|duplicate|check|verify|error|risk|تدقيق|مراجع|تكرار|خطا|نقص/.test(q)) return "audit-compliance";
  if (/steel|ton|kg|rebar|weight|beam|حديد|وزن|طن|كيلو|تسليح/.test(q)) return "steel-weights";
  if (/price|quote|quotation|cost|vat|rate|سعر|تسعير|عرض|ضريب|تكلف/.test(q)) return "pricing-quotation";
  return "blueprint-takeoff";
}
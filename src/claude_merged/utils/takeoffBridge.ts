export interface BridgedTakeoffItem {
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  source: string;
}

export function buildItemsFromBlueprint(analysis: any, fallbackPrice = 3200): BridgedTakeoffItem[] {
  if (!analysis || typeof analysis !== "object") return [];
  const out: BridgedTakeoffItem[] = [];
  if (Array.isArray(analysis.counts)) {
    for (const c of analysis.counts) {
      if (c && c.count > 0) {
        out.push({ name: "CAD " + String(c.kind), unit: "item", quantity: Number(c.count) || 1, unitPrice: fallbackPrice, source: analysis.fileName || "blueprint" });
      }
    }
  }
  if (Array.isArray(analysis.layers) && analysis.layers.length > 0) {
    out.push({ name: "Layers (" + analysis.layers.slice(0, 4).join(", ") + ")", unit: "lot", quantity: Number(analysis.layersCount) || analysis.layers.length, unitPrice: fallbackPrice, source: analysis.fileName || "blueprint" });
  }
  return out.slice(0, 12);
}
export interface SteelEstimateResult {
  totalTons: number;
  totalKg: number;
  estimatedCost: number;
  vatAmount: number;
  grandTotal: number;
  matchedWeights: number[];
}

export function estimateSteelAndCost(rawText: string, ratePerTon = 3200, vatRate = 0.15): SteelEstimateResult {
  const text = String(rawText || "");
  const tonMatches = text.match(/\b\d+(?:\.\d+)?\s*(?:ton|tons)\b/gi) || [];
  const kgMatches = text.match(/\b\d+(?:\.\d+)?\s*kg\b/gi) || [];
  const matchedWeights: number[] = [];
  let tons = 0;
  for (const m of tonMatches) {
    const n = parseFloat(m);
    if (!Number.isNaN(n) && n > 0) { tons += n; matchedWeights.push(n); }
  }
  for (const m of kgMatches) {
    const n = parseFloat(m);
    if (!Number.isNaN(n) && n > 0) { const t = n / 1000; tons += t; matchedWeights.push(Number(t.toFixed(3))); }
  }
  const totalTons = Number(tons.toFixed(3));
  const totalKg = Math.round(totalTons * 1000);
  const estimatedCost = Number((totalTons * ratePerTon).toFixed(2));
  const vatAmount = Number((estimatedCost * vatRate).toFixed(2));
  const grandTotal = Number((estimatedCost + vatAmount).toFixed(2));
  return { totalTons, totalKg, estimatedCost, vatAmount, grandTotal, matchedWeights: matchedWeights.slice(0, 25) };
}
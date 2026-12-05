export interface DimensionSummary {
  linearCount: number;
  areaCount: number;
  volumeCount: number;
  totalAreaM2: number;
  totalVolumeM3: number;
  topDimensions: string[];
}

export function readDimensionsAndAreas(rawText: string): DimensionSummary {
  const text = String(rawText || "");
  const linear = text.match(/\b\d+(?:\.\d+)?\s*(?:mm|cm|m)\b/gi) || [];
  const areas = text.match(/\b\d+(?:\.\d+)?\s*m2\b/gi) || [];
  const volumes = text.match(/\b\d+(?:\.\d+)?\s*m3\b/gi) || [];
  let totalAreaM2 = 0;
  for (const x of areas) { const n = parseFloat(x); if (!Number.isNaN(n)) totalAreaM2 += n; }
  let totalVolumeM3 = 0;
  for (const x of volumes) { const n = parseFloat(x); if (!Number.isNaN(n)) totalVolumeM3 += n; }
  const freq = new Map<string, number>();
  for (const item of [...areas, ...volumes, ...linear]) { const k = item.trim(); freq.set(k, (freq.get(k) || 0) + 1); }
  const topDimensions = Array.from(freq.entries()).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, c]) => c > 1 ? k + " (" + c + "x)" : k);
  return { linearCount: linear.length, areaCount: areas.length, volumeCount: volumes.length, totalAreaM2: Number(totalAreaM2.toFixed(2)), totalVolumeM3: Number(totalVolumeM3.toFixed(2)), topDimensions };
}
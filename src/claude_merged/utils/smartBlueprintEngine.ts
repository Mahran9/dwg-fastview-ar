export function analyzeSmartBlueprint(fileName: string, rawText: string) {
  const text = String(rawText || "");
  const layers = Array.from(new Set((text.match(/\b8\s*\r?\n([^\r\n]+)/g) || []).map((x) => x.replace(/^\s*8\s*\r?\n/, "").trim()).filter(Boolean))).slice(0, 25);
  const dims = Array.from(new Set((text.match(/\b\d+(?:\.\d+)?\s*(?:mm|cm|m|kg|ton|tons|m2|m3)\b/gi) || []))).slice(0, 30);
  const entityKinds = ["LINE", "LWPOLYLINE", "POLYLINE", "CIRCLE", "ARC", "TEXT", "MTEXT", "INSERT"];
  const counts = entityKinds.map((k) => ({ kind: k, count: (text.match(new RegExp("\\b" + k + "\\b", "g")) || []).length })).filter((x) => x.count > 0);
  const potentialDuplicates = Math.max(0, counts.reduce((acc, x) => acc + x.count, 0) - new Set(text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)).size);
  return { fileName, layersCount: layers.length, layers, counts, dimensionsCount: dims.length, dimensions: dims, potentialDuplicates };
}
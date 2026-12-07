/**
 * CAD drawing style: the AutoCAD Color Index (all 256 entries), DWG lineweight codes and standard linetypes.
 * Generic for every drawing; nothing here depends on a particular file.
 */

/** ACI 1–255 as #rrggbb. 10–249 follow AutoCAD's hue / value / half-saturation pattern; 250–255 are greys. */
const ACI: string[] = (() => {
  const hex = (r: number, g: number, b: number) =>
    `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.floor(v))).toString(16).padStart(2, "0")).join("")}`;
  const out: string[] = new Array(256).fill("#ffffff");
  const base = ["#000000", "#ff0000", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#ff00ff", "#ffffff", "#808080", "#c0c0c0"];
  base.forEach((c, i) => { out[i] = c; });
  const values = [255, 165, 127, 76, 38];
  for (let i = 10; i < 250; i++) {
    const hue = (Math.floor(i / 10) - 1) * 15;
    const k = i % 10;
    const v = values[Math.floor(k / 2)];
    const min = k % 2 === 1 ? v / 2 : 0;
    const h = (hue % 360) / 60;
    const sector = Math.floor(h);
    const f = h - sector;
    const rise = min + (v - min) * f;
    const fall = min + (v - min) * (1 - f);
    const rgb: [number, number, number][] = [
      [v, rise, min], [fall, v, min], [min, v, rise], [min, fall, v], [rise, min, v], [v, min, fall],
    ];
    const [r, g, b] = rgb[sector % 6];
    out[i] = hex(r, g, b);
  }
  [51, 80, 105, 130, 190, 255].forEach((g, j) => { out[250 + j] = hex(g, g, g); });
  return out;
})();

/** #rrggbb of an ACI index (1–255). 0 (ByBlock) and 256 (ByLayer) are resolved by the caller. */
export function aciToHex(index: number): string {
  const i = Math.abs(Math.round(Number(index) || 7));
  return ACI[i >= 1 && i <= 255 ? i : 7];
}

/** #rrggbb of a 24-bit true colour number. */
export function trueColorToHex(rgb: number): string {
  return `#${(Math.max(0, Math.floor(rgb)) & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** The nearest ACI entry to a colour (for writing DXF files read by older programs). */
export function hexToNearestAci(hexColor: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hexColor || "");
  if (!m) return 7;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  let best = 7, bestD = Infinity;
  for (let i = 1; i < 256; i++) {
    const q = parseInt(ACI[i].slice(1), 16);
    const d = (((q >> 16) & 255) - r) ** 2 + (((q >> 8) & 255) - g) ** 2 + ((q & 255) - b) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** DWG stores a lineweight as an index; DXF stores hundredths of a millimetre (-1 ByLayer, -2 ByBlock, -3 Default). */
const DWG_LWEIGHT = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
export function dwgLineweightToDxf(index: number | undefined): number {
  if (typeof index !== "number" || !Number.isFinite(index)) return -1;
  if (index === 29) return -1;
  if (index === 30) return -2;
  if (index === 31) return -3;
  return DWG_LWEIGHT[index] ?? -3;
}

/** The standard lineweights a person can pick (hundredths of a millimetre). */
export const STANDARD_LINEWEIGHTS = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];

/** Dash patterns (drawing units at LTSCALE 1; negative = gap) of the common acad.lin linetypes, used when a file
 *  names a linetype without defining it. */
export const STANDARD_LINETYPES: Record<string, number[]> = {
  DASHED: [0.5, -0.25],
  DASHED2: [0.25, -0.125],
  DASHEDX2: [1.0, -0.5],
  HIDDEN: [0.25, -0.125],
  HIDDEN2: [0.125, -0.0625],
  HIDDENX2: [0.5, -0.25],
  CENTER: [1.25, -0.25, 0.25, -0.25],
  CENTER2: [0.75, -0.125, 0.125, -0.125],
  CENTERX2: [2.5, -0.5, 0.5, -0.5],
  DOT: [0, -0.25],
  DOT2: [0, -0.125],
  DOTX2: [0, -0.5],
  DASHDOT: [0.5, -0.25, 0, -0.25],
  DASHDOT2: [0.25, -0.125, 0, -0.125],
  DASHDOTX2: [1.0, -0.5, 0, -0.5],
  PHANTOM: [1.25, -0.25, 0.25, -0.25, 0.25, -0.25],
  PHANTOM2: [0.625, -0.125, 0.125, -0.125, 0.125, -0.125],
  DIVIDE: [0.5, -0.25, 0, -0.25, 0, -0.25],
  BORDER: [0.5, -0.25, 0.5, -0.25, 0, -0.25],
  ACAD_ISO02W100: [12, -3],
  ACAD_ISO03W100: [12, -18],
  ACAD_ISO04W100: [24, -3, 0.5, -3],
  ACAD_ISO10W100: [12, -3, 0.5, -3],
};

/** Whether a linetype name means a continuous line. */
export function isContinuous(name: string | undefined): boolean {
  const n = String(name || "").trim().toUpperCase();
  return !n || n === "CONTINUOUS" || n === "BYLAYER" || n === "BYBLOCK" || n === "SOLID";
}

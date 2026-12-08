import type { CadCatalogEntry } from "./toolCatalog";

export const EXTENDED_CAD_TOOLS: CadCatalogEntry[] = [
  { id: "beam_steel", code: "SBEAM", group: "structural", en: "Steel Beam", ar: "\u0643\u0645\u0631\u0629 \u062d\u062f\u064a\u062f\u064a\u0629", shortcut: "SB" },
  { id: "column_steel", code: "SCOL", group: "structural", en: "Steel Column", ar: "\u0639\u0645\u0648\u062f \u062d\u062f\u064a\u062f\u064a", shortcut: "SCOL" },
  { id: "truss_gen", code: "TRUSS", group: "structural", en: "Truss Generator", ar: "\u062a\u0648\u0644\u064a\u062f \u062c\u0645\u0644\u0648\u0646", shortcut: "TRG" },
  { id: "purlin_layout", code: "PURLIN", group: "structural", en: "Purlin Spacing", ar: "\u062a\u0648\u0632\u064a\u0639 \u0645\u062f\u0627\u062f\u0627\u062a", shortcut: "PUR" },
  { id: "base_plate", code: "BPLATE", group: "structural", en: "Base Plate & Bolts", ar: "\u0644\u0648\u062d\u0629 \u0642\u0627\u0639\u062f\u0629 \u0648\u0645\u0631\u0627\u0628\u0637", shortcut: "BP" },
  { id: "wall_double", code: "DWALL", group: "blocks", en: "Double Wall", ar: "\u062c\u062f\u0627\u0631 \u0645\u0632\u062f\u0648\u062c", shortcut: "DW" },
  { id: "door_swing", code: "DOOR", group: "blocks", en: "Door Symbol", ar: "\u0631\u0645\u0632 \u0628\u0627\u0628", shortcut: "DR" },
  { id: "window_unit", code: "WIN", group: "blocks", en: "Window Symbol", ar: "\u0631\u0645\u0632 \u0646\u0627\u0641\u0630\u0629", shortcut: "WN" },
  { id: "stair_flight", code: "STAIR", group: "blocks", en: "Stair Flight", ar: "\u062f\u0631\u062c / \u0633\u0644\u0645", shortcut: "ST" },
  { id: "title_block_a1", code: "TBLK", group: "export", en: "Title Block Frame", ar: "\u0625\u0637\u0627\u0631 \u0644\u0648\u062d\u0629 \u0648\u0639\u0646\u0648\u0627\u0646", shortcut: "TB" }
];

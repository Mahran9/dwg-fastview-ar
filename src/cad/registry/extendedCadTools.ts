import type { CadCatalogEntry } from "./toolCatalog";

export const EXTENDED_CAD_TOOLS: CadCatalogEntry[] = [
  { id: "beam_steel", code: "SBEAM", group: "structural", en: "Steel Beam", ar: "كمرة حديدية", shortcut: "SB" },
  { id: "column_steel", code: "SCOL", group: "structural", en: "Steel Column", ar: "عمود حديدي", shortcut: "SCOL" },
  { id: "truss_gen", code: "TRUSS", group: "structural", en: "Truss Generator", ar: "توليد جملون", shortcut: "TRG" },
  { id: "purlin_layout", code: "PURLIN", group: "structural", en: "Purlin Spacing", ar: "توزيع مدادات", shortcut: "PUR" },
  { id: "base_plate", code: "BPLATE", group: "structural", en: "Base Plate & Bolts", ar: "لوحة قاعدة ومرابط", shortcut: "BP" },
  { id: "wall_double", code: "DWALL", group: "blocks", en: "Double Wall", ar: "جدار مزدوج", shortcut: "DW" },
  { id: "door_swing", code: "DOOR", group: "blocks", en: "Door Symbol", ar: "رمز باب", shortcut: "DR" },
  { id: "window_unit", code: "WIN", group: "blocks", en: "Window Symbol", ar: "رمز نافذة", shortcut: "WN" },
  { id: "stair_flight", code: "STAIR", group: "blocks", en: "Stair Flight", ar: "درج / سلم", shortcut: "ST" },
  { id: "title_block_a1", code: "TBLK", group: "export", en: "Title Block Frame", ar: "إطار لوحة وعنوان", shortcut: "TB" }
];

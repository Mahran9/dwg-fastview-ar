export type CadTextDirection = "ltr" | "rtl";

const letter = /\p{Letter}/u;
const rightToLeftScript = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;

/** Base direction for Arabic/Hebrew and Latin labels without an explicit DXF override. */
export function cadTextDirection(text: string): CadTextDirection {
  for (const character of text) {
    if (character === "\u200e") return "ltr";
    if (character === "\u200f" || character === "\u061c") return "rtl";
    if (letter.test(character)) return rightToLeftScript.test(character) ? "rtl" : "ltr";
  }
  return "ltr";
}

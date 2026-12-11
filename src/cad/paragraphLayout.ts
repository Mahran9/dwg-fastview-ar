import { cadTextDirection } from "../utils/cad/cadTextDirection.ts";

export const paragraphFont = "Segoe UI, Tahoma, Arial, sans-serif";
const clusters = new Intl.Segmenter(undefined,{granularity:"grapheme"});
let context: CanvasRenderingContext2D | null;
function measureEm(value:string) {
  if (!context) {
    context = document.createElement("canvas").getContext("2d")!;
    context.font = "100px " + paragraphFont;
  }
  return context.measureText(value).width / 100;
}

// Keep paragraph direction across soft wraps, including rows starting with a number.
export function paragraphRows(text:string, widthEm:number, measure=measureEm) {
  return text.split("\n").flatMap((paragraph, index)=>{
    const direction = cadTextDirection(paragraph);
    const rows:string[]=[];
    let line="";
    for (const token of paragraph.match(/\s+|\S+/gu) ?? []) {
      if (line && measure(line+token)>widthEm && token.trim()) {
        rows.push(line);
        line="";
      }
      if (!token.trim() || measure(token)<=widthEm) line+=token;
      else {
        for (const {segment} of clusters.segment(token)) {
          if (line && measure(line+segment)>widthEm) {
            rows.push(line);
            line="";
          }
          line+=segment;
        }
      }
    }
    rows.push(line);
    return rows.map(value=>({value,direction,paragraph:index}));
  });
}

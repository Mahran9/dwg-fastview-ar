import { cadTextDirection } from "../utils/cad/cadTextDirection.ts";

export const paragraphFont = "Segoe UI, Tahoma, Arial, Noto Sans Arabic, sans-serif";
const clusters = new Intl.Segmenter(undefined,{granularity:"grapheme"});
let context: CanvasRenderingContext2D | null;
function measureEm(value:string) {
  if (!context) {
    context = document.createElement("canvas").getContext("2d")!;
    context.font = "100px " + paragraphFont;
  }
  return context.measureText(value).width / 100;
}

// Targeted UAX #14 rules for CAD labels. Emergency breaks never detach a
// combining mark, split numeric punctuation or break a glued measurement.
const glue=/[\u00a0\u202f\u2060\ufeff\u2011]/u;
const opens=/[(\[{«‹]$/u;
const closes=/^[)\]}»›،؛؟!?:;,.%٪…]/u;
function units(token:string) {
  const result:string[]=[];
  for (const {segment} of clusters.segment(token)) {
    const prior=result.at(-1);
    if (prior && (opens.test(prior) || closes.test(segment) ||
      (/\p{N}[.,٫٬]$/u.test(prior) && /^\p{N}/u.test(segment)) || /^[٫٬]/u.test(segment))) {
      result[result.length-1]+=segment;
    } else result.push(segment);
  }
  return result;
}

// Extend a native deletion to complete graphemes without replacing the
// browser's bidi navigation, composition or undo handling.
export function deletionRange(text:string,start:number,end:number,backward:boolean) {
  const parts=clusters.segment(text);
  const from=parts.containing(start===end && backward ? start-1 : start);
  const to=parts.containing(start===end && !backward ? end : end-1);
  return from && to ? [from.index,to.index+to.segment.length] as const : null;
}

// Keep paragraph direction across soft wraps, including rows starting with a number.
export function paragraphRows(text:string, widthEm:number, measure=measureEm) {
  const cache=new Map<string,number>();
  const fits=(value:string)=>{
    let width=cache.get(value);
    if (width===undefined) {
      width=measure(value);
      if (value.length<128 && cache.size<512) cache.set(value,width);
    }
    return width<=widthEm;
  };
  return text.split("\n").flatMap((paragraph, index)=>{
    const direction = cadTextDirection(paragraph);
    const rows:string[]=[];
    let line="";
    for (const token of paragraph.match(/[ \t]+|[^ \t]+/gu) ?? []) {
      if (/^[ \t]/.test(token)) { line+=token; continue; }
      const joined=opens.test(line.trimEnd()) || closes.test(token);
      if (line && !joined && !fits(line+token)) {
        rows.push(line);
        line="";
      }
      if (glue.test(token) || fits(token)) line+=token;
      else {
        for (const segment of units(token)) {
          if (line && !opens.test(line.trimEnd()) && !closes.test(segment) && !fits(line+segment)) {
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

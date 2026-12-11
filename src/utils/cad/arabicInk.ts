import {create} from "fontkit";
import fontUrl from "@expo-google-fonts/noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf?url";
import {numbers,decimal} from "./vectorPlot.ts";

type Command={command:string;args:number[]};
type Face={unitsPerEm:number;layout:(s:string,features:string[],script:string,language:string,direction:string)=>{
  advanceWidth:number;glyphs:{id:number;path:{commands:Command[]}}[];
  positions:{xOffset:number;yOffset:number;xAdvance:number}[];
}};
let face:Face|undefined;
export async function loadFace(){
  if(face)return face;
  const response=await fetch(fontUrl,{signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error("CAD font unavailable");
  const font=create(new Uint8Array(await response.arrayBuffer())) as Face;
  if(font.unitsPerEm!==1000)throw Error("Unexpected CAD font");
  return face=font;
}

// TrueType quadratic contours converted exactly to cubic Béziers.
export function outline(commands:Command[],dx:number,dy:number){
  const ops:string[]=[];
  let x=0,y=0;
  const pt=(a:number,b:number)=>numbers(Math.round((dx+a)*100)/100,Math.round((dy+b)*100)/100);
  for(const {command,args:[a,b,c,d]} of commands){
    if(command==="closePath"){ops.push("h");continue}
    if(command==="quadraticCurveTo"){
      ops.push(pt((x+2*a)/3,(y+2*b)/3)+" "+pt((c+2*a)/3,(d+2*b)/3)+" "+pt(c,d)+" c");
      x=c;y=d;
    }else{
      if(command!=="moveTo" && command!=="lineTo")throw Error("Unsupported contour");
      ops.push(pt(a,b)+(command==="moveTo"?" m":" l"));
      x=a;y=b;
    }
  }
  return ops.join("\n");
}

export type VectorLabel={text:string;transform:string;parts:{unicode:string;width:number;ink:string}[]};
export function shapeLabel(node:SVGTextElement,font:Face,runs:string[],mono:boolean):VectorLabel|null{
  const text=node.textContent??"",fill=node.getAttribute("fill")??"";
  const size=Number(node.getAttribute("font-size")),y=Number(node.getAttribute("y"));
  const paragraph=node.hasAttribute("data-paragraph");
  if((!paragraph && !/[ء-ي]/u.test(text)) || !/^[ء-يً-ٰٟ A-Za-z0-9٠-٩-]+$/u.test(text) ||
     text.length>96 || node.getNumberOfChars()!==text.length || !/^#[a-f\d]{6}$/i.test(fill) ||
     !(size>0) || !Number.isFinite(y) || !(paragraph || node.hasAttribute("data-single-text")))return null;
  const box=node.getBBox(),unit=1000/size;
  const transformList=(paragraph?(node.parentElement as unknown as SVGGElement):node).transform.baseVal;
  const m=transformList.numberOfItems===1?transformList.getItem(0).matrix:null;
  if(!m || !box.width)return null;
  const [r,g,b]=[1,3,5].map(i=>parseInt(fill.slice(i,i+2),16)/255);
  const color=mono?decimal(.2126*r+.7152*g+.0722*b)+" g":numbers(r,g,b)+" rg";
  const origin=new DOMPoint(box.x,y).matrixTransform(m);
  const transform=color+" "+numbers(size*m.a,size*m.b,-size*m.c,-size*m.d,origin.x,origin.y)+" cm";
  let offset=0,advance=0;
  const parts:VectorLabel["parts"]=[];
  for(const unicode of runs){
    const source=text.slice(offset,offset+unicode.length);
    if(offset && /[ء-يً-ٰٟ]/u.test(text[offset-1]) && /^[ء-يً-ٰٟ]/u.test(source))return null;
    const ink:string[]=[];
    for(const word of source.matchAll(/[^ ]+/gu)){
      const value=word[0],rtl=/^[ء-يً-ٰٟ]+$/u.test(value);
      if(!rtl && !/^(?:[A-Za-z0-9-]+|[٠-٩]+)$/u.test(value))return null;
      let left=Infinity,right=-Infinity;
      for(let i=0;i<value.length;i++){
        const rect=node.getExtentOfChar(offset+word.index+i);
        left=Math.min(left,rect.x);right=Math.max(right,rect.x+rect.width);
      }
      const run=font.layout(value,[],rtl?"arab":"latn",rtl?"ARA ":"ENG ",rtl?"rtl":"ltr");
      const stretch=(right-left)*unit/run.advanceWidth;
      if(!(stretch>=.65 && stretch<=1.45))return null;
      ink.push("q "+numbers(stretch,0,0,1,(left-box.x)*unit-advance,0)+" cm");
      let pen=0;
      for(const [i,glyph] of run.glyphs.entries()){
        if(!glyph.id || !glyph.path.commands.length)return null;
        const pos=run.positions[i];
        ink.push(outline(glyph.path.commands,pen+pos.xOffset,pos.yOffset)+" f");
        pen+=pos.xAdvance;
      }
      ink.push("Q");
    }
    const width=Math.max(1,Math.round(box.width*unit*unicode.length/text.length));
    parts.push({unicode,width,ink:ink.join("\n")});
    advance+=width;offset+=unicode.length;
  }
  return {text,transform,parts};
}

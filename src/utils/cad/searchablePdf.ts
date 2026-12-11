// The painted page and the Unicode selection layer share the same SVG coordinates.
export type PdfLabel = {text:string; x:number; y:number; width:number; height:number; angle:number;
  spans?: {left:number; width:number}[]};
const hex = (n:number) => n.toString(16).padStart(2,"0");
function utf16(value:string) {
  let result = "";
  for (let i=0; i<value.length; i++) result += value.charCodeAt(i).toString(16).padStart(4,"0");
  return result;
}
const number = (value:number) => value.toFixed(5);

// PDF readers apply bidi ordering to extracted visual runs. Keep Latin and
// numeric runs independent, including Arabic-Indic digits. ActualText carries
// the complete logical source for readers that support marked content.
export function selectionRuns(text:string) {
  const word = /[\u0620-\u065f\u066e-\u06d3\u06fa-\u06fc\u0591-\u05f4]+/u.source;
  // Keep a trailing identifier and its digits together. Multiple numeric
  // groups need separate spans so readers do not swap them in mixed labels.
  const digits = /[٠-٩]+[^٠-٩]+[٠-٩]+/u.test(text) ? "|[٠-٩]+" : "";
  const parts = text.split(new RegExp(`(${word}(?: +${word})*${digits})`, "u"));
  return parts.flatMap((part,i) => {
    const chars = Array.from(part);
    const runs:string[] = [];
    for (let j=0;j<chars.length;j+=48) {
      const chunk=chars.slice(j,j+48);
      if (i % 2 && !/^[٠-٩]/u.test(part)) chunk.reverse();
      runs.push(chunk.join(""));
    }
    return runs;
  });
}

import type {VectorLabel} from "./arabicInk.ts";
import {numbers} from "./vectorPlot.ts";
import {deflate,splitInk,paintSvg,maskedInk,type InkLayer} from "./plotLayers.ts";

export async function makePlotPdf(width:number,height:number,rgb:Uint8Array<ArrayBuffer>,labels:PdfLabel[],layout?:import("../../cad/plotLayout").PlotLayout,foreground="",layers:InkLayer[]=[],vectors:VectorLabel[]=[]) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width<=0 || height<=0 || rgb.length!==width*height*3) throw Error("Invalid page");
  const compressed = await deflate(rgb);
  const objects:Blob[] = [];
  const add = (...parts:BlobPart[]) => objects.push(new Blob(parts));
  const stream = (data:string|ArrayBuffer,extra="") => add(`<<${extra} /Length ${typeof data==="string"?data.length:data.byteLength}>>\nstream\n`,data,"\nendstream");
  const mm = 72/25.4;
  const [pw,ph] = (layout?[layout.pageW,layout.pageH]:width>=height ? [297,210] : [210,297]).map(v=>v*mm);
  const scale = layout ? layout.width*mm/width : Math.min((pw-16.5*mm)/width,(ph-16.5*mm)/height);
  const left = layout?layout.left*mm:(pw-width*scale)/2, top = ph-(layout?.top??8)*mm;
  const imageHeight=layout?layout.height*mm:height*scale;
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  add(""); // page references the fonts collected below
  stream(compressed,` /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`);
  const resources=layers.map(({width,height,rgb,alpha},index)=>{
    const spec=` /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 /Filter /FlateDecode`;
    const mask=stream(alpha,spec+" /ColorSpace /DeviceGray");
    const image=stream(rgb,spec+" /ColorSpace /DeviceRGB /SMask "+mask+" 0 R");
    return "/Ink"+index+" "+image+" 0 R";
  });
  const visibleFonts:string[]=[];
  for(const [index,row] of vectors.entries()){
    const token="@CAD"+index+"@";
    if(!foreground.includes(token))continue;
    const procs:string[]=[],widths:number[]=[],mappings:string[]=[];
    for(const [i,part] of row.parts.entries()){
      const body=new TextEncoder().encode(part.width+" 0 d0\n"+part.ink);
      const ref=stream(await deflate(body)," /Filter /FlateDecode");
      procs.push("/v"+i+" "+ref+" 0 R");
      widths.push(part.width);
      mappings.push("<"+hex(i+1)+"> <"+utf16(part.unicode)+">");
    }
    const map=stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /CADArabic def /CMapType 2 def
1 begincodespacerange <01> <ff> endcodespacerange
${mappings.length} beginbfchar
${mappings.join("\n")}
endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`);
    const ref=add(`<< /Type /Font /Subtype /Type3 /Name /NotoCAD${index} /FontBBox [-150000 -3000 150000 3000]
/FontMatrix [.001 0 0 .001 0 0] /CharProcs << ${procs.join(" ")} >> /Resources << >>
/Encoding << /Type /Encoding /Differences [1 ${widths.map((_,i)=>"/v"+i).join(" ")}] >>
/FirstChar 1 /LastChar ${widths.length} /Widths [${widths.join(" ")}] /ToUnicode ${map} 0 R >>`);
    visibleFonts.push("/NotoCAD"+index+" "+ref+" 0 R");
    // Separate bidi runs without nesting glyphs inside another ActualText scope.
    foreground=foreground.replace(token,`q ${row.transform} /Span << /ActualText <feff${utf16(row.text)}> >> BDC BT /NotoCAD${index} 1 Tf ${widths.map((_,i)=>"<"+hex(i+1)+"> Tj").join(" /Span BMC EMC ")} ET EMC Q`);
  }
  const glyphs = new Map<number,number>();
  const content = [`q ${width*scale} 0 0 ${imageHeight} ${left} ${top-imageHeight} cm /Plot Do Q`];
  if(foreground)content.push("q "+numbers(left,top-imageHeight,width*scale,imageHeight)+" re W n "+
    numbers(mm,0,0,-mm,left,top)+" cm 4 M\n"+foreground+"\nQ");
  const fonts:string[] = [];
  const codes = new Map<string,{id:number;run:string;units:number}>();
  function flush() {
    if (!codes.size) return;
    const entries = Array.from(codes.values());
    const mappings = entries.map(({run,id})=>`<${hex(id)}> <${utf16(run)}>`).join("\n");
    const widths = entries.map(e=>e.units);
    const procedures = Array.from(new Set(widths), units=>{
      if (!glyphs.has(units)) glyphs.set(units,stream(`${units} 0 d0`));
      return `/g${units} ${glyphs.get(units)} 0 R`;
    });
    const cmap = stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /CADUnicode def /CMapType 2 def
1 begincodespacerange <01> <ff> endcodespacerange
${codes.size} beginbfchar
${mappings}
endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`);
    const font = add(`<< /Type /Font /Subtype /Type3 /Name /F${fonts.length} /FontBBox [0 -200 ${Math.max(...widths)} 800]
/FontMatrix [.001 0 0 .001 0 0] /CharProcs << ${procedures.join(" ")} >> /Resources << >>
/Encoding << /Type /Encoding /Differences [1 ${widths.map(w=>"/g"+w).join(" ")}] >>
/FirstChar 1 /LastChar ${codes.size} /Widths [${widths.join(" ")}] /ToUnicode ${cmap} 0 R >>`);
    fonts.push(`/F${fonts.length} ${font} 0 R`);
    codes.clear();
  }
  for (const label of labels) {
    const {text,x,y,width:w,height:h,angle} = label;
    if (!text.trim() || ![x,y,w,h,angle].every(Number.isFinite) || w<=0 || h<=0) continue;
    const cos=Math.cos(angle),sin=Math.sin(angle);
    let at=0;
    content.push(`/Span << /ActualText <feff${utf16(text)}> >> BDC BT 3 Tr`);
    for (const [i,run] of selectionRuns(text).entries()) {
      if (codes.size===100) flush();
      const advance=w*run.length/text.length;
      const span=label.spans?.[i];
      const start=span?.left ?? at, length=span?.width || advance;
      // Vary glyph advances instead of stretching the rotation matrix per run.
      const units=Math.max(1,Math.round(1000*length/h));
      const key=units+":"+run;
      if (!codes.has(key)) codes.set(key,{id:codes.size+1,run,units});
      const matrix=[cos*h,-sin*h,sin*h,cos*h].map(n=>number(n*scale));
      content.push(`/Span BMC /F${fonts.length} 1 Tf ${matrix.join(" ")} ${number(left+(x+start*cos)*scale)} ${number(top-(y+start*sin)*scale)} Tm <${hex(codes.get(key)!.id)}> Tj EMC`);
      at+=advance;
    }
    content.push("ET EMC");
  }
  flush();
  const contents=stream(content.join("\n"));
  objects[2]=new Blob([`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /Font << ${fonts.join(" ")} ${visibleFonts.join(" ")} >> /XObject << /Plot 4 0 R ${resources.join(" ")} >> >> /Contents ${contents} 0 R >>`]);
  const output:BlobPart[]=["%PDF-1.7\n"];
  let offset=9;
  const offsets=["0000000000 65535 f "];
  objects.forEach((object,i)=>{
    offsets.push(String(offset).padStart(10,"0")+" 00000 n ");
    const body=new Blob([`${i+1} 0 obj\n`,object,"\nendobj\n"]);
    output.push(body); offset+=body.size;
  });
  output.push(`xref\n0 ${offsets.length}\n${offsets.join("\n")}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`);
  return new Blob(output,{type:"application/pdf"});
}

export async function renderSearchableSheet(sheet:HTMLElement,layout:import("../../cad/plotLayout").PlotLayout) {
  const frame = sheet.getBoundingClientRect();
  const ratio = 3508 / Math.max(frame.width,frame.height);
  const canvas = document.createElement("canvas");
  const width = canvas.width = Math.max(1,Math.round(frame.width*ratio));
  const height = canvas.height = Math.max(1,Math.round(frame.height*ratio));
  const context = canvas.getContext("2d",{alpha:false})!;
  context.fillStyle="#fff";
  context.fillRect(0,0,width,height);
  if(sheet.style.filter)context.filter=sheet.style.filter;
  const layers:InkLayer[]=[];
  let foreground="";
  const labels:PdfLabel[]=[];
  const vectors:VectorLabel[]=[];
  const converted=new Set<PdfLabel>();
  for (const plane of sheet.querySelectorAll<HTMLImageElement|SVGSVGElement>(":scope > img,:scope > svg")) {
    const rect = plane.getBoundingClientRect();
    const x=(rect.left-frame.left)*ratio, y=(rect.top-frame.top)*ratio;
    const w=rect.width*ratio, h=rect.height*ratio;
    // The nodes live in a print iframe and therefore have a different Window.
    if (plane.localName==="img") {
      context.drawImage(plane as HTMLImageElement,x,y,w,h);
      continue;
    }
    const candidates=new Map<SVGTextElement,PdfLabel>();
    for (const node of plane.querySelectorAll<SVGTextElement>("text")) {
      const matrix=node.getScreenCTM();
      if (!matrix || !node.textContent) continue;
      const bounds=node.getBoundingClientRect();
      if((layout.clipped || layout.partial) && (bounds.left<frame.left-.1 || bounds.top<frame.top-.1 || bounds.right>frame.right+.1 || bounds.bottom>frame.bottom+.1)) continue;
      const box=node.getBBox();
      const base=new DOMPoint(box.x,box.y+box.height*.8).matrixTransform(matrix);
      // Mixed RTL/LTR runs need their visual positions, not their logical offsets.
      const sx=Math.hypot(matrix.a,matrix.b)*ratio;
      let offset=0;
      // Keep the selection advances contiguous within an MTEXT row. Jumping
      // between visual bidi positions can create spurious line breaks in PDF.js.
      const spans=!node.hasAttribute("data-mtext") && node.getNumberOfChars()===node.textContent.length && node.textContent.length<=4096
        ? selectionRuns(node.textContent).map(run=>{
          let min=Infinity,max=-Infinity;
          for (const end=offset+run.length;offset<end;offset++) {
            const bounds=node.getExtentOfChar(offset);
            min=Math.min(min,bounds.x);
            max=Math.max(max,bounds.x+bounds.width);
          }
          return {left:(min-box.x)*sx,width:(max-min)*sx};
        }) : undefined;
      labels.push({text:node.textContent,spans,x:(base.x-frame.left)*ratio,y:(base.y-frame.top)*ratio,
        width:box.width*Math.hypot(matrix.a,matrix.b)*ratio,height:box.height*Math.hypot(matrix.c,matrix.d)*ratio,
        angle:Math.atan2(matrix.b,matrix.a)});
      if(node.hasAttribute("data-paragraph") || (node.hasAttribute("data-single-text") && /[ء-ي]/u.test(node.textContent)))candidates.set(node,labels[labels.length-1]);
    }
    const svg=plane.cloneNode(true) as SVGSVGElement;
    // Rasterize only the visible viewport, even for large fixed-scale drawings.
    const v=plane as SVGSVGElement;
    const box=v.viewBox.baseVal;
    if(!(w>0 && h>0 && box.width>0 && box.height>0)) throw Error("Invalid plot viewport");
    svg.setAttribute("viewBox",[box.x-x*box.width/w,box.y-y*box.height/h,width*box.width/w,height*box.height/h].join(" "));
    svg.setAttribute("preserveAspectRatio","none");
    svg.setAttribute("width",String(width));
    svg.setAttribute("height",String(height));
    if(plane===sheet.lastElementChild){
      const commands=new Map<Element,string>();
      const pairs=new Map<Element,PdfLabel[]>();
      if(candidates.size && svg.hasAttribute("data-native-plot")){
        try{
          const {loadFace,shapeLabel}=await import("./arabicInk.ts");
          const font=await loadFace();
          const copies=Array.from(svg.children);
          let remaining=4096;
          for(const [i,element] of Array.from(plane.children).entries()){
            if(!remaining || vectors.length>=128)break;
            const nodes=element.localName==="text"?[element]:element.localName==="g" &&
              element.firstElementChild?.hasAttribute("data-paragraph")?Array.from(element.children):[];
            const lines=nodes.filter(n=>n.textContent?.trim());
            if(!lines.length || lines.length+vectors.length>128)continue;
            const rows:VectorLabel[]=[],sources:PdfLabel[]=[];
            let cost=0;
            for(const line of lines){
              const node=line as SVGTextElement;
              const label=candidates.get(node);
              if(!label || cost+label.text.length>remaining)break;
              const row=shapeLabel(node,font,selectionRuns(label.text),!!sheet.style.filter);
              if(!row)break;
              rows.push(row);sources.push(label);cost+=label.text.length;
            }
            // Keep an entire clipped or unsupported paragraph in the original SVG.
            if(rows.length!==lines.length)continue;
            commands.set(copies[i],rows.map((_,j)=>"@CAD"+(vectors.length+j)+"@").join("\n"));
            pairs.set(copies[i],sources);
            vectors.push(...rows);
            remaining-=cost;
          }
        }catch{commands.clear();pairs.clear()} // Preserve SVG ink and Unicode on unavailable fonts.
      }
      const runs=splitInk(svg,!!sheet.style.filter,commands);
      for(const [node,group] of pairs)if(!node.parentNode)group.forEach(label=>converted.add(label));
      if(runs.length){
        const expanded=v.classList.contains("expanded-drawing");
        const sx=(expanded?layout.fullW:w*layout.width/(frame.width*ratio))/box.width;
        const sy=(expanded?layout.fullH:h*layout.height/(frame.height*ratio))/box.height;
        const dx=expanded?layout.offsetX:x*layout.width/(frame.width*ratio);
        const dy=expanded?layout.offsetY:y*layout.height/(frame.height*ratio);
        const transform=numbers(sx,0,0,sy,dx-box.x*sx,dy-box.y*sy);
        const commands:string[]=[];
        let scratch:CanvasRenderingContext2D|undefined;
        for(const run of runs){
          if(typeof run==="string"){
            commands.push("q "+transform+" cm\n"+run+"\nQ");
            continue;
          }
          if(!scratch){
            const layer=document.createElement("canvas");
            layer.width=width;layer.height=height;
            scratch=layer.getContext("2d",{willReadFrequently:true})!;
            if(sheet.style.filter)scratch.filter=sheet.style.filter;
          }
          scratch.clearRect(0,0,width,height);
          await paintSvg(run,scratch);
          commands.push(await maskedInk(scratch,layers,layout.width,layout.height));
        }
        if(scratch)scratch.canvas.width=0;
        foreground=commands.join("\n");
        if(!svg.childElementCount)continue;
      }
    }
    await paintSvg(svg,context);
  }
  const rgb = new Uint8Array(width*height*3);
  for (let y=0;y<height;y+=128) {
    const {data}=context.getImageData(0,y,width,Math.min(128,height-y));
    for (let i=0,j=y*width*3;i<data.length;i+=4) {
      rgb[j++]=data[i]; rgb[j++]=data[i+1]; rgb[j++]=data[i+2];
    }
  }
  return makePlotPdf(width,height,rgb,labels.filter(label=>!converted.has(label)),layout,foreground,layers,vectors);
}

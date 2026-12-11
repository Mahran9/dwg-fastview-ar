import {numbers,stroke} from "./vectorPlot.ts";

export type InkLayer={width:number;height:number;rgb:ArrayBuffer;alpha:ArrayBuffer};
export const deflate=(bytes:Uint8Array<ArrayBuffer>)=>
  new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();

// Retain the lower runs in the original bitmap once the overlay budget is used.
// Always split at element boundaries so a pattern and its local defs stay together.
export function splitInk(svg:SVGSVGElement,mono:boolean,text=new Map<Element,string>()){
  const command=(node:Element)=>text.get(node)??stroke(node,mono);
  const runs:(string|SVGSVGElement)[]=[];
  if(!svg.hasAttribute("data-native-plot") || svg.querySelector(":scope > defs"))return runs;
  const nodes=Array.from(svg.children);
  let end=nodes.length,overlays=0;
  while(end){
    const paths:string[]=[];
    while(end){
      const path=command(nodes[end-1]);
      if(!path)break;
      paths.push(path);
      nodes[--end].remove();
    }
    if(paths.length)runs.unshift(paths.reverse().join("\n"));
    if(!end || overlays===3)break;
    let start=end;
    while(start && !command(nodes[start-1]))start--;
    if(!start)break;
    const overlay=svg.cloneNode(false) as SVGSVGElement;
    for(let i=start;i<end;i++)overlay.append(nodes[i]);
    runs.unshift(overlay);
    overlays++;
    end=start;
  }
  return runs;
}

export async function paintSvg(svg:SVGSVGElement,ctx:CanvasRenderingContext2D){
  const image=new Image();
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:"image/svg+xml"}));
  try{
    image.src=url;
    await image.decode();
    ctx.drawImage(image,0,0,ctx.canvas.width,ctx.canvas.height);
  }finally{URL.revokeObjectURL(url)}
}

// Scan in strips, then encode only the visible bounding rectangle. The soft mask
// preserves antialiasing and partially transparent ink over preceding paths.
export async function maskedInk(ctx:CanvasRenderingContext2D,layers:InkLayer[],w:number,h:number){
  const {width,height}=ctx.canvas;
  let left=width,right=-1,top=height,bottom=-1;
  for(let y=0;y<height;y+=128){
    const {data}=ctx.getImageData(0,y,width,Math.min(128,height-y));
    for(let i=3;i<data.length;i+=4)if(data[i]){
      const x=(i>>2)%width,row=y+Math.floor((i>>2)/width);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,row);bottom=Math.max(bottom,row);
    }
  }
  if(right<0)return "";
  const cols=right-left+1,rows=bottom-top+1;
  const rgb=new Uint8Array(cols*rows*3),alpha=new Uint8Array(cols*rows);
  for(let y=0;y<rows;y+=128){
    const {data}=ctx.getImageData(left,top+y,cols,Math.min(128,rows-y));
    for(let i=0,j=y*cols;i<data.length;i+=4,j++){
      rgb[3*j]=data[i];rgb[3*j+1]=data[i+1];rgb[3*j+2]=data[i+2];alpha[j]=data[i+3];
    }
  }
  const index=layers.length;
  layers.push({width:cols,height:rows,rgb:await deflate(rgb),alpha:await deflate(alpha)});
  return "q "+numbers(w*cols/width,0,0,-h*rows/height,w*left/width,h*(bottom+1)/height)+" cm /Ink"+index+" Do Q";
}

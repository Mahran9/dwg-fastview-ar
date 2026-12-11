// PDF numbers cannot use exponential notation.
export function decimal(value:number) {
  if(!Number.isFinite(value) || Math.abs(value)>=1e20) throw Error("Invalid plot coordinate");
  return value.toFixed(10).replace(/\.?0+$/,"") || "0";
}
export const numbers=(...values:number[])=>values.map(decimal).join(" ");

export function arcPath(cx:number,cy:number,r:number,start:number,sweep:number){
  if(!(r>0 && sweep>0 && sweep<=2*Math.PI))return "";
  // Limit each cubic to 22.5 degrees, keeping radial deviation below 7e-8 r.
  const n=Math.ceil(sweep/(Math.PI/8)),step=-sweep/n,k=4/3*Math.tan(step/4);
  const point=(a:number,t=0)=>numbers(cx+r*(Math.cos(a)-t*Math.sin(a)),cy+r*(Math.sin(a)+t*Math.cos(a)));
  const path=[point(start)+" m"];
  for(let i=0;i<n;i++){
    const a=start+i*step,b=a+step;
    path.push(point(a,k)+" "+point(b,-k)+" "+point(b)+" c");
  }
  return path.join("\n");
}

function stroke(el:Element,mono:boolean){
  const attr=(key:string)=>el.getAttribute(key)??"";
  const color=attr("stroke"),width=Number(attr("stroke-width"));
  if(!/^#[0-9a-f]{6}$/i.test(color) || !(width>0) ||
    [...el.attributes].some(a=>!["stroke","stroke-width","fill","x1","x2","y1","y2","cx","cy","r","points","d","data-plot-arc","x","y","width","height"].includes(a.name)))return "";
  const read=(keys:string)=>keys.split(" ").map(key=>Number(attr(key)));
  let path="";
  if(el.localName!=="line" && attr("fill")!=="none")return "";
  switch(el.localName){
    case "line":path=numbers(...read("x1 y1"))+" m "+numbers(...read("x2 y2"))+" l";break;
    case "rect":path=numbers(...read("x y width height"))+" re";break;
    case "circle":{
      const [x,y,r]=read("cx cy r");
      if(r>0)path=arcPath(x,y,r,0,Math.PI*2)+" h";
      break;
    }
    case "path":{
      const a=attr("data-plot-arc").split(" ").map(Number);
      if(a.length===5)path=arcPath(a[0],a[1],a[2],a[3],a[4]);
      break;
    }
    case "polyline":{
      const pts=attr("points").trim().split(/\s+/).map(p=>p.split(",").map(Number));
      if(pts.length>=2 && pts.every(p=>p.length===2))path=pts.map((p,i)=>numbers(...p)+(i?" l":" m")).join(" ");
    }
  }
  if(!path)return "";
  const [r,g,b]=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255);
  const ink=mono?decimal(.2126*r+.7152*g+.0722*b)+" G":numbers(r,g,b)+" RG";
  return ink+" "+decimal(width)+" w "+path+" S";
}

// Only lift a contiguous foreground from the print clone. Never move strokes
// across text, hatches or blocks, or change the document's stacking order.
export function takeForeground(svg:SVGSVGElement,mono:boolean){
  if(!svg.hasAttribute("data-native-plot"))return "";
  const paths:string[]=[];
  while(svg.lastElementChild){
    const el=svg.lastElementChild,op=stroke(el,mono);
    if(!op)break;
    paths.push(op);
    el.remove();
  }
  return paths.reverse().join("\n");
}

export const papers={A4:[210,297],A3:[297,420],A2:[420,594],A1:[594,841],A0:[841,1189]} as const;
export type PlotOptions={
  paper:keyof typeof papers; landscape:boolean; margin:number;
  denominator:number|null; window:[number,number,number,number];
};
export type PlotSource={width:number;height:number;mmPerPixel:number|null};

// All output coordinates are millimetres from the top left of the paper.
// Window coordinates are percentages of the full source, independent of screen zoom.
export function plotLayout(s:PlotSource,o:PlotOptions){
  const size=papers[o.paper];
  const [x,y,w,h]=o.window;
  const {margin:m,denominator:d}=o;
  if(!size || ![s.width,s.height,x,y,w,h,m].every(Number.isFinite) ||
    s.width<=0 || s.height<=0 || m<0 || x<0 || y<0 || w<=0 || h<=0 ||
    x+w>100 || y+h>100 || size[0]-2*m<1) return null;
  const pageW=size[o.landscape?1:0],pageH=size[o.landscape?0:1];
  const innerW=pageW-2*m,innerH=pageH-2*m;
  const mm=s.mmPerPixel;
  if(d!==null && (!mm || !Number.isFinite(mm) || mm<=0 || !Number.isFinite(d) || d<=0)) return null;
  const scale=d===null?Math.min(innerW/(s.width*w/100),innerH/(s.height*h/100)):mm!/d;
  const fullW=s.width*scale,fullH=s.height*scale;
  const winW=fullW*w/100,winH=fullH*h/100;
  const width=Math.min(innerW,winW),height=Math.min(innerH,winH);
  if(![fullW,fullH,width,height].every(Number.isFinite) || Math.min(width,height)<.1 ||
      Math.max(fullW,fullH)>100000 || Math.max(width/height,height/width)>1000) return null;
  return {pageW,pageH,width,height,left:(pageW-width)/2,top:(pageH-height)/2,
    fullW,fullH,offsetX:(width-winW)/2-fullW*x/100,offsetY:(height-winH)/2-fullH*y/100,
    clipped:winW>innerW+1e-7 || winH>innerH+1e-7,partial:w<100 || h<100,
    denominator:mm?mm/scale:null,margin:m};
}
export type PlotLayout=NonNullable<ReturnType<typeof plotLayout>>;

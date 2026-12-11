import {papers,type PlotOptions} from "./plotLayout.ts";

export type PaperPreset=PlotOptions & {name:string;mono:boolean;weight:number|null};
export const weights=[.13,.18,.25,.35,.5,.7,1];
export function validPresets(items:unknown):items is PaperPreset[]{
  if(!Array.isArray(items)||items.length>32)return false;
  const seen=new Set<string>();
  return items.every(p=>{
    if(!p || typeof p.name!=="string" || !p.name || p.name.trim()!==p.name ||
       p.name.length>48 || /[\x00-\x1f]/.test(p.name) || seen.has(p.name.toLowerCase()) ||
       typeof p.paper!=="string" || !Object.hasOwn(papers,p.paper) ||
       typeof p.landscape!=="boolean" || typeof p.mono!=="boolean" ||
       !(p.weight===null || weights.includes(p.weight)) ||
       !Number.isFinite(p.margin) || p.margin<0 || 2*p.margin>papers[p.paper as keyof typeof papers][0]-1 ||
       !(p.denominator===null || (Number.isFinite(p.denominator)&&p.denominator>0)) ||
       !Array.isArray(p.window) || p.window.length!==4 || !p.window.every(Number.isFinite))return false;
    seen.add(p.name.toLowerCase());
    const [x,y,w,h]=p.window;
    return x>=0 && y>=0 && w>0 && h>0 && x+w<=100 && y+h<=100;
  });
}

import {useId} from "react";
import type {DrawnElement} from "../cad/drawingDocument";
import {displayPitch,hatchGeometry} from "../cad/solidHatch";

export function HatchGraphics({element,zoom,selected=false}:{element:DrawnElement;zoom:number;selected?:boolean}){
  const id="hatch-"+useId().replace(/:/g,"");
  const spec=element.hatch!;
  const {path}=hatchGeometry(element.points,spec,"mm");
  const {lines}=spec;
  const base=element.points[0];
  const width=lines?Math.min(1,lines.spacing*.35):0;
  return <>
    {lines && <defs>
      <pattern id={id} patternUnits="userSpaceOnUse" width={64} height={displayPitch(lines.spacing,zoom)}
        data-pitch={lines.spacing} y={-width/2}
        patternTransform={`translate(${base.x*1000} ${base.y*700}) rotate(${-lines.angle})`}>
        <rect x={0} y={0} width={64} height={width} fill={element.color}/>
      </pattern>
    </defs>}
    <path data-hatch={lines?"linear":"solid"} d={path} fillRule="evenodd"
      fill={lines?`url(#${id})`:element.color} fillOpacity={spec.opacity/100}
      stroke={selected?"#f59e0b":"none"} strokeWidth={2}/>
  </>;
}

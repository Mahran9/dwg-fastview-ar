import {dimensionGeometry} from "../cad/linkedDimension";
import type {DrawnElement} from "../cad/drawingDocument";
import type {EngineeringUnit} from "../cad/engineeringCoordinates";
import {t as tr} from "../i18n";
import {angularGeometry} from "../cad/angularDimension";
import {radialGeometry} from "../cad/radialDimension";

export function DrawingDimension({element,unit,color}:{element:DrawnElement;unit:EngineeringUnit;color:string}) {
  if (element.angular) {
    const g=angularGeometry(element.points,element.angular.precision);
    if(!g) return null;
    const {start,end,center,radius,span,first,textPoint}=g;
    const ink=element.missing?"#dc2626":color;
    const value=element.missing?tr("مرجع البعد مفقود"):g.text;
    const pos=(p:{x:number;y:number})=>p.x+" "+p.y;
    return <g data-dimension="angular" data-linked={element.angular.refs.length} data-missing={!!element.missing}>
      <path d={"M"+pos(start)+" L"+pos(center)+" L"+pos(end)+" M"+pos(start)+" A"+radius+" "+radius+" 0 "+(span>Math.PI?1:0)+" 1 "+pos(end)}
        stroke={ink} fill="none" strokeWidth={1} strokeDasharray={element.missing?"4 3":undefined}/>
      {!element.missing && [start,end].map((p,i)=><g key={i} transform={"translate("+pos(p)+") rotate("+((first+i*span)*180/Math.PI+180*i-90)+")"}>
        {element.angular!.style==="ticks"?<path d="M-4 4L4 -4" stroke={ink} strokeWidth={1.5}/>:
          <path d={"M0 0L-"+Math.min(6,radius*span/3)+" -2v4Z"} fill={ink}/>}
      </g>)}
      <text x={textPoint.x} y={textPoint.y+4} textAnchor="middle" fontSize={12} direction={/[\u0600-\u06ff]/.test(value)?"rtl":"ltr"} fill={ink}>{value}</text>
    </g>;
  }
  if (element.radial) {
    const {start,tip,label,landing,side,diameter,length,text}=radialGeometry(element,unit);
    const ink=element.missing?"#dc2626":color;
    const angle=Math.atan2(tip.y-start.y,tip.x-start.x)*180/Math.PI;
    const size=Math.min(6,length/3);
    const value=element.missing?tr("مرجع البعد مفقود"):text;
    const rtl=/[\u0600-\u06ff]/.test(value);
    return <g data-dimension={diameter?"diameter":"radius"} data-linked={element.radial.source?1:0} data-missing={!!element.missing}>
      <path d={`M${start.x} ${start.y}L${tip.x} ${tip.y}L${label.x} ${label.y}L${landing.x} ${landing.y}`}
        fill="none" stroke={ink} strokeWidth={1} strokeDasharray={element.missing?"4 3":undefined}/>
      {!element.missing && (diameter?[tip,start]:[tip]).map((p,i)=>
        <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${angle+i*180})`}>
          {element.radial!.style==="ticks"?<path d="M-4 4L4 -4" stroke={ink} strokeWidth={1.6}/>:
            <path d={`M0 0L${-size} -1.8V1.8Z`} fill={ink}/>}
        </g>)}
      <text x={landing.x+side*3} y={landing.y+4} textAnchor={(side===1)!==rtl?"start":"end"}
        direction={rtl?"rtl":"ltr"} fontSize={12} fontFamily="Segoe UI, Tahoma, Arial, sans-serif" fill={ink}
        style={{unicodeBidi:"isolate"}}>{value}</text>
    </g>;
  }
  const spec=element.dimension!;
  const {a,b,start,end,ux,uy,length,label}=dimensionGeometry(element.points,spec,unit);
  const broken=element.missing || length<1e-8;
  const ink=broken?"#dc2626":color;
  const degrees=Math.atan2(uy,ux)*180/Math.PI;
  const rotate=degrees>90?degrees-180:degrees< -90?degrees+180:degrees;
  const size=Math.min(6,length/4);
  const description=element.missing?tr("مرجع البعد مفقود"):broken?tr("إسقاط صفري"):label;
  return <g data-dimension={spec.axis} data-linked={spec.refs.filter(Boolean).length} data-missing={!!element.missing}>
    <path d={`M${a.x} ${a.y}L${start.x} ${start.y}L${end.x} ${end.y}L${b.x} ${b.y}`}
      stroke={ink} fill="none" strokeWidth={1} strokeDasharray={broken?"4 3":undefined}/>
    {!broken && [start,end].map((p,i)=><g key={i} transform={`translate(${p.x} ${p.y}) rotate(${degrees+i*180})`}>
      {spec.style==="ticks"?<path d="M-4 4L4 -4" stroke={ink} strokeWidth={1.6}/>:
        <path d={`M0 0L${size} -1.8V1.8Z`} fill={ink}/>}
    </g>)}
    <text transform={`translate(${(start.x+end.x)/2} ${(start.y+end.y)/2}) rotate(${rotate})`}
      y={-5} textAnchor="middle" fontSize={12} fill={ink} fontFamily="Segoe UI, Tahoma, Arial, sans-serif"
      direction={broken && /[\u0600-\u06ff]/.test(description)?"rtl":"ltr"} style={{unicodeBidi:"isolate"}}>{description}</text>
  </g>;
}

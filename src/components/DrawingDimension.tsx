import {dimensionGeometry} from "../cad/linkedDimension";
import type {DrawnElement} from "../cad/drawingDocument";
import type {EngineeringUnit} from "../cad/engineeringCoordinates";
import {t as tr} from "../i18n";

export function DrawingDimension({element,unit,color}:{element:DrawnElement;unit:EngineeringUnit;color:string}) {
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

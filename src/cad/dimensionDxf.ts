import type {DrawnElement, DrawingPoint as Point} from "./drawingDocument.ts";
import {dimensionGeometry, validDimension} from "./linkedDimension.ts";
import {radialGeometry, validRadial} from "./radialDimension.ts";
import {angularGeometry, validAngular} from "./angularDimension.ts";
import {ENGINEERING_UNITS, stageToEngineering, type EngineeringUnit} from "./engineeringCoordinates.ts";

export const dxfDimensionTypes = ["dimLinear","dimAligned","dimRadius","dimDiameter","dimAngular"] as const;
export const isDxfDimension = (type:string) => dxfDimensionTypes.some(kind=>kind===type);

type DimensionPlot = {
  kind:number;
  value:number;
  precision:number;
  style:"arrows"|"ticks";
  definition:[number,Point][];
  lineAngle?:number;
  paths:Point[][];
  markers:{point:Point;angle:number;size:number}[];
  arc?:{center:Point;radius:number;first:number;last:number};
  text:{point:Point;angle:number;value:string;align:0|1|2};
};

export function dimensionDxf(el:DrawnElement,unit:EngineeringUnit):DimensionPlot {
  const factor=ENGINEERING_UNITS[unit];
  if(el.missing || !el.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))throw Error("dxf-dimension");
  const degrees=(angle:number)=>angle*180/Math.PI;
  const readable=(angle:number)=>angle>90?angle-180:angle< -90?angle+180:angle;
  const stage=(p:Point)=>stageToEngineering({x:p.x/1000,y:p.y/700},unit);
  if(validDimension(el.dimension,el.type,el.points.length)){
    const {a,b,start,end,ux,uy,length,label}=dimensionGeometry(el.points,el.dimension,unit);
    if(length<1e-8)throw Error("dxf-dimension");
    const angle=Math.atan2(uy,ux), rotation=readable(degrees(angle));
    const radians=rotation*Math.PI/180;
    const point={x:(start.x+end.x)/2+5*Math.sin(radians),y:(start.y+end.y)/2-5*Math.cos(radians)};
    return {kind:el.type==="dimLinear"?0:1,value:length/factor,precision:el.dimension.precision,style:el.dimension.style,
      definition:[[0,stage(end)],[3,stage(a)],[4,stage(b)]],
      lineAngle:el.dimension.axis==="aligned"?undefined:el.dimension.axis==="x"?0:90,
      paths:[[a,start,end,b]],markers:[{point:start,angle,size:Math.min(6,length/4)},{point:end,angle:angle+Math.PI,size:Math.min(6,length/4)}],
      text:{point,angle:-rotation,value:label,align:1}};
  }
  if(validRadial(el.radial,el.type,el.points)){
    const {start,tip,label,landing,side,diameter,length,text}=radialGeometry(el,unit);
    if(length<1e-8)throw Error("dxf-dimension");
    const angle=Math.atan2(tip.y-start.y,tip.x-start.x),size=Math.min(6,length/3);
    return {kind:diameter?3:4,value:length/factor,precision:el.radial.precision,style:el.radial.style,
      definition:[[0,stage(start)],[5,stage(tip)]],
      paths:[[start,tip,label,landing]],markers:[{point:tip,angle:angle+Math.PI,size},...(diameter?[{point:start,angle,size}]:[])],
      text:{point:{x:landing.x+side*3,y:landing.y+4},angle:0,value:text,align:side===1?0:2}};
  }
  if(validAngular(el.angular,el.type,el.points)){
    const g=angularGeometry(el.points,el.angular.precision)!;
    const {center,start,end,first,span,radius,label,textPoint,text}=g;
    const size=Math.min(6,radius*span/3);
    return {kind:5,value:span,precision:el.angular.precision,style:el.angular.style,
      definition:[[0,stage(label)],[3,stage(end)],[4,stage(start)],[5,stage(center)]],
      paths:[[start,center,end]],
      markers:[{point:start,angle:first+Math.PI/2,size},{point:end,angle:first+span-Math.PI/2,size}],
      arc:{center,radius,first:-degrees(first+span),last:-degrees(first)},
      text:{point:{x:textPoint.x,y:textPoint.y+4},angle:0,value:text,align:1}};
  }
  throw Error("dxf-dimension");
}

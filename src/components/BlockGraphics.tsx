import type {DrawnElement} from "../cad/drawingDocument";
import {draftArc} from "../cad/draftPicking";

export function BlockGraphics({members,width,height,highlight}:{members:DrawnElement[];width:number;height:number;highlight?:string}){
  return <g fill="none" strokeWidth={highlight?2.8:2}>
    {members.map((member,i)=>{
      const pts=member.points.map(p=>({x:p.x*width,y:p.y*height}));
      const [a,b,c]=pts,stroke=highlight??member.color;
      if(member.type==="circle") return <circle key={i} cx={a.x} cy={a.y} r={Math.hypot(b.x-a.x,b.y-a.y)} stroke={stroke}/>;
      if(member.type==="arc"){
        const {radius,end,sweep}=draftArc(a,b,c,1);
        return <path key={i} d={`M${b.x} ${b.y} A${radius} ${radius} 0 ${sweep>Math.PI?1:0} 0 ${end.x} ${end.y}`} stroke={stroke}/>;
      }
      return <polyline key={i} points={pts.map(p=>p.x+","+p.y).join(" ")} stroke={stroke}/>;
    })}
  </g>;
}

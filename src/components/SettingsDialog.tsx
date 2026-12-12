import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { t as tr } from "../i18n";

export function SettingsDialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const element=dialog.current!;
    element.showModal();
    return ()=>element.close();
  },[]);
  return <dialog ref={dialog} aria-label={title} onCancel={e=>{e.preventDefault();close();}} className="cad-settings">
    <header>
      <h2>{title}</h2>
      <button type="button" className="btn btn-icon" onClick={close} aria-label={tr("إغلاق")}><X size={16}/></button>
    </header>
    <div className="cad-settings-fields">{children}</div>
  </dialog>;
}

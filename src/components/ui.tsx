import { useEffect, useRef, type ReactNode, type ButtonHTMLAttributes, type FormEvent } from 'react'
import { useUI } from '../lib/state'
import type { AppData, Method, ParamMap } from '../lib/models'
import { fields } from '../lib/fields'
export interface PageProps { data:AppData; onBrew:(bagId?:string,recipeId?:string)=>void }
export function Button({children,className='',...props}:ButtonHTMLAttributes<HTMLButtonElement>) {return <button type="button" className={`button ${className}`} {...props}>{children}</button>}
export function Field({label,children,hint}:{label:string;children:ReactNode;hint?:string}){return <label className="field"><span>{label}</span>{children}{hint&&<small>{hint}</small>}</label>}
export function Empty({title,detail,children}:{title:string;detail?:string;children?:ReactNode}){return <div className="empty"><div className="empty-cup" aria-hidden="true">◡</div><h3>{title}</h3>{detail&&<p>{detail}</p>}{children}</div>}
export function PageHeader({eyebrow,title,children}:{eyebrow?:string;title:string;children?:ReactNode}){return <header className="page-header"><div>{eyebrow&&<p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1></div><div className="actions">{children}</div></header>}
export function Modal({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);const {tx}=useUI()
  useEffect(()=>{const d=ref.current; d?.showModal();return()=>{d?.close()}},[])
  return <dialog ref={ref} className="modal" onCancel={e=>{e.preventDefault();onClose()}}><div className="modal-head"><h2>{title}</h2><Button aria-label={tx('关闭','Close')} onClick={onClose}>×</Button></div>{children}</dialog>
}
export function Form({children,onSubmit}:{children:ReactNode;onSubmit:()=>void|Promise<void>}){return <form onSubmit={(e:FormEvent)=>{e.preventDefault();void onSubmit()}}>{children}</form>}
export function ParamEditor({method,value,onChange,section,advanced=false,hidden=[],order=[]}:{method:Method;value:ParamMap;onChange:(v:ParamMap)=>void;section:'target'|'settings'|'actual';advanced?:boolean;hidden?:string[];order?:string[]}) {
  const {tx}=useUI()
  const defs=fields.filter(f=>f.section===section&&!!f.advanced===advanced&&(!f.methods||f.methods.includes(method))&&!hidden.includes(f.key)).sort((a,b)=>{const i=order.indexOf(a.key),j=order.indexOf(b.key);return (i<0?1000:i)-(j<0?1000:j)})
  return <div className="form-grid">{defs.map(f=><Field key={f.key} label={`${tx(f.zh,f.en)}${f.unit?' ('+f.unit+')':''}`}><input type="text" inputMode={f.text?'text':'decimal'} value={value[f.key]==null?'':typeof value[f.key]==='number'?Number(value[f.key])/f.scale:String(value[f.key])} onChange={e=>onChange({...value,[f.key]:e.target.value})}/></Field>)}</div>
}
export function Photo({blob,alt}:{blob:Blob|undefined;alt:string}){const ref=useRef<HTMLImageElement>(null);useEffect(()=>{if(!blob)return;const url=URL.createObjectURL(blob);if(ref.current)ref.current.src=url;return()=>URL.revokeObjectURL(url)},[blob]);return blob?<img ref={ref} className="photo" alt={alt}/>:<span className="photo-placeholder" aria-hidden="true">◒</span>}
export function ErrorText({message}:{message:string}){return message?<p className="error" role="alert">{message}</p>:null}

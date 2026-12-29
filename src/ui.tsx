import {tr} from './i18n'
import {WindowButtons} from './WindowButtons'
import {useState,useRef,useEffect,useId} from 'react'
import type {ButtonHTMLAttributes,ReactNode,FormEvent} from 'react'
import {X,LoaderCircle,ChevronDown,Check,Search} from 'lucide-react'
import {close,current,dialogOpening,fail,open,route,toast} from './client'
export function Mark({size=28}:{size?:number}){return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round"><path d="M1.8 8 14 2l12.2 6L14 14zM1.8 14 14 20l12.2-6M1.8 20 14 26l12.2-6"/></svg>}
type Btn=Omit<ButtonHTMLAttributes<HTMLButtonElement>,'onClick'> & {onClick?:(e:React.MouseEvent<HTMLButtonElement>)=>unknown;primary?:boolean;hint?:string;label?:string}
export function Button({onClick,children,primary,className='',hint,label,disabled,...props}:Btn){
 const [busy,setBusy]=useState(false),lock=useRef(false)
 async function click(e:React.MouseEvent<HTMLButtonElement>){
  if(!onClick||lock.current)return
  lock.current=true
  try{
   const value=onClick(e)
   if(value && typeof (value as Promise<unknown>).then==='function'){setBusy(true);await value}
  }catch(error){fail(error)}
  finally{lock.current=false;setBusy(false)}
 }
 return <button type="button" className={'button '+(primary?'primary ':'')+className} title={hint??props.title??label} aria-label={label} data-tip={hint||label} {...props} aria-busy={busy||undefined} disabled={disabled||busy} onClick={click}>{busy?<LoaderCircle className="spin" size={18}/>:null}{children}</button>
}
export function Help({topic,text,tabIndex}:{topic:string;text?:string;tabIndex?:number}){return <Button className="question" tabIndex={tabIndex} label={tr('Aiuto · {topic}',{topic})} onClick={e=>{e.stopPropagation();open('help',{title:topic,text})}}>?</Button>}
export function PageHead({title,children}:{title:string;children?:ReactNode}){return <div className="pagehead"><h1 title={title}>{title}</h1><div className="actions">{children}</div></div>}
export function Row({label,children,onClick,title}:{label:ReactNode;children:ReactNode;onClick?:()=>unknown;title?:string}){
 const content=<><span>{label}</span><b>{children}</b></>
 return onClick?<Button title={title} className="kv clickable" onClick={onClick}>{content}</Button>:<div title={title} className="kv">{content}</div>
}
export function Empty({icon:Icon,title,children,action}:{icon:React.ElementType;title:string;children?:ReactNode;action?:ReactNode}){return <div className="empty"><Icon size={34} strokeWidth={1.4}/><h3>{title}</h3>{children&&<p>{children}</p>}{action}</div>}
// Nesting order can differ from DOM order (e.g. a package dialog launched
// from a verification dialog). Only the top modal owns the window buttons.
const modalStack = new Set<HTMLDialogElement>()
// Capture the surrounding control before showModal blurs a popup, or a
// resize or confirmed removal unmounts the original button.
function dialogFallback(opener:Element|null){
 if(opener?.matches('[data-download-forget],[data-download-clear]'))
  return opener.closest<HTMLElement>('[data-download-history]')
 if(opener?.closest('.hud-rail'))return document.querySelector<HTMLElement>('[data-hud-toggle]')
 return opener?.closest('.view-menu')?.parentElement?.querySelector<HTMLElement>('.zoom-toggle')
}
function presentDialog(d:HTMLDialogElement){
 const opener=document.activeElement,owner=opener?.closest('dialog')??null
 const fallback=dialogFallback(opener)
 const page=route.get(),{profile:{id},project,chat}=current()
 window.dispatchEvent(new Event(dialogOpening))
 d.showModal()
 Array.from(modalStack).at(-1)?.removeAttribute('data-front')
 modalStack.add(d)
 d.setAttribute('data-front','')
 d.querySelector<HTMLElement>('[data-focus]')?.focus()
 return ()=>{
  const wasFront=d.hasAttribute('data-front')
  modalStack.delete(d)
  d.removeAttribute('data-front')
  Array.from(modalStack).at(-1)?.setAttribute('data-front','')
  d.close()
  // React can remove the dialog before close() restores its opener. Let
  // the browser and any component-specific return target take precedence.
  if(!wasFront||!(opener instanceof HTMLElement)||opener===document.body)return
  requestAnimationFrame(()=>{
   const now=current()
   if(!now||now.profile.id!==id||now.project!==project||now.chat!==chat||route.get()!==page||
      !document.hasFocus()||document.hidden||document.activeElement!==document.body)return
   // A wider window can dismiss the navigation drawer behind a dialog.
   if(owner?.isConnected ? !owner.matches('[open][data-front]') : document.querySelector('dialog[open]'))return
   const target=owner&&opener.matches('button[type=submit],button.primary')
     ?owner.querySelector<HTMLButtonElement>(':scope > form > header > button'):opener
   for(const control of [target,fallback]){
    if(!control?.isConnected||!control.getClientRects().length||control.matches(':disabled,[aria-disabled=true]'))continue
    control.focus()
    if(document.activeElement!==document.body)return
   }
  })
 }
}
export function Dialog({title,children,wide=false,footer,onClose=close,submit,newNoticesOnly=false,describedBy}:{title:string;children:ReactNode;wide?:boolean;newNoticesOnly?:boolean;describedBy?:string;footer?:ReactNode;onClose?:()=>void;submit?:(e:FormEvent)=>unknown}){
 const ref=useRef<HTMLDialogElement>(null),id=useId(),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const prior=useRef(newNoticesOnly?toast.get():null)
 useEffect(()=>presentDialog(ref.current!),[])
 async function send(e:FormEvent){e.preventDefault();if(!submit||busy)return;setBusy(true);setError('');try{await submit(e)}catch(e){setError(String(e instanceof Error?e.message:e))}finally{setBusy(false)}}
 return <dialog ref={ref} className={wide?'wide':''} aria-labelledby={id} aria-describedby={describedBy} onCancel={e=>{e.preventDefault();if(!busy)onClose()}} onClick={e=>{if(e.target===ref.current && !busy)onClose()}}>
 <form onSubmit={send}><header><h2 id={id}>{title}</h2><Button label={tr("Chiudi")} className="icon" disabled={busy} onClick={onClose}><X/></Button></header>
 <div className="dialogbody">{children}{error&&<div role="alert" className="callout">{tr(error)}</div>}</div>
 <Toast skip={prior.current}/>
 {footer&&<footer>{busy?<LoaderCircle className="spin"/>:null}<fieldset disabled={busy}>{footer}</fieldset></footer>}
 </form><WindowButtons floating/></dialog>
}
export function Field({label,children,tip}:{label:string;children:ReactNode;tip?:string}){return <div className="field"><div className="fieldlabel">{label}<Help topic={label} text={tip}/></div>{children}</div>}
export function Select({value,onChange,items,label,disabled}:{value:string;onChange:(s:string)=>unknown;items:Array<string|[string,string]>;label:string;disabled?:boolean}){
 return <div className="select"><select disabled={disabled} aria-label={label} value={value} onChange={e=>{try{Promise.resolve(onChange(e.currentTarget.value)).catch(fail)}catch(x){fail(x)}}}>
 {items.map(i=>{const [key,text]=typeof i==='string'?[i,i]:i;return <option value={key} key={key}>{text}</option>})}</select><ChevronDown size={16}/></div>
}
export function Tabs({items,value,onChange}:{items:string[];value:string;onChange:(s:string)=>unknown}){return <div className="tabs">{items.map(i=><Button key={i} className={value===i?'selected':''} aria-pressed={i===value} onClick={()=>onChange(i)}>{tr(i)}</Button>)}</div>}
export function SearchBox({value,onChange,placeholder=tr('Cerca…'),autoFocus=false}:{value:string;onChange:(s:string)=>void;placeholder?:string;autoFocus?:boolean}){return <div className="searchbox"><Search size={20}/><input aria-label={placeholder} placeholder={placeholder} value={value} onChange={e=>onChange(e.target.value)} data-focus={autoFocus||undefined}/>{value&&<Button className="icon" label={tr("Pulisci ricerca")} onClick={e=>{e.currentTarget.parentElement?.querySelector('input')?.focus();onChange('')}}><X size={17}/></Button>}</div>}
export function Toast({skip}:{skip?:ReturnType<typeof toast.get>}={}){const v=toast.use();return v&&v!==skip?<div className="toast" role={v.error?'alert':'status'}>{!v.error&&<Check size={18}/>}<span>{v.text}</span><Button label={tr("Chiudi avviso")} className="icon" onClick={()=>toast.set(null)}><X size={17}/></Button></div>:null}

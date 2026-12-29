import {useCallback,useEffect,useRef,useState} from 'react'
import {getCurrentWebview} from '@tauri-apps/api/webview'
import {getCurrentWindow} from '@tauri-apps/api/window'
import {Maximize,Minimize,Minus,Plus,ChevronDown,Copy,Square,Scan} from 'lucide-react'
import {change,current,fail,useStateData} from './client'
import {tr} from './i18n'
import {Button} from './ui'
const levels=[75,80,90,100,110,125,140,150,175,200]
let preview:{profile:string;zoom:number}|undefined
let updates=Promise.resolve()
// Profile changes replace the whole record. Read it only after the previous
// zoom, divider or form save has refreshed the active profile.
export function queueDisplayChange(task:()=>Promise<void>){
 const result=updates.then(task)
 updates=result.catch(()=>{})
 return result
}
function adjust(step:number){
 const profile=current().profile
 const n=preview?.profile===profile.id?preview.zoom:profile.zoom
 const zoom=step>0?levels.find(x=>x>n)??200:step<0?[...levels].reverse().find(x=>x<n)??75:100
 if(zoom===n)return
 const request=preview={profile:profile.id,zoom}
 void queueDisplayChange(async()=>{
   if(request!==preview)return
   try{
    const active=current().profile
    if(active.id===request.profile&&active.zoom!==zoom)await change('profile',{value:{...active,zoom}})
   }finally{if(request===preview)preview=undefined}
 }).catch(fail)
}
let changingFull=false
async function toggleFull(exitOnly=false){
 if(changingFull)return
 changingFull=true
 try{
  const w=getCurrentWindow()
  const full=await w.isFullscreen()
  if(full||!exitOnly)await w.setFullscreen(!full)
  document.documentElement.classList.toggle('window-fullscreen',await w.isFullscreen())
 }finally{changingFull=false}
}
export function useWindowView(zoom:number){
 useEffect(()=>{
   let active=true,job=0
   const w=getCurrentWindow()
   const apply=async()=>{
    const ticket=++job
    const [bounds,scale,full]=await Promise.all([w.innerSize(),w.scaleFactor(),w.isFullscreen()])
    if(!active||ticket!==job||bounds.width===0||bounds.height===0)return
    // Keep controls reachable on narrow windows. The chosen zoom returns as the window grows.
    const factor=Math.max(.75,Math.min(zoom/100,Math.floor(bounds.width/scale/320*100)/100,Math.floor(bounds.height/scale/340*100)/100))
    const html=document.documentElement
    html.classList.toggle('window-fullscreen',full)
    if(html.dataset.zoom===String(Math.round(factor*100)))return
    await getCurrentWebview().setZoom(factor)
    if(!active)return
    html.style.setProperty('--native-zoom',String(factor))
    html.dataset.zoom=String(Math.round(factor*100))
    window.dispatchEvent(new Event('viewzoom'))
   }
   let frame=0
   function resize(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>void apply().catch(fail))}
   resize()
   window.addEventListener('resize',resize)
   return()=>{active=false;cancelAnimationFrame(frame);window.removeEventListener('resize',resize)}
 },[zoom])
 useEffect(()=>{
   let last=0
   function onWheel(e:WheelEvent){
      if(!e.ctrlKey||!e.deltaY||e.altKey||e.target instanceof Element&&e.target.closest('.react-flow,.mapcanvas,.canvas-stage'))return
      e.preventDefault()
      if(Date.now()-last<105)return
      last=Date.now();adjust(e.deltaY<0?1:-1)
   }
   function key(e:KeyboardEvent){
     if(e.isComposing)return
     // Capture runs before the desktop's own handler. While controlling it,
     // Escape releases input and F11 belongs to the focused Linux desktop.
     if((e.key==='Escape'||e.key==='F11')&&e.target instanceof Element&&
       e.target.matches(':is([data-control="on"],[data-control="pending"]) [data-virtual="surface"]')){
       e.preventDefault()
       return
     }
     if(e.key==='F11'){
       e.preventDefault();e.stopPropagation()
       if(!e.repeat)void toggleFull().catch(fail)
       return
     }
     if(!e.ctrlKey||e.altKey||e.metaKey)return
     if(['=','+','-','_','0'].includes(e.key)||['NumpadAdd','NumpadSubtract','Numpad0'].includes(e.code)){
        e.preventDefault();e.stopPropagation()
        adjust(e.key==='0'||e.code==='Numpad0'?0:e.key==='-'||e.key==='_'||e.code==='NumpadSubtract'?-1:1)
     }
   }
   // Handle Escape after the focused field (filters, suggestions) but
   // before the window-level handler for cancelling an active reply.
   function exitFull(e:KeyboardEvent){
     if(e.key!=='Escape'||e.defaultPrevented||e.isComposing||
        !document.documentElement.classList.contains('window-fullscreen')||
        document.querySelector('dialog[open],.view-menu,.nav-popup,[data-voice-end],[data-voice-stop]'))return
     e.preventDefault();e.stopPropagation()
     if(!e.repeat)void toggleFull(true).catch(fail)
   }
   window.addEventListener('keydown',key,true)
   document.addEventListener('keydown',exitFull)
   window.addEventListener('wheel',onWheel,{capture:true,passive:false})
   return()=>{
     window.removeEventListener('keydown',key,true)
     document.removeEventListener('keydown',exitFull)
     window.removeEventListener('wheel',onWheel,true)
   }
 },[])
}
export function ViewControls(){
 const s=useStateData(),zoom=s.profile.zoom
 const [visible,show]=useState(false),[full,F]=useState(false),[max,M]=useState(false),[display,D]=useState(zoom)
 const root=useRef<HTMLDivElement>(null)
 const closeMenu=useCallback(()=>{
   show(false)
   root.current?.querySelector<HTMLButtonElement>('.zoom-toggle')?.focus({preventScroll:true})
 },[])
 useEffect(()=>{
   const sync=()=>{D(Number(document.documentElement.dataset.zoom)||zoom);const w=getCurrentWindow();void w.isFullscreen().then(F).catch(fail);void w.isMaximized().then(M).catch(fail)}
   sync()
   window.addEventListener('viewzoom',sync);window.addEventListener('resize',sync)
   return()=>{window.removeEventListener('viewzoom',sync);window.removeEventListener('resize',sync)}
 },[visible,zoom])
 useEffect(()=>{
   if(!visible)return
   const down=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))show(false)}
   const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMenu()}}
   document.addEventListener('pointerdown',down);document.addEventListener('keydown',esc,true)
   return()=>{document.removeEventListener('pointerdown',down);document.removeEventListener('keydown',esc,true)}
 },[visible,closeMenu])
 const minus=<Button className="icon" label={tr('Riduci interfaccia')} hint="Ctrl −" disabled={zoom<=75} onClick={()=>adjust(-1)}><Minus size={16}/></Button>
 const plus=<Button className="icon" label={tr('Ingrandisci interfaccia')} hint="Ctrl +" disabled={zoom>=200} onClick={()=>adjust(1)}><Plus size={16}/></Button>
 return <div className="view-controls" ref={root} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget as Node))show(false)}}>
 <div className="zoom-display">{minus}<Button className="plain zoom-toggle" label={tr('Vista e zoom')} hint={tr('Vista e zoom')} aria-expanded={visible} onClick={()=>show(!visible)}><span>{display}%</span><ChevronDown size={14}/><Scan size={18}/></Button>{plus}</div>
 {visible&&<div className="popup view-menu">
 <div className="inline spread"><h3>{tr('Zoom interfaccia')}</h3><span>{display}%</span></div>
 <div className="zoom-row">{minus}<Button hint="Ctrl 0" onClick={()=>adjust(0)}>{tr('Ripristina')} · 100%</Button>{plus}</div>
 {display!==zoom&&<small>{tr('Allarga la finestra per usare lo zoom scelto.')} ({zoom}%)</small>}
 <div className="window-actions">
 {!full&&<Button className="plain" onClick={async()=>{closeMenu();await getCurrentWindow().toggleMaximize()}}>{max?<Copy size={17}/>:<Square size={17}/>}{tr(max?'Ripristina finestra':'Ingrandisci finestra')}</Button>}
 <Button className="plain" onClick={()=>{closeMenu();return toggleFull()}}>{full?<Minimize size={17}/>:<Maximize size={17}/>}{tr(full?'Esci da schermo intero':'Schermo intero')} <kbd>F11</kbd></Button>
 </div>
 </div>}
 </div>
}
export function ZoomRange({value,change,save}:{value:number;change:(n:number)=>void;save:()=>void}){
 return <label>{tr('Zoom interfaccia')} · {value}%<input aria-label={tr('Zoom interfaccia')} type="range" min={75} max={200} step={5} value={value} onChange={e=>change(+e.target.value)} onPointerUp={save} onKeyUp={save} onBlur={save}/><small>Ctrl + · Ctrl − · Ctrl 0</small></label>
}

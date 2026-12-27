import {useEffect,useId,useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {getCurrentWindow} from '@tauri-apps/api/window'
import {Activity,AppWindow,ArrowDown,ArrowUpRight,Check,ChevronRight,Monitor,RefreshCw,ScanEye,ShieldCheck} from 'lucide-react'
import {api,confirmAction,current,go,route,stopping} from '../../client'
import {tr} from '../../i18n'
import {Button,PageHead} from '../../ui'
import {Preview,type FrameHandler} from './Preview'
import {applications,geometry,layout,type Display,type WindowList} from './view'
import './style.css'

type Props={project:string;chat:string;paused:boolean;pauseNotice:string;onFrame:FrameHandler;assistant:()=>void;returning:boolean}
const expired='Torna in EDEN e aggiorna le finestre disponibili.'
const changed='La disposizione degli schermi è cambiata. Aggiorna l’elenco.'
const messages=[expired,changed,'Esci dallo schermo intero prima di spostare EDEN.','Lo schermo è troppo piccolo per la finestra.']
const describe=(m:Display)=>tr('Schermo {n}',{n:m.number})
const hint=(m:Display)=>[m.width+' × '+m.height,m.primary?tr('Principale'):'',m.current?tr('EDEN qui'):''].filter(Boolean).join(' · ')

function PreviewJump({panel}:{panel:RefObject<HTMLDivElement|null>}){
 const [below,show]=useState(false)
 useEffect(()=>{
   const button=panel.current?.querySelector<HTMLButtonElement>('[data-screen="start"]')
   if(!button||button.disabled||typeof IntersectionObserver==='undefined')return
   const narrow=window.matchMedia('(max-width:900px)')
   let clipped=false
   const update=()=>show(narrow.matches&&clipped)
   const observer=new IntersectionObserver(entries=>{
     const last=entries.at(-1)
     if(!last)return
     clipped=last.intersectionRatio<.99&&last.boundingClientRect.top>0
     update()
   },{threshold:[0,.99]})
   observer.observe(button)
   narrow.addEventListener('change',update)
   return ()=>{observer.disconnect();narrow.removeEventListener('change',update)}
 },[panel])
 function jump(){
   const button=panel.current?.querySelector<HTMLButtonElement>('[data-screen="start"]')
   if(!button||button.disabled)return
   // Opening the Windows picker always requires a separate user action.
   button.focus({preventScroll:true})
   button.scrollIntoView({block:'center',inline:'nearest'})
 }
 return below?<Button className="small" data-screen="preview-jump" onClick={jump}>
   {tr('Anteprima dal vivo')}<ArrowDown size={16} aria-hidden/>
 </Button>:null
}

function MonitorMap({displays,active,select,disabled}:{displays:Display[];active:string;select:(id:string)=>void;disabled:boolean}){
 return <div data-screen="map" className="screen-map">
   {geometry(displays).map(({monitor:m,left,top,width,height})=>
     <button key={m.id} type="button" className="screen-shape" title={describe(m)+' · '+hint(m)}
       aria-label={describe(m)+' · '+hint(m)} aria-pressed={m.id===active} disabled={disabled}
       onClick={()=>select(m.id)} style={{left:left/10+'%',top:top/5+'%',width:width/10+'%',height:height/5+'%'}}>
       <b>{m.number}</b>
       {m.current&&width>=155&&height>=120&&<span>EDEN</span>}
     </button>)}
 </div>
}
export function ScreenDesk({project,chat,paused,pauseNotice,onFrame,assistant,returning}:Props){
 const [screens,setScreens]=useState<Display[]>([])
 const [active,pick]=useState(''),[sharing,engage]=useState(false)
 const [list,setList]=useState<WindowList>()
 const [error,warn]=useState(''),[busy,wait]=useState(false)
 const lease=useRef<WindowList|undefined>(undefined),sequence=useRef(0),mounted=useRef(false)
 const timer=useRef(0)
 const restriction=useId()
 const [appStep,showStep]=useState(false)
 const requested=useRef(false),switcher=useRef<HTMLDivElement>(null)
 const preview=useRef<HTMLDivElement>(null)
 const instruction=useId(),windowsId=useId()
 const windowTitle=useRef<HTMLHeadingElement>(null)
 const mapTitle=useRef<HTMLHeadingElement>(null)
 // Returning from a discarded frame must not focus the picker or an app.
 useLayoutEffect(()=>{
   if(returning&&!document.hidden&&document.activeElement===document.body){
     mapTitle.current?.focus({preventScroll:true})
     mapTitle.current?.scrollIntoView({block:'center',inline:'nearest'})
   }
 },[returning])
 const chosen=screens.find(m=>m.id===active)
 const scope={project,chat}
 function here(){
   const state=current()
   return mounted.current && !!state && !stopping.get() && route.get().view==='desktop' && !document.hidden &&
     !state.stopped && !state.paused && state.project===project && state.chat===chat
 }
 function release(item?:WindowList){
   if(item)void api('desktop.screens.release',{...scope,session:item.session}).catch(()=>{})
 }
 function revoke(){
   window.clearTimeout(timer.current)
   requested.current=false
   sequence.current++
   release(lease.current)
   lease.current=undefined
   if(mounted.current){setList(undefined);wait(false);showStep(false)}
 }
 function select(id:string){
   if(busy||sharing||id===active)return
   revoke()
   pick(id);warn('')
 }
 function issue(e:unknown,fallback:string){
   const value=e instanceof Error?e.message:String(e)
   return messages.includes(value)?value:fallback
 }
 async function refresh(){
   const guide=requested.current
   revoke()
   if(!here())return
   const seq=sequence.current
   warn(''); wait(true)
   try{
     const items=layout(await api('desktop.screens.layout',scope))
     if(seq!==sequence.current||!here())return
     setScreens(items)
     pick(last=>items.some(d=>d.id===last)?last:items.find(d=>d.current)!.id)
     if(guide)showStep(true)
   }catch(e){
     if(seq===sequence.current&&here()){setScreens([]);pick('');warn(issue(e,changed))}
   }finally{if(mounted.current&&seq===sequence.current)wait(false)}
 }
 useLayoutEffect(()=>{
   mounted.current=true
   const off=stopping.subscribe(()=>{if(stopping.get())revoke()})
   const hide=()=>{if(document.hidden)revoke()}
   const leave=()=>revoke()
   document.addEventListener('visibilitychange',hide)
   window.addEventListener('pagehide',leave)
   return ()=>{
     mounted.current=false
     off()
     document.removeEventListener('visibilitychange',hide)
     window.removeEventListener('pagehide',leave)
     revoke()
   }
 },[])
 useEffect(()=>{
   if(paused){revoke();setScreens([]);pick('');warn('')}
   // The window can move while the map is hidden. Re-read geometry when
   // returning from a preview, without reviving any window-list permission.
   else if(!sharing)void refresh()
 },[paused,sharing])
 // Only an explicit switch from an active preview requests this shortcut.
 // Wait for the new layout and leave keyboard focus alone if the user moved on.
 useLayoutEffect(()=>{
   if(!appStep||busy||sharing||paused||!here()||document.activeElement!==document.body)return
   const row=switcher.current?.querySelector<HTMLButtonElement>('[data-screen-select][aria-pressed=true]')
   row?.focus({preventScroll:true})
   row?.scrollIntoView({block:'center',inline:'nearest'})
 },[appStep,busy,sharing,paused])
 // Wait for the confirmation dialog to return focus. Announce the display
 // without selecting an app or interrupting a user who has moved elsewhere.
 useEffect(()=>{
   if(!list||busy||sharing||paused)return
   const frame=requestAnimationFrame(()=>{
     const title=windowTitle.current,focused=document.activeElement
     if(!title||lease.current!==list||!here()||!document.hasFocus()||document.querySelector('dialog[open]'))return
     if(focused!==document.body&&focused!==title.closest('.screen-devices')?.querySelector('[data-screen="windows"]'))return
     title.focus({preventScroll:true})
     if(document.activeElement===title)title.scrollIntoView({block:'center',inline:'nearest'})
   })
   return ()=>cancelAnimationFrame(frame)
 },[list,busy,sharing,paused])
 // These events carry no pixels and never open a picker. Do not disturb
 // an active preview or a reviewed list for an ordinary browser resize.
 useEffect(()=>{
   if(sharing||paused||busy)return
   let disposed=false, timer=0
   const off:Array<()=>void>=[]
   const changed=()=>{
     window.clearTimeout(timer)
     if(!document.hidden&&!disposed)timer=window.setTimeout(()=>{
       if(!disposed&&here())void refresh()
     },250)
   }
   const save=(unlisten:()=>void)=>{if(disposed)unlisten();else off.push(unlisten)}
   const host=getCurrentWindow()
   void host.onMoved(changed).then(save).catch(()=>{})
   void host.onScaleChanged(changed).then(save).catch(()=>{})
   document.addEventListener('visibilitychange',changed)
   window.addEventListener('pageshow',changed)
   return ()=>{
     disposed=true
     window.clearTimeout(timer)
     document.removeEventListener('visibilitychange',changed)
     window.removeEventListener('pageshow',changed)
     off.forEach(f=>f())
   }
 },[sharing,paused,busy])
 function review(kind:'place'|'list'){
   if(!chosen||busy||sharing||!here())return
   const seq=sequence.current
   const display=chosen.id
   const move=kind==='place'
   if(move&&chosen.moveRestricted)return
   confirmAction(
     move?tr('Sposta EDEN su {screen}',{screen:describe(chosen)}):tr('Finestre su {screen}',{screen:describe(chosen)}),
     move?tr('Si sposta soltanto questa finestra. Le altre applicazioni restano al loro posto.'):
       tr('Mostra per un minuto i nomi delle app visibili su questo schermo. I titoli dei documenti e i contenuti restano privati.'),
     move?tr('Sposta EDEN'):tr('Mostra finestre'),
     async()=>{
       if(!here()||seq!==sequence.current)return
       revoke()
       const job=sequence.current
       wait(true);warn('')
       try{
         const response=await api('desktop.screens.'+kind,{...scope,display,consent:true})
         if(move){if(job===sequence.current&&here())await refresh();return}
         const rows=applications(response)
         if(!here()||job!==sequence.current){release(rows);return}
         lease.current=rows
         setList(rows)
         timer.current=window.setTimeout(()=>{if(lease.current===rows)revoke()},60000)
       }catch(e){if(here()&&job===sequence.current)warn(issue(e,move?changed:expired))}
       finally{if(mounted.current&&job===sequence.current)wait(false)}
     }
   )
 }
 async function focus(key:string){
   const item=lease.current
   if(!item||!chosen||!here()||busy||sharing)return
   const session=item.session
   lease.current=undefined
   revoke()
   const job=sequence.current
   wait(true);warn('')
   try{
     await api('desktop.screens.focus',{...scope,display:chosen.id,session,target:key,consent:true})
   }catch(e){
     release(item)
     if(here()&&sequence.current===job)warn(issue(e,expired))
   }
   finally{if(mounted.current&&job===sequence.current)wait(false)}
 }
 return <div className="screen-desk">
   <PageHead title={tr('Schermi')}>
     <Button onClick={assistant}><ScanEye size={17}/>{tr('Assistente desktop')}</Button>
     <Button onClick={()=>go('agents','live')}><Activity size={17}/>Live View</Button>
   </PageHead>
   {paused&&<p role="status">{pauseNotice}</p>}
   <div className={'screen-board'+(sharing?' sharing':'')}>
     {!sharing&&<section className="screen-devices panel">
       <header>
         <h2 ref={mapTitle} tabIndex={-1}>{tr('Schermi del PC')}</h2>
         {!paused&&!busy&&<PreviewJump panel={preview}/>}
         <Button className="icon" label={tr('Aggiorna')} onClick={refresh} disabled={paused||busy}><RefreshCw size={17}/></Button>
       </header>
       {screens.length>0?<MonitorMap displays={screens} active={active} select={select} disabled={busy||paused}/>:busy&&<p role="status">{tr('Caricamento…')}</p>}
       {appStep&&<p id={instruction} data-screen="switch-guide">
         {tr('Scegli lo schermo dell’app, poi premi {windows}.',{windows:tr('Mostra finestre')})}
       </p>}
       <div className="screen-switch" ref={switcher}>
         {screens.map(m=><Button key={m.id} data-screen-select={m.number} className="plain" aria-pressed={active===m.id}
           aria-describedby={appStep?instruction:undefined}
           disabled={busy||paused} onClick={()=>select(m.id)}>
           <Monitor size={21}/><span><b>{describe(m)}</b><small>{hint(m)}</small></span>{active===m.id&&<Check size={18}/>}
         </Button>)}
       </div>
       {error&&<p className="callout" role="alert">{tr(error)}</p>}
       {chosen&&<div className="screen-actions">
         <Button data-screen="windows" disabled={busy||paused} onClick={()=>review('list')}>
           <AppWindow size={18}/>{tr('Mostra finestre')}
         </Button>
         {!chosen.current&&<Button data-screen="place" disabled={busy||paused||chosen.moveRestricted}
           aria-describedby={chosen.moveRestricted?restriction:undefined} onClick={()=>review('place')}>
           <ArrowUpRight size={17}/>{tr('Sposta EDEN qui')}
         </Button>}
         {!chosen.current&&chosen.moveRestricted&&<small id={restriction} role="status" data-screen="restriction">
           {tr('In questa sessione puoi spostare EDEN solo su uno schermo secondario.')}
         </small>}
       </div>}
       {list&&chosen&&<section className="screen-windows" aria-labelledby={windowsId}>
         <header><h3 id={windowsId} ref={windowTitle} tabIndex={-1}>{tr('Finestre su {screen}',{screen:describe(chosen)})}</h3>
           <Button className="plain small" onClick={revoke}>{tr('Chiudi')}</Button>
         </header>
         {!list.windows.length&&<p role="status">{tr('Nessuna finestra disponibile su questo schermo.')}</p>}
         {list.windows.map(({key,name},index)=><Button key={key} className="plain" data-screen="focus"
           disabled={busy||paused} onClick={()=>focus(key)}>
           <AppWindow size={18}/><span>{name}{list.windows.filter(v=>v.name===name).length>1?' · '+(index+1):''}</span>
           <ChevronRight size={18}/>
         </Button>)}
       </section>}
     </section>}
     <div className="screen-side" ref={preview}>
       <Preview paused={paused||busy} frame={onFrame} current={here} active={sharing}
         chooseDisplay={()=>{requested.current=here()&&!busy&&!paused}}
         engaged={sharingNow=>{if(sharingNow)revoke();engage(sharingNow)}}/>
       {!sharing&&<div className="screen-safety">
         <ShieldCheck size={21} aria-hidden/>
         <div><h3>{tr('Il controllo resta a te')}</h3>
           <p>{tr('Puoi passare a una finestra e usarla direttamente. NOCA e gli altri agenti non ricevono il mouse o la tastiera.')}</p>
           <Button className="plain small" onClick={()=>go('noca')}>NVIDIA NOCA <ArrowUpRight size={15}/></Button>
         </div>
       </div>}
     </div>
   </div>
 </div>
}

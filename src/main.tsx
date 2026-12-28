import {Component,lazy,Suspense,useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {Search,ChevronRight,Pause,Play,Square,Ellipsis,ArrowRight,Download,History,AlertTriangle,LoaderCircle,Settings2,X,Menu,Feather} from 'lucide-react'
import {activeChat,api,action,change,bootError,dialogOpening,go,modal,open,route,snapshot,start,toast,useStateData,fail,current,notify} from './client'
import {Avatar,Dialogs,focusedHelp} from './Dialogs'
import {useAppearance} from './Appearance'
import {downloadStatus} from './DownloadsHistory'
import {tr,userLabel} from './i18n'
import {Button,Mark,Help,Toast} from './ui'
import {pages,top,extra} from './registry'
import {SetupProgress} from './setup/SetupAction'
import Home from './Home'
import {initialText} from './launch/open'
import {PreparationBar} from './continuity'
import Agents from './Agents'
import ChatView from './Chat'
import Spaces from './Spaces'
import Hub,{Downloads} from './Hub'
import type {View} from './types'
import './styles.css'
import {ReleaseNotice} from './Updates'
import {ViewControls,useWindowView} from './ViewControls'
import './layout.css'
import {ModeSwitch} from './ModeSwitch'
import './projects.css'
import {WindowButtons} from './WindowButtons'
import RemoteBanner from './remote/Banner'
import './window-frame.css'
import './start-desk.css'
import './chat-layout/workspace.css'
const Routines=lazy(()=>import('./routines'))
const Components=lazy(()=>import('./Packages'))
const Noca=lazy(()=>import('./Noca'))
const SettingsView=lazy(()=>import('./Preferences'))
const Library=lazy(()=>import('./Library'))
const Maps=lazy(()=>import('./Maps'))
const Connections=lazy(()=>import('./Connections'))
const Remote=lazy(()=>import('./remote'))
const Engines=lazy(()=>import('./Engines'))
const Studio=lazy(()=>import('./Studio'))
const Storage=lazy(()=>import('./Storage'))
const Research=lazy(()=>import('./Research'))
const Voice=lazy(()=>import('./Voice'))
const DesktopAssistant=lazy(()=>import('./DesktopAssistant'))
const Extensions=lazy(()=>import('./Extensions'))
const Backup=lazy(()=>import('./Backup'))
const Arena=lazy(()=>import('./Arena'))
const Canvas=lazy(()=>import('./Canvas'))
const Nodes=lazy(()=>import('./Nodes'))
function Viewport({view}:{view:View}){
 const s=useStateData()
 switch(view){
  case 'chat':return <ChatView/>
  case 'spaces':return <Spaces/>
  case 'system':return <Home system/>
  case 'components':return <Components/>
  case 'noca':return <Noca/>
  case 'downloads':return <Downloads/>
  case 'hub':return <Hub/>
  case 'agents':return <Agents/>
  case 'automations':return <Routines key={s.project} initialGoal={initialText(route.get(),s.project)}/>
  case 'library':case 'search':case 'reports':return <Library mode={view}/>
  case 'settings':return <SettingsView/>
  case 'connections':return <Connections/>
  case 'remote':return <Remote key={s.project}/>
  case 'bench':return <Engines/>
  case 'studio':return <Studio/>
  case 'storage':return <Storage/>
  case 'voice':return <Voice key={s.project}/>
  case 'desktop':return <DesktopAssistant/>
  case 'research':return <Research key={s.project}/>
  case 'extensions':return <Extensions key={s.project}/>
  case 'backup':return <Backup/>
  case 'arena':return <Arena/>
  case 'nodes':return <Nodes/>
  case 'canvas':return <Canvas/>
  case 'map':case 'graph':return <Maps engine={view==='map'}/>
  default:return <Home/>
 }
}
function Navigation({view}:{view:View}){
 const s=useStateData(),[more,M]=useState(false),menu=useRef<HTMLDivElement>(null)
 const [width,resize]=useState(innerWidth)
 useEffect(()=>{const onResize=()=>resize(innerWidth);window.addEventListener('resize',onResize);return()=>window.removeEventListener('resize',onResize)},[])
 const room=width*Math.min(1,15/(parseFloat(getComputedStyle(document.documentElement).fontSize)||15))
 const simple=s.profile.mode!=='advanced'
 const candidates:View[]=room<580?['home','chat','automations']:
    room<820?['home','chat','automations','agents','hub']:
    simple?['home','chat','automations','agents','hub','components',...room>=1030?['downloads'] as View[]:[]]:
    room<1080?['home','chat','automations','studio','agents','hub','components']:
    room<1340?['home','chat','automations','studio','agents','hub','components','downloads']:top
 const strip=useRef<HTMLDivElement>(null)
 const [capacity,limit]=useState<{key:string;count:number}>()
 const count=s.transfers.filter(t=>['queued','checking','running'].includes(t.state)).length
 const layoutKey=[room,s.profile.locale,s.profile.density,s.profile.zoom,simple,count,view].join(':')
 const shown=capacity?.key===layoutKey?candidates.slice(0,capacity.count):candidates
 // Labels have very different widths in the supported languages. When a
 // translation or the download badge needs more room, move the last item
 // into More before paint. Retest the full set when the layout changes.
 useLayoutEffect(()=>{
   const bar=strip.current
   const fit=()=>{
     if(bar&&bar.clientWidth>0&&bar.scrollWidth>bar.clientWidth+1&&shown.length>2)
       limit({key:layoutKey,count:shown.length-1})
   }
   fit()
   if(!bar)return
   const observer=new ResizeObserver(fit)
   observer.observe(bar)
   return()=>observer.disconnect()
 },[layoutKey,shown.length])
 const rest=[...top.filter(v=>!shown.includes(v)),...extra.filter(v=>v!=='settings'&&!shown.includes(v))]
 const extended:View[]=['nodes','arena','map','bench']
 const active=count
 useEffect(()=>{
  if(!more)return
  const down=(e:PointerEvent)=>{if(!menu.current?.contains(e.target as Node))M(false)}
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){e.stopPropagation();M(false);menu.current?.querySelector('button')?.focus()}}
  const hide=()=>M(false)
  window.addEventListener(dialogOpening,hide)
  document.addEventListener('pointerdown',down);document.addEventListener('keydown',key,true)
  return ()=>{window.removeEventListener(dialogOpening,hide);document.removeEventListener('pointerdown',down);document.removeEventListener('keydown',key,true)}
 },[more])
 function nav(v:View){const [label,Icon,tip]=pages[v];return <Button key={v} hint={tr(tip)} data-view={v} aria-current={view===v?'page':undefined} className={'navitem '+(view===v?'selected':'')} onClick={()=>{M(false);go(v)}}><Icon/><span>{tr(label)}</span>{v==='downloads'&&!!active&&<b>{active}</b>}</Button>}
 return <><header className="topbar" data-tauri-drag-region><div className="identity" data-tauri-drag-region><Button className="brand plain" label="EDEN Carbon" onClick={()=>go('home')}><Mark size={30}/><span>EDEN Carbon</span></Button><ModeSwitch/></div>
 <Button className="palettebar" onClick={()=>open('palette')} label={tr("Cerca modelli, comandi, chat e progetti")}><Search size={22}/><span>{tr("Cerca modelli, comandi, chat e progetti")}</span><kbd>Ctrl K</kbd></Button>
 <div className="tools" data-tauri-drag-region><Button className="plain local" onClick={()=>s.connection?.active?go('connections'):s.profile.offline?open('profile'):go('connections','choose')} hint={s.connection?.active?tr("Servizio di chat collegato"):s.profile.offline?tr("Solo locale"):tr("Connessioni")}><span className="dot"/>{s.connection?.active?s.connection.engine:s.profile.offline?tr("Solo locale"):tr("Locale")}</Button>
 <Button data-view="settings" className="icon settingsbtn" aria-current={view==='settings'?'page':undefined} label={tr('Impostazioni')} onClick={()=>go('settings')}><Settings2/></Button>
 <ViewControls/>
 <Button className="profile" label={tr("Profilo")} hint={s.restored?tr("Copia ripristinata"):s.personalProfile?tr("Profilo personale"):tr("Profilo standard")} onClick={()=>open('profile')}><Avatar profile={s.profile}/><strong>{userLabel(s.profile.name)}</strong><ChevronRight size={15}/></Button>
 {(active>0||s.jobs.some(j=>['running','starting','queued'].includes(j.status))||s.paused||view==='noca'||view==='desktop')&&<div className="transport"><Button className="icon" label={s.paused?tr("Riattiva coda"):tr("Pausa globale")} onClick={()=>change('global',{action:s.paused?'resume':'pause'})}>{s.paused?<Play size={17}/>:<Pause size={17}/>}</Button>
 <Button className="icon" label={tr("Arresta tutto")} onClick={()=>change('global',{action:'stop'},'Arresto globale attivo')}><Square size={16}/></Button></div>}
 </div><WindowButtons/></header>
 <nav className="nav" aria-label={tr("Sezioni")}><div className="navstrip" ref={strip}>{shown.map(nav)}</div>
 <div className="more" ref={menu} onBlur={event=>{if(event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))M(false)}}><Button className={'navitem '+(rest.includes(view)?'selected':'')} aria-expanded={more} aria-controls={more?'other-sections':undefined} onClick={()=>M(!more)}><Ellipsis/>{tr("Altro")}</Button>
 {more&&<div id="other-sections" className="popup nav-popup">
 {([['Spazio di lavoro',['home','chat','automations','spaces','library','search','research','graph','reports','canvas','studio']],['Modelli e strumenti',['hub','agents','nodes','noca','arena','map','voice','desktop','extensions','connections','remote']],['Sistema',['downloads','components','system','bench','storage','backup']]] as [string,View[]][]).map(([title,items])=>{const selected=items.filter(v=>rest.includes(v)&&(!simple||!extended.includes(v)));return selected.length?<section key={title}><h3>{tr(title)}</h3>{selected.map(nav)}</section>:null})}
 {simple&&<details className="advanced-nav"><summary>{tr('Strumenti avanzati')}</summary>
 <div>{extended.filter(v=>rest.includes(v)).map(nav)}</div>
 </details>}
 <div className="nav-popup-end"><Button className="navitem" onClick={()=>{M(false);open('guide')}}><span className="question">?</span>{tr("Guida offline")}</Button></div></div>}</div></nav>
 {s.paused&&<div className="pausebanner"><span>{s.stopped?tr("Arresto globale attivo. I lavori annullati non verranno riavviati."):tr("Coda in pausa. Riprendi manualmente i lavori interrotti.")}</span><Button onClick={()=>change('global',{action:'resume'})}>{tr("Riattiva coda")}</Button></div>}
 <SetupProgress/>
 </>
}
function StatusFooter(){
 const s=useStateData(),{active,paused,failed}=downloadStatus(s.transfers)
 // With the queue idle every transfer is finished. Match downloadLists:
 // only an explicit null means that its history record has been hidden.
 const idle=!failed&&!active&&!paused
 const history=idle&&s.transfers.some(t=>t.historyEntry!==null)
 const icon=failed?<AlertTriangle size={15}/>:paused&&!active?<Pause size={15}/>:history?<History size={15}/>:<Download size={15}/>
 const label=failed?tr('Download da controllare · {n}',{n:failed}):
   active?tr('Download in corso · {n}',{n:active}):paused?tr('Download in pausa · {n}',{n:paused}):
   history?tr('Cronologia download'):tr('Apri download')
 return <footer className="statusfooter"><span>{s.lightLaunch?
   <Button className="plain small" data-light-launch="" onClick={()=>go('settings','hardware')} hint={tr('Caricamento manuale dei modelli per questa sessione')}>
    <Feather size={15} aria-hidden/>{tr('Avvio leggero')}
   </Button>:'EDEN Carbon'} <span className="minor">· {s.portable?tr('Portatile'):'Windows'} · {s.connection?.active&&s.connection.cloud?s.connection.engine+' · API':s.profile.offline?tr("Solo locale"):tr("Inferenza locale")}</span></span>
 <Button className="plain" data-transfer-status="" hint={idle?tr('Nessun download attivo'):undefined}
   onClick={()=>go('downloads',failed?'errors':history?'history':undefined)}>
   {icon}{label}
 </Button><Button className="question" label={tr("Guida offline")} onClick={()=>open('guide')}>?</Button></footer>
}
class Boundary extends Component<{children:ReactNode},{error?:Error}>{
 state:{error?:Error}={}
 static getDerivedStateFromError(error:Error){return {error}}
 render(){return this.state.error?<section className="panel column"><h2>{tr("Impossibile aprire la vista")}</h2><p>{this.state.error.message}</p><Button onClick={()=>{go('home');this.setState({error:undefined})}}>{tr("Torna alla Home")}</Button></section>:this.props.children}
}
function Workspace(){
 const s=useStateData(),{view}=route.use()
 useAppearance(s.profile)
 useWindowView(s.profile.zoom)
 useEffect(()=>{
  function key(e:KeyboardEvent){
   if(e.key==='F1'){
    if(e.defaultPrevented||e.isComposing)return
    e.preventDefault()
    if(!e.repeat)focusedHelp(e.target)
    return
   }
   // Component-owned dialogs (including approvals) are outside modal.
   // A global shortcut must not replace their view or expose live commands.
   if(e.ctrlKey&&(e.key===','||e.key.toLowerCase()==='k')){
    if(e.defaultPrevented||e.isComposing||e.altKey||e.metaKey)return
    e.preventDefault()
    if(e.repeat||modal.get().length||document.querySelector('dialog[open]'))return
    if(e.key===',')go('settings')
    else open('palette')
    return
   }
   if(e.ctrlKey&&e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='x'){
    e.preventDefault()
    if(!e.repeat)void action('global',{action:'stop'})
    return
   }
   // Local dialogs (read-aloud, model choice, draft review) receive Escape
   // before the browser dispatches their cancel event. Never stop the
   // underlying chat too, including a held key after dismissal.
   const dialog=modal.get().length||document.querySelector('dialog[open]')
   if(e.repeat&&dialog&&(e.key==='Escape'||e.key==='Enter'&&e.target instanceof HTMLButtonElement)){
    e.preventDefault()
    return
   }
   if(dialog||e.defaultPrevented||e.isComposing||e.repeat)return
   if(e.key==='Escape'&&route.get().view==='chat'){
    const job=activeChat(current());if(job)void action('job.action',{id:job.id,action:'cancel'})
   }
  }
  window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)
 },[])
 if(!s.intro)return <div className="shell intro-shell"><Dialogs/><Toast/></div>
 return <div className={'shell view-'+view} data-mode={s.profile.mode==='advanced'?'hard':'easy'}>
 <Navigation view={view}/><RemoteBanner/><ReleaseNotice/><PreparationBar/>
 {s.startupFallback&&<div className="restored-copy inline wrap" role="alert">
   {tr('Il profilo di avvio non è disponibile. È aperto il profilo standard.')}
   <Button className="small" onClick={()=>open('profiles')}>{tr('Cambia profilo')}</Button>
 </div>}
 {s.restored&&<div className="restored-copy">{tr('Copia ripristinata')} · {tr('Le modifiche restano in questa copia.')}</div>}
 <main className="content"><Boundary key={view}><Suspense fallback={<div className="splash"><LoaderCircle className="spin"/>{tr("Apertura…")}</div>}><Viewport view={view}/></Suspense></Boundary></main>
 <StatusFooter/><Dialogs/><Toast/></div>
}
function App(){
 const data=snapshot.use(),error=bootError.use()
 if(!data)return <div className="splash"><WindowButtons floating/><Mark size={45}/><h1>EDEN Carbon</h1>{error?<><p>{error}</p><Button primary onClick={()=>location.reload()}>{tr("Riprova")}</Button></>:<LoaderCircle className="spin"/>}</div>
 return <Workspace/>
}
createRoot(document.getElementById('root')!).render(<App/>)
void start()

import {Component,lazy,Suspense,useEffect,useState} from 'react'
import type {ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {LoaderCircle} from 'lucide-react'
import {activeChat,action,bootError,go,modal,open,route,snapshot,start,useStateData,current} from './client'
import {Dialogs,focusedHelp} from './Dialogs'
import {useAppearance} from './Appearance'
import {tr} from './i18n'
import {Button,Mark,Toast} from './ui'
import {Navigation,useNavigation} from './hud/Navigation'
import {ParticleField} from './hud/ParticleField'
import Home from './Home'
import {initialText} from './launch/open'
import {PreparationBar} from './continuity'
import Hub,{Downloads} from './Hub'
import type {View} from './types'
import './styles.css'
import {ReleaseNotice} from './Updates'
import {useWindowView} from './ViewControls'
import './layout.css'

import './projects.css'
import {WindowButtons} from './WindowButtons'
import RemoteBanner from './remote/Banner'
import './window-frame.css'
import './start-desk.css'
import './chat-layout/workspace.css'
import './hud/navigation.css'
import './hud/finish.css'
const Agents=lazy(()=>import('./Agents'))
const ChatView=lazy(()=>import('./Chat'))
const Spaces=lazy(()=>import('./Spaces'))
const Routines=lazy(()=>import('./routines'))
const Components=lazy(()=>import('./Packages'))
const Noca=lazy(()=>import('./Noca'))
const SettingsView=lazy(()=>import('./Preferences'))
const Library=lazy(()=>import('./Library'))
const SearchPage=lazy(()=>import('./library/SearchPage'))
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
function Viewport({view,wide,setWide}:{view:View;wide:boolean;setWide:React.Dispatch<React.SetStateAction<boolean>>}){
 const s=useStateData()
 switch(view){
  case 'chat':return <ChatView wide={wide} setWide={setWide}/>
  case 'spaces':return <Spaces/>
  case 'system':return <Home system/>
  case 'components':return <Components/>
  case 'noca':return <Noca/>
  case 'downloads':return <Downloads/>
  case 'hub':return <Hub/>
  case 'agents':return <Agents/>
  case 'automations':return <Routines key={s.project} initialGoal={initialText(route.get(),s.project)}/>
  case 'library':case 'reports':return <Library mode={view}/>
  case 'search':return <SearchPage key={JSON.stringify([s.profile.id,s.project,view])}/>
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

class Boundary extends Component<{children:ReactNode},{error?:Error}>{
 state:{error?:Error}={}
 static getDerivedStateFromError(error:Error){return {error}}
 render(){return this.state.error?<section className="panel column"><h2>{tr("Impossibile aprire la vista")}</h2><p>{this.state.error.message}</p><Button onClick={()=>{go('home');this.setState({error:undefined})}}>{tr("Torna alla Home")}</Button></section>:this.props.children}
}
function Workspace(){
 const s=useStateData(),{view}=route.use()
 const [wide,setWide]=useState(false)
 useEffect(()=>{if(view!=='chat')setWide(false)},[view])
 const nav=useNavigation(s.profile.id,view==='chat'&&wide)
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
   // The route changes before the conversation is available on first load.
   if(e.key==='Escape'&&route.get().view==='chat'&&document.querySelector('.view-chat > main > .conversation')){
    const job=activeChat(current());if(job)void action('job.action',{id:job.id,action:'cancel'})
   }
  }
  window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)
 },[])
 if(!s.intro)return <div className="shell intro-shell"><Dialogs/><Toast/></div>
 return <div className={'shell hud-shell view-'+view} data-hud-layout={nav.layout} data-mode={s.profile.mode==='advanced'?'hard':'easy'}>
 {s.profile.backdrop!=='off'&&['chat','spaces','agents','downloads','hub','components','settings','connections','automations','noca','library','voice'].includes(view)&&
   <ParticleField form="ribbon" profile={s.profile}/>}
 <Navigation view={view} nav={nav}/><RemoteBanner/><ReleaseNotice/><PreparationBar/>
 {s.startupFallback&&<div className="restored-copy inline wrap" role="alert">
   {tr('Il profilo di avvio non è disponibile. È aperto il profilo standard.')}
   <Button className="small" onClick={()=>open('profiles')}>{tr('Cambia profilo')}</Button>
 </div>}
 {s.restored&&<div className="restored-copy">{tr('Copia ripristinata')} · {tr('Le modifiche restano in questa copia.')}</div>}
 <main key={view} className="content"><Boundary><Suspense fallback={<div className="splash" role="status"><LoaderCircle className="spin" aria-hidden/>{tr("Apertura…")}</div>}><Viewport view={view} wide={wide} setWide={setWide}/></Suspense></Boundary></main>
 <Dialogs/><Toast/></div>
}
function App(){
 const data=snapshot.use(),error=bootError.use()
 if(!data)return <div className="splash"><WindowButtons floating/><Mark size={45}/><h1>EDEN Carbon</h1>{error?<><p>{error}</p><Button primary onClick={()=>location.reload()}>{tr("Riprova")}</Button></>:<LoaderCircle className="spin"/>}</div>
 return <Workspace/>
}
createRoot(document.getElementById('root')!).render(<App/>)
void start()

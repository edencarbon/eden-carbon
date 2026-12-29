import {useId,useLayoutEffect,useRef,useState} from 'react'
import {ArrowRight,ChevronRight,Monitor,MessageSquare,Shield,SlidersHorizontal,UserRound,BookOpen,ArrowUpRight,RotateCcw,Globe,Scale,Pause,Play} from 'lucide-react'
import {Button,PageHead,Select} from './ui'
import {change,go,open,route,useStateData,current,fail,telemetry,measure} from './client'
import {LanguageList,ThemeList,Energy} from './Appearance'
import AccentPicker from './AccentPicker'
import {BackgroundChoice} from './hud/BackgroundChoice'
import {MotionChoice} from './hud/MotionChoice'
import {useMotion} from './hud/motion'
import {resetPanels} from './hud/panelPreferences'
import {Updates} from './Updates'
import {Reference} from './Reference'
import {ModeSwitch} from './ModeSwitch'
import {queueDisplayChange,ZoomRange} from './ViewControls'
import {tr} from './i18n'
import {pages} from './registry'
import {SettingsDialog} from './Dialogs'
import type {Profile,View} from './types'
import type {PreferenceTarget} from './command-phrases'
import type {KeyboardEvent,ReactNode} from 'react'
import './settings-hud.css'

const menu=[['general','Generali',Monitor],['chat','Chat e risposte',MessageSquare],['hardware','Motori e componenti',SlidersHorizontal],['network','Connessioni',Globe],['privacy','Dati e privacy',Shield],['updates','Aggiornamenti',ArrowUpRight],['about','Informazioni e licenze',Scale]] as const
type Section=typeof menu[number][0]

// The palette and the directory navigate to the current choice. Searching
// for a setting must not select a different value or trigger a reset.
const focusControls:Record<PreferenceTarget,string>={
 'ui-mode':'.mode-field button[aria-pressed=true]',
 'ui-theme':'.themegrid button[aria-pressed=true]',
 'ui-accent':'.accent-picker input:checked',
 'ui-backdrop':'[data-backdrop-choice][aria-pressed=true]',
 'ui-zoom':'.prefs-zoom input[type=range]',
 'ui-density':'[data-setting=density] select',
 'ui-start':'[data-setting=start] select',
 'ui-motion':'[data-motion-choice][aria-pressed=true]',
 'ui-wave':'[data-wave-toggle]',
 'ui-language':'.languagegrid button[aria-pressed=true]',
}

function SettingsNav({show,bodyId}:{show:Section;bodyId:string}){
 const nav=useRef<HTMLElement>(null)
 useLayoutEffect(()=>{
  // Keep the current section visible when zoom or the sidebar changes the
  // rail's orientation. Only scroll the rail, never the form being edited.
  const rail=nav.current
  if(!rail)return
  const reveal=()=>{
   if(rail.scrollWidth<=rail.clientWidth)return
   const button=rail.querySelector('button:focus-visible')??rail.querySelector('[aria-pressed=true]')
   if(!button)return
   const bounds=rail.getBoundingClientRect(),item=button.getBoundingClientRect()
   if(item.left<bounds.left)rail.scrollLeft+=item.left-bounds.left-6
   else if(item.right>bounds.right)rail.scrollLeft+=item.right-bounds.right+6
  }
  reveal()
  const resize=new ResizeObserver(reveal)
  resize.observe(rail)
  return ()=>resize.disconnect()
 },[show])
 function move(e:KeyboardEvent<HTMLElement>){
  if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return
  const buttons=Array.from(e.currentTarget.querySelectorAll('button'))
  const index=buttons.findIndex(button=>button===e.target)
  if(index<0)return
  const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:
   e.key==='ArrowRight'||e.key==='ArrowDown'?(index+1)%buttons.length:
   e.key==='ArrowLeft'||e.key==='ArrowUp'?(index+buttons.length-1)%buttons.length:undefined
  if(next!==undefined){e.preventDefault();buttons[next]?.focus()}
 }
 return <nav className="prefsnav list" ref={nav} aria-label={tr('Impostazioni')} onKeyDown={move}>
  {menu.map(([key,label,Icon])=><Button key={key} aria-pressed={show===key} aria-controls={bodyId}
    onClick={()=>{if(show!==key)go('settings',key)}}>
    <Icon size={17} aria-hidden="true"/><span>{tr(label)}</span>
  </Button>)}
 </nav>
}
function Line({name,info,infoId,children}:{name:string;info:string;infoId?:string;children:ReactNode}){
 return <div className="prefsline"><div><h3>{tr(name)}</h3><small id={infoId}>{info}</small></div>{children}</div>
}
function Jump({view,target,action}:{view:View;target?:string;action:string}){
 return <Button className="small" onClick={()=>go(view,target)}>{tr(action)}<ArrowRight size={15} aria-hidden="true"/></Button>
}
function WaveChoice({profile,save}:{profile:Profile;save:(patch:Partial<Profile>)=>Promise<unknown>}){
 const {interactive}=useMotion(profile)
 const hint=useId()
 const paused=profile.wavePaused===true
 const Icon=paused?Play:Pause
 const [saving,setSaving]=useState(false)
 async function toggle(){
   if(!interactive||saving)return
   setSaving(true)
   try{await save({wavePaused:!paused})}catch(error){fail(error)}finally{setSaving(false)}
 }
 return <Line name="Onda della Home" infoId={hint} info={tr(interactive?
   'La pausa ferma solo il logo e i punti della Home.':'L’onda richiede lo sfondo interattivo e le animazioni attive.')}>
   <button type="button" className="button small" data-wave-toggle="" aria-describedby={hint}
     aria-disabled={!interactive||saving} aria-busy={saving||undefined} onClick={()=>void toggle()}>
     <Icon size={16} aria-hidden/>{tr(paused?'Riprendi l’onda':'Metti in pausa l’onda')}
   </button>
 </Line>
}
function ZoomSetting({value,commit}:{value:number;commit:(zoom:number)=>Promise<void>}){
 const [draft,preview]=useState<{value:number;pending?:boolean}>()
 function save(){
  if(!draft||draft.pending)return
  const request={value:draft.value,pending:true}
  preview(request)
  // An earlier write must never reset the slider during the next drag.
  void commit(request.value).catch(fail).finally(()=>preview(active=>active===request?undefined:active))
 }
 return <div className="prefs-zoom"><ZoomRange value={draft?.value??value} change={value=>preview({value})} save={save}/></div>
}
function GpuMonitor({profile,lightLaunch,set}:{profile:Profile;lightLaunch?:boolean;set:(patch:Partial<Profile>)=>Promise<unknown>}){
 // The profile is usable before the first system sample arrives, even if it fails.
 const sample=telemetry.use().at(-1)
 const suspended=lightLaunch===true||sample?.gpuMonitorSuspended===true
 const [saving,setSaving]=useState(false)
 async function toggle(enabled:boolean){
  if(suspended||saving)return
  setSaving(true)
  try{await set({gpuMonitor:enabled});await measure()}catch(error){fail(error)}finally{setSaving(false)}
 }
 return <Line name="Monitoraggio GPU" info={suspended?tr("Letture sospese per questo avvio. Il profilo resta invariato."):tr("Mostra i dati GPU in Sistema. La ricerca di motori e i benchmark possono rilevare la GPU anche a monitoraggio spento.")}>
  <label className="check"><input type="checkbox" aria-label={tr("Monitoraggio GPU")} checked={!suspended&&profile.gpuMonitor!==false} disabled={suspended} aria-disabled={saving||suspended} aria-busy={saving} onChange={e=>void toggle(e.target.checked)}/>{tr(!suspended&&profile.gpuMonitor!==false?'Attivo':'Disattivato')}</label>
 </Line>
}
export default function Preferences(){
 const s=useStateData(),p=s.profile,page=route.use(),{target}=page
 const [show,label]=menu.find(([key])=>key===target)??menu[0]
 const bodyId=useId()
 useLayoutEffect(()=>{
  if(!target||!Object.hasOwn(focusControls,target))return
  const frame=requestAnimationFrame(()=>{
   if(route.get()!==page||!document.hasFocus()||document.querySelector('dialog[open]'))return
   const control=document.getElementById(bodyId)?.querySelector<HTMLElement>(focusControls[target as PreferenceTarget])
   if(!control)return
   const details=control.closest('details')
   if(details)details.open=true
   control.focus({preventScroll:true})
   const area=control.closest('.accent-choice, .backdrop-choice, .motion-choice, .prefsline, .mode-field, .prefs-zoom, .prefs-extra')??control
   area.scrollIntoView({block:'center',inline:'nearest'})
  })
  return ()=>cancelAnimationFrame(frame)
 },[bodyId,page,target])
 // The window controls and sidebar replace the same profile record.
 const set=(patch:Partial<Profile>)=>queueDisplayChange(async()=>{
  const profile=current().profile
  if(profile.id===p.id)await change('profile',{value:{...profile,...patch}})
 })
 const [pendingNetwork,network]=useState<boolean>()
 const localInfoId=useId()
 async function switchNetwork(value:boolean){
  if(pendingNetwork!==undefined)return
  network(value)
  try{await set({offline:value})}catch(error){fail(error)}finally{network(undefined)}
 }
 return <><PageHead title={tr('Impostazioni')}><Button onClick={()=>open('profile')}><UserRound size={18}/>{tr('Profilo locale')}</Button></PageHead>
 <div className="settings-hud"><div className="prefs">
 <SettingsNav show={show} bodyId={bodyId}/>
 <div className="prefsbody" role="region" aria-label={tr(label)} id={bodyId}>
 {show==='updates'&&<Updates/>}
 {show==='general'&&<>
 <section className="panel column">
 <div className="inline spread"><h2>{tr('Interfaccia')}</h2><small>{tr('Le modifiche si salvano automaticamente.')}</small></div>
 <ModeSwitch explain/>
 </section>
 <section className="panel column"><div className="inline spread"><h2>{tr('Aspetto')}</h2><Button className="plain small" onClick={async()=>{
   await set({theme:'dark',accent:'default',density:'normal',zoom:100,motion:true,motionOverride:false,wavePaused:false,backdrop:'interactive',chatPanel:30,chatDetails:false,simpleChatDetails:false})
   if(current().profile.id===p.id)resetPanels(p.id)
 }}><RotateCcw size={16}/>{tr('Ripristina aspetto')}</Button></div>
 <ThemeList value={p.theme} accent={p.accent} onChange={theme=>set({theme})}/>
 <AccentPicker value={p.accent} onChange={accent=>set({accent})}/>
 <BackgroundChoice profile={p} save={backdrop=>set({backdrop})}/>
 <MotionChoice key={p.id} profile={p} save={set}/>
 <WaveChoice key={'wave-'+p.id} profile={p} save={set}/>
 <ZoomSetting key={p.id} value={p.zoom} commit={zoom=>set({zoom})}/>
 <details className="prefs-extra">
 <summary><ChevronRight size={16} aria-hidden="true"/>{tr('Densità e avvio')}</summary>
 <div className="formgrid">
 <label data-setting="density">{tr('Densità')}<Select label={tr('Densità')} items={[[ 'normal',tr('Normale')],['compact',tr('Compatta')]]} value={p.density} onChange={density=>set({density})}/></label>
 <label data-setting="start">{tr('Area iniziale')}<Select label={tr('Area iniziale')} items={(['home','chat','spaces','hub','library','system','nodes'] as View[]).map(v=>[v,tr(pages[v][0])])} value={p.start} onChange={start=>set({start:start as View})}/></label>
 </div></details></section>
 <section className="panel column"><h2>{tr('Lingua')}</h2><LanguageList select={locale=>{void set({locale}).catch(fail)}}/></section>
 </>}
 {show==='chat'&&<SettingsDialog page/>}
 {show==='hardware'&&<><section className="panel column"><h2>{tr('Prestazioni')}</h2><Energy profile={p} set={set}/><GpuMonitor profile={p} lightLaunch={s.lightLaunch} set={set}/>
 {s.lightLaunch&&<div className="prefsline" data-light-info=""><div><h3>{tr('Avvio leggero')}</h3>
   <small>{tr('In questa finestra i modelli si caricano solo su richiesta. EDEN ha saltato il controllo aggiornamenti e le letture periodiche della GPU. Usa il collegamento normale per riattivare le preferenze salvate.')}</small></div>
   <Button className="small" onClick={()=>go('hub','installed')}>{tr('Modelli locali')}<ArrowRight size={16}/></Button>
 </div>}</section>
 <section className="panel column"><h2>{tr('Motori e componenti')}</h2>
 <Line name="Motori e GPU" info={tr("Confronta CPU, Vulkan e CUDA sul tuo PC.")}><Jump view="bench" action="Apri confronto"/></Line>
 <Line name="Voce locale" info={tr('Configura dettatura e lettura. In chat, Chiamata usa un GGUF locale o Basalt avviato da EDEN.')}><Jump view="voice" action="Configura voce"/></Line>
 <Line name="Assistente desktop" info={tr('Apri gli schermi di Windows o NOCA, oppure analizza un’immagine sul PC.')}><Jump view="desktop" action="Apri assistente"/></Line>
 <Line name="Requisiti Windows" info={tr('Controlla il motore e consulta le istruzioni per driver e lingue OCR.')}><Jump view="components" target="Necessari" action="Apri requisiti"/></Line>
 <Line name="Componenti" info={tr('Gestisci i pacchetti per motori, audio, visione e NOCA.')}><Jump view="components" action="Apri componenti"/></Line>
 <Line name="Download" info={tr("Controlla avanzamento, priorità e limiti di rete.")}><Jump view="downloads" action="Vedi download"/></Line>
 </section></>}
 {(show==='network'||show==='privacy')&&<section key={show} className="panel column"><h2>{tr(show==='network'?'Connessioni':'Dati e privacy')}</h2>
 <Line name="Solo locale" infoId={localInfoId} info={
   tr(p.offline?'Non puoi avviare NOCA finché questa modalità è attiva.':
     'Salva prima il lavoro sui desktop NOCA. L’attivazione li chiude ed elimina i loro dati temporanei.')+' '+
   tr('Mette in pausa i download di rete e scollega API, server manuali, MCP ed EDEN Remote. La chat locale resta disponibile.')}>
   <label className="check"><input type="checkbox" checked={pendingNetwork??p.offline} aria-label={tr('Solo locale')} aria-describedby={localInfoId}
     aria-busy={pendingNetwork!==undefined} aria-disabled={pendingNetwork!==undefined} onChange={e=>void switchNetwork(e.target.checked)}/>
     {pendingNetwork!==undefined?'…':tr(p.offline?'Attivo':'Disattivato')}</label>
 </Line>
 {show==='network'?<>
 <Line name="Basalt sul PC" info={tr("Scegli il modello e avvia Basalt da EDEN.")}><Jump view="connections" target="managed" action="Gestisci Basalt"/></Line>
 <Line name="Server manuale" info={tr("Collega Strata, Ollama o un altro servizio già avviato sul PC.")}><Jump view="connections" target="local" action="Collega servizio"/></Line>
 <Line name="Chiavi API" info={tr("Scegli servizio e modello per la chat.")}><Jump view="connections" target="api" action="Collega API"/></Line>
 <Line name="MCP" info={tr('Collega un server MCP e autorizza ogni chiamata.')}><Jump view="extensions" target="mcp" action="Configura MCP"/></Line>
 <Line name="EDEN Remote" info={tr('Autorizza un altro dispositivo')}><Jump view="remote" action="Apri EDEN Remote"/></Line>
 </>:<>
 <Line name="Archiviazione" info={tr("Controlla lo spazio, verifica i duplicati e gestisci la cache.")}><Jump view="storage" action="Gestisci spazio"/></Line>
 <Line name="Backup" info={tr("Salva progetti e ripristina una copia separata.")}><Jump view="backup" action="Apri backup"/></Line>
 <Line name="Dati locali" info={tr("Chat, note e impostazioni vengono salvate in questo account Windows. Non sono cifrate da EDEN.")}><Button onClick={()=>open('profile')}><UserRound size={18}/>{tr('Profilo locale')}</Button></Line>
 <Line name="Trasparenza" info={tr("Nessuna telemetria di EDEN. Le connessioni esterne richiedono una tua azione.")}><Reference privacyOnly/></Line>
 </>}
 </section>}
 {show==='about'&&<section className="panel column"><h2>EDEN Carbon</h2><p>{s.update.version} · Windows x64 · {tr('Versione di prova non firmata')}</p>
 <Reference/>
 <Line name="Software" info={tr("EDEN Carbon è distribuito con licenza MIT. I componenti e i modelli hanno licenze proprie.")}><Jump view="components" action="Apri componenti"/></Line>
 <Line name="Guida offline" info={tr("Premi F1 su un controllo per saperne di più.")}><Button onClick={()=>open('guide')}><BookOpen size={17}/>{tr('Guida offline')}</Button></Line></section>}
 </div></div></div></>
}

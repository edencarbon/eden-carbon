import {useEffect,useRef,useState} from 'react'
import {ArrowRight,ChevronRight,Monitor,MessageSquare,Shield,SlidersHorizontal,UserRound,BookOpen,ArrowUpRight,RotateCcw,Globe,Scale,HardDrive} from 'lucide-react'
import {Button,PageHead,Select} from './ui'
import {change,go,open,route,useStateData,current,fail,telemetry,measure} from './client'
import {LanguageList,ThemeList,Energy} from './Appearance'
import AccentPicker from './AccentPicker'
import {Updates} from './Updates'
import {Reference} from './Reference'
import {ModeSwitch} from './ModeSwitch'
import {ZoomRange} from './ViewControls'
import {tr} from './i18n'
import {pages} from './registry'
import {SettingsDialog} from './Dialogs'
import type {Profile,View} from './types'
import type {ReactNode} from 'react'
const menu=[['general','Generali',Monitor],['chat','Chat e risposte',MessageSquare],['hardware','Motori e componenti',SlidersHorizontal],['network','Connessioni',Globe],['privacy','Dati e privacy',Shield],['updates','Aggiornamenti',ArrowUpRight],['about','Informazioni e licenze',Scale]] as const
function Line({name,info,children}:{name:string;info:string;children:ReactNode}){
 return <div className="prefsline"><div><h3>{tr(name)}</h3><small>{tr(info)}</small></div>{children}</div>
}
function Jump({view,target}:{view:View;target?:string}){
 return <Button onClick={()=>go(view,target)}>{tr(pages[view][0])}<ArrowRight size={17}/></Button>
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
 return <Line name="Monitoraggio GPU" info={suspended?tr("Letture sospese per questo avvio. Il profilo resta invariato."):tr("Mostra i dati GPU in Home e Sistema. La ricerca di motori e i benchmark possono rilevare la GPU anche a monitoraggio spento.")}>
  <label className="check"><input type="checkbox" aria-label={tr("Monitoraggio GPU")} checked={!suspended&&profile.gpuMonitor!==false} disabled={saving||suspended} onChange={e=>void toggle(e.target.checked)}/>{tr(!suspended&&profile.gpuMonitor!==false?'Attivo':'Disattivato')}</label>
 </Line>
}
export default function Preferences(){
 const s=useStateData(),p=s.profile,{target}=route.use()
 const [show,panel]=useState(target||'general'),[zoom,setZoom]=useState(p.zoom)
 useEffect(()=>setZoom(p.zoom),[p.zoom])
 useEffect(()=>{if(target)panel(target)},[target])
 // A profile write replaces the entire record. Apply each edit to the
 // refreshed profile so fast color, theme and size changes do not race.
 const pending=useRef(Promise.resolve())
 const set=(patch:Partial<Profile>)=>{
  const write=pending.current.then(async()=>{
   const profile=current().profile
   if(profile.id===p.id)await change('profile',{value:{...profile,...patch}})
  })
  pending.current=write.catch(()=>{})
  return write
 }
 const [pendingNetwork,network]=useState<boolean>()
 async function switchNetwork(value:boolean){
  if(pendingNetwork!==undefined)return
  network(value)
  try{await set({offline:value})}catch(error){fail(error)}finally{network(undefined)}
 }
 const saveZoom=()=>{if(current().profile.zoom!==zoom)void set({zoom}).catch(fail)}
 return <><PageHead title={tr('Impostazioni')}><Button onClick={()=>open('profile')}><UserRound size={18}/>{tr('Profilo locale')}</Button></PageHead>
 <div className="prefs"><div className="prefsnav panel list">{menu.map(([key,label,Icon])=><Button key={key} aria-pressed={show===key} onClick={()=>panel(key)}><Icon/><span>{tr(label)}</span><ChevronRight size={16}/></Button>)}</div>
 <div className="prefsbody">
 {show==='updates'&&<Updates/>}
 {show==='general'&&<>
 <section className="panel column"><div className="inline spread"><h2>{tr('Aspetto')}</h2><Button className="plain small" onClick={()=>set({theme:'dark',accent:'default',density:'normal',zoom:100,motion:true,chatPanel:30,chatDetails:true,simpleChatDetails:false,mode:'simple'})}><RotateCcw size={16}/>{tr('Ripristina aspetto')}</Button></div>
 <ThemeList value={p.theme} accent={p.accent} onChange={theme=>set({theme})}/>
 <AccentPicker value={p.accent} onChange={accent=>set({accent})}/>
 <div className="formgrid"><ZoomRange value={zoom} change={setZoom} save={saveZoom}/>
 <label>{tr('Densità')}<Select label={tr('Densità')} items={[[ 'normal',tr('Normale')],['compact',tr('Compatta')]]} value={p.density} onChange={density=>set({density})}/></label>
 <label>{tr('Area iniziale')}<Select label={tr('Area iniziale')} items={(['home','chat','spaces','hub','library','system','nodes'] as View[]).map(v=>[v,tr(pages[v][0])])} value={p.start} onChange={start=>set({start:start as View})}/></label>
 <div className="field">{tr('Interfaccia')}<ModeSwitch explain onSelect={mode=>set({mode})}/></div>
 <label className="check"><input type="checkbox" checked={p.motion!==false} onChange={e=>set({motion:e.target.checked})}/>{tr('Animazioni')}</label></div>
 <small>{tr('Le modifiche si salvano automaticamente.')}</small></section>
 <section className="panel column"><h2>{tr('Lingua')}</h2><LanguageList select={locale=>set({locale})}/></section>
 </>}
 {show==='chat'&&<SettingsDialog page/>}
 {show==='hardware'&&<><section className="panel column"><h2>{tr('Prestazioni')}</h2><Energy profile={p} set={set}/><GpuMonitor profile={p} lightLaunch={s.lightLaunch} set={set}/>
 {s.lightLaunch&&<div className="prefsline" data-light-info=""><div><h3>{tr('Avvio leggero')}</h3>
   <small>{tr('In questa finestra i modelli si caricano solo su richiesta. EDEN ha saltato il controllo aggiornamenti e le letture periodiche della GPU. Usa il collegamento normale per riattivare le preferenze salvate.')}</small></div>
   <Button className="small" onClick={()=>go('hub','installed')}>{tr('Modelli locali')}<ArrowRight size={16}/></Button>
 </div>}</section>
 <section className="panel column">
 <Line name="Motori e GPU" info={tr("Confronta CPU, Vulkan e CUDA sul tuo PC.")}><Jump view="bench"/></Line>
 <Line name="Voce locale" info={tr('Detta con Whisper o Windows e ascolta il testo con Kokoro o Windows. Per parlare con un modello locale, apri Chat → Chiamata.')}><Jump view="voice"/></Line>
 <Line name="Componenti" info={tr("Controlla i requisiti e scegli quali pacchetti scaricare.")}><Jump view="components"/></Line>
 <Line name="Download" info={tr("Controlla avanzamento, priorità e limiti di rete.")}><Jump view="downloads"/></Line>
 </section></>}
 {(show==='network'||show==='privacy')&&<section className="panel column"><h2>{tr(show==='network'?'Connessioni':'Dati e privacy')}</h2>
 <Line name="Solo locale" info={tr("Disattiva le connessioni e sospendi i download. La chat con i modelli installati resta disponibile.")}><label className="check"><input type="checkbox" checked={pendingNetwork??p.offline} aria-label={tr('Solo locale')} aria-busy={pendingNetwork!==undefined} disabled={pendingNetwork!==undefined} onChange={e=>void switchNetwork(e.target.checked)}/>{pendingNetwork!==undefined?'…':tr(p.offline?'Attivo':'Disattivato')}</label></Line>
 {show==='network'?<>
 <Line name="MCP" info={tr('Collega un server MCP e autorizza ogni chiamata.')}><Jump view="extensions" target="mcp"/></Line>
 <Line name="Chiavi API" info={tr("Scegli servizio e modello per la chat.")}><Jump view="connections" target="api"/></Line>
 <Line name="Servizi locali" info={tr("Collega Basalt, Strata, Ollama o un altro servizio sul PC.")}><Jump view="connections"/></Line>
 </>:<>
 <Line name="Archiviazione" info={tr("Controlla lo spazio, verifica i duplicati e gestisci la cache.")}><Jump view="storage"/></Line>
 <Line name="Backup" info={tr("Salva progetti e ripristina una copia separata.")}><Jump view="backup"/></Line>
 <Line name="Dati locali" info={tr("Chat, note e impostazioni vengono salvate in questo account Windows. Non sono cifrate da EDEN.")}><Button onClick={()=>open('profile')}><UserRound size={18}/>{tr('Profilo locale')}</Button></Line>
 <Line name="Trasparenza" info={tr("Nessuna telemetria di EDEN. Le connessioni esterne richiedono una tua azione.")}><Reference privacyOnly/></Line>
 </>}
 </section>}
 {show==='about'&&<section className="panel column"><h2>EDEN Carbon</h2><p>{s.update.version} · Windows x64 · {tr('Versione di prova non firmata')}</p>
 <Reference/>
 <Line name="Software" info={tr("EDEN Carbon è distribuito con licenza MIT. I componenti e i modelli hanno licenze proprie.")}><Jump view="components"/></Line>
 <Line name="Guida offline" info={tr("Premi F1 su un controllo per saperne di più.")}><Button onClick={()=>open('guide')}><BookOpen size={17}/>{tr('Guida offline')}</Button></Line></section>}
 </div></div></>
}

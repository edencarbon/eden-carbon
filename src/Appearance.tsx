import {useLayoutEffect,useRef,useState} from 'react'
import {Moon,Sun,Monitor,Gem,Check,ArrowRight,ArrowLeft,HardDrive,Mic,Plug,Download,FolderOpen,ShieldCheck} from 'lucide-react'
import {api,change,current,fail,go,telemetry,useStateData} from './client'
import {Button,Dialog,Select} from './ui'
import {languages,tr,language} from './i18n'
import type {Profile,View} from './types'
import {ModeSwitch} from './ModeSwitch'
import {pickModel} from './Hub'
import {accentId, type Accent} from './accent'
import './appearance.css'
import './graphite.css'
import './accent.css'
function Flag({code}:{code:string}){
 const field=(color:string,x=0,y=0,width=36,height=24)=><rect x={x} y={y} width={width} height={height} fill={color}/>
 return <svg width="36" height="24" className="langflag" viewBox="0 0 36 24" aria-hidden="true">
 {code==='en'?<>{field('#12356d')}<path stroke="#fff" strokeWidth="5" d="M0 0L36 24M36 0L0 24"/><path stroke="#c8283d" strokeWidth="2" d="M0 0L36 24M36 0L0 24"/><path stroke="#fff" strokeWidth="8" d="M18 0v24M0 12h36"/><path stroke="#c8283d" strokeWidth="4.6" d="M18 0v24M0 12h36"/></>:code==='de'?<>{field('#191919')}{field('#ce1625',0,8,36,8)}{field('#ffce00',0,16,36,8)}</>:code==='es'?<>{field('#b31827')}{field('#ffce00',0,6,36,12)}<path fill="#ad2631" stroke="#f6efe4" strokeWidth=".5" d="M9 10h5v4l-2.5 1.5L9 14zM9 8h5v1H9z"/></>:<>{field('#fff')}{field(code==='it'?'#059354':'#153484',0,0,12)}{field(code==='it'?'#d43440':'#ed2939',24,0,12)}</>}
 </svg>
}
export function LanguageList({select}:{select:(value:string)=>unknown}){
 return <div className="languagegrid" role="group" aria-label={tr('Lingua')}>{languages.map(([code,label])=><Button lang={code} key={code} aria-pressed={language()===code} onClick={()=>select(code)}><Flag code={code}/><span>{label}</span>{language()===code&&<Check size={18}/>}</Button>)}</div>
}
const themes=[
 ['dark','Scuro',Moon],
 ['light','Chiaro',Sun],
 ['system','Come Windows',Monitor],
 ['graphite','Graphite',Gem],
] as const
const themeId=(value?:string)=>themes.find(([id])=>id===value)?.[0]??'dark'
export function ThemeList({value,accent,onChange}:{value?:string;accent?:Accent;onChange:(name:string)=>unknown}){
 const selected=themeId(value)
 const [busy,setBusy]=useState(false)
 const detail=accentId(accent)==='default'
   ?tr('Fondi scuri per OLED, selezioni ciano e dettagli viola per gli agenti.')
   :tr('Fondi scuri per OLED con il colore scelto per comandi e selezioni.')
 async function choose(id:string){
  if(busy||id===selected)return
  setBusy(true)
  try{await onChange(id)}finally{setBusy(false)}
 }
 return <div className="theme-options">
  <div className="themegrid" role="group" aria-label={tr('Tema')} aria-busy={busy||undefined}>
   {themes.map(([id,name,Icon])=><Button key={id} data-theme-choice={id}
     aria-pressed={id===selected} aria-disabled={busy} title={id==='graphite'?detail:undefined}
     onClick={()=>{void choose(id).catch(fail)}}>
    {id===selected?<Check size={18} strokeWidth={2.6} aria-hidden="true"/>:<Icon size={18} aria-hidden="true"/>}
    <span>{tr(name)}</span>
   </Button>)}
  </div>
  {selected==='graphite'&&<small>{detail}</small>}
 </div>
}
export function applyAppearance(p:Profile,systemLight=window.matchMedia('(prefers-color-scheme: light)').matches) {
 const html=document.documentElement
 html.style.setProperty('--scale','1')
 const choice=themeId(p.theme)
 html.dataset.theme=choice==='system'?(systemLight?'light':'dark'):choice
 const accent=accentId(p.accent)
 if(accent==='default')delete html.dataset.accent
 else html.dataset.accent=accent
 html.classList.toggle('compact',p.density==='compact')
 html.classList.toggle('reduce',p.motion===false)

}
export function useAppearance(p:Profile) {
 useLayoutEffect(()=>{
  const theme=window.matchMedia('(prefers-color-scheme: light)')
  const apply=()=>applyAppearance(p,theme.matches)
  apply();theme.addEventListener('change',apply)
  return ()=>theme.removeEventListener('change',apply)
 },[p.theme,p.accent,p.density,p.zoom,p.motion])
}
export function Energy({profile,set}:{profile:Profile;set:(v:Partial<Profile>)=>unknown}){
 const cpu=telemetry.use().at(-1)?.threadProfiles
 const used=cpu?.[profile.energy]??(profile.energy==='fast'?cpu?.performance:undefined)
 const total=cpu?.available??cpu?.fast??cpu?.performance
 return <div className="energypick"><label>{tr('Profilo energetico')}<Select label={tr('Profilo energetico')} items={[['eco',tr('Eco')],['balanced',tr('Bilanciato')],['fast',tr('Prestazioni')]]} value={profile.energy} onChange={energy=>set({energy})}/></label>
 {used!==undefined&&Number.isSafeInteger(used)&&used>0&&<div className="threadcount">
  <small>{tr('Thread CPU per la prossima richiesta')}</small>
  <strong>{total!==undefined&&Number.isSafeInteger(total)&&total>=used?tr('{used} su {total} disponibili',{used,total}):used}</strong>
 </div>}
 <small>{tr('I thread sono le unità di lavoro della CPU. Il profilo si adatta al PC e lascia invariate le impostazioni di Windows.')}</small></div>
}
export function Intro(){
 const s=useStateData(),[next,show]=useState(false),[name,N]=useState(s.profile.name==='Utente'?'':s.profile.name)
 const pending=useRef(Promise.resolve())
 // Save language, theme and mode in order before submitting the display name.
 const update=(patch:Partial<Profile>)=>{
  const write=pending.current.then(async()=>{await change('profile',{value:{...current().profile,...patch}})})
  pending.current=write.catch(()=>{})
  return write
 }
 async function finish(v:View,target?:string){
  await pending.current
  await api('profile',{value:{...current().profile,name:name.trim()||'Utente'}})
  await change('preferences',{key:'intro',value:true});go(v,target)
 }
 return <Dialog wide title="EDEN Carbon" onClose={()=>{void finish('home').catch(fail)}} footer={next?<><Button className="plain" onClick={()=>show(false)}><ArrowLeft size={17}/>{tr('Indietro')}</Button><Button onClick={()=>finish('home')}>{tr('Salta per ora')}</Button></>:<Button primary onClick={async()=>{await pending.current;show(true)}}>{tr('Continua')}<ArrowRight size={17}/></Button>}>
 <div className="setup column">
 <div className="setupstep"><span>{tr('Configurazione')} · {next?2:1} / 2</span><progress max={2} value={next?2:1}/></div>
 {!next?<><div><h1>{tr('Scegli la lingua')}</h1><p className="muted">{tr('Puoi cambiarla in Impostazioni.')}</p></div>
 <LanguageList select={locale=>update({locale})}/>
 <div className="list"><h3>{tr('Tema')}</h3><ThemeList value={s.profile.theme} accent={s.profile.accent} onChange={theme=>update({theme})}/></div></>:<>
 <h1>{tr('Come vuoi iniziare?')}</h1>
 <div className="intro-mode"><h3>{tr('Modalità interfaccia')}</h3><ModeSwitch explain onSelect={mode=>update({mode})}/></div>
 <label>{tr('Nome visualizzato (facoltativo)')}<input maxLength={45} value={name} onChange={e=>N(e.target.value)} placeholder={tr('Utente')}/></label>
 <div className="startchoice"><ArrowRight size={25}/><div className="list"><h3>{tr('Inizia da un obiettivo')}</h3>
 <p className="muted">{tr('Scrivi cosa vuoi ottenere. Scegli se preparare un piano, aprire una chat o generare immagini e video.')}</p>
 <Button primary onClick={()=>finish('home','goal')}>{tr('Descrivi il tuo obiettivo')}<ArrowRight size={17}/></Button></div></div>
 <div className="startchoice"><HardDrive size={25}/><div className="list"><h3>{tr('Locale sul PC')}</h3><p className="muted">{tr('Scarica un modello dal catalogo o scegli un file GGUF. Poi potrai chattare anche senza Internet.')}</p>
 <div className="actions wrap"><Button onClick={()=>finish('hub')}><Download size={18}/>{tr('Scegli modello')}</Button><Button onClick={async()=>{await finish('hub');await pickModel()}}><FolderOpen size={18}/>{tr('Importa GGUF')}</Button>
 <Button data-voice-intro="" onClick={()=>finish('components','voice')}><Mic size={18}/>{tr('Dettatura e lettura')}</Button></div></div></div>
 <div className="startchoice"><Plug size={25}/><div className="list"><h3>{tr('Con una chiave API')}</h3><p className="muted">{tr('Collega un servizio e scegli il modello. Prima di ogni invio vedrai i dati che usciranno dal PC.')}</p><Button onClick={()=>finish('connections','api')}>{tr('Collega API')}<ArrowRight size={17}/></Button></div></div>
 <small className="inline"><ShieldCheck size={17}/>{tr('Nessun download automatico')} · {tr('Dati e cronologia su questo PC')}</small>
 </>}
 </div></Dialog>
}

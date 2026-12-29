import {useId,useLayoutEffect,useRef,useState,type KeyboardEvent} from 'react'
import {Check,ArrowRight,ArrowLeft,Mic,Plug,Download,FolderOpen,ShieldCheck} from 'lucide-react'
import {api,change,current,fail,go,open,telemetry,useStateData} from './client'
import {Button,Dialog,Select} from './ui'
import {languages,tr,language} from './i18n'
import type {Profile,View} from './types'
import {ModeSwitch} from './ModeSwitch'
import {useMotion} from './hud/motion'
import {pickModel} from './Hub'
import {accentId, type Accent} from './accent'
import './appearance.css'
import './graphite.css'
import './accent.css'
import './onboarding-hud.css'
import './hud/themes.css'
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
 ['dark','Scuro'],['light','Chiaro'],['system','Come Windows'],['graphite','Graphite'],
 ['midnight','Mezzanotte'],['nebula','Nebulosa'],['alpine','Alpino'],['cinder','Brace'],
 ['forest','Foresta'],['plum','Prugna'],['ink','Inchiostro'],['slate','Ardesia'],
] as const
type ThemeId=typeof themes[number][0]
const themeId=(value?:string)=>themes.find(([id])=>id===value)?.[0]??'dark'

function ThemePreview({id,active}:{id:ThemeId;active:boolean}){
 return <span className="theme-window" data-look={id} aria-hidden="true">
  <svg className="theme-glimpse" width="72" height="46" viewBox="0 0 72 46" fill="none" focusable="false">
   <path fill="var(--bg)" d="M0 0h72v46H0z"/>
   <path fill="var(--panel)" d="M0 0h72v9H18v37H0z"/>
   <path stroke="var(--line)" strokeWidth="1" d="M0 9h72M18 9v37"/>
   <rect x="26" y="3" width="23" height="3" rx="1.5" fill="var(--line)"/>
   {id==='system'
    ?<path fill="var(--ink)" d="M5 1h3v3H5zm4 0h3v3H9zM5 5h3v3H5zm4 0h3v3H9z"/>
    :<path stroke="var(--ink)" strokeWidth="1.7" strokeLinecap="round" d="M5 3.5h8M5 6h5"/>}
   <rect x="3" y="13" width="12" height="5" rx="1.6" fill="var(--look-action)"/>
   <path stroke="var(--dim)" strokeWidth="2" strokeLinecap="round" d="M5 23h8M5 29h5"/>
   <rect x="45" y="13" width="21" height="6" rx="3" fill="var(--hover)"/>
   <path stroke="var(--ink)" strokeWidth="2" strokeLinecap="round" d="M25 24h24"/>
   <path stroke="var(--dim)" strokeWidth="2" strokeLinecap="round" d="M25 28h16"/>
   <rect x="23" y="33" width="44" height="9" rx="4.5" fill="var(--tile)" stroke="var(--line)" strokeWidth="1"/>
   <circle cx="62" cy="37.5" r="2.6" fill="var(--look-action)"/>
  </svg>
  {active&&<span className="theme-check"><Check size={12}/></span>}
 </span>
}

function moveThemeFocus(event:KeyboardEvent<HTMLDivElement>){
 if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.nativeEvent.isComposing)return
 if(!['Home','End','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return
 const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-theme-choice]'))
 const index=buttons.findIndex(button=>button===event.target)
 if(index<0)return
 const columns=buttons.filter(button=>button.offsetTop===buttons[0].offsetTop).length
 const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
   index+(event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-columns:columns)
 event.preventDefault()
 // Browsing previews must never trigger a profile write. Enter or Space selects.
 buttons[(next+buttons.length)%buttons.length].focus()
}

export function ThemeList({value,accent,onChange}:{value?:string;accent?:Accent;onChange:(name:ThemeId)=>unknown}){
 const selected=themeId(value)
 const [busy,setBusy]=useState(false)
 const detail=accentId(accent)==='default'
   ?tr('Fondi scuri per OLED, selezioni ciano e dettagli viola per gli agenti.')
   :tr('Fondi scuri per OLED con il colore scelto per comandi e selezioni.')
 async function choose(id:ThemeId){
  if(busy||id===selected)return
  setBusy(true)
  try{await onChange(id)}finally{setBusy(false)}
 }
 return <div className="theme-options">
  <div className="themegrid theme-gallery" role="group" aria-label={tr('Tema')} aria-busy={busy||undefined}
    onKeyDown={moveThemeFocus}>
   {themes.map(([id,name])=><Button key={id} data-theme-choice={id}
     aria-pressed={id===selected} aria-disabled={busy} title={id==='graphite'?detail:undefined}
     onClick={()=>{void choose(id).catch(fail)}}>
    <ThemePreview id={id} active={id===selected}/>
    <span>{tr(name)}</span>
   </Button>)}
  </div>
  {selected==='graphite'&&<small>{detail}</small>}
 </div>
}
function applyAppearance(p:Profile,systemLight:boolean,animated:boolean) {
 const html=document.documentElement
 html.style.setProperty('--scale','1')
 const choice=themeId(p.theme)
 html.dataset.theme=choice==='system'?(systemLight?'light':'dark'):choice
 const accent=accentId(p.accent)
 if(accent==='default')delete html.dataset.accent
 else html.dataset.accent=accent
 html.classList.toggle('compact',p.density==='compact')
 html.dataset.motion=animated?'on':'off'
 html.classList.toggle('reduce',!animated)

}
export function useAppearance(p:Profile) {
 const {enabled}=useMotion(p)
 useLayoutEffect(()=>{
  const theme=window.matchMedia('(prefers-color-scheme: light)')
  const apply=()=>applyAppearance(p,theme.matches,enabled)
  apply();theme.addEventListener('change',apply)
  return ()=>theme.removeEventListener('change',apply)
 },[p.theme,p.accent,p.density,p.zoom,enabled])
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
export function Intro({showHelp}:{showHelp:(target:HTMLElement)=>void}){
 const s=useStateData(),[next,show]=useState(false),[name,N]=useState(s.profile.name==='Utente'?'':s.profile.name)
 const pending=useRef(Promise.resolve())
 const heading=useRef<HTMLHeadingElement>(null)
 const introId=useId()
 const [finishing,setFinishing]=useState(false)
 useLayoutEffect(()=>{
  // A step change replaces the body but keeps the same modal and its scroll position.
  const body=heading.current?.closest('.dialogbody')
  if(body)body.scrollTop=0
  heading.current?.focus({preventScroll:true})
 },[next])
 // Save language, theme and mode in order before submitting the display name.
 const update=(patch:Partial<Profile>)=>{
  const write=pending.current.then(async()=>{await change('profile',{value:{...current().profile,...patch}})})
  pending.current=write.catch(()=>{})
  return write
 }
 async function finish(v:View,target?:string,importFile=false){
  if(finishing)return
  setFinishing(true)
  try{
   await pending.current
   await api('profile',{value:{...current().profile,name:name.trim()||'Utente'}})
   await change('preferences',{key:'intro',value:true})
   go(v,target)
   if(importFile)await pickModel()
  }finally{setFinishing(false)}
 }
 const step=tr('Passaggio {current} di {total}',{current:next?2:1,total:2})
 const actions=next?<><Button disabled={finishing} className="plain" onClick={()=>show(false)}><ArrowLeft size={17}/>{tr('Indietro')}</Button>
   <Button disabled={finishing} onClick={()=>finish('home')}>{tr('Salta per ora')}</Button></>
   :<Button disabled={finishing} primary onClick={async()=>{await pending.current;show(true)}}>{tr('Continua')}<ArrowRight size={17}/></Button>
 const footer=<>
   <Button className="plain onboarding-help" disabled={finishing} aria-keyshortcuts="F1" onClick={e=>showHelp(e.currentTarget)}>
     {tr('Aiuto')}<kbd aria-hidden="true">F1</kbd>
   </Button>
   {actions}
 </>
 return <Dialog wide title="EDEN Carbon" onClose={()=>{void finish('home').catch(fail)}} footer={footer}>
   <fieldset className="setup onboarding-hud" aria-labelledby={introId} disabled={finishing} aria-busy={finishing||undefined}>
    <div className="onboarding-heading">
     <h1 ref={heading} id={introId} data-focus="" tabIndex={-1}>{next?tr('Come vuoi iniziare?'):tr('Lingua e aspetto')}</h1>
     <small>{step}</small>
    </div>
    {s.startupFallback&&<div className="onboarding-profile-notice">
      <span role="alert">{tr('Il profilo di avvio non è disponibile. È aperto il profilo standard.')}</span>
      <Button className="small" onClick={()=>open('profiles')}>{tr('Cambia profilo')}</Button>
    </div>}
    {!next?<div className="onboarding-pair">
     <div><h3>{tr('Scegli la lingua')}</h3>
      <LanguageList select={locale=>{void update({locale}).catch(fail)}}/>
     </div>
     <div><h3>{tr('Tema')}</h3>
      <ThemeList value={s.profile.theme} accent={s.profile.accent} onChange={theme=>update({theme})}/>
     </div>
     <small className="onboarding-tip">{tr('Puoi modificare lingua, tema e colore in Impostazioni.')}</small>
    </div>:<>
     <div className="onboarding-pair">
      <div><h3>{tr('Modalità interfaccia')}</h3><ModeSwitch explain onSelect={mode=>update({mode})}/></div>
      <label>{tr('Nome visualizzato (facoltativo)')}<input maxLength={45} value={name} onChange={e=>N(e.target.value)} placeholder={tr('Utente')}/></label>
     </div>
     <Button className="onboarding-goal" primary onClick={()=>finish('home','goal')}>{tr('Descrivi il tuo obiettivo')}<ArrowRight size={18}/></Button>
     <div className="onboarding-shortcuts">
      <Button aria-label={tr('Scegli modello')} aria-describedby={introId+'-models'} onClick={()=>finish('hub')}>
       <Download size={19}/><span>{tr('Scegli modello')}<small id={introId+'-models'}>{tr('Sfoglia il catalogo dei modelli locali.')}</small></span>
      </Button>
      <Button aria-label={tr('Importa GGUF')} aria-describedby={introId+'-file'} onClick={()=>finish('hub',undefined,true)}>
       <FolderOpen size={19}/><span>{tr('Importa GGUF')}<small id={introId+'-file'}>{tr('Apri un modello già presente sul PC.')}</small></span>
      </Button>
      <Button aria-label={tr('Collega API')} aria-describedby={introId+'-api'} onClick={()=>finish('connections','api')}>
       <Plug size={19}/><span>{tr('Collega API')}<small id={introId+'-api'}>{tr('Usa un servizio con la tua chiave.')}</small></span>
      </Button>
      <Button aria-label={tr('Dettatura e lettura')} aria-describedby={introId+'-voice'} data-voice-intro="" onClick={()=>finish('components','voice')}>
       <Mic size={19}/><span>{tr('Dettatura e lettura')}<small id={introId+'-voice'}>{tr('Configura la voce sul PC.')}</small></span>
      </Button>
     </div>
     <small className="onboarding-tip"><ShieldCheck size={16}/>{tr('Nessun download automatico')} · {tr('Dati e cronologia su questo PC')}</small>
    </>}
   </fieldset>
 </Dialog>
}

import { labeledModels } from './model-library/labels'
import {ModelFacts,type BasaltInfo} from './model-library/ModelFacts'
import {useEffect,useId,useLayoutEffect,useState} from 'react'
import {changedTarget,chatSettings,contextCeiling,presetData,reasoningChoices,responseMaximum,serviceLimitError,serviceMaximum,settingsTarget,targetReady,type SettingsTarget} from './serviceLimits'
import {ArrowRight,Plus,ChevronRight,Check,LockKeyhole,Globe,Folder,Copy,ShieldCheck,Notebook,Settings2,Download} from 'lucide-react'
import {Button,Dialog,Mark,Row,Select,Field,Help,SearchBox} from './ui'
import {api,change,go,close,dismiss,modal,open,notify,getChat,getSpace,getProject,current,refresh,route,chooseProject,setSettings,useStateData,listObjects,date,exportText,fail,type ConfirmationStep} from './client'
import {pages,registry} from './registry'
import Palette from './Palette'
import {ProfileSwitcher} from './ProfileSwitcher'
import {queueDisplayChange} from './ViewControls'
import {MemoryDialog} from './model-memory'
import {RemoveModelDialog} from './model-memory/RemoveModel'
import {DownloadDialog,ImportDialog,pickModel} from './Hub'
import {Delegate} from './agents-guide/Delegate'
import {EditAgent} from './agents-guide/EditAgent'
import {Coordinator} from './coordinator/Coordinator'
import {HistoryDialog} from './chat-layout/HistoryDialog'
import {effortName,effortTitle,presets,tasks} from './controls'
import type {ChatReasoning,Dialog as DialogData,Profile,Settings,View,Note} from './types'
import {MotionChoice} from './hud/MotionChoice'
import {ContextSummary} from './managed/ContextSummary'
import {prepareWindow} from './managed/windowRequest'
import {contexts as launchSizes} from './managed/logic'
import './chat-parameters.css'
const help:Record<string,string>={
 'Modello':'Passare al GGUF scollega il servizio di chat. Il GGUF si carica alla prima richiesta. Se Basalt è ancora in memoria, usa /libera in chat.',
 'Compito':'Cambia le istruzioni della prossima richiesta. Per esempio, Studio chiede una spiegazione guidata. Chat ripristina la conversazione generale.',
 'Modalità':'Diretta invia al modello locale. Con un server manuale o un’API cloud rivedi e conferma l’invio. Con Delega a un agente… controlli i dati prima di avviare il lavoro.',
 'Temperatura':'Tra 0 e 2. Un valore basso riduce la variabilità, per esempio 0,2 per il codice. Il profilo Bilanciato usa 0,55.',
 'Limite risposta':'Numero massimo di token da generare. Il valore iniziale è 512. Riserva spazio nella finestra, riducilo per lasciare più spazio agli allegati.',
 'Contesto':'Finestra per una singola richiesta, in token. Il valore iniziale è 4096. Una finestra più ampia richiede più RAM. I messaggi che non entrano restano in cronologia.',
 'Istruzioni':'Indicazioni aggiuntive per le risposte nel progetto. Per esempio, «usa frasi brevi». Evita credenziali e dati sensibili. Cancella il testo per tornare alle istruzioni base.',
 'Impostazioni avanzate':'Apri questa sezione per regolare quanti messaggi recenti può leggere il modello, quanto può scrivere e quanto variano le risposte.',
 'Parametri del progetto':'Scegli il compito e le istruzioni per le prossime risposte. Premi Applica per salvarli nel progetto. Per cambiare servizio, usa il selettore del modello in chat.',
 'Scegli modello':'Scegli un modello sul PC, apri Model Hub per scaricarne uno o collega un servizio. La tua bozza resta nella chat.',
 'Scegli progetto':'Seleziona un progetto per ritrovare le sue chat e le sue impostazioni. In Gestisci progetti trovi anche l’archivio e il cestino.',
 'Solo locale':'Quando è attivo blocca le nuove richieste al catalogo online e mette in pausa i trasferimenti. I modelli installati continuano a funzionare. La chat locale non utilizza il cloud neppure quando questa opzione è disattivata.',
 'Profilo':'Le modifiche restano in questo archivio. Il nome è indipendente dai file e dall’account Windows.',
 'Preset':'Copia una configurazione nelle impostazioni del progetto. Bilanciato usa un massimo di 512 token e temperatura 0,55. Apri Gestisci preset per salvare, duplicare o ripristinare.',
 'Invio per inviare':'Invio invia al modello locale o apre l’anteprima per i server manuali e le API cloud. Maiusc + Invio va a capo. Esc interrompe la risposta.',
 'Allega file':'Importa nel progetto una copia di testo UTF-8 fino a 1 MB. I riferimenti si possono rimuovere prima di inviare.',
 'Riferimenti':'Digita @ per cercare note, allegati, chat e risorse del progetto. Premi Tab per confermare un riferimento. Esc chiude il menu.',
 'Comandi':'Digita / e usa le frecce per scegliere un comando. Invio o Tab attiva la voce selezionata. Esc chiude i suggerimenti.',
 'Opzioni della chat':'Qui puoi rinominare, esportare o eliminare la chat aperta. Per eliminarla scegli Elimina chat, controlla il titolo e conferma. L’eliminazione di messaggi e bozza è definitiva.',
 'Ripristina aspetto':'Ripristina il tema scuro, il colore predefinito, la densità normale, lo zoom al 100%, le animazioni e lo sfondo interattivo. Riapre la barra e l’elenco chat quando c’è spazio. Nasconde i dettagli in entrambe le modalità.',
}
export function helpText(topic:string){
 const key=topic.toLowerCase()
 const match=Object.keys(help).find(k=>k===topic||tr(k).toLowerCase()===key)
 if(match)return tr(help[match])
 const command=registry.find(c=>[c.id,c.name,tr(c.name)].some(t=>t.toLowerCase()===key))
 if(command)return tr(command.help)
 const [view,,description]=pages[route.get().view]
 return tr('Controllo della vista {view}. {help} Usa Tab per spostarti tra i controlli ed Esc per chiudere. La guida è disponibile offline.',{view:tr(view),help:tr(description)})
}
import {Intro,Energy} from './Appearance'
import {tr,userLabel,localTitle,greet,spaceName,regional} from './i18n'

// Keep form values, draft text and select options out of help headings.
export function focusedHelp(target:EventTarget|null){
 const top=modal.get().at(-1)?.name
 const front=document.querySelector('dialog[open][data-front]')
 if(top==='help'||front?.querySelector(':scope > form > footer > fieldset[disabled], .onboarding-hud[disabled]'))return
 const el=target instanceof Element?target.closest<HTMLElement>('button,input,textarea,select,summary,[data-tip]'):null
 const first=el?.closest('label')?.firstChild
 const label=first?.nodeType===Node.TEXT_NODE?first.textContent?.trim():undefined
 const name=el?.getAttribute('aria-label')||label||(el?.matches('button,summary')?el.textContent?.trim():undefined)
 const title=name?.slice(0,70)||front?.querySelector('header h2')?.textContent||tr(pages[route.get().view][0])
 if(top==='confirm')return open('help',{title:tr('Conferma'),
   text:tr('Chiudi la guida per tornare alla richiesta. Per annullare, scegli Indietro. Puoi confermare solo nella richiesta originale.')})
 // Identify the control itself, independent of the current language, list item
 // or compact layout. Keep conversation and agent names out of help headings.
 if(el?.closest('.mode-switch'))return open('help',{title:tr('Modalità interfaccia'),
   text:tr('Essenziale mostra meno comandi sotto le risposte. Avanzata aggiunge i dati delle risposte locali e la delega agli agenti. Puoi cambiare modalità per questo profilo in Impostazioni → Generali → Interfaccia.')})
 if(el?.matches('[data-theme-choice]'))return open('help',{title:tr('Tema'),
   text:tr('Usa le frecce per esplorare i temi. Home e Fine portano al primo e all’ultimo tema. Premi Invio o Spazio per applicare quello selezionato.')})
 if(top==='intro'&&front?.querySelector('.onboarding-shortcuts'))return open('help',{title:tr('Come vuoi iniziare?'),
   text:tr('Scegli la modalità di interfaccia. Il nome visualizzato è facoltativo. Puoi descrivere un obiettivo, scegliere o importare un modello, collegare un’API o configurare la voce.')})
 if(top==='intro')return open('help',{title:tr('Configurazione'),
   text:tr('Scegli lingua e tema. Usa Tab per spostarti tra i controlli. Al passaggio successivo puoi scegliere la modalità di interfaccia.')})
 if(el?.matches('[data-delete-chat]'))return open('help',{title:tr('Elimina chat'),text:helpText('storia')})
 if(el?.matches('[data-agent="delete"]'))return open('help',{title:tr('Elimina agente'),
   text:tr('Controlla il nome e il progetto. Se confermi, elimini il profilo personalizzato e tutte le sue versioni. I lavori e le risposte restano nella cronologia.')})
 if(el?.matches('[data-agent="hide"], [data-agent="restore"], .agent-hidden > summary'))return open('help',{title:tr('Agenti integrati'),
   text:tr('Nascondi toglie l’agente solo da questo elenco per il profilo e il progetto attuali. Resta disponibile nelle squadre e nei flussi. Per rivederlo scegli Mostra nascosti → Mostra in elenco.')})
 if(el?.matches('[data-wave-toggle]'))return open('help',{title:tr('Onda della Home'),
   text:tr('La pausa ferma solo il logo e i punti della Home.')+' '+tr('L’onda richiede lo sfondo interattivo e le animazioni attive.')})
 if(el?.matches('[data-backdrop-choice], [data-motion-choice]'))return open('help',{title:tr('Sfondo EDEN'),
   text:tr('In Interattivo i punti formano un’onda e si spostano al passaggio del puntatore. Se Windows limita il movimento, scegli Animazioni → Attive solo in EDEN. Statico ferma i punti. Spento nasconde lo sfondo.')})
 if(el?.matches('[data-hud-toggle]'))return open('help',{title,text:helpText('aiuto')})
 if(el?.matches('[data-chat-shelf-toggle]'))return open('help',{title,
   text:tr('Mostra o nasconde le chat del progetto. EDEN ricorda la scelta per profilo. La barra di navigazione ha un pulsante separato in alto a sinistra. Se l’elenco è nascosto, cerca una chat in Cronologia.')})
 if(el?.matches('.chat-detail-toggle'))return open('help',{title,
   text:tr('Mostra o nasconde i dettagli della conversazione. EDEN ricorda questa scelta separatamente per le modalità Essenziale e Avanzata.')})
 if(el?.matches('[data-chat-focus]'))return open('help',{title,
   text:tr('Ctrl + Maiusc + F espande la chat e nasconde i pannelli laterali. Premi di nuovo la scorciatoia per ripristinare la vista. La preferenza della barra laterale resta invariata.')})
 if(el?.closest('[data-chat-find]')||el?.matches('.chat-more-list [aria-keyshortcuts="Control+F"]'))
   return open('help',{title:tr('Trova nella chat'),text:helpText('trova-chat')})
 if(el?.matches('[data-chat-more]'))return open('help',{title:tr('Opzioni della chat'),
   text:tr('Qui puoi cercare un passaggio, rinominare la chat o esportarla. Nella chat espansa puoi anche scegliere un modello, creare una chat o aprire la cronologia.')})
 if(top==='chooseProject')return open('help',{title:tr('Scegli progetto')})
 if(top==='presets')return open('help',{title:tr('Preset')})
 if(front?.closest('.hud-model'))return open('help',{title:tr('Scegli modello')})
 // F1 on a question mark should describe its field, not the "Help" button.
 if(el?.classList.contains('question')){
  const topic=Object.keys(help).find(key=>name===tr('Aiuto · {topic}',{topic:tr(key)}))
  if(topic)return open('help',{title:tr(topic)})
 }
 if(el?.closest('.parameters-effort'))return open('help',{title:effortTitle(),
   text:tr('Un livello più alto può richiedere più tempo. La scelta resta per questo progetto se riapri Basalt con lo stesso modello e le stesse impostazioni.')})
 if(el?.closest('.chat-parameters, .hud-config-fields')&&!el.dataset.tip){
  const topic=el.localName==='summary'?'Impostazioni avanzate':el.localName==='textarea'?'Istruzioni':
    name===tr('Modello locale')?'Modello':name===tr('Compito attivo')?'Compito':
    name===tr('Contesto per richiesta')?'Contesto':undefined
  if(topic)return open('help',{title:tr(topic)})
 }
 if(top==='settings'&&!el?.closest('.chat-parameters'))return open('help',{title:tr(name===tr('Preset')?'Preset':'Parametri del progetto')})
 if(front?.querySelector('.hud-directory'))return open('help',{title:tr('Strumenti'),
   text:tr('Scegli una sezione o cerca uno strumento in tutte le sezioni. Premi Esc per tornare alla schermata precedente.')})
 if(top==='profile'&&!el?.dataset.tip)return open('help',{title:tr('Profilo locale'),text:helpText(tr('Profilo'))})
 open('help',{title,text:el?.dataset.tip!==title?el?.dataset.tip:undefined})
}

// Replacing a topic with the guide must preserve its owner, including a
// component-owned dialog, the first-run form or a pending confirmation.
function HelpLayer({name,data}:DialogData){
 useLayoutEffect(()=>{
  // Dialog.showModal runs in a passive effect, so the opener still has focus.
  const field=document.activeElement
  const panel=field?.closest('dialog')
  const tools=!!panel?.querySelector('.hud-directory')
  // The guide link can unmount its drawer before this effect runs.
  // F1 leaves the drawer open and should return to its original control.
  const drawer=(name==='guide'&&data?.fromDrawer===true)||!!panel?.querySelector('.hud-rail[data-drawer]')
  const menuToggle=field?.closest('.view-menu')?.parentElement?.querySelector('.zoom-toggle')
  const owner=modal.get().at(-2),page=route.get()
  const {profile:{id},project,chat}=current()
  return ()=>{requestAnimationFrame(()=>{
   const now=current()
   const returnToTools=tools&&!panel?.isConnected
   const returnToToggle=drawer&&!panel?.isConnected
   const expectedPanel=returnToTools||returnToToggle?null:panel??null
   if(!now||now.profile.id!==id||now.project!==project||now.chat!==chat||
      !document.hasFocus()||route.get()!==page||modal.get().at(-1)!==owner||
      document.querySelector('dialog[open][data-front]')!==expectedPanel)return
   if(document.activeElement!==document.body&&document.activeElement!==panel&&document.activeElement!==field)return
   // Never land on the action that approves a request when returning.
   const approving=owner?.name==='confirm'||(panel&&owner?.name!=='intro'&&field?.matches('button[type=submit],button.primary'))
   let safe=field?.isConnected?field:tools?panel?.querySelector('[data-focus]'):menuToggle
   if(returnToTools)safe=document.querySelector('[data-hud-tools]')??document.querySelector('[data-hud-toggle]')
   else if(returnToToggle)safe=document.querySelector('[data-hud-toggle]')
   else if(approving)safe=panel?.querySelector('form > header > button')
   if(safe instanceof HTMLElement&&safe.isConnected&&!safe.matches(':disabled'))safe.focus({preventScroll:true})
  })}
 },[])
 if(name==='guide')return <Palette guide/>
 function guide(){
  const stack=modal.get()
  if(stack.at(-1)?.name!=='help'||stack.at(-1)?.data!==data)return
  if(stack.at(-2)?.name==='guide')return close()
  modal.set([...stack.slice(0,-1),{name:'guide'}])
 }
 return <Dialog title={data.title} footer={<>
   <Button onClick={guide}>{tr('Guida offline')}</Button>
   <Button primary onClick={close}>{tr('Ho capito')}</Button>
 </>}><p>{data.text||helpText(data.title)}</p></Dialog>
}

function ProfileDialog(){
 const s=useStateData(),[edits,edit]=useState<Partial<Profile>>({})
 const p={...s.profile,...edits}
 const set=(x:Partial<Profile>)=>edit(h=>({...h,...x}))
 // Keyboard and wheel zoom are live even while this form is open. Leave
 // the user's other pending text alone when the global setting changes.
 useLayoutEffect(()=>edit(old=>{
  if(old.zoom===undefined)return old
  const next={...old}
  delete next.zoom
  return next
 }),[s.profile.zoom])
 function save(){
  const owner=modal.get().at(-1)
  return queueDisplayChange(async()=>{
   const latest=current().profile
   if(latest.id!==s.profile.id||modal.get().at(-1)!==owner)return
   const value={...latest,...edits,name:(edits.name??latest.name).trim()||'Utente'}
   if(latest.zoom!==s.profile.zoom)value.zoom=latest.zoom
   await change('profile',{value},'Profilo salvato')
   if(modal.get().at(-1)===owner)close()
  })
 }
 const reset=()=>set({name:'Utente',initials:'',avatar:'',greeting:'Bentornato',density:'normal',zoom:100,start:'home',motion:true,motionOverride:false,wavePaused:false,backdrop:'interactive',mode:'simple',energy:'balanced',timezone:'Europe/Rome',theme:'dark',accent:'default'})
 const img=async(f:File)=>{
  if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>190000)throw Error('Usa un PNG, JPEG o WebP fino a 190 KB')
  const r=new FileReader();r.onload=()=>set({avatar:String(r.result)});r.readAsDataURL(f)
 }
 return <Dialog wide title={tr("Profilo locale")} submit={save} footer={<><Button className="plain" onClick={reset}>{tr("Ripristina")}</Button><Button onClick={close}>{tr("Annulla")}</Button><Button primary type="submit">{tr("Salva")}</Button></>}>
 <div className="inline profile-identity"><Avatar profile={p}/><div><h3>{greet(p.greeting)}, {userLabel(p.name||'Utente')}</h3>
 {!s.restored&&<small>{s.personalProfile?tr('Profilo personale'):tr('Profilo standard')}</small>}</div>
 {!s.restored&&<Button onClick={()=>open('profiles')}>{tr('Cambia profilo')}<ChevronRight size={16}/></Button>}</div>
 <div className="formgrid"><label>{tr("Nome visualizzato")}<input data-focus value={p.name} onChange={e=>set({name:e.target.value})} maxLength={45}/></label>
 <label>{tr("Saluto")}<input value={p.greeting} onChange={e=>set({greeting:e.target.value})} maxLength={48}/></label>
 <label>{tr("Iniziali")}<input value={p.initials||''} onChange={e=>set({initials:e.target.value.slice(0,2).toUpperCase()})} maxLength={2}/></label>
 <label>{tr("Avatar locale")}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void img(f).catch(fail)}}/></label>
 <label>{tr('Zoom interfaccia')} · {p.zoom}%<input type="range" min="75" max="200" step="5" value={p.zoom} onChange={e=>set({zoom:+e.target.value})}/></label>
 <label>{tr("Densità")}<Select label={tr("Densità")} items={[[ 'normal',tr('Normale')],['compact',tr('Compatta')]]} value={p.density} onChange={density=>set({density})}/></label>
 <label>{tr("Area iniziale")}<Select label={tr("Area iniziale")} items={(['home','chat','spaces','hub','library','system','nodes'] as View[]).map(v=>[v,tr(pages[v][0])])} value={p.start} onChange={start=>set({start:start as View})}/></label>
 <Energy profile={p} set={set}/>
 </div>
 <div className="inline wrap"><label className="check"><input type="checkbox" checked={p.offline} onChange={e=>set({offline:e.target.checked})}/>{tr("Solo locale")}</label><Help topic={tr('Solo locale')}/>
 {p.avatar&&<Button onClick={()=>set({avatar:''})}>{tr("Rimuovi avatar")}</Button>}</div>
 <MotionChoice profile={p} save={async patch=>set(patch)}/>
 {!s.profile.offline&&<small role={p.offline?'alert':undefined}>{tr('Salva prima il lavoro sui desktop NOCA. L’attivazione li chiude ed elimina i loro dati temporanei.')}</small>}
 </Dialog>
}
export function Avatar({profile:p}:{profile:Profile}){return <span className="avatar">{p.avatar?<img src={p.avatar} alt=""/>:(p.initials||p.name.trim().slice(0,1)).toUpperCase()}</span>}
function useSettingsTarget(initial?:SettingsTarget){
 const s=useStateData()
 const [target,bind]=useState(()=>initial??settingsTarget(s))
 const [expired,expire]=useState(false)
 const ready=targetReady(s,target)
 useEffect(()=>{if(!ready)expire(true)},[ready])
 function refreshTarget(){
   const state=current()
   if(state.connection?.pending)throw Error(changedTarget)
   bind(settingsTarget(state,target.local))
   expire(false)
   return target.local?state.settings:chatSettings(state)
 }
 return {s,target,blocked:expired||!ready,refreshTarget}
}

function StaleParameters({title}:{title:string}){
 return <Dialog title={title} footer={<Button onClick={close}>{tr('Chiudi')}</Button>}>
   <p role="alert">{tr(changedTarget)}</p>
 </Dialog>
}

type ParameterTarget=SettingsTarget & {expanded?:boolean;basalt?:BasaltInfo}
type PresetTarget=SettingsTarget & {draft?:Settings;onApplied?:(settings:Settings)=>void}
const sizeSteps=[1024,2048,4096,...launchSizes]
const fieldHints={context:'Memoria della conversazione',limit:'Token per risposta',temperature:'Variabilità delle risposte'}

export function SettingsDialog({page=false,initial}:{page?:boolean;initial?:ParameterTarget}){
 const {s,target,blocked,refreshTarget}=useSettingsTarget(initial)
 const [cfg,C]=useState<Settings>(()=>target.local?s.settings:chatSettings(s))
 const [effort,chooseEffort]=useState<ChatReasoning>()
 const [advanced,expand]=useState(page||!!initial?.expanded)
 const effortId=useId(),issueId=useId(),contextId=useId()
 const set=(x:Partial<Settings>)=>C(v=>({...v,...x}))
 if(blocked)return page?<section className="panel column formpage">
   <h2>{tr('Chat e risposte')}</h2>
   <p role="alert">{tr(changedTarget)}</p>
   <Button disabled={!!s.connection?.pending} onClick={()=>{C(refreshTarget());chooseEffort(undefined);expand(true)}}>{tr('Aggiorna')}</Button>
 </section>:<StaleParameters title={tr('Parametri del progetto')}/>
 const linked=!target.local&&s.connection?.active?s.connection:null
 const levels=reasoningChoices(linked)
 const selected=s.models.find(x=>x.id===cfg.model)
 // Without a matching option a native select displays its first entry, even
 // though the project has no GGUF selected. Keep the missing state explicit.
 const models:[string,string][]=linked?[]:labeledModels(s.models).map(m=>[m.id,m.name])
 const missing=!linked&&!!cfg.model&&!selected
 const basalt=target.local||missing?undefined:initial?.basalt
 const planned=!linked&&!cfg.model&&basalt
 if(missing)models.unshift([cfg.model,tr('GGUF non disponibile')])
 if(!linked&&(!selected||!s.settings.model))models.unshift(['',planned||(!s.settings.model&&basalt)
   ? 'Basalt · '+basalt?.name : tr(!s.models.length?'Nessun GGUF installato':missing?'Nessun modello':'Scegli un GGUF')])
 const meta=selected?s.transfers.find(t=>t.id===selected.id)?.meta??s.catalog.find(item=>item.id===selected.id):undefined
 const matching=Object.entries(presets).find(([,values])=>Object.entries(values).every(([key,v])=>cfg[key as keyof Settings]===v))?.[0]
 const quickPresets:[string,string][]=Object.keys(presets).map(n=>[n,tr(n)])
 if(!matching)quickPresets.unshift(['',tr('Personalizzato')])
 // A larger choice prepares a new Basalt launch. It must not be sent to
 // the currently loaded process as a per-request setting.
 const managed=linked?.managed&&linked.engine==='Basalt'&&!linked.cloud&&linked.model===basalt?.name?basalt:undefined
 const resident=serviceMaximum(linked)
 const modelMaximum=managed?.modelContext??managed?.contextLimit
 const launchMaximum=launchSizes[launchSizes.length-1]
 const maxContext=managed?modelMaximum??resident:
   linked?resident:planned?planned.modelContext??planned.contextLimit??launchMaximum:
   Math.min(contextCeiling,selected?.context||contextCeiling)
 const maxReply=responseMaximum(Number.isFinite(cfg.context)?cfg.context:512)
 const limits=[['context','Contesto',512,maxContext],['limit','Limite risposta',1,maxReply],['temperature','Temperatura',0,2]] as const
 const invalid=limits.find(([key,,min,max])=>!Number.isFinite(cfg[key])||cfg[key]<min||cfg[key]>max||
   (key!=='temperature'&&!Number.isSafeInteger(cfg[key])))
 const issue=linked&&Number.isSafeInteger(cfg.context)&&Number.isSafeInteger(cfg.limit)&&serviceLimitError(linked,cfg)
 const tooLarge=!!managed&&Number.isSafeInteger(cfg.context)&&
   cfg.context>resident&&cfg.context<=maxContext
 const requested=tooLarge?launchSizes.find(size=>size>=cfg.context&&size<=maxContext):undefined
 const problem=tooLarge?tr('Basalt è caricato con {loaded} token. Per usarne {next} serve un nuovo caricamento.',{
   loaded:resident.toLocaleString(regional()),next:cfg.context.toLocaleString(regional())
 }):invalid&&[issue?tr(issue):tr(invalid[1]),tr(invalid[0]==='temperature'
   ?'Inserisci un valore da {min} a {max}.':'Inserisci un numero intero da {min} a {max} token.',{
   min:invalid[2].toLocaleString(regional()),max:invalid[3].toLocaleString(regional())
 })].join(' · ')
 const save=async()=>{
   if(problem||missing)return
   const owner=modal.get().at(-1)
   if(linked&&linked.reasoning!==current().connection?.reasoning)throw Error(changedTarget)
   await setSettings(cfg,target,'Parametri aggiornati',effort)
   if(page)chooseEffort(undefined)
   if(!page&&owner&&modal.get().at(-1)===owner)close()
 }
 const reset=()=>{
   const context=Math.min(maxContext,4096)
   chooseEffort(undefined)
   set({context,limit:Math.min(512,responseMaximum(context)),temperature:0.55,instructions:'',preset:'Bilanciato',task:'Chat'})
 }
 const body=<div className="chat-parameters">
   <div className="parameters-main" data-presets={!linked?.cloud||undefined}>
     {linked?<div className="field" data-service-limits="">
       <div className="fieldlabel">{tr('Servizio attivo')}</div>
       <strong><bdi>{linked.engine}</bdi> · <bdi>{linked.model}</bdi></strong>
     </div>:<Field label={tr("Modello")}><Select label={tr("Modello locale")} value={cfg.model} items={models} disabled={!s.models.length&&!missing} onChange={model=>set({model})}/>
       {missing&&<small role="alert">{tr('Scegli un altro modello o rimuovi il riferimento al file mancante.')}</small>}
       {planned&&<small>{tr('Collega Basalt per regolare il ragionamento e usare il modello.')}</small>}
       {!s.models.length&&!planned&&!missing&&<small>{tr(target.local?'Aggiungi un GGUF da Model Hub.':'Per usare Basalt o un servizio API, scegli il modello in chat.')}</small>}
     </Field>}
     <Field label={tr("Compito")}><Select label={tr("Compito attivo")} value={cfg.task} items={tasks.map(t=>[t,tr(t)])} onChange={task=>set({task})}/></Field>
     {!linked?.cloud&&<Field label={tr('Preset')}><Select label={tr('Preset')} value={matching??''} items={quickPresets}
       onChange={preset=>{if(Object.hasOwn(presets,preset))set({...presets[preset],preset})}}/></Field>}
   </div>
   <ModelFacts key={linked?.id||selected?.id||'none'} model={selected} link={linked} meta={meta} basalt={basalt}/>
   {levels.length>0&&<fieldset className="parameters-effort" aria-describedby={effortId}>
     <legend>{effortTitle()}</legend>
     <div>
       {levels.map(level=><label key={level}>
         <input type="radio" name={effortId} value={level} checked={(effort??linked?.reasoning)===level} onChange={()=>chooseEffort(level)}/>
         <span>{effortName(level)}</span>
       </label>)}
     </div>
     <small id={effortId}>{tr('Un livello più alto può richiedere più tempo.')}</small>
   </fieldset>}
   <ContextSummary link={linked} planned={planned} modelMaximum={modelMaximum} settings={cfg}/>
   <details className="parameters-advanced" open={advanced||!!problem} onToggle={e=>expand(e.currentTarget.open)}>
     <summary aria-label={tr('Impostazioni avanzate')}>{tr('Impostazioni avanzate')}<small>{limits.map(([key,label])=>tr(label)+' '+cfg[key].toLocaleString(regional())).join(' · ')}</small></summary>
     <section className="parameters-sizes" role="group" aria-label={tr('Contesto rapido')}>
       {maxContext>=sizeSteps[0]&&<span aria-hidden="true">{tr('Contesto')}</span>}
       {sizeSteps.filter(n=>n<=maxContext).map(context=><Button key={context} className="small plain"
         aria-pressed={cfg.context===context} hint={tr('{count} token',{count:context.toLocaleString(regional())})}
         onClick={()=>set({context})}>{context===1048576?'1M':context===100000?'100K':context/1024+'K'}</Button>)}
     </section>
     <div>
       {limits.map(([k,label,min,max])=>
       <Field label={tr(label)} key={k}><input type="number" aria-label={tr(label)}
         aria-invalid={invalid?.[0]===k||undefined} aria-describedby={invalid?.[0]===k?issueId:k==='context'?contextId:undefined}
         value={Number.isFinite(cfg[k])?cfg[k]:''} min={min} max={max} step={k==='temperature'?'any':1}
         onChange={e=>set({[k]:e.currentTarget.valueAsNumber})}/><small>{tr(k==='context'&&linked?.managed?'Contesto per richiesta':fieldHints[k])}</small></Field>)}
     </div>
     {linked&&<small data-service-limits-hint="">{tr('I limiti di contesto e risposta valgono per questa connessione.')}</small>}
   </details>
   {problem&&<small id={issueId} role="alert">{problem}</small>}
   {tooLarge&&<section className="context-recovery">
     <Button data-use-resident="" className="small" onClick={()=>set({context:resident})}>
       {tr('Usa {count} adesso',{count:resident.toLocaleString(regional())})}
     </Button>
     {basalt&&requested&&<Button data-prepare-window="" className="small" onClick={()=>prepareWindow(s,basalt,requested)}>
       {tr('Prepara {count} all’avvio',{count:requested.toLocaleString(regional())})}<ArrowRight size={15}/>
     </Button>}
     {basalt&&requested&&<small>{tr('Apri le impostazioni di avvio senza fermare il modello. Le modifiche non applicate andranno perse.')}</small>}
   </section>}
   <Field label={tr("Istruzioni")}><textarea rows={2} aria-label={tr("Istruzioni personalizzate")} maxLength={4000} value={cfg.instructions} onChange={e=>set({instructions:e.target.value})} placeholder={tr("Per esempio, spiega ogni passaggio con un esempio.")}/></Field>
   <div className="parameters-scope">
     <small>{tr('Dalla prossima risposta in')} <bdi>{localTitle(getProject(s).name)}</bdi></small>
     <small id={contextId} data-chat-context-note="">{linked&&!linked.managed
       ?tr('Controlla nell’anteprima quali messaggi inviare al servizio.')
       :tr('La cronologia resta nella chat. Il modello usa i messaggi recenti che entrano nel contesto.')}</small>
   </div>
 </div>
 const buttons=<><Button className="plain" onClick={reset}>{tr("Ripristina")}</Button>
 {s.profile.mode==='advanced'&&<Button disabled={!!problem||missing} onClick={()=>open('presets',{...target,draft:cfg,
   onApplied:page?(settings:Settings)=>{C(settings);chooseEffort(undefined)}:undefined})}>{tr("Gestisci preset…")}</Button>}
 <Button primary disabled={!!problem||missing} type={page?'button':'submit'} onClick={page?save:undefined}>{tr("Applica")}</Button></>
 return page?<><section className="panel column formpage"><h2>{tr('Chat e risposte')}</h2>{body}<div className="actions">{buttons}</div></section></>:<Dialog wide title={tr("Parametri del progetto")} submit={save} footer={buttons}>{body}</Dialog>
}

function PresetsDialog({initial}:{initial?:PresetTarget}){
 const {s,target,blocked}=useSettingsTarget(initial)
 const [name,N]=useState('')
 if(blocked)return <StaleParameters title={tr('Preset')}/>
 const saved=listObjects<Partial<Settings>>(s,'preset')
 const presetLabel=(n:string)=>Object.hasOwn(presets,n)?tr(n):n
 const save=(name:string,values:Partial<Settings>,copy=false)=>change('object.save',{
   name,kind:'preset',data:presetData(current(),target,values,copy)
 })
 return <Dialog title={tr("Preset")} submit={async()=>{
   const n=name.trim()
   if(!n||n in presets||saved.some(x=>x.name===n))throw Error('Scegli un nome nuovo')
   await save(n,{...initial?.draft,preset:n})
   N('');notify('Preset salvato')
 }} footer={<Button primary type="submit">{tr("Salva configurazione corrente")}</Button>}>
 {!target.local&&s.connection?.active&&<small>{tr('Salvando la configurazione corrente conservi i limiti della connessione senza associare il GGUF.')}</small>}
 <div className="list">{[...Object.entries(presets),...saved.map(x=>[x.name,x.data] as [string,Partial<Settings>])].map(([n,values])=><div key={n} className="inline">
 <Button className="listrow grow" onClick={async()=>{
   const owner=modal.get().at(-1)
   await setSettings({...values,preset:n},target)
   if(owner&&modal.get().at(-1)===owner){
     if(targetReady(current(),target))initial?.onApplied?.(target.local?current().settings:chatSettings(current()))
     dismiss()
   }
   notify('Preset applicato')
 }}>{presetLabel(n)}{s.settings.preset===n&&<Check size={18}/>}</Button>
 <Button className="icon" label={tr('Duplica {name}',{name:presetLabel(n)})} onClick={()=>save(n+' · '+(saved.length+1),values,!Object.hasOwn(presets,n))}><Copy size={17}/></Button>
 <Button className="icon" label={tr('Esporta {name}',{name:presetLabel(n)})} onClick={()=>exportText(JSON.stringify({name:n,settings:values},null,2),'json')}><Download size={17}/></Button></div>)}</div><input value={name} onChange={e=>N(e.target.value)} placeholder={tr("Nome del nuovo preset")} maxLength={64}/></Dialog>
}
function BasicForm({name,data}:DialogData){
 const [origin]=useState<string>(()=>data?.project||current().project)
 const s=useStateData(),[value,V]=useState<string>(name==='renameChat'?getChat(s).title:data?.title?.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,80)||''),[space,S]=useState(data?.space||getSpace(s).id)
 const [privateArea,PA]=useState(false),[icon,IC]=useState('folder')
 const label=({renameChat:'Rinomina chat',newSpace:'Nuovo spazio',newProject:'Nuovo progetto',saveNote:'Salva nota'} as Record<string,string>)[name]
 return <Dialog title={tr(label)} submit={async()=>{
 if(!value.trim())throw Error('Inserisci un nome')
 if(name==='saveNote'){
  if(origin!==current().project)throw Error(tr('Il progetto è cambiato.'))
  const start=modal.get()
  const note=await change<Note>('note.save',{project:origin,title:value,kind:data?.kind||'note',content:data.text})
  if(origin===current().project && modal.get()===start){close();open('viewNote',note)}
  return
 }
 if(name==='renameChat'){await change('chat.title',{title:value});return close()}
 if(name==='newSpace')await change('space.create',{name:value,icon,private:privateArea})
 else await change('project.create',{name:value,space})
 go('spaces')
 }} footer={<><Button onClick={close}>{tr("Annulla")}</Button><Button primary type="submit">{name==='renameChat'||name==='saveNote'?tr("Salva"):tr('Crea')}</Button></>}>
 <label>{name==='saveNote'?tr("Titolo"):tr("Nome")}<input data-focus maxLength={94} required value={value} onChange={e=>V(e.target.value)}/></label>
 {name==='newProject'&&<label>{tr("Spazio")}<Select label={tr("Spazio")} items={s.spaces.map(x=>[x.id,spaceName(x.name)])} value={space} onChange={S}/></label>}
 {name==='newSpace'&&<><Select label={tr("Icona")} items={[[ 'folder','Cartella'],['message','Messaggio'],['book','Libro'],['code','Codice'],['monitor','Schermo'],['eye','Creatività'],['search','Ricerca']].map(([key,label])=>[key,tr(label)])} value={icon} onChange={IC}/><label className="check"><input type="checkbox" checked={privateArea} onChange={e=>PA(e.target.checked)}/>{tr("Nascondi le anteprime fuori dallo spazio")}</label></>}
 {name==='saveNote'&&<><small>{spaceName(getSpace(s).name)} / {localTitle(getProject(s).name)}</small><div className="excerpt">{data.text}</div></>}</Dialog>
}
function ProjectPicker(){
 const s=useStateData(),[query,search]=useState('')
 const currentSpace=getSpace(s).id
 const projects=s.projects.filter(p=>!p.archived)
 const normalize=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase()
 const words=normalize(query).split(/\s+/).filter(Boolean)
 const groups=s.spaces.map(space=>{
  const title=spaceName(space.name)
  const hidden=!!space.private&&currentSpace!==space.id
  // Search only the labels a user can actually see in this space.
  const items=projects.filter(p=>p.space===space.id)
   .map(p=>({id:p.id,name:hidden?tr('Progetto riservato'):localTitle(p.name)}))
   .filter(p=>words.every(word=>normalize(title+' '+p.name).includes(word)))
  return {id:space.id,title,hidden,items}
 }).filter(group=>group.items.length)
 const select=(id:string)=>id===s.project?close():chooseProject(id,route.get().view)
 return <Dialog title={tr('Scegli progetto')} submit={()=>{
    if(words.length&&groups.length===1&&groups[0].items.length===1)return select(groups[0].items[0].id)
   }} footer={<>
    <Button className="plain" onClick={()=>go('spaces')}>{tr('Gestisci progetti')}</Button>
    <Button primary onClick={()=>open('newProject')}><Plus size={17}/>{tr('Nuovo progetto')}</Button>
   </>}>
   <div className="project-picker">
    {(projects.length>5||query)&&<SearchBox autoFocus placeholder={tr('Cerca progetto o spazio')} value={query} onChange={search}/>}
    {groups.map(group=><div role="group" key={group.id} aria-label={group.title}>
      <small><bdi>{group.title}</bdi></small>
      {group.items.map(p=><Button className="listrow" key={p.id} aria-current={p.id===s.project||undefined} onClick={()=>select(p.id)}>
       {group.hidden?<LockKeyhole size={16} aria-hidden/>:<Folder size={16} aria-hidden/>}
       <bdi>{p.name}</bdi>{s.project===p.id&&<Check size={17} aria-hidden/>}
      </Button>)}
    </div>)}
    {!groups.length&&<p role="status">{words.length?tr('Nessun risultato. Prova con un altro nome.'):tr('Nessun progetto')}</p>}
   </div>
 </Dialog>
}
function ConfirmationDialog({data}:DialogData){
 const detailsId=useId()
 const [followUp,showReview]=useState<{owner:unknown;step:ConfirmationStep}>()
 const review=followUp&&followUp.owner===data?followUp.step:undefined
 const step:ConfirmationStep=review??data
 useLayoutEffect(()=>{
   if(!review)return
   const frame=requestAnimationFrame(()=>{
     const panel=document.getElementById(detailsId)?.closest('dialog')
     if(panel?.hasAttribute('data-front')&&document.hasFocus())
       panel.querySelector<HTMLElement>('[data-focus]')?.focus()
   })
   return ()=>cancelAnimationFrame(frame)
 },[review,detailsId])
 return <Dialog newNoticesOnly title={step.title} describedBy={detailsId} submit={async()=>{
  try{
   await step.onAccept()
  }catch(error){
   // A blocked deletion may offer a different destination, but never retry
   // it automatically or dispatch a command from a service error message.
   const message=error instanceof Error?error.message:String(error)
   const next=!review&&modal.get().at(-1)?.data===data&&data.onBlocked?.(message)
   if(!next)throw error
   showReview({owner:data,step:next})
   return
  }
  if(modal.get().at(-1)?.data===data)close()
 }} footer={<>
  <Button data-focus="" onClick={close}>{tr("Indietro")}</Button>
  <Button primary type="submit">{step.ok}</Button>
 </>}>
  <p id={detailsId} aria-live="polite" className="confirmation-details">{step.details}</p>
 </Dialog>
}
function OneDialog(d:DialogData){
 const {name,data}=d,s=useStateData()
 switch(name){
 case 'coordinator':return <Coordinator initial={data?.goal}/>
 case 'delegate':return <Delegate data={data}/>
 case 'editAgent':return <EditAgent agent={data}/>
 case 'intro':return <Intro showHelp={focusedHelp}/>
 case 'profile':return <ProfileDialog key={s.profile.id}/>
 case 'profiles':return <ProfileSwitcher/>
 case 'modelMemory':return <MemoryDialog/>
 case 'removeModel':return <RemoveModelDialog copy={data}/>
 case 'settings':return <SettingsDialog initial={data}/>
 case 'presets':return <PresetsDialog initial={data}/>
 case 'palette':return <Palette key={s.project}/>
 case 'guide':case 'help':return <HelpLayer key={s.project} {...d}/>
 case 'history':return <HistoryDialog key={JSON.stringify([s.profile.id,s.project])}
    initial={data?.profile===s.profile.id&&data?.project===s.project&&typeof data?.query==='string'?data.query:''}/>
 case 'import':return <ImportDialog item={data}/>
 case 'download':return <DownloadDialog item={data}/>
 case 'confirm':return <ConfirmationDialog {...d}/>
 case 'viewNote':return <Dialog title={tr("Nota salvata")} footer={<><Button onClick={close}>{tr("Chiudi")}</Button><Button primary onClick={()=>go('library',data.id)}>{tr("Apri nota")} <ArrowRight/></Button></>}><h3>{data.title}</h3><small>{localTitle(getProject(s).name)} · Markdown</small><div className="excerpt">{data.content}</div></Dialog>
 case 'chatPreview':return <Dialog title={tr("Dati inclusi")} wide><p>{tr("Modello locale · Nessun invio esterno")}</p>{(data as {name:string;text:string}[]).map((v,i)=><div key={i}><h3>{v.name}</h3><p className="excerpt">{v.text}</p><small>{tr('Circa {count} token · stima',{count:Math.ceil(v.text.length/3)})}</small></div>)}</Dialog>
 case 'chooseProject':return <ProjectPicker/>
 case 'renameChat':case 'saveNote':case 'newProject':case 'newSpace':return <BasicForm {...d}/>
 default:return null
 }
}
export function Dialogs(){
 const items=modal.use()
 // Keep the focus owner while switching from F1 to the offline guide.
 return <>{items.map((d,i)=><OneDialog {...d} key={i+'-'+(d.name==='guide'?'help':d.name)}/>)}</>
}

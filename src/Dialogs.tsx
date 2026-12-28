import { labeledModels } from './model-library/labels'
import {useEffect,useLayoutEffect,useState} from 'react'
import {changedTarget,chatSettings,presetData,responseMaximum,serviceLimitError,serviceMaximum,settingsTarget,targetReady,type SettingsTarget} from './serviceLimits'
import {ArrowRight,Plus,ChevronRight,Check,LockKeyhole,Globe,Folder,Copy,ShieldCheck,Notebook,Settings2,Download} from 'lucide-react'
import {Button,Dialog,Mark,Row,Select,Field,Help} from './ui'
import {api,change,go,close,dismiss,modal,open,notify,getChat,getSpace,getProject,current,refresh,route,chooseProject,setSettings,useStateData,listObjects,date,exportText,fail} from './client'
import {pages,registry} from './registry'
import Palette from './Palette'
import {ProfileSwitcher} from './ProfileSwitcher'
import {queueDisplayChange} from './ViewControls'
import {MemoryDialog} from './model-memory'
import {RemoveModelDialog} from './model-memory/RemoveModel'
import {DownloadDialog,ImportDialog,pickModel} from './Hub'
import {Delegate,EditAgent} from './Agents'
import {Coordinator} from './coordinator/Coordinator'
import {HistoryDialog} from './Chat'
import {presets,tasks} from './controls'
import type {Dialog as DialogData,Profile,Settings,View,Note} from './types'
const help:Record<string,string>={
 'Modello':'Passare al GGUF scollega il servizio di chat. Il GGUF si carica alla prima richiesta. Se Basalt è ancora in memoria, usa /libera in chat.',
 'Compito':'Cambia le istruzioni della prossima richiesta. Per esempio, Studio chiede una spiegazione guidata. Chat ripristina la conversazione generale.',
 'Modalità':'Diretta usa il modello scelto. Se hai collegato un servizio locale o cloud, controlla l’anteprima e conferma l’invio. Con Delega a un agente… rivedi i dati prima di avviare il lavoro.',
 'Temperatura':'Tra 0 e 2. Un valore basso riduce la variabilità, per esempio 0,2 per il codice. Il profilo Bilanciato usa 0,55.',
 'Limite risposta':'Numero massimo di token da generare. Il valore iniziale è 512. Riserva spazio nella finestra, riducilo per lasciare più spazio agli allegati.',
 'Contesto':'Finestra per una singola richiesta, in token. Il valore iniziale è 4096. Una finestra più ampia richiede più RAM. I messaggi che non entrano restano in cronologia.',
 'Budget':'Tetto cumulativo della conversazione, inizialmente 80.000 token. Prima della generazione si riserva la risposta massima. Aumenta il limite o crea una nuova chat quando viene raggiunto.',
 'Istruzioni':'Indicazioni aggiuntive per le risposte nel progetto. Per esempio, «usa frasi brevi». Evita credenziali e dati sensibili. Cancella il testo per tornare alle istruzioni base.',
 'Solo locale':'Quando è attivo blocca le nuove richieste al catalogo online e mette in pausa i trasferimenti. I modelli installati continuano a funzionare. La chat locale non utilizza il cloud neppure quando questa opzione è disattivata.',
 'Profilo':'Le modifiche restano in questo archivio. Il nome è indipendente dai file e dall’account Windows.',
 'Preset':'Copia una configurazione nelle impostazioni del progetto. Bilanciato usa un massimo di 512 token e temperatura 0,55. Apri Gestisci preset per salvare, duplicare o ripristinare.',
 'Invio per inviare':'Premi Invio per inviare il messaggio o aprire l’anteprima del servizio collegato. Se richiesto, conferma il modello. Maiusc + Invio va a capo. Esc interrompe la risposta.',
 'Allega file':'Importa nel progetto una copia di testo UTF-8 fino a 1 MB. I riferimenti si possono rimuovere prima di inviare.',
 'Riferimenti':'Digita @ per cercare note, allegati, chat e risorse del progetto. Premi Tab per confermare un riferimento. Esc chiude il menu.',
 'Comandi':'Digita / per trovare i comandi e usa le frecce. Il primo Invio seleziona la voce. Puoi annullare con Esc.',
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
 if(top==='help'||front?.querySelector(':scope > form > footer > fieldset[disabled]'))return
 const el=target instanceof Element?target.closest<HTMLElement>('button,input,textarea,select,summary,[data-tip]'):null
 const first=el?.closest('label')?.firstChild
 const label=first?.nodeType===Node.TEXT_NODE?first.textContent?.trim():undefined
 const name=el?.getAttribute('aria-label')||label||(el?.matches('button,summary')?el.textContent?.trim():undefined)
 const title=name?.slice(0,70)||front?.querySelector('header h2')?.textContent||tr(pages[route.get().view][0])
 if(top==='intro')return open('help',{title:tr('Configurazione'),
   text:tr('Scegli una lingua e un tema, poi scegli la modalità di EDEN. Con Tab passi al controllo successivo. Chiudi la guida per riprendere la configurazione.')})
 if(top==='confirm')return open('help',{title:tr('Conferma'),
   text:tr('Chiudi la guida per tornare alla richiesta. Per annullare, scegli Indietro. Puoi confermare solo nella richiesta originale.')})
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
  const menuToggle=field?.closest('.nav-popup')?.parentElement?.querySelector(':scope > button')
    ??field?.closest('.view-menu')?.parentElement?.querySelector('.zoom-toggle')
  const owner=modal.get().at(-2),page=route.get()
  const {profile:{id},project,chat}=current()
  return ()=>{requestAnimationFrame(()=>{
   const now=current()
   if(!now||now.profile.id!==id||now.project!==project||now.chat!==chat||
      !document.hasFocus()||route.get()!==page||modal.get().at(-1)!==owner||
      document.querySelector('dialog[open][data-front]')!==(panel??null))return
   if(document.activeElement!==document.body&&document.activeElement!==panel&&document.activeElement!==field)return
   // Never land on the action that approves a request when returning.
   const approving=owner?.name==='confirm'||(panel&&owner?.name!=='intro'&&field?.matches('button[type=submit],button.primary'))
   const safe=approving?panel?.querySelector('form > header > button'):field?.isConnected?field:menuToggle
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
 const reset=()=>set({name:'Utente',initials:'',avatar:'',greeting:'Bentornato',density:'normal',zoom:100,start:'home',motion:true,mode:'simple',energy:'balanced',timezone:'Europe/Rome',theme:'dark',accent:'default'})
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
 <label className="check"><input type="checkbox" checked={p.motion!==false} onChange={e=>set({motion:e.target.checked})}/>{tr("Animazioni")}</label>
 {p.avatar&&<Button onClick={()=>set({avatar:''})}>{tr("Rimuovi avatar")}</Button>}</div>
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

export function SettingsDialog({page=false,initial}:{page?:boolean;initial?:SettingsTarget}){
 const {s,target,blocked,refreshTarget}=useSettingsTarget(initial)
 const [cfg,C]=useState<Settings>(()=>target.local?s.settings:chatSettings(s))
 const set=(x:Partial<Settings>)=>C(v=>({...v,...x}))
 if(blocked)return page?<section className="panel column formpage">
   <h2>{tr('Chat e risposte')}</h2>
   <p role="alert">{tr(changedTarget)}</p>
   <Button disabled={!!s.connection?.pending} onClick={()=>C(refreshTarget())}>{tr('Aggiorna')}</Button>
 </section>:<StaleParameters title={tr('Parametri del progetto')}/>
 const linked=!target.local&&s.connection?.active?s.connection:null
 const selected=s.models.find(x=>x.id===cfg.model)
 const maxContext=linked?serviceMaximum(linked):selected?.context||100000
 const maxReply=linked?responseMaximum(cfg.context):16384
 const issue=linked&&serviceLimitError(linked,cfg)
 const save=async()=>{
   const owner=modal.get().at(-1)
   await setSettings(cfg,target,'Parametri aggiornati')
   if(!page&&owner&&modal.get().at(-1)===owner)close()
 }
 const reset=()=>{
   const context=Math.min(maxContext,4096)
   set({context,limit:linked?Math.min(512,responseMaximum(context)):512,temperature:0.55,budget:80000,instructions:'',preset:'Bilanciato',task:'Chat'})
 }
 const body=<><div className="formgrid">
 {linked?<div className="field" data-service-limits="" style={{minWidth:0,overflowWrap:'anywhere'}}>
   <div className="fieldlabel">{tr('Servizio attivo')}</div>
   <strong><bdi>{linked.engine}</bdi> · <bdi>{linked.model}</bdi></strong>
 </div>:<Field label={tr("Modello")}><Select label={tr("Modello locale")} value={cfg.model} items={s.models.length?labeledModels(s.models).map(m=>[m.id,m.name]):[['',tr('Nessun modello')]]} onChange={model=>set({model})}/></Field>}
 <Field label={tr("Compito")}><Select label={tr("Compito attivo")} value={cfg.task} items={tasks.map(t=>[t,tr(t)])} onChange={task=>set({task})}/></Field>
 {s.profile.mode==='advanced'&&([['context','Contesto',512,maxContext],['limit','Limite risposta',1,maxReply],['budget','Budget',1,100000000],['temperature','Temperatura',0,2]] as const).map(([k,label,min,max])=>
 <Field label={tr(label)} key={k}><input type="number" aria-label={tr(label)} value={cfg[k]} min={min} max={max} step={k==='temperature'?0.05:1} onChange={e=>set({[k]:Number(e.target.value)})}/></Field>)}</div>
 {linked&&<small data-service-limits-hint="">{tr('Contesto e limite di risposta valgono per questa connessione. Quando la scolleghi, ritrovi i limiti del GGUF.')}</small>}
 {issue&&<small role="alert">{tr(issue)}{cfg.context>maxContext?' · '+tr('{count} token',{count:maxContext.toLocaleString(regional())}):
   cfg.context>=512?' · '+tr('Risposta max')+' '+maxReply.toLocaleString(regional()):''}</small>}
 {s.profile.mode!=='advanced'&&<small>{tr('Per regolare contesto, temperatura e limiti scegli la modalità Avanzata.')}</small>}
 <Field label={tr("Istruzioni")}><textarea rows={4} aria-label={tr("Istruzioni personalizzate")} maxLength={4000} value={cfg.instructions} onChange={e=>set({instructions:e.target.value})} placeholder={tr("Per esempio, spiega ogni passaggio con un esempio.")}/></Field>
 <small>{tr("Valori per")} {localTitle(getProject(s).name)}{tr(". I lavori già in corso mantengono le impostazioni iniziali.")}</small></>
 const buttons=<><Button className="plain" onClick={reset}>{tr("Ripristina")}</Button>
 {s.profile.mode==='advanced'&&<Button onClick={()=>open('presets',target)}>{tr("Preset")}</Button>}
 <Button primary disabled={!!issue} type={page?'button':'submit'} onClick={page?save:undefined}>{tr("Applica")}</Button></>
 return page?<><section className="panel column formpage"><h2>{tr('Chat e risposte')}</h2>{body}<div className="actions">{buttons}</div></section></>:<Dialog wide title={tr("Parametri del progetto")} submit={save} footer={buttons}>{body}</Dialog>
}

function PresetsDialog({initial}:{initial?:SettingsTarget}){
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
   await save(n,{preset:n})
   N('');notify('Preset salvato')
 }} footer={<Button primary type="submit">{tr("Salva configurazione corrente")}</Button>}>
 {!target.local&&s.connection?.active&&<small>{tr('Salvando la configurazione corrente conservi i limiti della connessione senza associare il GGUF.')}</small>}
 <div className="list">{[...Object.entries(presets),...saved.map(x=>[x.name,x.data] as [string,Partial<Settings>])].map(([n,values])=><div key={n} className="inline">
 <Button className="listrow grow" onClick={async()=>{
   const owner=modal.get().at(-1)
   await setSettings({...values,preset:n},target)
   if(owner&&modal.get().at(-1)===owner)dismiss()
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
function OneDialog(d:DialogData){
 const {name,data}=d,s=useStateData()
 switch(name){
 case 'coordinator':return <Coordinator initial={data?.goal}/>
 case 'delegate':return <Delegate data={data}/>
 case 'editAgent':return <EditAgent agent={data}/>
 case 'intro':return <Intro/>
 case 'profile':return <ProfileDialog key={s.profile.id}/>
 case 'profiles':return <ProfileSwitcher/>
 case 'modelMemory':return <MemoryDialog/>
 case 'removeModel':return <RemoveModelDialog copy={data}/>
 case 'settings':return <SettingsDialog initial={data}/>
 case 'presets':return <PresetsDialog initial={data}/>
 case 'palette':return <Palette key={s.project}/>
 case 'guide':case 'help':return <HelpLayer key={s.project} {...d}/>
 case 'history':return <HistoryDialog/>
 case 'import':return <ImportDialog item={data}/>
 case 'download':return <DownloadDialog item={data}/>
 case 'confirm':return <Dialog newNoticesOnly title={data.title} submit={async()=>{await data.onAccept();if(modal.get().at(-1)?.data===data)close()}} footer={<><Button onClick={close}>{tr("Indietro")}</Button><Button primary type="submit">{data.ok}</Button></>}><p>{data.details}</p></Dialog>
 case 'viewNote':return <Dialog title={tr("Nota salvata")} footer={<><Button onClick={close}>{tr("Chiudi")}</Button><Button primary onClick={()=>go('library',data.id)}>{tr("Apri nota")} <ArrowRight/></Button></>}><h3>{data.title}</h3><small>{localTitle(getProject(s).name)} · Markdown</small><div className="excerpt">{data.content}</div></Dialog>
 case 'chatPreview':return <Dialog title={tr("Dati inclusi")} wide><p>{tr("Modello locale · Nessun invio esterno")}</p>{(data as {name:string;text:string}[]).map((v,i)=><div key={i}><h3>{v.name}</h3><p className="excerpt">{v.text}</p><small>{tr('Circa {count} token · stima',{count:Math.ceil(v.text.length/3)})}</small></div>)}</Dialog>
 case 'chooseProject':return <Dialog title={tr("Scegli progetto")} footer={<><Button onClick={()=>go('spaces')}>{tr("Gestisci progetti")}</Button><Button primary onClick={()=>open('newProject')}><Plus/>{tr("Nuovo progetto")}</Button></>}><div className="list">{s.spaces.map(a=><div key={a.id}><small>{spaceName(a.name)}</small>{s.projects.filter(p=>p.space===a.id&&!p.archived).map(p=><Button className="listrow" key={p.id} onClick={()=>chooseProject(p.id,route.get().view)}><Folder size={17}/>{a.private&&getSpace(s).id!==a.id?tr('Progetto riservato'):localTitle(p.name)}{s.project===p.id&&<Check size={17}/>}</Button>)}</div>)}</div></Dialog>
 case 'renameChat':case 'saveNote':case 'newProject':case 'newSpace':return <BasicForm {...d}/>
 default:return null
 }
}
export function Dialogs(){
 const items=modal.use()
 // Keep the focus owner while switching from F1 to the offline guide.
 return <>{items.map((d,i)=><OneDialog {...d} key={i+'-'+(d.name==='guide'?'help':d.name)}/>)}</>
}

import {useEffect,useRef,useState} from 'react'
import {ArrowRight,Plus,ChevronRight,Check,LockKeyhole,Globe,Star,Folder,Copy,ShieldCheck,ArrowUp,ArrowDown,MessageSquare,Notebook,Settings2,Download} from 'lucide-react'
import {Button,Dialog,Mark,Row,Select,Field,SearchBox,Help} from './ui'
import {api,change,go,close,dismiss,modal,open,notify,getChat,getSpace,getProject,current,refresh,route,chooseProject,setSettings,selectChat,useStateData,favorite,listObjects,date,exportText,fail} from './client'
import {pages,registry,searchCommands,runCommand} from './registry'
import {DownloadDialog,ImportDialog,pickModel} from './Hub'
import {Delegate,EditAgent} from './Agents'
import {HistoryDialog} from './Chat'
import {presets,tasks} from './controls'
import type {Dialog as DialogData,Profile,Settings,View,Note} from './types'
const help:Record<string,string>={
 'Modello':'Scegli un GGUF installato o apri il Model Hub per importarne uno. La modifica si applica al prossimo avvio. Il file viene letto sul PC e richiede RAM.',
 'Compito':'Cambia le istruzioni della prossima richiesta. Per esempio, Studio chiede una spiegazione guidata. Chat ripristina la conversazione generale.',
 'Modalità':'Diretta usa il motore locale. Con Delega puoi controllare i dati e preparare un lavoro. Nessun avvio si basa sul contenuto di una nota.',
 'Temperatura':'Tra 0 e 2. Un valore basso riduce la variabilità, per esempio 0,2 per il codice. Il profilo Bilanciato usa 0,55.',
 'Limite risposta':'Numero massimo di token da generare. Il valore iniziale è 512. Riserva spazio nella finestra, riducilo per lasciare più spazio agli allegati.',
 'Contesto':'Finestra per una singola richiesta, in token. Il valore iniziale è 4096. Una finestra più ampia richiede più RAM. I messaggi che non entrano restano in cronologia.',
 'Budget':'Tetto cumulativo della conversazione, inizialmente 80.000 token. Prima della generazione si riserva la risposta massima. Aumenta il limite o crea una nuova chat quando viene raggiunto.',
 'Istruzioni':'Indicazioni aggiuntive per le risposte nel progetto. Per esempio, «usa frasi brevi». Evita credenziali e dati sensibili. Cancella il testo per tornare alle istruzioni base.',
 'Solo locale':'Quando è attivo blocca le nuove richieste al catalogo online e mette in pausa i trasferimenti. I modelli installati continuano a funzionare. La chat locale non utilizza il cloud neppure quando questa opzione è disattivata.',
 'Profilo':'Le modifiche restano in questo archivio. Il nome è indipendente dai file e dall’account Windows.',
 'Preset':'Copia una configurazione nelle impostazioni del progetto. Bilanciato usa un massimo di 512 token e temperatura 0,55. Apri Gestisci preset per salvare, duplicare o ripristinare.',
 'Invio per inviare':'Premi Invio per inviare una richiesta al motore locale. Maiusc + Invio inserisce una riga. Esc interrompe la generazione.',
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
import {tr,userLabel,localTitle,greet,spaceName} from './i18n'
function ProfileDialog(){
 const s=useStateData(),[p,P]=useState<Profile>(s.profile)
 const set=(x:Partial<Profile>)=>P(h=>({...h,...x}))
 const reset=()=>set({name:'Utente',initials:'',avatar:'',greeting:'Bentornato',density:'normal',zoom:100,start:'home',motion:true,mode:'simple',energy:'balanced',timezone:'Europe/Rome',theme:'dark'})
 const img=async(f:File)=>{
  if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>190000)throw Error('Usa un PNG, JPEG o WebP fino a 190 KB')
  const r=new FileReader();r.onload=()=>set({avatar:String(r.result)});r.readAsDataURL(f)
 }
 return <Dialog wide title={tr("Profilo locale")} submit={async()=>{await change('profile',{value:{...p,name:p.name.trim()||'Utente'}},'Profilo salvato');close()}} footer={<><Button className="plain" onClick={reset}>{tr("Ripristina")}</Button><Button onClick={close}>{tr("Annulla")}</Button><Button primary type="submit">{tr("Salva")}</Button></>}>
 <div className="inline"><Avatar profile={p}/><h3>{greet(p.greeting)}, {userLabel(p.name||'Utente')}</h3></div>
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
export function SettingsDialog({page=false}:{page?:boolean}){
 const s=useStateData(),[cfg,C]=useState<Settings>(s.settings)
 const set=(x:Partial<Settings>)=>C(v=>({...v,...x}))
 const save=async()=>{await change('options',{value:cfg},'Parametri aggiornati');if(!page)close()}
 const selected=s.models.find(x=>x.id===cfg.model)
 const body=<><div className="formgrid">
 <Field label={tr("Modello")}><Select label={tr("Modello locale")} value={cfg.model} items={s.models.length?s.models.map(m=>[m.id,m.name]):[['',tr('Nessun modello')]]} onChange={model=>set({model})}/></Field>
 <Field label={tr("Compito")}><Select label={tr("Compito attivo")} value={cfg.task} items={tasks.map(t=>[t,tr(t)])} onChange={task=>set({task})}/></Field>
 {s.profile.mode==='advanced'&&([['context','Contesto',512,selected?.context||100000],['limit','Limite risposta',1,16384],['budget','Budget',1,100000000],['temperature','Temperatura',0,2]] as const).map(([k,label,min,max])=>
 <Field label={tr(label)} key={k}><input type="number" aria-label={tr(label)} value={cfg[k]} min={min} max={max} step={k==='temperature'?0.05:1} onChange={e=>set({[k]:Number(e.target.value)})}/></Field>)}</div>
 {s.profile.mode!=='advanced'&&<small>{tr('Per regolare contesto, temperatura e limiti scegli la modalità Avanzata.')}</small>}
 <Field label={tr("Istruzioni")}><textarea rows={4} aria-label={tr("Istruzioni personalizzate")} maxLength={4000} value={cfg.instructions} onChange={e=>set({instructions:e.target.value})} placeholder={tr("Per esempio, spiega ogni passaggio con un esempio.")}/></Field>
 <small>{tr("Valori per")} {localTitle(getProject(s).name)}{tr(". I lavori già in corso mantengono le impostazioni iniziali.")}</small></>
 const buttons=<><Button className="plain" onClick={()=>set({context:Math.min(selected?.context||4096,4096),limit:512,temperature:0.55,budget:80000,instructions:'',preset:'Bilanciato',task:'Chat'})}>{tr("Ripristina")}</Button>{s.profile.mode==='advanced'&&<Button onClick={()=>open('presets')}>{tr("Preset")}</Button>}<Button primary type={page?'button':'submit'} onClick={page?save:undefined}>{tr("Applica")}</Button></>
 return page?<><section className="panel column formpage"><h2>{tr('Chat e risposte')}</h2>{body}<div className="actions">{buttons}</div></section></>:<Dialog wide title={tr("Parametri del progetto")} submit={save} footer={buttons}>{body}</Dialog>
}

function PresetsDialog(){
 const s=useStateData(),[name,N]=useState('')
 const saved=listObjects<Settings>(s,'preset')
 const presetLabel=(n:string)=>Object.hasOwn(presets,n)?tr(n):n
 return <Dialog title={tr("Preset")} submit={async()=>{const n=name.trim();if(!n||n in presets||saved.some(x=>x.name===n))throw Error('Scegli un nome nuovo');await change('object.save',{name:n,kind:'preset',data:{...s.settings,preset:n}});N('');notify('Preset salvato')}} footer={<Button primary type="submit">{tr("Salva configurazione corrente")}</Button>}>
 <div className="list">{[...Object.entries(presets),...saved.map(x=>[x.name,x.data] as [string,Settings])].map(([n,values])=><div key={n} className="inline">
 <Button className="listrow grow" onClick={async()=>{await setSettings({...values,preset:n});dismiss();notify('Preset applicato')}}>{presetLabel(n)}{s.settings.preset===n&&<Check size={18}/>}</Button>
 <Button className="icon" label={tr('Duplica {name}',{name:presetLabel(n)})} onClick={async()=>{await change('object.save',{name:n+' · '+(saved.length+1),kind:'preset',data:{...s.settings,...values}})}}><Copy size={17}/></Button>
 <Button className="icon" label={tr('Esporta {name}',{name:presetLabel(n)})} onClick={()=>exportText(JSON.stringify({name:n,settings:values},null,2),'json')}><Download size={17}/></Button></div>)}</div><input value={name} onChange={e=>N(e.target.value)} placeholder={tr("Nome del nuovo preset")} maxLength={64}/></Dialog>
}
function Palette({guide=false}:{guide?:boolean}){
 const s=useStateData(),[q,Q]=useState(''),[idx,I]=useState(0),el=useRef<HTMLDivElement>(null)
 const projects=s.projects.filter(p=>!p.archived&&p.id!==s.project&&!s.spaces.find(x=>x.id===p.space)?.private&&localTitle(p.name).toLowerCase().includes(q.toLowerCase()))
 const chats=s.chats.filter(c=>localTitle(c.title).toLowerCase().includes(q.toLowerCase()))
 const commands=searchCommands(s,q,s.profile.mode!=='advanced')
 const favs=s.favorites||[]
 useEffect(()=>{el.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[idx])
 async function pick(i:number){const c=commands[i];if(!c)return;if(guide||c.disabled)open('help',{title:tr(c.name),text:tr(c.help)});else{dismiss();await runCommand(c)}}
 function move(id:string,delta:number){const f=[...favs],n=f.indexOf(id);const k=Math.max(0,Math.min(f.length-1,n+delta));f.splice(n,1);f.splice(k,0,id);return change('preferences',{key:'favorites',value:f})}
 return <Dialog title={guide?tr("Guida offline"):tr("Cerca comandi, chat e progetti")}><div ref={el} className="palette" onKeyDown={e=>{
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();I((idx+(e.key==='ArrowDown'?1:-1)+commands.length)%Math.max(1,commands.length))}
 if(e.key==='Enter'&&e.target instanceof HTMLInputElement){e.preventDefault();void pick(idx).catch(fail)}
 }}><SearchBox autoFocus value={q} onChange={v=>{Q(v);I(0)}} placeholder={guide?tr("Cerca nella guida…"):tr("Cerca…")}/>
 <div className="list" role="listbox">
 {!guide&&q&&chats.map(c=><Button className="listrow" key={c.id} onClick={()=>selectChat(c.id)}><MessageSquare size={18}/>{localTitle(c.title)}<small>{tr("Chat")}</small></Button>)}
 {!guide&&q&&projects.map(p=><Button className="listrow" key={p.id} onClick={()=>chooseProject(p.id)}><Folder size={18}/>{localTitle(p.name)}<small>{tr("Progetto")}</small></Button>)}
 {commands.map((c,i)=><div key={c.id} role="option" aria-selected={idx===i} className="suggestion">
 <Button className="plain grow" onClick={()=>pick(i)}><c.icon size={18}/>{tr(c.name)}<small>/{c.id}</small></Button>
 {favs.includes(c.id)&&<><Button className="icon" label={tr("Sposta su")} onClick={()=>move(c.id,-1)}><ArrowUp size={15}/></Button><Button className="icon" label={tr("Sposta giù")} onClick={()=>move(c.id,1)}><ArrowDown size={15}/></Button></>}
 {!guide&&<Button className="icon" label={tr("Preferito")} onClick={()=>favorite(c.id)}><Star size={15} fill={favs.includes(c.id)?'currentColor':'none'}/></Button>}
 <Help topic={tr(c.name)} text={tr(c.help)}/></div>)}
 {!commands.length&&!chats.length&&!projects.length&&<p>{tr("Nessun risultato.")}</p>}</div></div></Dialog>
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
 case 'delegate':return <Delegate data={data}/>
 case 'editAgent':return <EditAgent agent={data}/>
 case 'intro':return <Intro/>
 case 'profile':return <ProfileDialog/>
 case 'settings':return <SettingsDialog/>
 case 'presets':return <PresetsDialog/>
 case 'palette':return <Palette/>
 case 'guide':return <Palette guide/>
 case 'history':return <HistoryDialog/>
 case 'import':return <ImportDialog item={data}/>
 case 'download':return <DownloadDialog item={data}/>
 case 'confirm':return <Dialog title={data.title} submit={async()=>{await data.onAccept();if(modal.get().at(-1)?.data===data)close()}} footer={<><Button onClick={close}>{tr("Indietro")}</Button><Button primary type="submit">{data.ok}</Button></>}><p>{data.details}</p></Dialog>
 case 'help':return <Dialog title={data.title} footer={<><Button onClick={()=>{dismiss();open('guide')}}>{tr("Guida offline")}</Button><Button primary onClick={close}>{tr("Ho capito")}</Button></>}><p>{data.text||helpText(data.title)}</p></Dialog>
 case 'viewNote':return <Dialog title={tr("Nota salvata")} footer={<><Button onClick={close}>{tr("Chiudi")}</Button><Button primary onClick={()=>go('library',data.id)}>{tr("Apri nota")} <ArrowRight/></Button></>}><h3>{data.title}</h3><small>{localTitle(getProject(s).name)} · Markdown</small><div className="excerpt">{data.content}</div></Dialog>
 case 'chatPreview':return <Dialog title={tr("Dati inclusi")} wide><p>{tr("Modello locale · Nessun invio esterno")}</p>{(data as {name:string;text:string}[]).map((v,i)=><div key={i}><h3>{v.name}</h3><p className="excerpt">{v.text}</p><small>{tr('Circa {count} token · stima',{count:Math.ceil(v.text.length/3)})}</small></div>)}</Dialog>
 case 'chooseProject':return <Dialog title={tr("Scegli progetto")} footer={<><Button onClick={()=>go('spaces')}>{tr("Gestisci progetti")}</Button><Button primary onClick={()=>open('newProject')}><Plus/>{tr("Nuovo progetto")}</Button></>}><div className="list">{s.spaces.map(a=><div key={a.id}><small>{spaceName(a.name)}</small>{s.projects.filter(p=>p.space===a.id&&!p.archived).map(p=><Button className="listrow" key={p.id} onClick={()=>chooseProject(p.id,route.get().view)}><Folder size={17}/>{a.private&&getSpace(s).id!==a.id?tr('Progetto riservato'):localTitle(p.name)}{s.project===p.id&&<Check size={17}/>}</Button>)}</div>)}</div></Dialog>
 case 'renameChat':case 'saveNote':case 'newProject':case 'newSpace':return <BasicForm {...d}/>
 default:return null
 }
}
export function Dialogs(){const items=modal.use();return <>{items.map((d,i)=><OneDialog {...d} key={i+'-'+d.name}/>)}</>}

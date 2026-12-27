import { labeledModels } from './model-library/labels'
import {useEffect,useRef,useState} from 'react'
import {ArrowRight,ArrowLeft,Plus,X,Square,Star,Eye,EyeOff,FileText,GitCompareArrows,Download,Paperclip,LockKeyhole,Globe,SlidersHorizontal} from 'lucide-react'
import {api,change,chunks,go,statusLabel,date,formatBytes,useStateData,fail,listObjects,exportText,notify,inProgress,route} from './client'
import {Button,PageHead,Empty,Dialog,Select} from './ui'
import {tr} from './i18n'
import {RichText,loadText} from './Chat'
import type {State,Ref,Settings,Job,DeviceList,Metrics} from './types'
import './arena.css'

type Entry={source:'gguf'|'service';model:string;temperature:number;backend:string;connection?:string}
type Plan=Entry&{name:string;cloud?:boolean;engine?:string;port?:number;host?:string;settings:Settings;quant?:string}
type Preview={text:string;entries:Plan[];requests:number;budget:number;limit:number;context:number;digest:string}
type Card=Job&{spec:Job['spec']&{slot:string;quant?:string;source:string;cloud?:boolean;engine?:string}}
type Summary={jobs:string[];ratings:Record<string,number>;blind:boolean;revealed:boolean;created:number;context:number;limit:number}
type Room={id:string;name:string;data:Summary;jobs:Card[]}
const letter=(n:number)=>String.fromCharCode(65+n)
function destinations(s:State): [string,string][]{
 const link=s.connection
 const rows=labeledModels(s.models).map(m=>['gguf:'+m.id,m.name] as [string,string])
 if(link?.active&&!s.profile.offline){
   const names=link.cloud&&link.models?.length?link.models:[link.model]
   for(const name of names)rows.push(['service:'+name,link.engine+' · '+name])
 }
 return rows
}
function asEntry(s:State,selection:string,i:number):Entry{
 const service=selection.startsWith('service:')
 return {source:service?'service':'gguf',model:selection.slice(selection.indexOf(':')+1),temperature:i===0?0.2:0.8,backend:'auto',connection:service?s.connection?.id:undefined}
}
function startPair(s:State){
 const items=destinations(s)
 const active=items.find(r=>r[0]==='gguf:'+s.settings.model)||items[0]
 const second=items.find(r=>r[0]!==active?.[0]&&r[0].startsWith('gguf:'))||active
 return [asEntry(s,active?.[0]||'',0),asEntry(s,second?.[0]||'',second?.[0]===active?.[0]?1:0)]
}
function Setup({s,previous,onStart}:{s:State;previous?:Room;onStart:(id:string)=>void}){
 const choices=destinations(s)
 const [entries,choose]=useState<Entry[]>(()=>previous?.jobs.map(j=>{
    const selection=j.spec.source+':'+j.spec.settings.model
    const base=choices.some(v=>v[0]===selection)?asEntry(s,selection,0):asEntry(s,'',0)
    return {...base,temperature:j.spec.settings.temperature??0.5,backend:j.spec.settings.backend||'auto'}
 })||startPair(s))
 const [prompt,write]=useState(previous?.jobs[0]?.spec.prompt||'')
 const [limit,cap]=useState(previous?.data.limit??Math.min(256,s.settings.limit))
 const [blind,hide]=useState(previous?.data.blind??false)
 const [refs,attach]=useState<Ref[]>(previous?.jobs[0]?.spec.refs||[])
 const [preview,review]=useState<Preview>()
 const [devices,setDevices]=useState<DeviceList>()
 const file=useRef<HTMLInputElement>(null)
 useEffect(()=>{let mounted=true;api<DeviceList>('engine.devices').then(data=>{if(mounted)setDevices(data)}).catch(fail);return()=>{mounted=false}},[])
 const attached:Ref[]=[...s.notes.filter(n=>!n.archived&&!n.excluded).map(n=>({id:n.id,type:'note' as const,name:n.title})),...s.assets.filter(a=>a.kind==='text').map(f=>({id:f.id,type:'file' as const,name:f.name}))]
 const more=attached.filter(x=>!refs.some(r=>r.id===x.id))
 const data={project:s.project,prompt,entries,refs,blind,limit}
 const mutate=(i:number,patch:Partial<Entry>)=>choose(old=>old.map((v,n)=>n===i?{...v,...patch}:v))
 async function addFile(f:File){
   const ref=await change<Ref>('asset.add',{project:s.project,name:f.name,text:await loadText(f)})
   attach(old=>old.some(item=>item.id===ref.id)?old:[...old,ref])
 }
 async function start(){
  if(!preview)return
  const room=await change<{id:string}>('arena.start',{...data,digest:preview.digest,consent:true})
  review(undefined);onStart(room.id)
 }
 if(!choices.length)return <section className="panel"><Empty icon={GitCompareArrows} title={tr('Scegli un modello per iniziare')} action={<div className="inline"><Button primary onClick={()=>go('hub')}>Model Hub<ArrowRight/></Button><Button onClick={()=>go('connections')}>{tr('Connessioni')}</Button></div>}>{tr('Puoi confrontare due configurazioni anche con un solo modello.')}</Empty></section>
 const valid=entries.every(e=>choices.some(c=>c[0]===e.source+':'+e.model)&&(!e.connection||e.connection===s.connection?.id))
 return <div className="arena">
  <section className="panel arena-prompt">
   <div className="inline spread"><h2>{tr('Richiesta comune')}</h2><small>{tr('Contesto')} · {s.settings.context} token</small></div>
   <textarea rows={3} value={prompt} aria-label={tr('Richiesta comune')} placeholder={tr('Scrivi la richiesta da inviare a tutti i modelli…')} onChange={e=>write(e.target.value)}/>
   <div className="inline arena-sources">
    <Button className="small" disabled={refs.length>=12} onClick={()=>file.current?.click()}><Paperclip/>{tr('Allega file')}</Button>
    <input hidden ref={file} type="file" accept=".txt,.md,.csv,.tsv,.json,.js,.ts,.rs,.py,.html,.css,.xml,.log,.diff,.patch,.yaml,.toml,.lua,.luau,.cpp,.h,.sql" onChange={e=>{const f=e.target.files?.[0];if(f)void addFile(f).catch(fail);e.target.value=''}}/>
    {more.length>0&&<Select label={tr('Aggiungi una fonte')} value="" disabled={refs.length>=12} items={[['',tr('Aggiungi una fonte')],...more.map(r=>[r.id,r.name] as [string,string])]} onChange={id=>{const ref=more.find(r=>r.id===id);if(ref)attach([...refs,ref])}}/>}
    {refs.map(ref=><Button className="small" key={ref.id} label={tr('Rimuovi')+' '+ref.name} onClick={()=>attach(refs.filter(v=>v.id!==ref.id))}>{ref.name}<X/></Button>)}
   </div>
  </section>
  <div className="inline spread arena-heading"><h2>{tr('Risposte da confrontare')}</h2>
   <div className="inline wrap">
   {entries.some(v=>v.temperature!==entries[0].temperature)&&entries.every(v=>v.source==='gguf'||!s.connection?.cloud)&&<Button className="small plain" onClick={()=>choose(entries.map(v=>({...v,temperature:entries[0].temperature})))}><SlidersHorizontal size={15}/>{tr('Usa temperatura A per tutti')}</Button>}
   <Button className="small plain" disabled={entries.length>=12} onClick={()=>{
     const id=choices.find(([id])=>!entries.some(e=>e.source+':'+e.model===id)&&id.startsWith('gguf:'))?.[0]||choices[0][0]
     choose([...entries,{...asEntry(s,id,0),temperature:entries[0].temperature}])
   }}><Plus/>{tr('Aggiungi modello')}</Button></div>
  </div>
  <div className="arena-grid">{entries.map((entry,i)=>{
   const service=entry.source==='service',cloud=service&&s.connection?.cloud
   const selected=entry.source+':'+entry.model
   const name=tr('Modello')+' '+letter(i)
   const linked=choices.some(row=>row[0]===selected)&&(!entry.connection||entry.connection===s.connection?.id)
   return <section className="panel arena-choice" key={i}>
    <div className="inline"><b className="arena-letter">{letter(i)}</b><div className="grow">
     <Select label={name} value={linked?selected:''} items={linked?choices:[['',tr('Scegli un modello')],...choices]} onChange={id=>mutate(i,{...asEntry(s,id,i),temperature:entry.temperature})}/></div>
     {entries.length>2&&<Button className="icon plain" label={tr('Rimuovi')+' '+letter(i)} onClick={()=>choose(entries.filter((_,k)=>i!==k))}><X/></Button>}</div>
    <div className="arena-options">
     {service?<div><small>{tr('Destinazione')}</small><div className="inline"><Globe size={17}/>{s.connection?.host||'127.0.0.1:'+s.connection?.port}</div></div>:
     <label>{tr('Motore')}<Select label={tr('Motore')+' '+letter(i)} value={entry.backend} items={['auto',...(devices?.items.map(d=>d.id)||['CPU'])].map(id=>[id,id==='auto'?tr('Automatico'):id])} onChange={backend=>mutate(i,{backend})}/></label>}
     {cloud?<small>{tr('Parametri predefiniti del provider')}</small>:<label><span className="inline spread">{tr('Temperatura')}<b>{entry.temperature.toFixed(1)}</b></span><input aria-label={tr('Temperatura')+' '+letter(i)} type="range" min="0" max="2" step="0.1" value={entry.temperature} onChange={e=>mutate(i,{temperature:Number(e.target.value)})}/></label>}
    </div>
   </section>
  })}</div>
  <section className="panel arena-run">
   <label className="check"><input type="checkbox" checked={blind} onChange={e=>hide(e.target.checked)}/>{blind?<EyeOff/>:<Eye/>}{tr('Confronto cieco')}</label>
   <label className="inline">{tr('Token per risposta')}<input type="number" min={1} max={Math.min(16384,s.settings.context-128)} value={limit||''} onChange={e=>cap(Number(e.target.value))}/></label>
   <Button primary disabled={!valid||!prompt.trim()||!limit} onClick={async()=>review(await api<Preview>('arena.preview',data))}>{tr('Rivedi confronto')}<ArrowRight/></Button>
  </section>
  <small className="inline"><SlidersHorizontal size={17}/>{tr('Le risposte vengono generate una alla volta. I tempi dipendono anche dal caricamento e dalla cache.')}</small>
  {preview&&<Dialog wide title={tr('Rivedi confronto')} onClose={()=>review(undefined)} footer={<><Button onClick={()=>review(undefined)}>{tr('Annulla')}</Button><Button primary onClick={start}>{tr(preview.requests?'Conferma gli invii':'Avvia confronto')}</Button></>}>
   <div className="column">
    <b className="inline">{preview.requests?<Globe/>:<LockKeyhole/>}{tr(preview.requests?'Invii a servizi esterni':'Solo modelli locali')}{preview.requests?' · '+preview.requests:''}</b>
    {preview.entries.map((e,i)=><div className="arena-source" key={i}><strong>{letter(i)} · {e.name}</strong><small>{e.source==='service'?(e.host||'127.0.0.1:'+e.port):['GGUF',e.quant,e.settings.backend].filter(Boolean).join(' · ')}{e.settings.temperature!=null&&' · '+tr('Temperatura')+' '+e.settings.temperature}</small></div>)}
    <p>{tr('Contesto')} {preview.context} · {tr('Budget per risposta')} {preview.budget} · {tr('Risposta max')} {preview.limit}</p>
    {!!preview.requests&&<small>{tr('Ogni servizio riceverà il testo qui sotto. Nessuna cronologia. Potrebbero essere applicati costi API.')}</small>}
    {blind&&<small>{tr('L’ordine verrà mescolato. I nomi resteranno nascosti finché non li riveli.')}</small>}
    <pre className="arena-review">{preview.text}</pre>
   </div>
  </Dialog>}
 </div>
}

function number(n?:number,unit=''){return n==null?'—':Number(n.toFixed(1)).toLocaleString()+unit}
function Measurements({m}:{m:Metrics}){
 const total=m.output&&m.duration?m.output/(m.duration/1000):undefined
 return <dl className="arena-metrics">
   <div><dt>{tr('Primo token')}</dt><dd>{number(m.ttft,' ms')}</dd></div>
   <div><dt>{tr('Durata')}</dt><dd>{number(m.duration,' ms')}</dd></div>
   <div><dt>{tr('Ingresso / uscita')}</dt><dd>{number(m.prompt)} / {number(m.output)}</dd></div>
   <div><dt>{tr(m.tps==null?'Media totale':'Generazione')}</dt><dd>{number(m.tps??total,' tok/s')}</dd></div>
   {!m.external&&<><div><dt>RAM · PC</dt><dd>{formatBytes(m.memory?.ramUsed)}</dd></div><div><dt>VRAM · PC</dt><dd>{formatBytes(m.memory?.vramUsed)}</dd></div></>}
   {m.cloud&&<div><dt>{tr('Costo API')}</dt><dd>{tr('Non disponibile')}</dd></div>}
 </dl>
}
function Results({room,reset}:{room:Room;reset:(same:boolean)=>void}){
 const output=chunks.use()
 const {jobs,data,id}=room
 const active=jobs.some(inProgress)
 const prompt=jobs[0]?.spec.prompt||''
 const report={version:1,created:new Date(data.created).toISOString(),prompt,attachments:jobs[0]?.spec.refs?.map(r=>r.name)||[],context:data.context,limit:data.limit,blind:data.blind,
  results:jobs.map(j=>({slot:j.spec.slot,model:j.spec.name,quantization:j.spec.quant,provider:j.spec.engine||'llama.cpp',settings:j.spec.settings,status:j.status,text:j.result.text,error:j.result.error,metrics:j.result.metrics,rating:data.ratings[j.id]||null}))}
 const markdown=()=>['# Model Arena',report.created,prompt,report.attachments.join(' · '),...report.results.flatMap(r=>['## '+r.slot+' · '+r.model,[r.provider,r.quantization,statusLabel(r.status)].filter(Boolean).join(' · '),r.rating?tr('Il tuo voto')+' '+r.rating+'/5':'',r.text||r.error||'','```json\n'+JSON.stringify({settings:r.settings,metrics:r.metrics},null,2)+'\n```'])].join('\n\n')
 return <div className="arena">
  <section className="panel arena-prompt">
   <div className="inline spread"><h2>{tr('Richiesta comune')}</h2><small>{date(data.created)} · {data.limit} token</small></div>
   <p>{prompt}</p>
   {report.attachments.length>0&&<small>{report.attachments.join(' · ')}</small>}
  </section>
  <div className="inline spread arena-heading">
   <h2>{tr(!data.revealed?'Valuta senza vedere i nomi':'Risposte')}</h2>
   <div className="inline">
   {active?<Button onClick={()=>change('arena.cancel',{id})}><Square size={16}/>{tr('Ferma confronto')}</Button>:!data.revealed?<Button primary onClick={()=>change('arena.reveal',{id})}><Eye/>{tr('Rivela modelli')}</Button>:<>
    <Button className="small" onClick={()=>reset(true)}>{tr('Ripeti con modifiche')}</Button>
    <Button className="small" onClick={()=>exportText(markdown())}><FileText/>Markdown</Button>
    <Button className="small" onClick={()=>exportText(JSON.stringify(report,null,2),'json')}><Download/>JSON</Button>
   </>}
   </div>
  </div>
  <div className="arena-grid">{jobs.map(job=>{
   const live=inProgress(job),text=live?output[job.id]||job.result.text:job.result.text
   const score=data.ratings[job.id]||0
   const info=[job.result.metrics?.backend||job.spec.engine||job.spec.settings.backend,job.spec.quant,job.spec.settings.temperature!=null?tr('Temperatura')+' '+job.spec.settings.temperature:''].filter(Boolean).join(' · ')
   return <article className="panel arena-answer" key={job.id} aria-label={tr('Risposta')+' '+job.spec.slot}>
    <header className="inline"><b className="arena-letter">{job.spec.slot}</b>
     <div className="grow"><h3>{data.revealed?job.spec.name:tr('Risposta')+' '+job.spec.slot}</h3><small>{data.revealed?info:tr('Confronto cieco')}</small></div>
     {live?<Button className="icon" label={tr('Interrompi')+' '+job.spec.slot} onClick={()=>change('job.action',{id:job.id,action:'cancel'})}><Square size={15}/></Button>:<small>{statusLabel(job.status)}</small>}
    </header>
    <div className="arena-answerbody">
      {text?<RichText text={text}/>:<p className="muted">{job.result.error&&data.revealed?tr(job.result.error):statusLabel(job.status)}</p>}
    </div>
    {!active&&job.status==='done'&&<div className="inline spread arena-stars" role="group" aria-label={tr('Il tuo voto')+' '+job.spec.slot}>
     <span>{tr('Il tuo voto')}</span>
     <div>{[1,2,3,4,5].map(i=><Button key={i} className="plain icon" aria-pressed={score===i} label={job.spec.slot+' · '+i+'/5'} onClick={()=>change('arena.rate',{id,job:job.id,rating:score===i?0:i})}><Star fill={score>=i?'currentColor':'none'}/></Button>)}</div>
    </div>}
    {data.revealed&&job.result.metrics&&<Measurements m={job.result.metrics}/>}
   </article>
  })}</div>
  <small>{tr(data.revealed?'Il voto è personale. RAM e VRAM indicano il totale in uso sul PC dopo ogni risposta.':'I risultati restano nel progetto. Puoi votare prima di rivelare i modelli.')}</small>
 </div>
}
function ProjectArena({s}:{s:State}){
 const {target}=route.use()
 const [selected,select]=useState(target||'')
 const [copy,setCopy]=useState<Room>()
 const [archive,read]=useState<Room>()
 const rooms=listObjects<Summary>(s,'arena')
 const current=rooms.find(r=>r.id===selected)
 const inMemory=current?.data.jobs.map(id=>s.jobs.find(j=>j.id===id)).filter(Boolean) as Card[]|undefined
 const available=!!current&&inMemory?.length===current.data.jobs.length
 const room=available?{...current!,jobs:inMemory!}:archive?.id===selected?archive:undefined
 useEffect(()=>{
   if(!selected||available)return
   let valid=true
   api<Room>('arena.get',{id:selected,project:s.project}).then(r=>{if(valid)read(r)}).catch(e=>{if(valid){fail(e);select('')}})
   return()=>{valid=false}
 },[selected,s.project,available,current?.rev,s.jobs])
 const reset=(same:boolean)=>{setCopy(same?room:undefined);select('');read(undefined)}
 return <><PageHead title="Model Arena">
   {rooms.length>0&&<div className="arena-history"><Select label={tr('Confronti salvati')} value={selected} onChange={id=>{setCopy(undefined);select(id)}} items={[['',tr('Confronti salvati')+' · '+rooms.length],...rooms.map(r=>[r.id,date(r.data.created)+' · '+r.name] as [string,string])]}/></div>}
   {selected?<Button onClick={()=>reset(false)}><ArrowLeft/>{tr('Nuovo confronto')}</Button>:<Button onClick={()=>go('connections')}><Globe/>{tr('Connessioni')}</Button>}
  </PageHead>
  {room?<Results room={room} reset={reset}/>:selected?<p>{tr('Caricamento…')}</p>:<Setup s={s} previous={copy} onStart={id=>{select(id);notify(tr('Confronto salvato'))}}/>}
 </>
}
export default function Arena(){
 const s=useStateData()
 return <ProjectArena s={s} key={s.project}/>
}

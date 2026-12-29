import { labeledModels } from './model-library/labels'
import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowRight,ArrowLeft,Plus,X,Square,Star,Eye,EyeOff,FileText,GitCompareArrows,Download,Paperclip,LockKeyhole,Globe,SlidersHorizontal,Check,CircleAlert,Cpu} from 'lucide-react'
import {api,change,chunks,current,go,open,statusLabel,date,formatBytes,useStateData,fail,listObjects,exportText,notify,inProgress,route} from './client'
import {useInventory} from './model-library/checks'
import {fileIssue} from './model-library/logic'
import {settingsTarget} from './serviceLimits'
import {effortName,effortTitle} from './controls'
import {Button,PageHead,Empty,Dialog,Select} from './ui'
import {regional,tr} from './i18n'
import {RichText} from './chat-layout/RichText'
import {loadText} from './chat-layout/loadText'
import type {State,Ref,Settings,Job,DeviceList,Metrics,ChatReasoning} from './types'
import './arena.css'

type Entry={source:'gguf'|'service';model:string;temperature:number;backend:string;connection?:string;seedInput?:string}
type ArenaSettings=Settings&{reasoning?:ChatReasoning}
type ArenaSource={source:Entry['source'];cloud?:boolean;engine?:string;settings:ArenaSettings;quant?:string}
type Plan=ArenaSource&{name:string;port?:number;host?:string}
type Preview={text:string;entries:Plan[];requests:number;limit:number;context:number;digest:string}
type Card=Job&{spec:Job['spec']&ArenaSource&{slot:string}}
type Summary={jobs:string[];ratings:Record<string,number>;blind:boolean;revealed:boolean;created:number;context:number;limit:number}
type Room={id:string;name:string;data:Summary;jobs:Card[]}
const letter=(n:number)=>String.fromCharCode(65+n)
const defaultSeed=42
const seedError='Inserisci un seed intero da 0 a 4294967294.'
function seedValue(value?:string){
 if(value==null||value==='')return defaultSeed
 return /^[0-9]{1,10}$/.test(value)&&Number(value)<0xffffffff?Number(value):null
}
function requestEntry({seedInput,...entry}:Entry){
 return entry.source==='gguf'?{...entry,seed:seedValue(seedInput)}:entry
}
function savedSettings(entry:ArenaSource):ArenaSettings{
 // Never fill missing history from the current connection.
 const {reasoning,...settings}=entry.settings
 if(entry.source==='service'&&entry.engine==='Basalt'&&entry.cloud===false&&
    reasoning&&['none','medium','high','max'].includes(reasoning))return entry.settings
 return settings
}
function parameterLabel({temperature,seed,reasoning}:ArenaSettings){
 return [temperature!=null?tr('Temperatura')+' '+temperature.toLocaleString(regional()):'',
   seed!=null?tr('Seed')+' '+seed:'',
   reasoning?effortTitle()+' '+(reasoning==='none'?tr('Nessuno'):effortName(reasoning)):''
 ].filter(Boolean).join(' · ')
}
function destinations(s:State): [string,string][]{
 const link=s.connection
 const rows=labeledModels(s.models).map(m=>['gguf:'+m.id,m.name] as [string,string])
 if(link?.active&&!link.pending&&!s.profile.offline){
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
const settingName=(entry:Entry)=>entry.backend==='auto'?tr('Automatico'):entry.backend
const temperature=(entry:Entry)=>entry.temperature.toLocaleString(regional(),{minimumFractionDigits:1,maximumFractionDigits:2})
function address(service:{host?:string;port?:number}) {
 return service.host || (service.port?'127.0.0.1:'+service.port:tr('Non disponibile'))
}
function Setup({s,previous,onStart}:{s:State;previous?:Room;onStart:(id:string)=>void}){
 const choices=destinations(s)
 const [entries,choose]=useState<Entry[]>(()=>previous?.jobs.map(j=>{
    const selection=j.spec.source+':'+j.spec.settings.model
    const sameDestination=j.spec.source==='gguf'||j.spec.connection===s.connection?.id
    const base=sameDestination&&choices.some(v=>v[0]===selection)?asEntry(s,selection,0):asEntry(s,'',0)
    const seedInput=j.spec.source==='gguf'&&j.spec.settings.seed!=null?String(j.spec.settings.seed):undefined
    return {...base,seedInput,temperature:j.spec.settings.temperature??0.5,backend:j.spec.settings.backend||'auto'}
 })||startPair(s))
 const [prompt,write]=useState(previous?.jobs[0]?.spec.prompt||'')
 const [limit,cap]=useState(previous?.data.limit??Math.min(256,s.settings.limit))
 const [blind,hide]=useState(previous?.data.blind??false)
 const [refs,attach]=useState<Ref[]>(previous?.jobs[0]?.spec.refs||[])
 const inventory=useInventory(s)
 const [adding,setAdding]=useState(false)
 const [devices,setDevices]=useState<DeviceList>()
 const file=useRef<HTMLInputElement>(null)
 useEffect(()=>{let mounted=true;api<DeviceList>('engine.devices').then(data=>{if(mounted)setDevices(data)}).catch(fail);return()=>{mounted=false}},[])
 const attached:Ref[]=[...s.notes.filter(n=>!n.archived&&!n.excluded).map(n=>({id:n.id,type:'note' as const,name:n.title})),...s.assets.filter(a=>a.kind==='text').map(f=>({id:f.id,type:'file' as const,name:f.name}))]
 const more=attached.filter(x=>!refs.some(r=>r.id===x.id))
 // A review is bound to the exact draft. Editing while a preview is pending
 // must never present the old text as the new request.
 const data=useMemo(()=>({project:s.project,prompt,entries:entries.map(requestEntry),refs,blind,limit}),
   [s.project,s.settings.context,s.settings.budget,s.connection?.id,s.connection?.pending,s.connection?.reasoning,s.connection?.residentContext,prompt,entries,refs,blind,limit])
 const [reviewed,review]=useState<{draft:typeof data;plan:Preview}>()
 const mutate=(i:number,patch:Partial<Entry>)=>choose(old=>old.map((v,n)=>n===i?{...v,...patch}:v))
 async function addFile(f:File){
   setAdding(true)
   try{
     const ref=await change<Ref>('asset.add',{project:s.project,name:f.name,text:await loadText(f)})
     attach(old=>old.some(item=>item.id===ref.id)?old:[...old,ref])
   }finally{setAdding(false)}
 }
 if(!choices.length)return <section className="panel arena-empty">
  <Empty icon={GitCompareArrows} title={tr('Scegli un modello per iniziare')}
    action={<Button primary onClick={()=>go('hub')}>Model Hub<ArrowRight/></Button>}>
    {tr('Puoi confrontare due configurazioni anche con un solo modello.')}
  </Empty>
 </section>
 const slots=entries.map((entry,i)=>{
   const key=entry.source+':'+entry.model
   const linked=choices.some(row=>row[0]===key)&&(entry.source==='gguf'||entry.connection===s.connection?.id)
   const local=entry.source==='gguf'&&s.models.find(m=>m.id===entry.model)
   const file=local&&fileIssue(inventory,entry.model)
   const context=!!local&&local.context>0&&local.context<s.settings.context
   const issue=!linked?tr('Scegli un modello'):file?tr(file):context?tr('Riduci il contesto per questo modello'):''
   const invalidSeed=entry.source==='gguf'&&seedValue(entry.seedInput)===null
   return {entry,key,linked,file,context,issue,invalidSeed,slot:letter(i)}
 })
 const firstIssue=slots.find(item=>item.issue||item.invalidSeed)
 const perReply=Math.floor(s.settings.budget/entries.length)
 const usesService=slots.some(item=>item.linked&&item.entry.source==='service')
 const minReply=usesService&&(s.connection?.engine==='OpenAI'||s.connection?.engine==='Azure OpenAI')?16:1
 const maxReply=Math.min(16384,s.settings.context-128,Number.isFinite(perReply)?perReply-1:16384)
 const invalidLimit=!Number.isInteger(limit)||limit<minReply||limit>maxReply
 const problem=firstIssue?firstIssue.slot+' · '+(firstIssue.issue||tr(seedError)):
   adding?tr('Caricamento…'):!prompt.trim()?tr('Scrivi la richiesta comune per continuare.'):
   maxReply<minReply?tr(entries.length>2?'Riduci il numero di risposte da confrontare.':'Budget insufficiente per tutte le risposte'):
   invalidLimit?tr('Scegli da {min} a {max} token per risposta.',{min:minReply,max:maxReply.toLocaleString(regional())}):''
 const preview=!problem&&reviewed?.draft===data?reviewed.plan:undefined
 const services=preview?.entries.filter(plan=>plan.source==='service')||[]
 const localServices=services.length>0&&services.every(plan=>plan.cloud===false)
 const paused=s.stopped||s.paused
 const sameModel=!firstIssue&&slots.every(item=>item.key===slots[0].key)
 async function start(){
   if(!preview||paused)return
   const now=current()
   if(services.length&&(now.project!==s.project||now.connection?.id!==s.connection?.id||
      now.connection?.reasoning!==s.connection?.reasoning||now.connection?.residentContext!==s.connection?.residentContext)){
     review(undefined)
     throw Error('Controlla una nuova anteprima del confronto')
   }
   const room=await change<{id:string}>('arena.start',{...data,digest:preview.digest,consent:true})
   review(undefined);onStart(room.id)
 }
 return <div className="arena arena-setup">
  <section className="panel arena-prompt">
   <div className="inline spread"><h2>{tr('Richiesta comune')}</h2><small>{tr('Contesto')} · {s.settings.context.toLocaleString(regional())} token</small></div>
   <textarea rows={3} value={prompt} aria-label={tr('Richiesta comune')} placeholder={tr('Scrivi la richiesta da inviare a tutti i modelli…')} onChange={e=>write(e.target.value)}/>
   <div className="inline arena-sources">
    <Button className="small" disabled={adding||refs.length>=12} onClick={()=>file.current?.click()}><Paperclip/>{tr('Allega file')}</Button>
    <input hidden ref={file} type="file" accept=".txt,.md,.csv,.tsv,.json,.js,.ts,.rs,.py,.html,.css,.xml,.log,.diff,.patch,.yaml,.toml,.lua,.luau,.cpp,.h,.sql" onChange={e=>{const f=e.target.files?.[0];if(f)void addFile(f).catch(fail);e.target.value=''}}/>
    {more.length>0&&<Select label={tr('Aggiungi una fonte')} value="" disabled={adding||refs.length>=12} items={[['',tr('Aggiungi una fonte')],...more.map(r=>[r.id,r.name] as [string,string])]} onChange={id=>{const ref=more.find(r=>r.id===id);if(ref)attach([...refs,ref])}}/>}
    {refs.map(ref=><Button className="small" key={ref.id} label={tr('Rimuovi')+' '+ref.name} onClick={()=>attach(refs.filter(v=>v.id!==ref.id))}>{ref.name}<X/></Button>)}
   </div>
  </section>
  <div className="inline spread arena-heading">
   <h2>{tr('Risposte da confrontare')}</h2>
   <div className="inline wrap">
   {entries.some(v=>v.temperature!==entries[0].temperature)&&entries.every(v=>v.source==='gguf'||!s.connection?.cloud)&&<Button className="small plain" onClick={()=>choose(entries.map(v=>({...v,temperature:entries[0].temperature})))}><SlidersHorizontal size={15}/>{tr('Usa temperatura A per tutti')}</Button>}
   <Button className="small plain" disabled={entries.length>=12} onClick={()=>{
     const id=choices.find(([id])=>!entries.some(e=>e.source+':'+e.model===id)&&id.startsWith('gguf:'))?.[0]||choices[0][0]
     choose([...entries,{...asEntry(s,id,0),temperature:entries[0].temperature}])
   }}><Plus/>{tr('Aggiungi modello')}</Button></div>
  </div>
  <div className="arena-grid">{slots.map(({entry,key,linked,file,context,issue,invalidSeed,slot},i)=>{
   const service=entry.source==='service',link=service&&linked?s.connection:undefined
   const name=tr('Modello')+' '+slot
   const target=link?(link.cloud?tr('Servizio online'):tr('Servizio locale'))+' · '+address(link):'GGUF · '+tr('Sul PC')
   return <section className="panel arena-choice" key={i} aria-label={tr('Risposta')+' '+slot}>
    <div className="inline arena-pick">
     <b className="arena-letter" aria-hidden>{slot}</b>
     <div className="grow">
      <Select label={name} value={linked?key:''} items={linked?choices:[['',tr('Scegli un modello')],...choices]}
        onChange={id=>mutate(i,{...asEntry(s,id,i),temperature:entry.temperature})}/>
     </div>
     {entries.length>2&&<Button className="icon plain" label={tr('Rimuovi')+' '+slot} onClick={()=>choose(entries.filter((_,k)=>i!==k))}><X/></Button>}
    </div>
    {issue?<div className="inline arena-issue">
      <small><CircleAlert size={15} aria-hidden/>{issue}</small>
      {file&&<Button className="small" onClick={()=>go('hub','installed:'+entry.model)}>{tr('Vedi in Installati')}</Button>}
      {context&&!file&&<Button className="small" disabled={!!s.connection?.pending}
        onClick={()=>open('settings',settingsTarget(s,true))}>{tr('Parametri del progetto')}</Button>}
    </div>:<>
     <small className="arena-target">{link?.cloud?<Globe size={15} aria-hidden/>:<Cpu size={15} aria-hidden/>}
       <bdi>{target}</bdi>
     </small>
     {link?.cloud?<small>{tr('Parametri predefiniti del provider')}</small>:<details className="arena-tuning">
      <summary>{tr('Impostazioni avanzate')} · {!service&&settingName(entry)+' · '}{tr('Temperatura')} {temperature(entry)}
        {!service&&!invalidSeed&&' · '+tr('Seed')+' '+seedValue(entry.seedInput)}
      </summary>
      <div className="arena-options">
       {!service&&<label>{tr('Motore')}<Select label={tr('Motore')+' '+slot} value={entry.backend}
         items={['auto',...(devices?.items.map(d=>d.id)||['CPU'])].map(id=>[id,id==='auto'?tr('Automatico'):id])}
         onChange={backend=>mutate(i,{backend})}/></label>}
       <label><span className="inline spread">{tr('Temperatura')}<b>{temperature(entry)}</b></span>
         <input aria-label={tr('Temperatura')+' '+slot} type="range" min="0" max="2" step="0.1"
           value={entry.temperature} onChange={e=>mutate(i,{temperature:Number(e.target.value)})}/>
       </label>
      </div>
      {!service&&<div className="arena-options">
       <label>{tr('Seed')}
        <input aria-label={tr('Seed')+' '+slot} inputMode="numeric" autoComplete="off" placeholder={String(defaultSeed)}
          value={entry.seedInput??String(defaultSeed)} aria-invalid={invalidSeed} aria-describedby={'arena-seed-'+slot}
          onChange={e=>mutate(i,{seedInput:e.target.value})}/>
        <small id={'arena-seed-'+slot}>{tr(invalidSeed?seedError:'Se lasci il campo vuoto, Arena usa 42. A parità di seed, il risultato può variare in base al motore e al dispositivo.')}</small>
       </label>
      </div>}
     </details>}
    </>}
   </section>
  })}</div>
  {sameModel&&<small className="arena-same">{tr('Hai scelto lo stesso modello per tutte le risposte.')}</small>}
  <section className="panel arena-run">
   <div className="inline arena-run-options">
    <label className="check"><input type="checkbox" checked={blind} onChange={e=>hide(e.target.checked)}/>{blind?<EyeOff/>:<Eye/>}{tr('Confronto cieco')}</label>
    <label className="inline">{tr('Token per risposta')}<input type="number" min={minReply} max={maxReply}
      aria-invalid={invalidLimit} aria-describedby="arena-next" value={limit||''} onChange={e=>cap(Number(e.target.value))}/></label>
   </div>
   <div className="inline arena-ready">
    <small id="arena-next" role="status">{problem?<CircleAlert size={16} aria-hidden/>:<Check size={16} aria-hidden/>}
      {problem||tr('Pronto per la revisione')}
    </small>
    <Button primary aria-describedby="arena-next" disabled={!!problem} onClick={async()=>{
      const plan=await api<Preview>('arena.preview',data)
      review({draft:data,plan})
    }}>{tr('Rivedi confronto')}<ArrowRight/></Button>
   </div>
  </section>
  {blind&&<small>{tr('L’ordine verrà mescolato. I nomi resteranno nascosti finché non li riveli.')}</small>}
  {preview&&<Dialog wide title={tr('Rivedi confronto')} onClose={()=>review(undefined)} footer={<><Button onClick={()=>review(undefined)}>{tr('Annulla')}</Button><Button primary onClick={start} disabled={paused}>{tr(preview.requests?'Conferma gli invii':'Avvia confronto')}</Button></>}>
   <div className="column">
    {paused&&<p role="status">{tr(s.stopped?'Arresto globale attivo':'Riprendi la coda prima di iniziare')}</p>}
    <b className="inline">{!preview.requests?<LockKeyhole/>:localServices?<Cpu/>:<Globe/>}
      {tr(!preview.requests?'Solo modelli locali':localServices?'Servizio locale':'Invii a servizi esterni')}
      {preview.requests?' · '+preview.requests:''}
    </b>
    {preview.entries.map((e,i)=><div className="arena-source" key={i}>
      <strong>{letter(i)} · <bdi>{e.name}</bdi></strong>
      <small>{[...(e.source==='service'?[e.engine,address(e)]:['GGUF',e.quant,e.settings.backend]),
        parameterLabel(savedSettings(e))].filter(Boolean).join(' · ')}</small>
    </div>)}
    <p>{tr('Contesto')} · {preview.context.toLocaleString(regional())} token · {tr('Token per risposta')} · {preview.limit.toLocaleString(regional())}
      {preview.entries[0]?.settings.budget!=null&&' · '+tr('Budget per risposta')+' · '+preview.entries[0].settings.budget.toLocaleString(regional())}
    </p>
    <small>{tr('Le risposte vengono generate una alla volta. I tempi dipendono anche dal caricamento e dalla cache.')}</small>
    {!!preview.requests&&<small>{tr('Ogni servizio riceverà il testo qui sotto. Nessuna cronologia. Potrebbero essere applicati costi API.')}</small>}
    {blind&&<small>{tr('L’ordine verrà mescolato. I nomi resteranno nascosti finché non li riveli.')}</small>}
    <pre className="arena-review">{preview.text}</pre>
   </div>
  </Dialog>}
 </div>
}

function number(n?:number,unit=''){return n==null||!Number.isFinite(n)?'—':n.toLocaleString(regional(),{maximumFractionDigits:1})+unit}
function averageRate(m?:Metrics){
 if(m?.partialUsage||m?.output==null||m.duration==null||m.duration<=0)return
 return 1000*m.output/m.duration
}
function partialReply(status:string,m?:Metrics){return status==='done'&&(m?.finish==='length'||!!m?.partialUsage)}
function replyLabel(status:string,m?:Metrics){return partialReply(status,m)?tr('Risposta parziale'):statusLabel(status)}
function RatingSummary({replies,ratings}:{replies:Card[];ratings:Summary['ratings']}){
 if(replies.length<2)return null
 const rated=replies.filter(job=>ratings[job.id]>0)
 if(rated.length<replies.length)return <span>{tr('Risposte valutate')} · {rated.length} / {replies.length}</span>
 // A zero removes a vote. Compare only once every eligible reply has a score.
 const highest=Math.max(...rated.map(job=>ratings[job.id]))
 const slots=rated.filter(job=>ratings[job.id]===highest).map(job=>job.spec.slot)
 return <strong>{tr(slots.length>1?'Voto più alto a pari merito':'Voto più alto')} · {slots.join(', ')} · {highest}/5</strong>
}
function Measurements({m}:{m:Metrics}){
 // A service may report only an initial token count before disconnection.
 // Keep that count visible without turning it into a measured rate.
 const average=averageRate(m)
 const tokens=m.estimated?m.budgetTokens??m.total:m.total
 const unit=' '+tr('Token/s')
 return <details className="arena-metrics">
   <summary>{tr('Prestazioni')}{m.duration!=null&&' · '+(m.duration<1000?number(m.duration,' ms'):number(m.duration/1000,' s'))}
     {average!=null&&' · '+tr('Media totale')+' '+number(average,unit)}
     {m.estimated&&' · '+tr('Token stimati')}
   </summary>
   {m.partialUsage&&<small>{tr('La ricezione si è interrotta. Il conteggio finale potrebbe essere diverso.')}</small>}
   <dl>
   {m.loadMs!=null&&<div><dt>{tr('Caricamento')}</dt><dd>{number(m.loadMs,' ms')}</dd></div>}
   <div><dt>{tr('Primo token')}</dt><dd>{number(m.ttft,' ms')}</dd></div>
   <div><dt>{tr('Durata')}</dt><dd>{number(m.duration,' ms')}</dd></div>
   <div><dt>{tr('Ingresso / uscita')}</dt><dd>{number(m.prompt)} / {number(m.output)}</dd></div>
   {tokens!=null&&<div><dt>{tr(m.estimated?'Token stimati':'Token comunicati')}</dt><dd>{number(tokens)}</dd></div>}
   {m.cacheRead!=null&&<div><dt>{tr('Letture cache')}</dt><dd>{number(m.cacheRead)}</dd></div>}
   {m.cacheWrite!=null&&<div><dt>{tr('Scritture cache')}</dt><dd>{number(m.cacheWrite)}</dd></div>}
   {m.tps!=null&&!m.partialUsage&&<div><dt>{tr('Generazione')}</dt><dd>{number(m.tps,unit)}</dd></div>}
   {!m.external&&<><div><dt>RAM · PC</dt><dd>{formatBytes(m.memory?.ramUsed)}</dd></div><div><dt>VRAM · PC</dt><dd>{formatBytes(m.memory?.vramUsed)}</dd></div></>}
   {m.cloud&&<div><dt>{tr('Costo API')}</dt><dd>{tr('Non disponibile')}</dd></div>}
   </dl>
 </details>
}
function Results({room,reset}:{room:Room;reset:(same:boolean)=>void}){
 const output=chunks.use()
 const {jobs,data,id}=room
 const active=jobs.some(inProgress)
 const prompt=jobs[0]?.spec.prompt||''
 // A paused service request can be cancelled before it returns any result.
 const report={version:1,created:new Date(data.created).toISOString(),prompt,attachments:jobs[0]?.spec.refs?.map(r=>r.name)||[],context:data.context,limit:data.limit,blind:data.blind,
  results:data.revealed?jobs.map(j=>({
    slot:j.spec.slot,model:j.spec.name,quantization:j.spec.quant,provider:j.spec.engine||'llama.cpp',
    settings:savedSettings(j.spec),status:j.status,text:j.result?.text,error:j.result?.error,metrics:j.result?.metrics,
    averageTokensPerSecond:averageRate(j.result?.metrics),rating:data.ratings[j.id]||null
  })):[]}
 const markdown=()=>['# Model Arena',report.created,prompt,report.attachments.join(' · '),
   ...report.results.flatMap(r=>[
     '## '+r.slot+' · '+r.model,[r.provider,r.quantization,replyLabel(r.status,r.metrics),parameterLabel(r.settings)].filter(Boolean).join(' · '),
     r.rating?tr('Il tuo voto')+' '+r.rating+'/5':'',r.text,r.error&&tr(r.error),
     r.metrics?.partialUsage&&tr('La ricezione si è interrotta. Il conteggio finale potrebbe essere diverso.'),
     '```json\n'+JSON.stringify({settings:r.settings,metrics:r.metrics,averageTokensPerSecond:r.averageTokensPerSecond},null,2)+'\n```'
   ])].filter(Boolean).join('\n\n')
 const replies=jobs.filter(job=>job.status==='done')
 const nothingToRate=!active&&replies.length===0
 const failed=jobs.filter(job=>job.status==='error').length
 const stopped=jobs.filter(job=>job.status==='cancelled'||job.status==='interrupted').length
 // Only revealed reports contain the metrics that distinguish partial replies.
 const partial=report.results.filter(r=>partialReply(r.status,r.metrics)).length
 return <div className="arena arena-results">
  <section className="panel arena-prompt">
   <div className="inline spread"><h2>{tr('Richiesta comune')}</h2><small>{date(data.created)} · {data.limit} token</small></div>
   <p>{prompt}</p>
   {report.attachments.length>0&&<small>{report.attachments.join(' · ')}</small>}
  </section>
  <div className="inline spread arena-heading">
   <div className="inline arena-progress">
    <h2>{tr(nothingToRate?'Nessuna risposta da valutare':data.revealed?'Risposte':'Valuta senza vedere i nomi')}</h2>
    <small className="arena-outcomes" role="status">
      <span>{tr(data.revealed?'Risposte completate':'Risposte ricevute')} · {replies.length-partial} / {jobs.length}</span>
      {partial>0&&<span>{tr('Risposte parziali')} · {partial}</span>}
      {failed>0&&<span>{tr('Errori')} · {failed}</span>}
      {stopped>0&&<span>{tr('Risposte interrotte')} · {stopped}</span>}
      {!active&&<RatingSummary replies={replies} ratings={data.ratings}/>}
    </small>
   </div>
   <div className="inline">
   {active?<Button onClick={()=>change('arena.cancel',{id})}><Square size={16}/>{tr('Ferma confronto')}</Button>:!data.revealed?<Button primary onClick={()=>change('arena.reveal',{id})}><Eye/>{tr('Rivela modelli')}</Button>:<>
    <Button className="small" primary onClick={()=>reset(true)}>{tr('Ripeti con modifiche')}</Button>
    <Button className="small plain" onClick={()=>exportText(markdown())}><FileText/>Markdown</Button>
    <Button className="small plain" onClick={()=>exportText(JSON.stringify(report,null,2),'json')}><Download/>JSON</Button>
   </>}
   </div>
  </div>
  <div className="arena-grid">{jobs.map(job=>{
   const {text:recorded,error,metrics}=job.result??{}
   const live=inProgress(job),text=live?output[job.id]||recorded:recorded
   const score=data.ratings[job.id]||0
   const info=data.revealed?[metrics?.backend||job.spec.engine||job.spec.settings.backend,job.spec.quant,
     parameterLabel(savedSettings(job.spec))].filter(Boolean).join(' · '):tr('Confronto cieco')
   return <article className="panel arena-answer" key={job.id} aria-label={tr('Risposta')+' '+job.spec.slot}>
    <header className="inline"><b className="arena-letter" aria-hidden>{job.spec.slot}</b>
     <div className="grow">
       <h3>{data.revealed?<bdi>{job.spec.name}</bdi>:tr('Risposta')+' '+job.spec.slot}</h3>
       <small>{info}</small>
     </div>
     <small>{data.revealed?replyLabel(job.status,metrics):job.status==='done'?tr('Risposta ricevuta'):statusLabel(job.status)}</small>
     {live&&<Button className="icon" label={tr('Interrompi')+' '+job.spec.slot} onClick={()=>change('job.action',{id:job.id,action:'cancel'})}><Square size={15}/></Button>}
    </header>
    <div className="arena-answerbody">
      {text&&<RichText text={text}/>}
      {!text&&live&&<progress aria-label={statusLabel(job.status)}/>}
      {!live&&(error&&data.revealed?<p className="muted">{tr(error)}</p>:
        !text&&<p className="muted">{tr('Nessuna risposta disponibile')}</p>)}
    </div>
    {!active&&job.status==='done'&&<div className="inline spread arena-stars" role="group" aria-label={tr('Il tuo voto')+' '+job.spec.slot}>
     <span>{tr('Il tuo voto')}{score>0&&' · '+score+'/5'}</span>
     <div>{[1,2,3,4,5].map(i=><Button key={i} className="plain icon" aria-pressed={score===i} label={job.spec.slot+' · '+i+'/5'} onClick={()=>change('arena.rate',{id,job:job.id,rating:score===i?0:i})}><Star fill={score>=i?'currentColor':'none'}/></Button>)}</div>
    </div>}
    {data.revealed&&metrics&&<Measurements m={metrics}/>}
   </article>
  })}</div>
  <small>{tr(data.revealed?'Il voto è personale. RAM e VRAM indicano il totale in uso sul PC dopo ogni risposta.':
    nothingToRate?'I nomi, le prestazioni e i dettagli degli errori restano nascosti finché non riveli i modelli in Arena.':
    'I risultati restano nel progetto. Puoi votare prima di rivelare i modelli.')}</small>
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
  {room?<Results key={room.id} room={room} reset={reset}/>:selected?<p>{tr('Caricamento…')}</p>:
    <Setup s={s} previous={copy} onStart={id=>{select(id);notify(tr('Confronto salvato'))}}/>}
 </>
}
export default function Arena(){
 const s=useStateData()
 return <ProjectArena s={s} key={s.project}/>
}

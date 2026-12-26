import {tr,regional} from './i18n'
import {useState} from 'react'
import {ArrowRight,Download,Square} from 'lucide-react'
import {change,chunks,confirmAction,date,exportText,go,inProgress,kilo,statusLabel,useStateData} from './client'
import {Button,Row} from './ui'
import type {Benchmark,DeviceList,ServiceBench} from './types'

export function trialCSV(result:Benchmark){
 const headers=['device','context','threads','seed','runs','prompt_tokens','output_tokens','load_ms','ttft_ms','elapsed_ms','decode_tps','prefill_tps','status']
 const rows=result.rows.map(r=>[r.id,result.context,result.threads,result.seed,r.runs?.length,r.input,r.output,r.coldMs,r.ttft,r.elapsed,r.tps,r.prefill,r.error?'error':'ok'])
 return [headers,...rows].map(r=>r.join(',')).join('\r\n')
}
export function MemoryDetails({result}:{result:Benchmark}){
 const decimal=(n?:number)=>n!=null?n.toLocaleString(regional(),{minimumFractionDigits:1,maximumFractionDigits:1}):'—'
 const size=(n?:number)=>n? decimal(n/2**30)+' GiB':'—'
 return <details><summary>{tr("Memoria, prefill e stabilità")}</summary><div className="rows">{result.rows.map(row=>{
 if(row.error)return null
 const samples=row.memory||[],ram=Math.max(...samples.map(x=>x.ramUsed||0),0),vram=Math.max(...samples.map(x=>x.vramUsed||0),0)
 const times=row.runs.map(r=>r.duration||0)
 return <div key={row.id}><Row label={row.id}>{Math.min(...times)}–{Math.max(...times)} ms · {tr('Prefill')} {decimal(row.prefill)} {tr('Token/s')}</Row>
 <small>RAM {size(ram)} · VRAM {size(vram)}{samples[0]?.gpu?' · '+samples[0].gpu:''}</small></div>
 })}</div><p className="muted">{tr("Valori di sistema più alti osservati al termine delle singole prove. Includono le altre app. Il file JSON contiene hardware, driver rilevati e campioni.")}</p></details>
}
export function ServiceTests({data}:{data:DeviceList}){
 const s=useStateData(),linked=s.connection?.active&&!s.connection.cloud?s.connection:null
 const live=chunks.use()
 const [variant,V]=useState(''),[version,W]=useState('')
 const entries=s.jobs.filter(j=>j.kind==='servicebench')
 const all=entries.flatMap(j=>j.result?.service?[j.result.service]:[])
 const job=entries[0],running=job&&inProgress(job)
 const [selection,choose]=useState(0)
 const chosen=all.find(r=>r.at===selection)||all[0]
 const matches=(a:ServiceBench,b:ServiceBench)=>a.variant===b.variant&&a.context===b.context&&a.maxTokens===b.maxTokens&&a.prompt===b.prompt&&a.summary.input===b.summary.input&&JSON.stringify(a.hardware)===JSON.stringify(b.hardware)
 const comparable=all.filter(r=>r.summary.valid&&chosen&&matches(chosen,r))
 const ranked=comparable.filter((r,i)=>comparable.findIndex(x=>x.engine===r.engine)===i).sort((a,b)=>a.summary.elapsed-b.summary.elapsed)
 const best=ranked.length>=2&&ranked[0].summary.elapsed<ranked[1].summary.elapsed?ranked[0]:undefined
 function start(){
  if(!linked)return
  confirmAction(tr('Misura {service}?',{service:tr(linked.engine)}),tr('Invierò quattro volte a 127.0.0.1 sulla porta {port} il testo riportato qui sotto. Il servizio può inoltrare le richieste o applicare costi. Modello {model}. Una risposta di riscaldamento da 8 token e tre da 64 token. Temperatura zero.',{port:linked.port,model:linked.model})+' '+data.prompt,tr("Conferma misura"),async()=>{
   await change('benchmark.service',{connection:linked.id,consent:true,variant:variant.trim(),version:version.trim()})
   choose(0)
  })
 }
 return <div className="twocol enginesplit">
 <article className="panel column">
 <div className="inline spread wrap"><h2>{best?tr('Più rapido')+' · '+tr(best.engine):tr("Confronto servizi")}</h2>{all.length>0&&<Button onClick={()=>exportText(JSON.stringify(all,null,2),'json')}><Download size={18}/>{tr("Esporta JSON")}</Button>}</div>
 <p className="muted">{tr("Confronta servizi in sequenza sullo stesso PC. Mantieni identici pesi, quantizzazione, contesto e impostazioni del server. I nomi e le versioni sono dichiarati da te. I tempi includono la comunicazione con il server.")}</p>
 {all.length>0&&<><label>{tr("Prova di riferimento")}<select value={chosen.at} onChange={e=>choose(Number(e.target.value))}>{all.map(x=><option key={x.at} value={x.at}>{tr(x.engine)} · {x.variant} · {date(x.at)}</option>)}</select></label>
 <div className="measuretable"><table><thead><tr><th>{tr("Servizio")}</th><th>{tr("Primo testo")}</th><th>{tr("Risposta")}</th><th>{tr("Esito")}</th></tr></thead><tbody>
 {all.map(x=><tr key={x.at}><th>{tr(x.engine)} · {x.version}</th><td>{x.summary.ttft} ms</td><td>{x.summary.elapsed} ms</td><td>{!x.summary.valid?tr("Token non confrontabili"):!matches(x,chosen)?tr("Altra configurazione"):!ranked.includes(x)?tr("Prova precedente"):best===x?tr("Consigliato"):(x.summary.tps?.toLocaleString(regional(),{minimumFractionDigits:1,maximumFractionDigits:1})||'—')+' '+tr('Token/s')}</td></tr>)}
 </tbody></table></div></>}
 {!best&&<p>{tr("Per un consiglio servono due servizi diversi, lo stesso profilo e conteggi esatti per tutte e tre le risposte da 64 token. Vince il tempo mediano inferiore.")}</p>}
 <details><summary>{tr("Testo della prova")}</summary><p>{data.prompt}</p><small>{tr("La misura rileva i tempi del servizio. La GPU effettivamente usata dal processo esterno rimane da verificare nel suo pannello.")}</small></details>
 </article>
 <aside className="panel column"><h2>{linked?tr(linked.engine):tr("Scegli un servizio")}</h2>
 {linked&&<><div className="rows"><Row label={tr("Modello")}>{linked.model}</Row><Row label={tr("Contesto dichiarato")}>{kilo(s.settings.context)}</Row></div>
 <label>{tr("Modello, revisione e quantizzazione")}<input value={variant} onChange={e=>V(e.target.value)} maxLength={124} placeholder={tr("Stessa dicitura per la stessa variante")}/></label>
 <label>{tr("Versione del server")}<input value={version} onChange={e=>W(e.target.value)} maxLength={64} placeholder={tr("Versione in uso")}/></label>
 <Button primary disabled={!version.trim()||!variant.trim()||running||s.paused||s.stopped} onClick={start}>{tr("Misura servizio")}</Button></>}
 {job&&<div role="status">{statusLabel(job.status)} · {running?live[job.id]?.trim().split('\n').at(-1)||tr("Attendo la coda"):job.result?.error?tr(job.result.error):tr(job.result?.text||'')}</div>}
 {running&&<Button onClick={()=>change('job.action',{id:job.id,action:'cancel'})}><Square size={15}/>{tr('Interrompi')}</Button>}
 <Button onClick={()=>go('bench','Servizi locali')}>{linked?tr("Cambia servizio"):tr("Collega servizio")} <ArrowRight size={17}/></Button>
 </aside></div>
}

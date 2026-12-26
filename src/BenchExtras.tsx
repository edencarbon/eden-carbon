import {tr,regional} from './i18n'
import {useState} from 'react'
import {ArrowRight,Download,Square} from 'lucide-react'
import {change,chunks,confirmAction,date,exportText,go,inProgress,kilo,statusLabel,useStateData} from './client'
import {Button,Row} from './ui'
import type {Benchmark,DeviceList} from './types'
import {serviceRanking} from './benchview/services'
import {measuring,useBenchReview} from './benchview/review'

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
 const job=entries.find(inProgress)||entries[0],running=job&&inProgress(job)
 const [selection,choose]=useState('')
 const {all,chosen,ranked,best,tied}=serviceRanking(entries,selection,data,s.settings.context)
 const comparable=[...ranked.values()].sort((a,b)=>a.record.summary.elapsed-b.record.summary.elapsed)
 const others=all.filter(row=>ranked.get(row.record.engine)!==row)
 const numbers=new Map(all.map((row,i)=>[row,i+1]))
 const next=comparable[1]?.record
 const elapsed=(n:number)=>n.toLocaleString(regional())+' ms'
 const review=useBenchReview(data)
 const canStart=!!linked?.id&&!!linked.tested&&!linked.pending&&!!variant.trim()&&!!version.trim()
   &&!measuring(s)&&!s.paused&&!s.stopped&&!s.profile.offline&&s.settings.limit>=64
 function start(){
  if(!linked||!canStart)return
  const verify=review()
  confirmAction(tr('Misura {service}?',{service:tr(linked.engine)}),tr('Invierò quattro volte a 127.0.0.1 sulla porta {port} il testo riportato qui sotto. Il servizio può inoltrare le richieste o applicare costi. Modello {model}. Una risposta di riscaldamento da 8 token e tre da 64 token. Temperatura zero.',{port:linked.port,model:linked.model})+' '+data.prompt,tr("Conferma misura"),async()=>{
   verify()
   await change('benchmark.service',{project:s.project,chat:s.chat,connection:linked.id,consent:true,variant:variant.trim(),version:version.trim(),
     review:{model:s.settings.model,context:s.settings.context,limit:s.settings.limit,budget:s.settings.budget}})
   choose('')
  })
 }
 return <div className="twocol enginesplit">
 <article className="panel column">
 <div className="inline spread wrap"><h2>{best?tr('Più rapido')+' · '+tr(best.record.engine):tr("Confronto servizi")}</h2>{all.length>0&&<Button onClick={()=>exportText(JSON.stringify(all.map(row=>row.record),null,2),'json')}><Download size={18}/>{tr("Esporta JSON")}</Button>}</div>
 <p className="muted">{tr("Confronta servizi in sequenza sullo stesso PC. Mantieni identici pesi, quantizzazione, contesto e impostazioni del server. I nomi e le versioni sono dichiarati da te. I tempi includono la comunicazione con il server.")}</p>
 {all.length>0&&<>
 <label>{tr("Prova di riferimento")}<select value={chosen?.key||''} onChange={e=>choose(e.target.value)}>
 {!chosen&&<option value="" disabled>{tr("Scegli una nuova prova di riferimento.")}</option>}
 {all.map(({record:x,key},i)=><option key={key} value={key}>#{i+1} · {tr(x.engine)} · {x.variant} · {x.version} · {date(x.at)}</option>)}
 </select></label>
 <small>{tr("Il confronto mantiene la prova scelta e usa l’ultima prova valida di ogni altro servizio con la stessa configurazione.")}</small>
 {chosen&&!chosen.evidence&&<p role="status">{tr("La prova scelta non contiene tre misure verificabili. Scegline un’altra.")}</p>}
 {chosen?.evidence&&!chosen.evidence.current&&<p role="status">{tr("Il contesto, la richiesta o le schede rilevate sono cambiati. Questi tempi sono solo storici.")}</p>}
 {best&&next&&<p role="status" className="service-lead">{tr('Su 64 token, {first} impiega {duration}. Sono {gap} in meno di {second} sulla mediana di tre risposte.',{
   first:tr(best.record.engine),duration:elapsed(best.record.summary.elapsed),
   gap:elapsed(next.summary.elapsed-best.record.summary.elapsed),second:tr(next.engine),
 })}</p>}
 <div className="measuretable"><table><thead><tr><th>{tr("Servizio")}</th><th>{tr("Primo testo")}</th><th>{tr("Risposta")}</th><th>{tr("Esito")}</th></tr></thead>
 {[comparable,others].map((group,section)=>group.length>0&&<tbody key={section}>
 {section===1&&comparable.length>0&&<tr className="service-archive"><th colSpan={4} scope="rowgroup">{tr("Altri risultati fuori dal confronto")}</th></tr>}
 {group.map(row=>{
  const number=numbers.get(row)
  const x=row.record, included=ranked.get(x.engine)===row
  const ms=(n?:number)=>typeof n==='number'&&Number.isFinite(n)&&n>=0?n+' ms':'—'
  return <tr key={row.key} data-service-job={row.id} data-reference={chosen===row} data-included={included} data-winner={best===row}>
   <th scope="row">#{number} · {tr(x.engine)} · {x.version}{chosen===row&&<small> · {tr("Prova di riferimento")}</small>}</th>
   <td>{ms(x.summary?.ttft)}</td><td>{ms(x.summary?.elapsed)}</td>
   <td>{!row.evidence?tr("Misura esclusa"):!chosen?.evidence?'—':row.evidence.key!==chosen.evidence.key?tr("Altra configurazione")
    :!included?tr("Altra prova dello stesso servizio"):best===row?tr("Consigliato")
    :(64000/x.summary.elapsed).toLocaleString(regional(),{minimumFractionDigits:1,maximumFractionDigits:1})+' '+tr('Token/s')}</td>
  </tr>
 })}
 </tbody>)}</table></div></>}
 {best&&!s.connection&&<Button onClick={()=>go('connections',best.record.engine)}>{tr("Configura {service}",{service:tr(best.record.engine)})} <ArrowRight size={17}/></Button>}
 {tied&&<p role="status">{tr("I servizi più veloci hanno lo stesso tempo mediano. Nessun vincitore.")}</p>}
 {!best&&!tied&&<p>{tr("Per un consiglio servono due servizi diversi, lo stesso profilo e conteggi esatti per tutte e tre le risposte da 64 token. Vince il tempo mediano inferiore.")}</p>}
 <details><summary>{tr("Testo della prova")}</summary><p>{data.prompt}</p><small>{tr("La misura rileva i tempi del servizio. La GPU effettivamente usata dal processo esterno rimane da verificare nel suo pannello.")}</small></details>
 </article>
 <aside className="panel column"><h2>{linked?tr(linked.engine):tr("Scegli un servizio")}</h2>
 {linked&&<><div className="rows"><Row label={tr("Modello")}>{linked.model}</Row><Row label={tr("Contesto dichiarato")}>{kilo(s.settings.context)}</Row></div>
 <label>{tr("Modello, revisione e quantizzazione")}<input value={variant} onChange={e=>V(e.target.value)} maxLength={124} placeholder={tr("Stessa dicitura per la stessa variante")}/></label>
 <label>{tr("Versione del server")}<input value={version} onChange={e=>W(e.target.value)} maxLength={64} placeholder={tr("Versione in uso")}/></label>
 <Button primary disabled={!canStart} onClick={start}>{tr("Misura servizio")}</Button>
 {s.settings.limit<64&&<small>{tr("Imposta almeno 64 token di risposta")}</small>}</>}
 {job&&<div role="status">{statusLabel(job.status)} · {running?live[job.id]?.trim().split('\n').at(-1)||tr("Attendo la coda"):job.result?.error?tr(job.result.error):tr(job.result?.text||'')}</div>}
 {running&&<Button onClick={()=>change('job.action',{id:job.id,action:'cancel'})}><Square size={15}/>{tr('Interrompi')}</Button>}
 <Button onClick={()=>go('bench','Servizi locali')}>{linked?tr("Cambia servizio"):tr("Collega servizio")} <ArrowRight size={17}/></Button>
 </aside></div>
}

import { ArrowLeft, ArrowRight, Check, ChevronDown, Copy, ListChecks, Plus, RefreshCw, Square, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { date, go, open, useStateData } from '../client'
import { regional, tr } from '../i18n'
import { Button } from '../ui'
import { report, updated, type Member, type Run } from './model'
import { useParallel } from './useParallel'
import './parallel.css'

const num=(n:number)=>n.toLocaleString(regional())
const names={running:'In corso',done:'Completato',failed:'Errore',cancelled:'Annullato',interrupted:'Interrotto',queued:'In coda'}
type Controls=ReturnType<typeof useParallel>

function Review({c}:{c:Controls}){
  const plan=c.grant!.plan
  return <section className="panel column parallel-review">
    <div><small>{tr('Anteprima locale')}</small><h2>{tr('Controlla le richieste')}</h2></div>
    <small><bdi>{plan.model}</bdi> · {tr('In parallelo')} {plan.concurrency} · {tr('Token per risposta')} {num(plan.limit)}</small>
    <p>{tr('Ogni ruolo riceve solo il testo mostrato qui. Nessun accesso a file, strumenti o cronologia.')}</p>
    <div className="parallel-prompts">
      {plan.agents.map((a,i)=><details key={i} open={i===0}>
        <summary><ChevronDown size={16}/><bdi>{i+1} · {a.role}</bdi><small>{num(a.reserved)} token</small></summary>
        <pre dir="auto">{a.prompt}</pre>
      </details>)}
    </div>
    <div className="inline spread wrap"><span>{tr('Token riservati')}</span><strong>{num(plan.reserved)} / {num(plan.budget)}</strong></div>
    <small>{tr('Il progetto conserva richieste e risultati su questo PC. Se cambi chat o metti in pausa, la squadra si ferma.')}</small>
    <div className="actions wrap">
      <Button disabled={!!c.working} onClick={c.reset}>{tr('Modifica')}</Button>
      <Button data-parallel="start" primary disabled={!!c.working||!c.valid} onClick={()=>c.act('start')}>
        <Check size={17}/>{tr('Conferma e avvia la squadra')}
      </Button>
    </div>
  </section>
}

function Editor({c}:{c:Controls}){
  const {form,update}=c
  const max=Math.min(c.state?.parallel||1,form.agents.length)
  const disabled=!!c.working||!!c.state?.active
  return <section className="panel column parallel-editor">
    <div className="inline spread wrap"><h2>{tr('Obiettivo comune')}</h2><small>{tr('Solo testo locale')}</small></div>
    <textarea aria-label={tr('Obiettivo comune')} rows={3} value={form.goal} disabled={disabled}
      placeholder={tr('Quale risultato vuoi ottenere dalla squadra?')} maxLength={4000}
      onChange={e=>update({...form,goal:e.target.value})}/>
    <div className="inline spread wrap">
      <h3>{tr('Ruoli e istruzioni')} · {form.agents.length}</h3>
      <Button disabled={disabled||form.agents.length>=64} className="small" onClick={()=>update({...form,agents:[...form.agents,{role:'',context:''}]})}>
        <Plus size={16}/>{tr('Aggiungi ruolo')}
      </Button>
    </div>
    <ol className="parallel-roles">
      {form.agents.map((a,i)=><li key={i}>
        <span aria-hidden>{String(i+1).padStart(2,'0')}</span>
        <input aria-label={tr('Ruolo {n}',{n:i+1})} value={a.role} disabled={disabled} maxLength={160}
          placeholder={tr('Ruolo')} onChange={e=>update(updated(form,i,{...a,role:e.target.value}))}/>
        <textarea rows={2} aria-label={tr('Istruzioni del ruolo {n}',{n:i+1})} value={a.context} disabled={disabled}
          placeholder={tr('Istruzioni facoltative')} maxLength={8000} onChange={e=>update(updated(form,i,{...a,context:e.target.value}))}/>
        <Button className="plain" label={tr('Rimuovi ruolo {n}',{n:i+1})} disabled={disabled||form.agents.length===1}
          onClick={()=>update(updated(form,i))}><Trash2 size={16}/></Button>
      </li>)}
    </ol>
    <div className="parallel-params">
      <label>{tr('In parallelo')}<input type="number" min={1} max={max} value={form.concurrency} disabled={disabled}
        onChange={e=>update({...form,concurrency:e.target.value})}/><small>{tr('Fino a {n} per questo avvio',{n:max})}</small></label>
      <label>{tr('Token per risposta')}<input type="number" min={1} max={4096} value={form.limit} disabled={disabled}
        onChange={e=>update({...form,limit:e.target.value})}/><small>1 – {num(4096)}</small></label>
      <label>{tr('Budget squadra')}<input type="number" min={1} max={c.state?.budget} value={form.budget} disabled={disabled}
        onChange={e=>update({...form,budget:e.target.value})}/><small>1 – {num(c.state?.budget||0)}</small></label>
    </div>
    {form.goal.trim()&&c.enabled&&!c.valid&&<small role="status">{tr('Controlla ruoli, lunghezza dei testi e budget.')}</small>}
    <div className="actions wrap">
      <Button data-parallel="review" primary disabled={disabled||!c.valid} onClick={()=>c.act('review')}>
        <ListChecks size={17}/>{tr('Rivedi le richieste')}
      </Button>
    </div>
  </section>
}

function CopyAnswer({text}:{text:string}){
  const [copied,mark]=useState(false)
  return <Button className="plain small" onClick={async()=>{await navigator.clipboard.writeText(text);mark(true)}}>
    {copied?<Check size={15}/>:<Copy size={15}/>}{tr(copied?'Copiato':'Copia')}
  </Button>
}

function Results({c,run}:{c:Controls,run:Run}){
  const running=run.status==='running'
  return <section className="panel column parallel-results" aria-label={tr('Risultati della squadra')}>
    <div className="inline spread wrap">
      <small>{date(run.created)} · {tr(names[run.status])}</small>
      {!c.state?.active&&<Button className="small" onClick={()=>c.show()}><ArrowLeft size={16}/>{tr('Nuova squadra')}</Button>}
    </div>
    <h2 dir="auto">{run.goal}</h2>
    <small><bdi>{run.model}</bdi> · {tr('In parallelo')} {run.plan.concurrency}</small>
    <div role="status" className="inline spread wrap">
      <span>{tr('Risposte completate')} <strong>{run.done} / {run.count}</strong></span>
      <small>{tr('Token usati')} {num(run.used)}{run.withheld>0&&' · '+tr('Token riservati')+' '+num(run.withheld)}</small>
    </div>
    <progress max={run.count} value={run.done} aria-label={tr('Risposte completate')}/>
    {run.results.map((r,i)=><article key={run.id+i}>
      <div className="inline spread wrap">
        <h3><bdi>{i+1} · {run.plan.agents[i].role}</bdi></h3>
        <small>{tr(names[r.status])}{r.partial&&' · '+tr('Risposta parziale')}</small>
      </div>
      {r.text&&<pre dir="auto">{r.text}</pre>}
      <div className="inline spread wrap">
        {r.input!=null&&r.output!=null&&<small>{num(r.input)} ↓ · {num(r.output)} ↑ token</small>}
        {r.text&&<CopyAnswer text={r.text}/>}
      </div>
    </article>)}
    {!running&&run.results.some(r=>r.text)&&<div className="actions wrap">
      <Button onClick={()=>open('saveNote',{kind:'report',project:run.plan.project,title:tr('Risultati della squadra'),text:report(run)})}>{tr('Salva report')}</Button>
    </div>}
  </section>
}

export default function ParallelTeam({defaults}:{defaults:Member[]}){
  const c=useParallel(defaults)
  const s=useStateData(),state=c.state
  return <div className="parallel-layout" data-parallel="dashboard">
    <div className="parallel-main column">
      {c.error&&<div className="callout" role="alert">{tr(c.error)}</div>}
      {state?.active&&<div className="panel inline spread wrap">
        <Button className="plain" onClick={()=>c.show(state.active!)}><Users size={18}/>{tr('Squadra in corso')}</Button>
        <Button disabled={!!c.working} onClick={()=>c.act('cancel')}><Square size={15}/>{tr('Ferma squadra')}</Button>
      </div>}
      {c.run?<Results run={c.run} c={c}/>:c.selected||!state||state.active?<section className="panel" role="status">
        {tr(c.error?'Stato da verificare':'Caricamento…')}
      </section>:!c.enabled?<section className="panel column">
        <Users size={24}/><h2>{tr('Più ruoli, un solo modello')}</h2>
        <p>{tr('Ogni agente risponde allo stesso obiettivo con le proprie istruzioni. Puoi controllare tutte le richieste prima di partire.')}</p>
        <div className="actions">
          <Button primary onClick={()=>go('connections','managed')}>{tr('Gestisci Basalt')}<ArrowRight size={17}/></Button>
        </div>
      </section>:c.grant?<Review c={c}/>:<Editor c={c}/>}
    </div>
    <aside className="parallel-side column">
      <section className="panel column">
        <div className="inline spread wrap">
          <h3>{tr('Squadra parallela')}</h3>
          <Button className="plain small" label={tr('Aggiorna')} onClick={c.refresh}><RefreshCw size={17}/></Button>
        </div>
        {state?.ready&&<><bdi>{state.model}</bdi>
          <small>{tr('Sessioni disponibili')} · {state.parallel} × {num(state.context)} token</small></>}
        <p className="muted">{tr(s.stopped||s.paused?'Riprendi la coda prima di avviare o collegare Basalt.':'Un solo caricamento in memoria. Ogni ruolo usa un contesto separato.')}</p>
      </section>
      <section className="panel column">
        <h3>{tr('Esecuzioni recenti')}</h3>
        {!state?.history.length&&<small>{tr('Qui troverai le risposte salvate per questo progetto.')}</small>}
        {state?.history.map(row=><Button key={row.id} className={'parallel-row '+(row.id===c.selected?'selected':'')} disabled={!!c.working}
          aria-pressed={row.id===c.selected} onClick={()=>c.show(row.id)}>
          <bdi>{row.goal}</bdi>
          <span>{date(row.created)} · {tr(names[row.status])} · {row.done}/{row.count}</span>
        </Button>)}
      </section>
    </aside>
  </div>
}

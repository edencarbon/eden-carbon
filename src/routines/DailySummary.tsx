import {useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {CalendarDays, FileText, Play, Power, RefreshCw} from 'lucide-react'
import {api, open, snapshot, useStateData} from '../client'
import {localTitle, regional, tr} from '../i18n'
import {Button, Dialog, Select, Tabs} from '../ui'
import './daily-summary.css'

const metrics = [
  ['done', 'Lavori completati'],
  ['failed', 'Lavori non riusciti'],
  ['stopped', 'Lavori interrotti'],
  ['messages', 'Messaggi utente completati'],
  ['notes', 'Note salvate'],
  ['reports', 'Report salvati'],
  ['files', 'Allegati creati'],
] as const
const zones = [
  'Europe/Rome', 'UTC', 'Europe/Amsterdam', 'Europe/Berlin', 'Europe/Helsinki', 'Europe/Istanbul',
  'Europe/Lisbon', 'Europe/London', 'Europe/Madrid', 'Europe/Paris', 'Europe/Warsaw', 'Europe/Zurich',
  'Africa/Cairo', 'Africa/Johannesburg', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'America/Mexico_City', 'America/New_York', 'America/Sao_Paulo', 'America/Toronto',
  'Asia/Dubai', 'Asia/Kolkata', 'Asia/Seoul', 'Asia/Shanghai', 'Asia/Singapore', 'Asia/Tokyo',
  'Australia/Sydney', 'Pacific/Auckland',
]
type Entry = Record<typeof metrics[number][0], number> & {
  day: string
  zone: string
  created: number
  manual: boolean
}
type Schedule = {time:string; zone:string}
type Daily = Schedule & {
  project:string
  rev:number
  enabled:boolean
  next:number|null
  yesterday:string
  history:Entry[]
}
type Request = 'read'|'enable'|'disable'|'run'
type Review = ''|'run'|'leave'|'reload'

const timeValid = (v:string) => typeof v==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)
const counter = (n:number) => Number.isSafeInteger(n) && n>=0
const instant = (ms:number) => counter(ms) && ms<=8.64e15
function calendarDay(day:string) {
  if(typeof day!=='string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return false
  const parsed = new Date(day+'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10)===day
}
function zoneValid(zone:string) {
  if(typeof zone!=='string' || !/^[A-Za-z0-9_+/-]{1,80}$/.test(zone)) return false
  try {new Intl.DateTimeFormat('en',{timeZone:zone}); return true} catch {return false}
}
function valid(value:Daily, project:string, rev:number) {
  if(!value || value.project!==project || !counter(value.rev) || value.rev<rev ||
    typeof value.enabled!=='boolean' || !timeValid(value.time) || !zoneValid(value.zone) ||
    !calendarDay(value.yesterday) || (value.next!==null && !instant(value.next)) ||
    !Array.isArray(value.history) || value.history.length>30) return false
  const days = new Set<string>()
  for(const entry of value.history) {
    if(!entry || days.has(entry.day) || !calendarDay(entry.day) || !zoneValid(entry.zone) ||
      !instant(entry.created) || typeof entry.manual!=='boolean' || !metrics.every(([k])=>counter(entry[k]))) return false
    days.add(entry.day)
  }
  return true
}
function dayLabel(day:string) {
  return new Date(day+'T00:00:00Z').toLocaleDateString(regional(),{dateStyle:'long',timeZone:'UTC'})
}
function stamp(ms:number, timeZone:string) {
  return new Date(ms).toLocaleString(regional(),{timeZone,dateStyle:'medium',timeStyle:'short'})+' · '+timeZone
}
function origin(row:Entry) {
  return row.manual ? tr('Manuale') : tr('Automatico')
}
function currentProject(id:string) {
  const state=snapshot.get()
  return state?.project===id && state.projects.some(p=>p.id===id && !p.archived) ? state : null
}

export default function DailySummary() {
  const s=useStateData()
  const [opened,setOpened]=useState('')
  const project=s.projects.find(p=>p.id===s.project && !p.archived)
  useEffect(()=>{setOpened('')},[project?.id])
  return <>
    <Button className="daily-launch" aria-haspopup="dialog" disabled={!project}
      onClick={()=>{if(project && currentProject(project.id)) setOpened(project.id)}}>
      <CalendarDays size={17} aria-hidden="true"/>{tr('Riepilogo giornaliero')}
    </Button>
    {project && opened===project.id && createPortal(
      <Panel key={project.id} project={project.id} name={localTitle(project.name)} close={()=>setOpened('')}/>,
      document.body
    )}
  </>
}

function Panel({project,name,close}:{project:string;name:string;close:()=>void}) {
  const s=useStateData()
  const blocked=s.paused || s.stopped
  const [data,setData]=useState<Daily>()
  const [form,setForm]=useState<Schedule>({time:'08:00',zone:'Europe/Rome'})
  const [page,setPage]=useState('Riepiloghi')
  const [day,setDay]=useState('')
  const [review,setReview]=useState<Review>('')
  const [consent,setConsent]=useState(false)
  const [pending,setPending]=useState<Request|null>('read')
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [updates,setUpdates]=useState(0)
  const serial=useRef(0), locked=useRef(false), seen=useRef(0)
  const dirty=!!data && (form.time!==data.time || form.zone!==data.zone)
  const busy=pending!==null
  const unavailable=busy || !!error
  const validForm=timeValid(form.time) && zoneValid(form.zone)
  const rows=data ? [...data.history].sort((a,b)=>b.day.localeCompare(a.day)) : []
  const selected=rows.find(row=>row.day===day) ?? rows[0]
  const existing=rows.find(row=>row.day===data?.yesterday)
  const last=rows.reduce<Entry|undefined>((prev,row)=>!prev || prev.created<row.created ? row : prev,undefined)

  function ask(value:Review) {
    setConsent(false)
    setNotice('')
    setReview(value)
  }
  function dismiss() {
    if(pending && pending!=='read') return
    if(review) ask('')
    else if(dirty) ask('leave')
    else close()
  }
  function edit(value:Schedule) {
    setConsent(false)
    setNotice('')
    setForm(value)
  }
  async function request(mode:Request) {
    const state=currentProject(project)
    if(!state || locked.current) return
    const read=mode==='read', run=mode==='run', enable=mode==='enable', revoke=mode==='disable'
    if(!read) {
      if(!data || error || ((run || enable) && (state.paused || state.stopped))) return
      if(run && (review!=='run' || dirty)) return
      if(enable && (!consent || !validForm || (data.enabled && !dirty))) return
      if(revoke && !data.enabled) return
    }
    const settings=revoke && data ? {time:data.time,zone:data.zone} : form
    const method=read ? 'daily.read' : run ? 'daily.run' : 'daily.configure'
    const args=read ? {project} : run
      ? {project,rev:data!.rev,day:data!.yesterday,consent:true}
      : {project,rev:data!.rev,...settings,enabled:enable,...(enable ? {consent:true} : {})}
    const id=++serial.current
    const live=()=>serial.current===id && !!currentProject(project)
    locked.current=true
    setPending(mode)
    setError('')
    ask('')
    try {
      const result=await api<Daily>(method,args)
      if(!live()) return
      if(!valid(result,project,data?.rev ?? 0) ||
        (!read && !run && (result.enabled!==enable || result.time!==settings.time || result.zone!==settings.zone)) ||
        (run && !result.history.some(entry=>entry.day===data!.yesterday))) {
        setError(tr('Risposta del riepilogo non valida.'))
        return
      }
      setData(result)
      if(!(revoke && dirty)) setForm({time:result.time,zone:result.zone})
      if(run) {
        setDay(data!.yesterday)
        setPage('Riepiloghi')
        setNotice(tr('Riepilogo disponibile per il {day}.',{day:dayLabel(data!.yesterday)}))
      } else if(!read) {
        setNotice(revoke ? tr('Programmazione disattivata.') : tr('Impostazioni del riepilogo salvate.'))
      }
    } catch(e) {
      if(live()) setError(tr(e instanceof Error ? e.message : String(e)) || tr('Non disponibile'))
    } finally {
      if(serial.current===id) {locked.current=false; setPending(null)}
    }
  }
  useEffect(()=>{
    void request('read')
    return ()=>{++serial.current; locked.current=false}
  },[project])
  useEffect(()=>{
    function updated(event:Event) {
      if((event as CustomEvent<unknown>).detail===project && currentProject(project)) setUpdates(n=>n+1)
    }
    window.addEventListener('eden-daily',updated)
    return ()=>window.removeEventListener('eden-daily',updated)
  },[project])
  // An automatic run updates history and the due date without changing the plan revision.
  // Keep the editor independent and let any explicit operation supersede this read.
  useEffect(()=>{
    if(!data || pending || error || review || updates<=seen.current) return
    const id=serial.current
    let active=true
    const live=()=>active && serial.current===id && !!currentProject(project)
    void api<Daily>('daily.read',{project}).then(result=>{
      if(!live()) return
      seen.current=updates
      if(!valid(result,project,data.rev) || result.rev!==data.rev || result.enabled!==data.enabled ||
          result.time!==data.time || result.zone!==data.zone) {
        setError(tr('Il progetto o il riepilogo è cambiato. Riapri la finestra.'))
        return
      }
      setData(result)
    }).catch(()=>{
      if(live()) {
        seen.current=updates
        setNotice(tr('Aggiorna per vedere il riepilogo più recente.'))
      }
    })
    return ()=>{active=false}
  },[project,data,pending,error,review,updates])
  useEffect(()=>{
    if(blocked) {
      setConsent(false)
      setReview(value=>value==='run' ? '' : value)
    }
  },[blocked])
  function draft(row:Entry) {
    if(!currentProject(project) || locked.current || dirty || error || !data?.history.includes(row)) return
    const title=tr('Riepilogo giornaliero')+' · '+row.day
    const text=['## '+title,origin(row)+' · '+stamp(row.created,row.zone),'',
      ...metrics.map(([key,label])=>'- '+tr(label)+' · '+row[key].toLocaleString(regional()))].join('\n')
    close()
    open('saveNote',{project,title,text,kind:'report'})
  }

  return <Dialog wide title={tr('Riepilogo giornaliero')} onClose={dismiss}>
    <div className="daily-panel" aria-busy={busy}>
      <div className="daily-row">
        <div className="daily-project"><span>{tr('Progetto')}</span><strong>{name}</strong></div>
        {data && !error && <span className="daily-state" data-on={data.enabled}>{data.enabled ? tr('Attivo') : tr('Disattivato')}</span>}
        {!review && <Button className="icon" label={tr('Aggiorna')} disabled={busy}
          onClick={()=>dirty ? ask('reload') : request('read')}><RefreshCw size={17}/></Button>}
      </div>
      {busy && <p role="status">{tr('Caricamento…')}</p>}
      {error && !review && <div role="alert" className="callout">
        <p>{error}</p><p>{tr('Aggiorna i dati prima di continuare. Verifica le modifiche prima di riprovare.')}</p>
        <Button className="small" onClick={()=>dirty ? ask('reload') : request('read')}>{tr('Aggiorna')}</Button>
      </div>}
      {blocked && <p role="status">{s.stopped ? tr('Arresto globale attivo') : tr('In pausa')}
        {data?.enabled && !error && ' · '+tr('Puoi ancora disattivare la programmazione.')}
      </p>}
      {notice && <p role="status">{notice}</p>}
      {data && review && <div className="daily-review" role="group" aria-label={tr('Conferma')}>
        {review==='run' ? <>
          <h3>{tr('Riepilogo giornaliero')} · {dayLabel(data.yesterday)}</h3>
          <p>{existing?.zone ?? data.zone} · {tr('Solo contatori locali. Nessun testo, rete o IA.')}</p>
          <p>{existing
            ? tr('Per questa data esiste già un riepilogo. Lo riapri nel fuso originale senza ricalcolarlo.')
            : tr('Autorizzi un solo calcolo per questo progetto. La programmazione resta invariata.')}</p>
        </> : <>
          <h3>{tr('Modifiche non salvate')}</h3>
          <p>{review==='leave' ? tr('Chiudere e scartare le modifiche al riepilogo?') : tr('Aggiornare i dati e scartare le modifiche al riepilogo?')}</p>
        </>}
        <div className="daily-buttons">
          <Button autoFocus onClick={()=>ask('')}>{tr('Indietro')}</Button>
          {review==='run'
            ? <Button primary disabled={blocked || unavailable || dirty} onClick={()=>request('run')}>{existing ? tr('Conferma e riapri') : tr('Conferma ed esegui')}</Button>
            : <Button primary disabled={busy} onClick={()=>review==='leave' ? close() : request('read')}>{tr('Scarta modifiche')}</Button>}
        </div>
      </div>}
      {data && !review && !error && <>
        <dl className="daily-grid daily-timing">
          <div><dt>{tr('Ultima esecuzione')}</dt><dd>{last ? stamp(last.created,last.zone) : tr('Nessun riepilogo')}</dd></div>
          <div><dt>{tr('Prossima esecuzione')}</dt><dd>{!data.enabled ? tr('Disattivato') : data.next===null ? tr('Non disponibile') : stamp(data.next,data.zone)}</dd></div>
        </dl>
        <Tabs items={['Riepiloghi','Programmazione']} value={page} onChange={value=>{ask(''); setPage(value)}}/>
        {dirty && <div className="daily-row daily-dirty">
          <p>{tr('Applica o scarta le modifiche prima di eseguire un riepilogo o aprire una bozza.')}</p>
          <Button className="small" disabled={busy} onClick={()=>edit({time:data.time,zone:data.zone})}>{tr('Scarta modifiche')}</Button>
        </div>}
        {page==='Programmazione' ? <>
          <div className="daily-grid daily-fields">
            <label>{tr('Orario locale')}
              <input type="time" step={60} required value={form.time} disabled={busy}
                aria-invalid={!timeValid(form.time)} onChange={e=>edit({...form,time:e.currentTarget.value})}/>
            </label>
            <label>{tr('Fuso orario')}
              <Select value={form.zone} items={Array.from(new Set([data.zone,...zones]))} label={tr('Fuso orario')}
                disabled={busy} onChange={zone=>edit({...form,zone})}/>
            </label>
          </div>
          {!validForm && <p role="alert">{tr('Scegli un orario valido e un fuso orario.')}</p>}
          <p>{tr('Il riepilogo riguarda il giorno precedente nel fuso scelto. Alla riapertura viene recuperato solo l’ultimo riepilogo dovuto.')}</p>
          <p>{tr('I dati restano su questa installazione. Archiviare il progetto disattiva la programmazione.')}</p>
          {(!data.enabled || dirty) && <label className="check daily-consent">
            <input type="checkbox" checked={consent} disabled={busy || blocked || !validForm} onChange={e=>setConsent(e.currentTarget.checked)}/>
            {tr('Autorizzo il conteggio giornaliero locale per questo progetto. Nessun testo, rete o IA.')}
          </label>}
          <div className="daily-buttons">
            {data.enabled && <Button disabled={busy} onClick={()=>request('disable')}><Power size={16}/>{tr('Disattiva programmazione')}</Button>}
            {(!data.enabled || dirty) && <Button primary disabled={busy || blocked || !validForm || !consent}
              onClick={()=>request('enable')}>{data.enabled ? tr('Salva modifiche') : tr('Attiva programmazione')}</Button>}
          </div>
        </> : <>
          <div className="daily-row daily-run">
            <div><strong>{dayLabel(data.yesterday)} · {data.zone}</strong>
              <p>{tr('Solo contatori locali. Nessun testo, rete o IA.')}</p>
            </div>
            <Button primary disabled={busy || blocked || dirty} onClick={()=>ask('run')}><Play size={16}/>{tr('Esegui ora')}</Button>
          </div>
          {selected ? <>
            <label>{tr('Ultime 30 giornate')}
              <Select label={tr('Giorno')} value={selected.day} disabled={busy}
                items={rows.map((row):[string,string]=>[row.day,dayLabel(row.day)])} onChange={value=>{setDay(value); setNotice('')}}/>
            </label>
            <p>{origin(selected)} · {stamp(selected.created,selected.zone)}</p>
            <dl className="daily-grid daily-counts">
              {metrics.map(([key,label])=><div key={key}><dt>{tr(label)}</dt><dd>{selected[key].toLocaleString(regional())}</dd></div>)}
            </dl>
            <div className="daily-buttons">
              <Button disabled={busy || dirty} onClick={()=>draft(selected)}><FileText size={16}/>{tr('Apri bozza nota')}</Button>
            </div>
          </> : <p className="daily-empty">{tr('Puoi calcolare il riepilogo di ieri anche senza attivare la programmazione.')}</p>}
        </>}
        <details className="daily-info">
          <summary>{tr('Come vengono contate le attività')}</summary>
          <p>{tr('I lavori sono raggruppati per stato finale e ultima modifica. Si contano solo i messaggi utente completati e gli allegati creati nella giornata.')}</p>
          <p>{tr('Note e report sono distinti e contano in base all’ultimo salvataggio. Gli elementi archiviati o esclusi dalla memoria non rientrano nel conteggio.')}</p>
        </details>
      </>}
    </div>
  </Dialog>
}

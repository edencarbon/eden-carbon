import { labeledModels } from '../model-library/labels'
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {ArrowDown, ArrowRight, ArrowUp, Check, Eye, History, Layers3, Play, Plus, Square, Trash2} from 'lucide-react'
import {api, change, confirmAction, fail, getProject, go, notify, refresh, route, snapshot, useStateData} from '../client'
import {ConfigBar} from '../controls'
import DailySummary from './DailySummary'
import {useSetupSource} from '../continuity'
import {continuity, planCard, recoverPlan} from '../continuity/session'
import {coordinatedPlan} from '../launch/open'
import {protectPlan} from '../launch/coordination'
import {language, localTitle, regional, tr} from '../i18n'
import type {State} from '../types'
import {Button, Dialog, PageHead, Select} from '../ui'
import {agents, availableNotes, binding, bytes, canStart, clean, historyLink, initialNote, issue, move, template, templates} from './plan'
import type {Plan, Preview, Review, Run, Step} from './plan'
import {proposal} from './planner/logic'
import {Ask, privacy} from './planner/Proposal'
import type {Request, Suggestions} from './planner/selection'
import RunHistory, {message, role, tokens} from './RunHistory'
import Personal from './Personal'
import {currentStamp, signature} from './saved'
import type {Stamp} from './saved'
import {confirmedExit, exitRoutine, watchRoutineExit} from './leave'
import './routines.css'

const format = (n:number) => n.toLocaleString(regional())
const footnote = (save:boolean) => save
  ? tr('Crea una nuova nota nel progetto con l’ultima risposta. Le note esistenti restano invariate.')
  : tr('Conserva i risultati nel registro senza creare una nota.')
const handoff = (i:number, hasSource:boolean) => i
  ? tr('Riceve obiettivo, compito e risultato del passaggio {n}.',{n:i})
  : hasSource ? tr('Riceve obiettivo, compito e nota selezionata.') : tr('Riceve obiettivo e compito.')
const changed = () => tr('Anteprima scaduta o modificata. Controlla il piano e apri una nuova anteprima.')

type Authorization = Review & {suggesting:boolean; edition:number}
type Undo = {goal:string; steps:Step[]; stamp?:Stamp; baseline:string; custom:boolean}

function ReviewDialog({s,review,close,start}:{
  s:State; review:Authorization; close:()=>void; start:()=>Promise<void>
}) {
  const {preview:v,expires,suggesting} = review
  const [checked, check] = useState(false)
  const [now, setNow] = useState(Date.now)
  const [sent, submit] = useState(false)
  const once = useRef(false)
  const matches = useMemo(()=>canStart(review,s,0),[s,review])
  const remaining = Math.max(0,Math.ceil((expires-now)/1000))
  const valid = matches && remaining > 0
  useEffect(()=>{
    if (sent || !valid) return
    const id = window.setInterval(()=>setNow(Date.now()),1000)
    return ()=>window.clearInterval(id)
  },[valid,sent])

  return <Dialog wide title={suggesting ? tr('Controlla la richiesta di suggerimenti') : tr('Controlla la routine')} onClose={close} submit={async()=>{
    if (!checked || once.current || !valid) return
    once.current = true
    submit(true)
    await start()
  }} footer={<>
    <Button onClick={close}>{tr('Torna al piano')}</Button>
    <Button primary type="submit" disabled={!checked || !valid || sent}>
      <Play size={16}/>{suggesting ? tr('Chiedi suggerimenti') : v.saveNote ? tr('Avvia e crea nota') : tr('Avvia una volta')}
    </Button>
  </>}>
    <div className="rt-review">
      <div className="rt-line">
        <strong>{localTitle(getProject(s).name)}</strong>
        <span className="rt-badge">{tr('Solo locale')}</span>
      </div>
      {suggesting && <>
        <p>{tr(privacy)}</p>
        <small>{tr('Il coordinatore proporrà i passaggi nel registro. I modelli piccoli possono produrre risposte incomplete o non valide.')}</small>
      </>}
      <p>{tr('Nessun costo API. I modelli elaborano il testo su questo PC senza rete o strumenti esterni.')}</p>
      <dl className="rt-facts">
        <div><dt>{tr('Passaggi')}</dt><dd>{v.steps.length}</dd></div>
        <div><dt>{tr('Budget della routine')}</dt><dd>{tokens(v.budget)}</dd></div>
        {s.profile.mode==='advanced' && <div><dt>{tr('Priorità')}</dt><dd>{v.priority}</dd></div>}
      </dl>
      <small>{tr('Il budget copre input e risposte di tutti i passaggi. Il consumo effettivo dipende dal testo generato.')}</small>
      <section className="rt-inspect">
        <h3>{tr('Obiettivo')}</h3>
        <pre className="rt-text" tabIndex={0} dir="auto">{v.goal}</pre>
        {v.note ? <details>
          <summary>{tr('Nota di partenza')} · {v.note.title} · v{v.note.rev}</summary>
          <pre className="rt-text" tabIndex={0} dir="auto">{v.note.text}</pre>
        </details> : <small>{tr('Nessuna nota allegata')}</small>}
      </section>
      {v.steps.map((row,i)=><section className="rt-inspect" key={i}>
        <h3><span className="rt-index">{i+1}</span>{role(row.agent,row.name)}</h3>
        {suggesting ? <details>
          <summary>{tr('Istruzioni per proporre i passaggi')}</summary>
          <pre className="rt-text" tabIndex={0} dir="auto">{row.task}</pre>
        </details> : <p dir="auto">{row.task}</p>}
        <small>{handoff(i,!!v.note)}</small>
        <strong>{row.modelName}</strong>
        <small>{tr('Contesto')} · {tokens(row.context)} · {tr('Risposta massima')} · {tokens(row.limit)}</small>
        <details>
          <summary>{tr('Istruzioni del modello')}</summary>
          <pre className="rt-text" tabIndex={0} dir="auto">{row.system}</pre>
        </details>
      </section>)}
      <p>{footnote(v.saveNote)}</p>
      <small>{tr('Se un passaggio fallisce, la routine si ferma. Ogni nuova esecuzione richiede un’altra conferma.')}</small>
      {sent ? <small>{tr('Controlla il registro prima di ripetere una richiesta.')}</small> :
        valid ? <>
          <label className="check rt-consent">
            <input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/>
            {suggesting ? tr('Autorizzo solo la richiesta di suggerimenti. Il piano proposto non verrà eseguito.') :
              v.saveNote ? tr('Autorizzo questi passaggi, il trasferimento dei risultati e la creazione della nota.') :
              tr('Autorizzo questi passaggi e il trasferimento dei risultati tra gli agenti.')}
          </label>
          <small className="rt-timer">{tr('Anteprima valida per {time}',{time:Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0')})}</small>
        </> : <div className="callout" role="alert">{changed()}</div>}
    </div>
  </Dialog>
}

function Builder({s,initialGoal}:{s:State;initialGoal:string}) {
  const page = route.use()
  const recovered = recoverPlan(continuity.offered(page,s.project),s.project,s.notes)
  const [coordinated, setCoordinated] = useState(()=>recovered ? undefined : coordinatedPlan(s))
  const [unresolved, setUnresolved] = useState(recovered?.missingNote ?? false)
  const [resumed, setResumed] = useState(!!recovered)
  const [draft, setDraft] = useState<Plan>(()=>recovered?.plan ?? coordinated ?? ({
    project:s.project,goal:initialGoal,saveNote:false,steps:template(0,tr),
    note:initialNote(s,route.get().view==='automations' ? route.get().target : undefined)
  }))
  const [custom, markCustom] = useState(recovered?.custom ?? !!coordinated)
  const [stamp, mark] = useState<Stamp|undefined>(recovered?.stamp)
  const [baseline, remember] = useState(()=>recovered?.baseline ?? signature({goal:'',steps:template(0,tr)}))
  const dirty = signature(draft)!==baseline
  const outdated = !!stamp && !currentStamp(s,stamp)
  const [fileBusy, setFileBusy] = useState(false)
  const [choosing, selectModel] = useState(false)
  const [inspecting, setBusy] = useState(false)
  const busy = fileBusy || inspecting || choosing
  const [failure, setFailure] = useState('')
  const [review, setReview] = useState<Authorization>()
  const protectedPlan = dirty || busy || unresolved || !!review || !!draft.note || draft.saveNote
  useLayoutEffect(()=>{
    if (protectedPlan) return protectPlan(page)
  }, [page, protectedPlan])
  const [linked] = useState(()=>historyLink(s,route.get().view==='automations' ? route.get().target : undefined))
  const [requested, viewRun] = useState<string | undefined>(linked?.run)
  const [request, track] = useState<Request>()
  const [locate, jump] = useState(0)
  const [edition, advance] = useState(0)
  const [undo, rememberPrevious] = useState<Undo>()
  const alive = useRef(false), lock = useRef(false)
  const editor = useRef<HTMLElement>(null), history = useRef<HTMLElement>(null)
  const summary = useRef<HTMLElement>(null)
  const alertRef = useRef<HTMLDivElement>(null)
  useEffect(()=>{ if(failure) alertRef.current?.scrollIntoView({block:'nearest'}) },[failure])
  const modelId = s.models.some(m=>m.id===s.settings.model) ? s.settings.model : ''
  const showSummary = () => {
    summary.current?.focus({preventScroll:true})
    summary.current?.scrollIntoView({block:'start'})
  }
  const focusRow = useRef<number|null>(null)
  const advanced = s.profile.mode === 'advanced'
  const profiles = agents(s,tr), notes = availableNotes(s)
  const source = notes.find(n=>n.id===draft.note)
  useSetupSource('routine',()=>busy || lock.current || !!review ? null :
    planCard(draft,source,baseline,custom,stamp,unresolved))
  const missing = 'La nota è cambiata o non è disponibile. Sceglila di nuovo o continua senza nota.'
  const problem = outdated ? 'Il modello è cambiato. Riaprilo o salva una copia.' :
    unresolved ? missing : issue(s,draft)
  const here = () => alive.current && snapshot.get()?.project === draft.project
  const size = bytes(draft.goal.trim())
  const suggestion = useMemo<{input?:Plan; reason:string}>(()=>{
    if (!draft.goal.trim()) return {reason:''}
    try {
      const input = clean(proposal(s.project,draft.goal,language()))
      if (input.project!==s.project || input.goal!==draft.goal.trim() || input.note!==null ||
          input.saveNote || input.steps.length!==1 || input.steps[0].agent!=='A01') {
        return {reason:tr('La proposta non è disponibile per questo piano.')}
      }
      const reason = issue(s,input)
      return {input,reason:reason ? tr(reason) : ''}
    } catch (error) { return {reason:message(error)} }
  },[s,draft.goal])
  const seen = useCallback((id:string,status:Run['status'])=>{
    track(old=>old?.id===id && old.status!==status ? {...old,status} : old)
  },[])
  useEffect(()=>{alive.current=true; return ()=>{alive.current=false}},[])
  useEffect(()=>{
    if (!dirty && !fileBusy) return
    const warn = (event:BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    const unwatch = watchRoutineExit(next=>{
      if (!here()) return false
      if (fileBusy) {
        notify('Attendi il completamento dell’operazione sul modello.')
        return true
      }
      confirmAction(tr('Modifiche non salvate'),tr('Uscendo perderai le modifiche alla bozza.'),
        tr('Scarta modifiche'),()=>{ if (here()) return confirmedExit(next) })
      return true
    })
    window.addEventListener('beforeunload',warn)
    return ()=>{unwatch();window.removeEventListener('beforeunload',warn)}
  },[dirty,fileBusy,draft.project])
  useEffect(()=>{
    if (focusRow.current != null) {
      editor.current?.querySelectorAll<HTMLTextAreaElement>('[data-task]')[focusRow.current]?.focus()
      focusRow.current = null
    }
  },[draft.steps])
  useEffect(()=>{if(requested) history.current?.focus()},[requested,locate])
  useEffect(()=>{
    if (review && (outdated || review.edition!==edition)) {
      setReview(undefined)
      setFailure(changed())
    }
  },[outdated,review,edition])

  function loaded(source?:Stamp,next?:Plan) {
    if (!here()) return
    setCoordinated(undefined)
    const plan = next ?? (source ? draft : {project:s.project,goal:'',note:null,saveNote:false,steps:template(0,tr)})
    setReview(undefined)
    setFailure('')
    mark(source)
    rememberPrevious(undefined)
    advance(n=>n+1)
    setDraft(plan)
    setResumed(false)
    setUnresolved(false)
    remember(signature(plan))
    markCustom(!!source)
  }
  function edit(update:Partial<Plan>) {
    if (lock.current || fileBusy) return
    setCoordinated(undefined)
    setFailure('')
    rememberPrevious(undefined)
    advance(n=>n+1)
    setResumed(false)
    if ('note' in update) setUnresolved(false)
    setDraft(old=>({...old,...update}))
  }
  function updateSteps(steps:Step[],focus?:number) {
    focusRow.current = focus ?? null
    markCustom(true)
    edit({steps})
  }
  function updateStep(i:number,update:Partial<Step>) {
    updateSteps(draft.steps.map((row,index)=>index===i ? {...row,...update} : row))
  }
  function replaceSteps(index:number) {
    const replace = ()=>{
      if (!here()) return
      edit({steps:template(index,tr),saveNote:false})
      markCustom(false)
    }
    if (custom) confirmAction(tr('Sostituire i passaggi?'),
      tr('Mantieni obiettivo e nota di partenza. I compiti modificati verranno sostituiti.'),tr('Sostituisci'),replace)
    else replace()
  }
  function loadPlan(plan:Plan) {
    if (draft.project!==plan.project || busy) return
    const replace = ()=>{
      if (!here()) return
      mark(undefined)
      remember(signature({goal:'',steps:template(0,tr)}))
      edit(plan)
      markCustom(true)
      editor.current?.focus()
    }
    if (custom || draft.goal.trim() || draft.note || draft.saveNote) {
      confirmAction(tr('Sostituire il piano corrente?'),tr('Riprendi obiettivo e passaggi. Seleziona di nuovo la nota e il salvataggio.'),tr('Sostituisci'),replace)
    } else replace()
  }
  function applyProposal(plan:Plan,id:string) {
    const latest = snapshot.get()
    if (!latest || !here() || busy || lock.current || plan.project!==draft.project ||
        stamp && !currentStamp(latest,stamp)) throw Error(changed())
    // Keep an undo copy of the user's editable fields only. Neither note
    // selections nor old permissions or tickets survive replacement.
    const previous = {goal:draft.goal,steps:draft.steps.map(({agent,task})=>({agent,task})),stamp,baseline,custom}
    focusRow.current = 0
    setReview(undefined)
    mark(undefined)
    remember(signature({goal:'',steps:template(0,tr)}))
    edit({...plan,note:null,saveNote:false})
    markCustom(true)
    rememberPrevious(previous)
    track(active=>active?.id===id ? undefined : active)
  }
  function restore() {
    if (!undo || busy || !here()) return
    focusRow.current = 0
    loaded(undo.stamp,{project:s.project,goal:undo.goal,steps:undo.steps,note:null,saveNote:false})
    remember(undo.baseline)
    markCustom(undo.custom)
  }
  const planner:Suggestions = {
    editor:{project:s.project,goal:draft.goal,edition,request,blocked:outdated},
    seen,applied:applyProposal,locate
  }
  async function inspect(suggesting=false) {
    if (busy || lock.current || outdated || !here()) return
    const input = suggesting ? suggestion.input : clean(draft)
    if (!input || (suggesting ? suggestion.reason : problem)) return
    lock.current = true
    setBusy(true)
    setFailure('')
    const revision = binding(s,input)
    const began = Date.now()
    try {
      const preview = await api<Preview>('routine.preview',{...input})
      const latest = snapshot.get()
      if (!here() || !latest) return
      const next = {input,preview,revision,expires:began+preview.expiresIn*1000,suggesting,edition}
      if (stamp && !currentStamp(latest,stamp) || !canStart(next,latest,Date.now())) throw Error(changed())
      setReview(next)
    } catch (error) {
      if (here()) setFailure(message(error))
    } finally {
      lock.current = false
      if (alive.current) setBusy(false)
    }
  }
  async function start() {
    const state = snapshot.get()
    if (!review || review.edition!==edition || !here() || !state || stamp && !currentStamp(state,stamp) ||
        !canStart(review,state,Date.now())) throw Error(changed())
    const {input,preview:{ticket,digest}} = review
    const run = await api<{id:string}>('routine.start',{...input,ticket,digest,consent:true})
    if (here()) {
      setCoordinated(undefined)
      setReview(undefined)
      viewRun(run.id)
      if (review.suggesting) track({id:run.id,project:input.project,goal:input.goal,edition})
      else edit({saveNote:false})
    }
    void refresh().catch(fail)
  }

  const modelPicker = s.models.length ? (
    <Select label={tr('Modello locale')} value={modelId}
      items={[...(!modelId ? [['',tr('Scegli modello')] as [string,string]] : []),
        ...labeledModels(s.models).map(m=>[m.id,m.name] as [string,string])]}
      disabled={busy} onChange={async id=>{
        if(!id || id===modelId || busy || !here()) return
        selectModel(true)
        try { await change('model.use',{id,project:s.project,scope:'routine'}) }
        finally { if(here()) selectModel(false) }
      }}/>
  ) : <Button className="plain" disabled={busy} onClick={()=>go('hub')}>{tr('Scegli modello')}<ArrowRight size={16}/></Button>

  return <>
    <PageHead title={tr('Automazioni')}>
      <DailySummary/>
      <Button onClick={()=>history.current?.focus()}><History size={17}/>{tr('Esecuzioni recenti')}</Button>
      <Button onClick={()=>exitRoutine(()=>go('agents','live'))}><Eye size={17}/>{tr('Live View')}</Button>
      <Button disabled={s.stopped} onClick={()=>change('global',{action:'stop'},'Arresto globale attivo')}
        hint={tr('Ferma il motore, annulla le richieste in coda e mette in pausa i trasferimenti. Riabilita manualmente le attività.')}>
        <Square size={15}/>{tr('Arresta tutto')}
      </Button>
    </PageHead>
    {advanced && <ConfigBar routineModel={modelPicker}/>}
    <div className="rt-workspace">
      <div className="rt-layout">
        <section className="panel rt-editor" ref={editor} tabIndex={-1} aria-label={tr('Piano della routine')}>
          <div className="rt-line">
            <h2><Layers3 size={22} aria-hidden/>{tr('Piano della routine')}</h2>
            <span className="rt-badge">{tr('Solo locale')}</span>
          </div>
          {resumed
            ? <p role="status">{tr('Piano ripristinato. Scegli di nuovo se salvare il risultato come nota.')}</p>
            : coordinated ? <p role="status" data-coordinated-plan="">{tr('Bozza del coordinatore. Rivedi i passaggi e il modello prima di confermare. Nessun lavoro avviato.')}</p>
            : <p>{tr('Decidi cosa ottenere. Gli agenti lavorano in sequenza dopo la tua conferma.')}</p>}
          <Button className="small rt-skip" onClick={showSummary}>
            {tr('Esecuzione locale')}<ArrowDown size={16}/>
          </Button>
          {!advanced && <div className="rt-line rt-local">
            <span>{tr('Modello locale del progetto')}</span>
            {modelPicker}
          </div>}
          {s.connection?.active && <small>{tr('La chat rimane collegata. Le automazioni usano solo modelli sul PC.')}</small>}
          <Personal s={s} plan={draft} active={stamp} dirty={dirty} disabled={busy} lock={setFileBusy} loaded={loaded}/>
          <fieldset className="rt-fields" disabled={busy}>
            <label>{tr('Obiettivo')}
              <textarea rows={3} value={draft.goal} dir="auto" aria-invalid={size > 8000}
                placeholder={tr('Trasforma gli appunti della riunione in una lista di azioni con responsabili e scadenze.')}
                onChange={e=>edit({goal:e.target.value})}/>
            </label>
            {(advanced || size > 8000) && <small>{format(size)} / {format(8000)} B</small>}
            <Ask request={request} busy={busy} blocked={outdated || !suggestion.input}
              reason={suggestion.reason} ask={()=>inspect(true)} undo={undo ? restore : undefined}
              locate={()=>{if(request){viewRun(request.id);jump(n=>n+1)}}}/>
            <label>{tr('Nota di partenza')}
              <Select label={tr('Nota di partenza')} value={draft.note??''} onChange={id=>edit({note:id || null})}
                items={[
                  ['',tr('Nessuna nota allegata')],
                  ...(draft.note && !source ? [[draft.note,tr('Nota non disponibile')]] as [string,string][] : []),
                  ...notes.map(n=>[n.id,n.title] as [string,string])
                ]}/>
            </label>
            {unresolved && <div className="callout" role="alert">
              <p>{tr(missing)}</p>
              <Button className="small" onClick={()=>edit({note:null})}>{tr('Continua senza nota')}</Button>
            </div>}
            {source && <small>{tr('Solo il primo agente riceve la nota intera. Gli altri possono leggerne i dati nei risultati precedenti.')}</small>}
            <div className="rt-block">
              <h3>{tr('Schemi modificabili')}</h3>
              <div className="rt-templates">
                {templates.map(([name,steps],i)=>{
                  const picked = draft.steps.length===steps.length &&
                    template(i,tr).every((step,k)=>step.agent===draft.steps[k].agent && step.task===draft.steps[k].task)
                  return <Button key={name} className="small" aria-pressed={picked}
                    onClick={()=>{ if(!picked) replaceSteps(i) }}>
                    {picked && <Check size={14} aria-hidden/>}{tr(name)}
                  </Button>
                })}
              </div>
            </div>
            <div className="rt-line">
              <h3>{tr('Passaggi')} · {draft.steps.length} / 8</h3>
              <Button className="small" disabled={draft.steps.length>=8}
                onClick={()=>updateSteps([...draft.steps,{agent:'A01',task:''}],draft.steps.length)}>
                <Plus size={16}/>{tr('Aggiungi passaggio')}
              </Button>
            </div>
            <ol className="rt-list rt-sequence">
              {draft.steps.map((row,i)=>{
                const profile = profiles.find(a=>a.id===row.agent)
                const n = i+1, length = bytes(row.task.trim())
                return <li key={i}>
                  <span className="rt-index" aria-hidden>{n}</span>
                  <div className="rt-step">
                    <div className="rt-line">
                      <Select label={tr('Agente del passaggio {n}',{n})} value={row.agent}
                        items={[
                          ...(!profile ? [[row.agent,tr('Agente non disponibile')]] as [string,string][] : []),
                          ...profiles.map(a=>[a.id,a.name] as [string,string])
                        ]} onChange={agent=>updateStep(i,{agent})}/>
                      <div className="rt-tools">
                        <Button className="icon" label={tr('Sposta in alto il passaggio {n}',{n})} disabled={!i}
                          onClick={()=>updateSteps(move(draft.steps,i,i-1),i-1)}><ArrowUp size={16}/></Button>
                        <Button className="icon" label={tr('Sposta in basso il passaggio {n}',{n})} disabled={n===draft.steps.length}
                          onClick={()=>updateSteps(move(draft.steps,i,i+1),i+1)}><ArrowDown size={16}/></Button>
                        <Button className="icon" label={tr('Rimuovi passaggio {n}',{n})} disabled={draft.steps.length===1}
                          onClick={()=>updateSteps(draft.steps.filter((_,k)=>k!==i),Math.min(i,draft.steps.length-2))}><Trash2 size={16}/></Button>
                      </div>
                    </div>
                    <textarea data-task="" rows={2} dir="auto" value={row.task}
                      placeholder={tr('Descrivi il compito di questo agente.')} aria-label={tr('Compito del passaggio {n}',{n})}
                      aria-invalid={length>4000} onChange={e=>updateStep(i,{task:e.target.value})}/>
                    {(advanced || !profile?.model || length>4000) && <div className="rt-line">
                      <small>{profile ? profile.model || tr('Scegli modello') : tr('Agente non disponibile')}</small>
                      <small>{format(length)} / {format(4000)} B</small>
                    </div>}
                    {profile && !profile.model && profile.modelId && profile.modelId!==s.settings.model &&
                      <small>{tr('Sostituisci gli agenti non disponibili.')}</small>}
                    {advanced && <small>{handoff(i,!!source)}</small>}
                  </div>
                </li>
              })}
            </ol>
          </fieldset>
          {draft.steps.length >= 3 && <Button className="small plain" onClick={showSummary}>
            <Eye size={16}/>{tr('Esecuzione locale')}
          </Button>}
        </section>

        <aside className="rt-side" aria-label={tr('Esecuzione locale')}>
          <section className="panel rt-summary" tabIndex={-1} ref={summary} aria-label={tr('Esecuzione locale')}>
            <h2>{tr('Esecuzione locale')}</h2>
            <strong>{localTitle(getProject(s).name)}</strong>
            <div className="rt-route" aria-label={tr('Ordine degli agenti')}>
              {draft.steps.map((row,i)=><span key={i}>
                {i>0 && <ArrowRight size={14} aria-hidden/>}
                {profiles.find(a=>a.id===row.agent)?.name || tr('Agente non disponibile')}
              </span>)}
            </div>
            <p>{tr('Ogni agente riceve il risultato di quello precedente. Nessun accesso alla rete o a strumenti esterni.')}</p>
            <div className="rt-line"><small>{tr('Budget della routine')}</small><strong>{tokens(s.settings.budget)}</strong></div>
            <label className="check">
              <input disabled={busy} type="checkbox" checked={draft.saveNote} onChange={e=>edit({saveNote:e.target.checked})}/>
              {tr('Salva il risultato come nuova nota')}
            </label>
            <small>{footnote(draft.saveNote)}</small>
            {failure && <div role="alert" ref={alertRef} className="callout">{failure}</div>}
            {problem && <small>{tr(problem)}</small>}
            {!s.models.length && <Button disabled={busy} onClick={()=>go('hub')}>{tr('Apri Model Hub…')}<ArrowRight size={16}/></Button>}
            {advanced && <Button className="small plain" onClick={()=>exitRoutine(()=>go('settings'))}>{tr('Impostazioni')}<ArrowRight size={16}/></Button>}
            <Button primary disabled={!!problem || busy} onClick={()=>inspect()}><Eye size={17}/>{tr('Anteprima e costi')}</Button>
          </section>
          <section ref={history} tabIndex={-1} className="rt-jump" aria-label={tr('Esecuzioni recenti')}>
            <RunHistory s={s} requested={requested} requestedJob={linked?.job} onReuse={loadPlan} dirty={dirty} disabled={busy} planner={planner}/>
            <Button className="small plain" onClick={()=>editor.current?.focus()}><ArrowUp size={15}/>{tr('Torna al piano')}</Button>
          </section>
        </aside>
      </div>
    </div>
    {review && <ReviewDialog s={s} review={review} close={()=>setReview(undefined)} start={start}/>}
  </>
}

export default function Routines({initialGoal=''}:{initialGoal?:string}) {
  const s = useStateData()
  // A restored library may have the same project and chat identifiers.
  // Changing the GGUF inside this editor still keeps the editable draft.
  const owner = JSON.stringify([s.profile.id, !!s.personalProfile, !!s.restored, s.project, s.chat])
  const [origin, setOrigin] = useState(()=>({owner,goal:initialGoal}))
  useEffect(()=>{
    if (owner!==origin.owner) setOrigin({owner,goal:''})
  },[owner,origin.owner])
  return <Builder key={owner} s={s} initialGoal={origin.owner===owner ? origin.goal : ''}/>
}

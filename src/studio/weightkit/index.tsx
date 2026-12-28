import {useEffect, useRef, useState} from 'react'
import {Download, ExternalLink, FolderOpen, PackageCheck} from 'lucide-react'
import {api, current, formatBytes, go, refresh, statusLabel, telemetry, useStateData} from '../../client'
import {regional, tr} from '../../i18n'
import {Button, Dialog} from '../../ui'
import type {Recipe} from '../generation/recipe'
import {errorText} from '../generation/session'
import {approvalKey, checkResult, compatible, missingActions, review, rowsFor} from './plan'
import type {Check, Mode, Source} from './plan'
import './weightkit.css'

type Operation = Mode | 'check'
type Task = {id:string, operation:Operation, stopping?:boolean}
type Progress = {stage:string,done:number,total:number}
type Outcome = Check | {copied:string[],present:string[]} | {queued:number}
const invalid = 'Riapri il pannello dei pesi e controlla la selezione'
const cacheError = 'Copia EDEN assente o diversa dal file previsto. Controlla Download'
const stop = (project:string, request:string) =>
  void api('generation.cancel',{project,request}).catch(() => {})

function Activity({project,task}: {project:string,task:Task}) {
  const [progress, update] = useState<Progress>()
  useEffect(() => {
    if (task.stopping || task.operation === 'queue') return
    let active = true, pending = false
    const timer = setInterval(async () => {
      if (pending) return
      pending = true
      try {
        const p = await api<Progress|null>('generation.progress',{project,request:task.id})
        if (p && active) update(p)
      } catch {
        // Only the request itself can report the outcome.
      } finally {pending = false}
    },650)
    return () => {active = false; clearInterval(timer)}
  },[project,task])
  const label = task.stopping ? tr('Interruzione in corso')
    : task.operation === 'queue' ? tr('Preparazione dei download')
    : progress?.stage === 'copy' ? tr('Copia e verifica SHA-256')
    : progress?.stage === 'publish' ? tr('Salvataggio in corso')
    : progress?.stage === 'hash' ? tr('Verifica dei file del modello')
    : tr('Scegli la cartella models')
  const percent = progress && progress.total > 0 && !task.stopping
    ? Math.min(100, Math.floor(100*progress.done/progress.total)) : undefined
  return <div className="wk-progress" role="status">
    <span>{label}{percent !== undefined && ' · '+percent+'%'}</span>
    <progress aria-label={label} max={100} value={percent}/>
    {task.stopping && <small>{tr('Se è aperta una finestra di Windows, chiudila per continuare.')}</small>}
  </div>
}

function Panel({recipe,project,close}: {recipe:Recipe,project:string,close:()=>void}) {
  const s = useStateData()
  const [source, load] = useState<Source>()
  const [mode, setMode] = useState<Mode>(() =>
    rowsFor(recipe,s.transfers,'copy').every(row => row.cached) ? 'copy' : 'queue')
  const [selected, select] = useState<string[]>([])
  const [accepted, accept] = useState('')
  const [checked, setChecked] = useState<Check>()
  const [showPresent, revealPresent] = useState(false)
  const [retryCache, allowRetry] = useState(false)
  const [error, fail] = useState(''), [notice, note] = useState('')
  const [task, setTask] = useState<Task>()
  const active = useRef<Task | undefined>(undefined)
  const [attempt, retry] = useState(0)
  const offline = s.profile.offline
  const disabled = s.stopped || s.paused || s.project !== project || !!task
  const rows = rowsFor(recipe,s.transfers,mode,retryCache)
  const missing = checked && missingActions(rows,checked,s.downloads)
  const complete = checked?.present.length === rows.length && !showPresent
  const eligible = rows.filter(r => r.selectable).map(r => r.file.sha256)
  const all = eligible.length > 0 && eligible.every(id => selected.includes(id))
  const plan = source && review(source,mode,rows,selected)
  const queue = mode === 'queue'
  const scope = plan && approvalKey(s,project,mode,plan)
  const ready = !!scope && accepted === scope && !disabled
  useEffect(() => {accept('')}, [scope])
  const total = recipe.files.reduce((n,f) => n + f.bytes,0)
  const free = telemetry.get().at(-1)?.diskFree
  const reset = (ids:string[] = []) => {select(ids); accept('')}
  const change = (next:Mode, ids:string[] = []) => {
    if ((next !== mode || ids.length) && !active.current) {
      setMode(next)
      reset(ids)
      fail('')
      note('')
    }
  }
  useEffect(() => {
    let live = true
    fail('')
    void api<Source>('weightkit.info',{recipe:recipe.recipe,project}).then(value => {
      if (!compatible(recipe,value)) throw Error(invalid)
      if (live) load(value)
    }).catch(() => {if (live) fail(invalid)})
    return () => {
      live = false
      const current = active.current
      active.current = undefined
      if (current && !current.stopping) stop(project,current.id)
    }
  },[project,recipe,attempt])

  function cancel() {
    const current = active.current
    if (!current) return close()
    if (current.stopping || current.operation === 'queue') return
    active.current = {...current,stopping:true}
    setTask(active.current)
    stop(project,current.id)
  }
  async function page(target:string) {
    if (!source || disabled || offline) return
    fail('')
    try {
      await api('weightkit.page',{project,recipe:recipe.recipe,revision:source.revision,page:target,consent:true})
    } catch (e) {fail(errorText(e))}
  }
  async function run(operation:Operation) {
    if (!source || !plan || active.current || disabled) return
    const latest = current()
    if (!latest || latest.project !== project || latest.paused || latest.stopped) return
    if (operation !== 'check') {
      if (!ready || mode !== operation) return
      const updated = review(source,mode,rowsFor(recipe,latest.transfers,mode,retryCache),selected)
      if (approvalKey(latest,project,mode,updated) !== accepted) {
        accept('')
        return fail(invalid)
      }
    }
    const id = crypto.randomUUID().replaceAll('-','')
    const work = {id,operation}
    active.current = work
    setTask(work)
    fail('')
    note('')
    accept('')
    if (operation !== 'queue') setChecked(undefined)
    const owns = () => active.current?.id === id
    try {
      const response = await api<Outcome | null>('weightkit.'+operation,{
        project, request:id, recipe:recipe.recipe, revision:source.revision, consent:true,
        ...(operation === 'check' ? {} : {files:plan.files,bytes:plan.bytes,accepted:true}),
      })
      if (!owns() || active.current?.stopping || !response) return
      reset()
      if (operation === 'check') {
        if (!('missing' in response) || !checkResult(response,recipe)) throw Error(invalid)
        revealPresent(false)
        setChecked(response)
        // A complete local copy is the only next step. Prepare the selection,
        // never the consent. An in-flight transfer still needs manual review.
        const now = current()
        if (now && now.project === project && now.profile.id === s.profile.id && !now.paused && !now.stopped) {
          const actions = missingActions(rowsFor(recipe,now.transfers,'copy'),response,now.downloads)
          if (actions.copy.length && actions.copy.length === response.missing.length && !response.conflict.length) {
            setMode('copy')
            reset(actions.copy)
          }
        }
      } else if (operation === 'copy') {
        if (!('copied' in response) || !checkResult({...response,conflict:[],missing:response.copied},
          {...recipe,files:recipe.files.filter(f => plan.files.includes(f.sha256))})) throw Error(invalid)
        note('Copia completata. Verifica la cartella e poi la connessione a ComfyUI.')
      } else {
        if (!('queued' in response) || response.queued !== plan.files.length) throw Error(invalid)
        allowRetry(false)
        note('File inviati a Download. Al termine passa a Copia in ComfyUI.')
      }
    } catch (e) {
      if (owns() && !active.current?.stopping) {
        const reason = errorText(e)
        if (reason === cacheError) allowRetry(true)
        fail(reason)
      }
    } finally {
      if (operation === 'queue') void refresh().catch(() => {})
      if (owns()) {
        if (active.current?.stopping)
          note(operation === 'copy' ? 'Copia interrotta. Verifica quali file sono già stati salvati.' : 'Verifica annullata.')
        active.current = undefined
        setTask(undefined)
      }
    }
  }
  return <Dialog wide title={tr('Pesi per ComfyUI')} onClose={cancel} footer={<>
    {task ? <>
      <Activity task={task} project={project}/>
      {task.operation !== 'queue' && <Button disabled={task.stopping} onClick={cancel}>{tr('Annulla')}</Button>}
    </> : <>
      <Button primary={complete} onClick={close}>{tr(complete ? 'Torna a Genera' : 'Chiudi')}</Button>
      <Button onClick={() => {close(); go('downloads')}}>{tr('Download')}</Button>
      {source && !complete && <Button primary disabled={!ready} onClick={() => run(mode)}>
        {queue ? <Download size={17}/> : <FolderOpen size={17}/>}
        {queue ? tr('Conferma download') : tr('Scegli models e copia')}
      </Button>}
    </>}
  </>}>
    {error && <p className="wk-warning" role="alert">{tr(error)}</p>}
    {!source ? error ? <Button onClick={() => retry(n => n+1)}>{tr('Riprova')}</Button>
      : <p role="status">{tr('Apertura…')}</p> : <div className="wk">
      <section>
        <h3>{recipe.name} · {formatBytes(total,2)}</h3>
        <small>{tr('Due copie complete su disco · {size}',{size:formatBytes(2*total,2)})}
          {free != null && ' · '+tr('Spazio libero')+' '+formatBytes(free)}</small>
        <div className="actions wrap">
          <Button className="small" title={source.page} disabled={disabled || offline} onClick={() => page('model')}>
            {source.repo}<ExternalLink size={14}/>
          </Button>
          <Button className="small" title={source.license} disabled={disabled || offline} onClick={() => page('license')}>
            {recipe.license}<ExternalLink size={14}/>
          </Button>
        </div>
        <p>{tr('Prima controlla la cartella models di ComfyUI. EDEN legge solo i file indicati. Non serve avviare ComfyUI.')}</p>
        <Button className="small wk-check" disabled={disabled} onClick={() => run('check')}>
          <FolderOpen size={16}/>{tr('Verifica solo i pesi')}
        </Button>
        {offline && <small>{tr('Disattiva Solo locale per aprire i link o scaricare i pesi')}</small>}
        {s.stopped && <small>{tr('Arresto globale attivo')}</small>}
      </section>
      <section>
        {!complete && <><div className="wk-modes" role="group" aria-label={tr('Pesi per ComfyUI')}>
          <Button disabled={!!task} aria-pressed={queue} primary={queue} onClick={() => change('queue')}>
            1 · {tr('Scarica in EDEN')}
          </Button>
          <Button disabled={!!task} aria-pressed={!queue} primary={!queue} onClick={() => change('copy')}>
            2 · {tr('Copia in ComfyUI')}
          </Button>
        </div>
        <p>{queue
          ? tr('Hugging Face riceverà il tuo IP e i nomi dei file. I download proseguono anche se chiudi il pannello. Puoi sospenderli o annullarli in Download.')
          : tr('Seleziona le copie complete in EDEN. Scegli la cartella models nel passaggio successivo. EDEN crea solo le sottocartelle necessarie e conserva i file esistenti.')}</p></>}
        {notice && <p role="status" className="wk-notice">{tr(notice)}</p>}
        {checked && missing && <div className="wk-notice" role="status">
          <strong>{tr('Ultimo controllo della cartella · {ok} su {count} verificati',{ok:checked.present.length,count:rows.length})}</strong>
          {!!checked.conflict.length && <p>{tr('Esistono file diversi con lo stesso nome. Controllali prima di continuare.')}</p>}
          {checked.present.length === rows.length && <p>{tr('Tutti i pesi corrispondono. Torna a Genera e verifica ComfyUI.')}</p>}
          {!!missing.copy.length && <p>{tr('Già in EDEN, da copiare · {count}',{count:missing.copy.length})}</p>}
          {!!missing.queue.length && <p>{tr('File da scaricare · {count}',{count:missing.queue.length})}</p>}
          {!!missing.inspect.length && <p>{tr('Da controllare in Download · {count}',{count:missing.inspect.length})}</p>}
        </div>}
        {missing && (!!missing.copy.length || !!missing.queue.length) && <div className="actions wrap">
          {!!missing.copy.length && (queue || !missing.copy.every(id => selected.includes(id))) &&
            <Button className="small" disabled={disabled}
            onClick={() => change('copy',missing.copy)}>
            {tr(queue ? 'Passa a Copia in ComfyUI' : 'Seleziona i file da copiare')}
          </Button>}
          {!!missing.queue.length && (!queue || !missing.queue.every(id => selected.includes(id))) &&
            <Button className="small" disabled={disabled}
            onClick={() => change('queue',missing.queue)}>
            {tr(queue ? 'Seleziona i file da scaricare' : 'Passa a Scarica in EDEN')}
          </Button>}
          {!!selected.length && <Button className="small plain" disabled={disabled}
            onClick={() => reset()}>{tr('Rimuovi selezione')}</Button>}
        </div>}
        {!checked && rows.length > 1 && <div className="actions wrap">
          <Button className="small plain" disabled={disabled || !eligible.length}
            onClick={() => reset(all ? [] : eligible)}>{tr(all ? 'Rimuovi selezione' : 'Seleziona tutto')}</Button>
        </div>}
        {!!checked?.present.length && <Button className="plain small wk-check" disabled={disabled}
          aria-expanded={showPresent} onClick={() => {
            if (showPresent && selected.some(id => checked.present.includes(id))) {
              reset(selected.filter(id => !checked.present.includes(id)))
            }
            revealPresent(!showPresent)
          }}>{tr(showPresent ? 'Nascondi i file verificati' : 'Mostra i file verificati')}</Button>}
        {!complete && <><ul className="wk-files">{rows.map(({file,transfer,cached,selectable},i) => {
          const id = file.sha256
          if (!showPresent && checked?.present.includes(id)) return null
          return <li key={id}>
            <label>
              <input type="checkbox" disabled={disabled || !selectable} checked={selectable && selected.includes(id)}
                onChange={event => {
                  const current = selected.filter(key => eligible.includes(key) && key !== id)
                  reset(event.currentTarget.checked ? [...current,id] : current)
                }}/>
              <span><code dir="ltr">{file.folder}/{file.name}</code>
                <small>EDEN · {cached ? tr('Pronto da copiare') : transfer ? statusLabel(transfer.state) : tr('Da scaricare')}
                  {transfer?.state === 'running' && ' · '+formatBytes(transfer.done)}
                </small>
                {checked && <small>models · {tr(checked.present.includes(id) ? 'Verificato' :
                  checked.missing.includes(id) ? 'File mancante' : 'File diverso')}</small>}
              </span>
              <strong>{formatBytes(file.bytes,2)}</strong>
            </label>
            <details>
              <summary>{tr('Origine, licenza e SHA-256')}</summary>
              <div>
                <code dir="ltr">{source.repo} · {source.revision}</code>
                <code dir="ltr">{source.files[i].file}</code>
                <code dir="ltr">{file.bytes.toLocaleString(regional())} B · {recipe.license}</code>
                <code dir="ltr">SHA-256 · {id}</code>
                <Button className="plain small" disabled={disabled || offline}
                  title={source.files[i].page} onClick={() => page(id)}>{tr('Pagina del file')}<ExternalLink size={14}/></Button>
              </div>
            </details>
          </li>
        })}</ul>
        {plan && <strong>{tr('File selezionati · {count} · {size}',{count:plan.files.length,size:formatBytes(plan.bytes,2)})}</strong>}
        <small>{queue ? tr('Mantieni spazio per la copia in EDEN e per quella in ComfyUI.')
          : tr('EDEN controlla il contenuto con SHA-256 prima di pubblicare ogni copia. I file già copiati restano al loro posto in caso di interruzione.')}</small>
        <label className="wk-accept">
          <input type="checkbox" disabled={!scope || disabled}
            checked={!!scope && accepted === scope}
            onChange={e => accept(e.currentTarget.checked && scope ? scope : '')}/>
          <span>{tr(queue ? 'Ho letto la licenza e autorizzo il download dei file selezionati.'
            : 'Ho letto la licenza e autorizzo la copia dei file selezionati.')}</span>
        </label></>}
      </section>
    </div>}
  </Dialog>
}

export default function WeightKit({recipe}: {recipe:Recipe}) {
  const [visible, show] = useState(false)
  const {project} = useStateData()
  return <>
    <Button onClick={() => show(true)}><PackageCheck size={18}/>{tr('Pesi per ComfyUI')}</Button>
    {visible && <Panel key={project+recipe.recipe} recipe={recipe} project={project} close={() => show(false)}/>}
  </>
}

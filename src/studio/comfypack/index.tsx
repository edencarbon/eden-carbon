import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Download, FileArchive, FolderOpen } from 'lucide-react'
import { api, current, go, refresh, route, useStateData } from '../../client'
import { tr } from '../../i18n'
import { Button, Dialog, Select } from '../../ui'
import { errorText } from '../generation/session'
import { consent, initialFile, matches, pins, plan, type Catalog, type Page, type Work } from './archive'
import { Activity, expired, invalid, useApproval } from './Activity'
import { Guide } from './Guide'
import { requirement, Review, variantName } from './Review'
import './comfypack.css'

const cacheError = 'Archivio ComfyUI assente o diverso. Controlla la copia in Download.'
const queued = 'Archivio in coda. Al termine torna qui per esportarlo.'
// React events can follow the component tree across portals. Escape must only
// act on the topmost dialog, even when Setup holds another native dialog.
const boundary = {className: 'cpk-overlay', onCancel: (event: SyntheticEvent) => event.stopPropagation()}
const cancelExport = (project: string, request: string) =>
  void api('generation.cancel', {project, request}).catch(() => {})

function Panel({project, port, close, selected}: {project: string, port: string, close: () => void, selected?: string}) {
  const s = useStateData()
  const origin = route.use()
  const [file, choose] = useState(() => initialFile(s.transfers, selected))
  const [ready, loaded] = useState(false)
  const [attempt, retry] = useState(0)
  const [replaceMissing, replace] = useState(false)
  const [guide, showGuide] = useState(false)
  const [work, showWork] = useState<Work>()
  const [error, fail] = useState('')
  const [notice, note] = useState('')
  const [submitted, mark] = useState('')
  const active = useRef<Work | null>(null)
  const live = useRef(false)
  const heading = useRef<HTMLDivElement>(null)
  const selection = plan(s, project, file, replaceMissing)
  const {key, action, revision} = selection
  const queue = action === 'queue'
  const allowed = ready && !work && !guide && !!key && revision !== submitted
  const approval = useApproval(selection, allowed, fail)
  const offline = s.profile.offline
  const halted = s.paused || s.stopped
  const canBrowse = ready && !work && !offline && !halted
  const disabled = !allowed || !approval.pass
  const toStudio = ready && guide && origin.view === 'components'

  useEffect(() => {
    live.current = true
    let ignore = false
    fail('')
    void api<Catalog>('comfypack.info', {project}).then(source => {
      if (!matches(source)) throw Error(invalid)
      if (!ignore) loaded(true)
    }).catch(e => {if (!ignore) fail(errorText(e))})
    return () => {
      ignore = true
      live.current = false
      const task = active.current
      active.current = null
      if (task?.action === 'export' && !task.stopping) cancelExport(project, task.request)
    }
  }, [project, attempt])

  function leave() {
    const task = active.current
    if (!task) return close()
    if (task.action === 'queue' || task.stopping) return
    active.current = {...task, stopping: true}
    showWork(active.current)
    cancelExport(project, task.request)
  }

  function switchView(next: boolean) {
    if (active.current || guide === next) return
    approval.clear()
    showGuide(next)
    fail('')
    note('')
  }

  function openGenerator() {
    if (!toStudio || active.current || !live.current || current()?.project !== project || route.get() !== origin) return
    // The regular return route restores the image/video draft and port.
    // Do not carry a download approval, select a folder or start ComfyUI.
    approval.clear()
    close()
    go('studio', 'generation')
  }

  async function page(target: Page) {
    if (active.current || !canBrowse || current()?.project !== project) return
    try {
      await api('comfypack.page', {project, page: target, consent: true})
    } catch (e) {
      if (live.current && !active.current) fail(errorText(e))
    }
  }

  async function run() {
    if (disabled || active.current || !action || !approval.pass) return
    const state = current()
    const request = crypto.randomUUID().replaceAll('-', '')
    const latest = state && plan(state, project, file, replaceMissing)
    const args = latest && latest.action === action && consent(latest, approval.pass, request, true, Date.now())
    approval.clear()
    if (!args) return fail(expired)
    const task = {action, request}
    active.current = task
    showWork(task)
    fail('')
    note('')
    const owns = () => live.current && active.current?.request === request && current()?.project === project
    try {
      if (action === 'queue') {
        const outcome = await api<{queued: number}>('comfypack.queue', args)
        if (!owns()) return
        if (outcome?.queued !== 1) throw Error(invalid)
        mark(revision)
        replace(false)
        note(queued)
      } else {
        const outcome = await api<{exported: number, name: string} | null>('comfypack.export', args)
        if (!owns() || !outcome) return
        if (outcome.exported !== 1 || outcome.name !== file.name) throw Error(invalid)
        note('Archivio verificato ed esportato. Estrailo prima di preparare il modello.')
        showGuide(true)
        heading.current?.focus()
      }
    } catch (e) {
      if (owns() && !active.current?.stopping) fail(errorText(e))
    } finally {
      if (action === 'queue') void refresh().catch(() => {})
      if (owns()) {
        if (active.current?.stopping) note('Controlla nella cartella se la copia era già terminata.')
        active.current = null
        showWork(undefined)
      }
    }
  }

  return <Dialog wide title={tr('Prepara ComfyUI')} onClose={leave} footer={<div className="cpk-footer">
    {work ? <>
      <Activity project={project} work={work}/>
      {work.action === 'export' && <Button onClick={leave} disabled={work.stopping}>{tr('Annulla')}</Button>}
    </> : <>
      <Button onClick={leave}>{tr('Chiudi')}</Button>
      {ready && !toStudio && <Button onClick={() => {close(); go('downloads')}}>{tr('Download')}</Button>}
      {ready && guide ? <Button primary={!toStudio} onClick={() => switchView(false)}>{tr('Torna al pacchetto')}</Button>
        : ready && action && <Button primary onClick={run} disabled={disabled}>
          {queue ? <Download size={17} aria-hidden="true"/> : <FolderOpen size={17} aria-hidden="true"/>}
          {tr(queue ? 'Conferma download' : 'Esporta archivio')}
        </Button>}
      {toStudio && <Button data-cpk-generate="" primary onClick={openGenerator}>
        {tr('Apri Genera')}<ArrowRight size={17} aria-hidden="true"/>
      </Button>}
    </>}
  </div>}>
    {!ready ? error ? <><p role="alert">{tr(error)}</p>
      <Button onClick={() => retry(n => n + 1)}>{tr('Riprova')}</Button></>
      : <p role="status">{tr('Apertura…')}</p> : <div className="cpk-layout">
      <div className="cpk-heading" tabIndex={-1} ref={heading}>
        <strong>ComfyUI {pins.version} · Windows x64</strong>
        <div className="cpk-controls" role="group" aria-label={tr('Prepara ComfyUI')}>
          <Button className="small" primary={!guide} aria-pressed={!guide} disabled={!!work}
            onClick={() => switchView(false)}>{tr('Pacchetto')}</Button>
          <Button className="small" primary={guide} aria-pressed={guide} disabled={!!work}
            onClick={() => switchView(true)}>{tr('Guida di avvio')}</Button>
        </div>
      </div>
      {notice && (notice !== queued || revision === submitted || selection.transfer?.state === 'queued') &&
        <p className="cpk-message" role="status">{tr(notice)}</p>}
      <div className="cpk-text">
        <Select label={tr('Pacchetto per Windows')} value={file.variant} disabled={!!work}
          items={pins.files.map(item => [item.variant, variantName(item)] as [string, string])}
          onChange={value => {
            const next = pins.files.find(item => item.variant === value)
            if (!next || next === file || active.current) return
            approval.clear()
            choose(next)
            replace(false)
            fail('')
            note('')
          }}/>
        <small>{requirement(file)}</small>
      </div>
      {guide ? <>
        {halted ? <p className="cpk-message" role="status">{tr('Riprendi le attività per usare ComfyUI.')}</p>
          : offline && <p className="cpk-message" role="status">{tr('Solo locale blocca anche ComfyUI sul PC. Per avviarlo o verificarlo, disattiva Solo locale nel profilo.')}</p>}
        <Guide file={file} key={file.id} port={port}/>
      </> : <>
        <Review selection={selection} canBrowse={canBrowse} page={page}/>
        {halted ? <p role="status">{tr('Riprendi le attività per usare ComfyUI.')}</p>
          : offline && <p role="status">{tr('Disattiva Solo locale per scaricare il pacchetto o aprire i link.')}</p>}
        {error && <div className="cpk-message" role="alert">
          <p>{tr(error)}</p>
          {error === cacheError && !queue &&
            <Button className="small" disabled={!!work} onClick={() => {replace(true); fail(''); approval.clear()}}>
              {tr('Rivedi il download')}
            </Button>}
        </div>}
        {replaceMissing && <small>{tr('Sposta prima l’eventuale copia danneggiata. EDEN non la sostituisce.')}</small>}
        {action && <label className="cpk-approve">
          <input type="checkbox" checked={!!approval.pass || approval.waiting} disabled={!allowed}
            onChange={event => void approval.agree(event.currentTarget.checked)}/>
          <span>{tr(queue
            ? 'Ho verificato le licenze e autorizzo il download, inclusi Python, PyTorch, dipendenze e pesi TAESD.'
            : 'Ho verificato le licenze e autorizzo la copia, inclusi Python, PyTorch, dipendenze e pesi TAESD.')}</span>
        </label>}
        {approval.waiting && <small role="status">{tr('Verifica in corso')}</small>}
      </>}
    </div>}
  </Dialog>
}

export default function ComfyPack({port = '8188', shortcut = false, primary = true, onOpen, selected}: {
  port?: string, shortcut?: boolean, primary?: boolean, onOpen?: () => void, selected?: string
}) {
  const {project} = useStateData()
  const [owner, show] = useState<string | undefined>(() =>
    shortcut && pins.files.some(file => file.id === selected) ? project : undefined)
  useEffect(() => {if (owner && owner !== project) show(undefined)}, [project, owner])
  return <>
    <Button primary={!shortcut && primary} className={shortcut ? 'cpk-shortcut' : primary ? 'small' : ''} onClick={() => {onOpen?.(); show(project)}}>
      {shortcut ? <><span><strong>ComfyUI</strong>
        <small>{tr('Scarica il pacchetto Windows. Prepara il modello in Genera.')}</small></span><ArrowRight aria-hidden="true"/></>
        : <><FileArchive size={17} aria-hidden="true"/>{tr('Prepara ComfyUI')}</>}
    </Button>
    {owner && owner === project && createPortal(
      <div {...boundary}><Panel key={owner} project={owner} selected={selected} port={port} close={() => show(undefined)}/></div>,
      document.body)}
  </>
}

import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {
  ArrowDown, ArrowRight, ArrowUp, ChartSpline, CheckCircle2, CircleAlert, CircleSlash, Clock3, Download, FolderOpen,
  History, ListMinus, Pause, Play, RefreshCw, ShieldCheck, SlidersHorizontal, Trash2, X,
} from 'lucide-react'
import {regional, tr, userLabel} from './i18n'
import {UseModel, usePreparation} from './continuity'
import {useAgentVisit} from './agents-guide/modelVisit'
import {api, change, confirmAction, date, formatBytes, go, notify, open, refresh, route, statusLabel, stopping, telemetry, useStateData} from './client'
import {Button, Dialog, Empty, Help, PageHead, SearchBox, Select, Tabs} from './ui'
import {PackageActions} from './Catalog'
import {engineOf} from './model-library/logic'
import {componentFile, componentGroup, fileTitle} from './model-library/component-files'
import {visionTransferEngine} from './setup/vision-live'
import {groupForTransfer} from './setup/plan'
import {useSetup} from './setup/service'
import {TrafficChart} from './TrafficChart'
import {downloadLists, filterDownloads, hasHistoryEntry, historySelection, transferHint} from './DownloadsHistory'
import type {DownloadSettings, Transfer} from './types'
import './Downloads.css'

function hasPartialFile(t: Transfer) {
  return t.state === 'error' && t.done > 0
}

function clearHistory(items: Transfer[], label: string) {
  const entries = historySelection(items)
  if (!entries.length || entries.length !== items.length) return
  const message = entries.length === 1
    ? tr('Rimuovere «{file}» dalla cronologia?', {file: fileTitle(items[0].meta)})
    : tr('Rimuovere {count} voci dalla cronologia?', {count: entries.length})
  const details = [
    message,
    tr('La rimozione dalla cronologia è definitiva.'),
    tr('I file restano sul PC. I download in corso e in pausa non cambiano.'),
    items.some(hasPartialFile) && tr('Ritrovi i file parziali nella coda, in «{section}».', {section:tr('File parziali da recuperare')}),
  ].filter(Boolean).join('\n')
  confirmAction(label, details, label, async () => {
    const {removed} = await change<{removed:number}>('download.clearHistory', {entries, consent:true})
    notify(removed ? 'Cronologia aggiornata. I file restano sul PC.' : 'La cronologia è già aggiornata.')
  })
}

function downloadRate(bytes: number, binary: boolean) {
  const rate = bytes / (binary ? 2**20 : 1e6)
  return rate.toLocaleString(regional(), {maximumSignificantDigits:3}) + (binary ? ' MiB/s' : ' MB/s')
}

function timeLeft(seconds: number) {
  const unit = seconds >= 3600 ? 'hour' : seconds >= 60 ? 'minute' : 'second'
  const duration = seconds / (unit === 'hour' ? 3600 : unit === 'minute' ? 60 : 1)
  const time = duration.toLocaleString(regional(), {style:'unit', unit, maximumFractionDigits:unit === 'hour' ? 1 : 0})
  return tr('Ancora {time} circa', {time})
}

export function TransferRow({item:t, history=false}: {item:Transfer; history?:boolean}) {
  const s = useStateData(), queue = s.downloads.waiting, position = queue.indexOf(t.id)
  const move = (up:boolean) => change('download.move',{id:t.id,up})
  const m = t.meta, done = t.state === 'done'
  const asset = componentFile(m)
  const vision = visionTransferEngine(t)
  const task = useSetup()
  const group = groupForTransfer(s, task, t)
  const destination = group || (asset === 'whisper' && t.state === 'removed' ? 'whisper' :
    asset ? componentGroup(asset, s.transfers) : m.code)
  const native = done && t.id === m.id && !m.external && !m.component && !m.blocked &&
    typeof m.file === 'string' && m.file.toLowerCase().endsWith('.gguf') && s.models.some(model => model.id === t.id)
  const portable = m.component === 'comfypack'
  const managed = portable || m.weightkit === true
  const checking = t.reason === 'Verifica integrità' && ['queued','checking'].includes(t.state)
  const active = ['queued','running'].includes(t.state) || (managed && t.state === 'checking') || checking
  const partial = hasPartialFile(t)
  const historyPartial = history && partial
  const forgetLabel = tr(historyPartial ? 'Nascondi dalla cronologia' : 'Rimuovi dalla cronologia')
  const resume = ['paused','error'].includes(t.state) || (!managed && t.state === 'cancelled')
  const packageReceipt = m.component === 'package' && m.origin === 'vendor' &&
    !m.external && !m.ticket && !m.weightkit && !m.blocked && m.id === t.id && m.bytes === t.size &&
    Number.isSafeInteger(t.updated) && t.updated > 0
  const packageCheck = s.profile.offline && packageReceipt && (t.state === 'paused' || t.state === 'error')
  // A paused file resumes independently. Return to the ordinary component
  // card, never to an approval dialog or a previously approved setup.
  const returnTarget = resume && (group ||
    (packageReceipt && destination && /^[a-z0-9-]+$/.test(destination) ? destination :
      m.component === 'cuda' && !m.blocked && m.id === t.id && m.bytes === t.size ? 'cuda' : undefined))
  const localCheck = packageCheck || managed || (!m.component && s.profile.offline && t.state !== 'cancelled')
  // Resume verifies a fully received model locally, even when online.
  // Global pause still permits ordinary network transfers. Stop blocks both.
  const pendingStop = stopping.use() > 0
  const checkBlocked = pendingStop || s.stopped || s.paused
  const completeModel = !m.component && t.size > 0 && t.done === t.size
  const resumeBlocked = pendingStop || s.profile.offline || s.stopped || (s.paused && (managed || completeModel))
  function resumeTransfer() {
    if (resumeBlocked || stopping.get()) return
    return change('download.resume',{id:t.id,consent:true})
  }
  function recheck() {
    if (checkBlocked || stopping.get()) return
    return packageCheck ?
      change('download.recheck',{project:s.project,chat:s.chat,profile:s.profile.id,id:t.id,updated:t.updated,consent:true},'Copia verificata') :
      change('download.recheck',{id:t.id,consent:true})
  }
  const reason = transferHint(t, !resumeBlocked)
  const progress = t.size ? Math.min(1, t.done / t.size) : 0
  // A paused or queued snapshot can still carry the previous network sample.
  const speed = t.state === 'running' && t.speed && t.speed > 0 && Number.isFinite(t.speed) ? t.speed : 0
  const eta = speed ? Math.ceil((t.size - t.done) / speed) : 0
  const Icon = done ? CheckCircle2 : t.state === 'error' ? CircleAlert : history ? CircleSlash :
    t.state === 'paused' ? Pause : t.state === 'checking' ? ShieldCheck : t.state === 'queued' ? Clock3 : Download
  const details = [m.file, m.repo, m.revision?.slice(0,8)].filter(Boolean).join(' · ')
  const info = [m.component ? tr('Componente') : m.container || 'GGUF',
    history && !partial && formatBytes(done ? t.size : t.done), history && date(t.updated)].filter(Boolean).join(' · ')
  function confirmCancel() {
    const title = tr(partial ? 'Elimina file parziale' : 'Annulla download')
    const name = fileTitle(m)
    const file = m.file && m.file !== name ? name+' · '+m.file : name
    const message = tr('File interessato · {file}', {file}) + '\n' + tr('Verrà eliminata solo la copia parziale.')
    confirmAction(title, message, title, ()=>change('download.cancel',{id:t.id}))
  }
  return <article className="transfer download-row" data-transfer-state={t.state} tabIndex={vision?-1:undefined}
    aria-label={vision?fileTitle(m):undefined}>
    <div className="download-main">
      <Icon aria-hidden size={18}/>
      <div className="download-name">
        <h3 title={details}>{fileTitle(m)}</h3>
        <small><span className="download-state">{statusLabel(t.state)}</span> · {info}</small>
        {!!reason && <small className="transfer-reason">{tr(reason)}</small>}
        {partial && <small>{tr('Dati conservati sul PC · {size}',{size:formatBytes(t.done)})}</small>}
      </div>
      <div className="download-actions">
        {position >= 0 && queue.length > 1 && <div className="inline">
          <span>#{position+1}</span>
          <Button className="icon" label={tr('Anticipa download')} disabled={position===0} onClick={()=>move(true)}><ArrowUp size={17}/></Button>
          <Button className="icon" label={tr('Posticipa download')} disabled={position===queue.length-1} onClick={()=>move(false)}><ArrowDown size={17}/></Button>
        </div>}
        {active && <Button onClick={()=>change('download.pause',{id:t.id})}><Pause size={16}/>{tr('Pausa')}</Button>}
        {resume && localCheck && <Button disabled={checkBlocked} aria-describedby={checkBlocked?'download-queue-notice':undefined}
          hint={checkBlocked ? undefined : tr('Controlla il file sul PC e recupera un trasferimento completo senza scaricarlo di nuovo.')}
          onClick={recheck}><ShieldCheck size={17}/>{tr('Verifica copia locale')}</Button>}
        {resume && !(localCheck && resumeBlocked) && <Button primary={t.state==='paused'} disabled={resumeBlocked}
          aria-describedby={resumeBlocked?'download-queue-notice':undefined}
          hint={!resumeBlocked && group ? tr('Il comando riguarda solo questo file. Per installare il gruppo, apri Componenti.') : undefined}
          onClick={resumeTransfer}>
          <Play size={16}/>{t.state==='paused'?tr(group?'Riprendi file':'Riprendi'):tr(group?'Riprova file':'Riprova')}
        </Button>}
        {!checking && (active || t.state==='paused' || partial) && <Button
          label={partial ? undefined : tr('Annulla download')} className={partial ? 'plain download-discard' : 'icon'}
          hint={partial && !history ? tr('Verrà eliminata solo la copia parziale.') : undefined}
          onClick={confirmCancel}>
          {partial ? <><Trash2 size={16}/>{tr('Elimina file parziale')}</> : <X size={17}/>}
        </Button>}
        {vision && <Button data-download-vision={t.id} onClick={()=>go('components','vision')}>
          {tr('Configura Visione locale')}<ArrowRight size={16} aria-hidden/>
        </Button>}
        {returnTarget && <Button className="plain small" data-download-setup={returnTarget}
          onClick={()=>go('components',returnTarget)}>{tr('Apri componenti')}<ArrowRight size={16} aria-hidden/></Button>}
        {done && m.component==='cuda' && <Button primary data-download-setup={group||'cuda'} onClick={()=>go('components',group||'cuda')}>{tr('Apri componenti')}</Button>}
        {(done || asset && t.state === 'removed') && m.component==='package' &&
          <Button primary data-download-setup={destination} onClick={()=>go('components',destination)}>{tr('Apri componenti')}</Button>}
        {(done || t.state==='cancelled') && portable && <Button onClick={()=>go('components','comfypack:'+t.id)}>{tr('Apri componenti')}</Button>}
        {done && (m.external || m.component==='package' || portable) && <PackageActions t={t} history={history && !asset}/>}
        {done && engineOf(t) && <Button onClick={()=>go('hub','installed:'+t.id)}>{tr('Vedi in Installati')}</Button>}
        {native && <>
          <Button data-guide="gguf-file" onClick={()=>api('download.folder',{id:t.id})}><FolderOpen size={17}/>{tr('Mostra file')}</Button>
          <UseModel id={t.id}/>
        </>}
        {history && <Button className="plain download-forget" data-download-forget={t.id} disabled={!hasHistoryEntry(t)}
          aria-describedby={!hasHistoryEntry(t)?'download-history-wait':'download-history-safety'}
          title={forgetLabel} label={forgetLabel} onClick={()=>clearHistory([t],forgetLabel)}>
          <ListMinus size={17}/>{forgetLabel}
        </Button>}
      </div>
    </div>
    {!history && <div className="download-progress">
      <progress aria-label={fileTitle(m)} max={1} value={t.size>0 || t.state!=='running' ? progress : undefined}/>
      <div className="download-values">
        {t.size>0 && <strong>{progress.toLocaleString(regional(),{style:'percent',minimumFractionDigits:1,maximumFractionDigits:1})}</strong>}
        <span>{formatBytes(t.done)}{t.size>0 && ' / '+formatBytes(t.size)}</span>
        {speed>0 && <span className="download-rate">{downloadRate(speed, !!s.downloads.settings?.binary)}</span>}
        {eta>0 && Number.isFinite(eta) && <span>{timeLeft(eta)}</span>}
      </div>
    </div>}
  </article>
}

const defaultLimits:DownloadSettings={parallel:1,mbps:0,binary:false,defer:false}
function TransferDialog({done}:{done:()=>void}){
 const s=useStateData(),[v,V]=useState<DownloadSettings>(s.downloads.settings||defaultLimits)
 return <Dialog title={tr("Impostazioni download")} onClose={done} submit={async()=>{
 await change('preferences',{key:'downloadSettings',value:v},'Limiti salvati');done()
 }} footer={<><Button onClick={()=>V(defaultLimits)}>{tr("Ripristina valori")}</Button><Button primary type="submit">{tr("Salva limiti")}</Button></>}>
 <div className="formgrid"><label>{tr("Download simultanei")}<Select label={tr("Download simultanei")} value={String(v.parallel)} items={['1','2','3','4']} onChange={n=>V({...v,parallel:+n})}/></label>
 <label>{tr("Unità velocità")}<Select label={tr("Unità velocità")} value={v.binary?'MiB/s':'MB/s'} items={['MB/s','MiB/s']} onChange={n=>V({...v,binary:n==='MiB/s'})}/></label></div>
 <label>{tr("Limite totale in")} {v.binary?'MiB/s':'MB/s'}<input type="number" min={0} step={1} max={10000} required value={v.mbps} onChange={e=>V({...v,mbps:+e.target.value})}/></label>
 <small>{tr("Usa 0 per scaricare senza limite. La banda è ripartita tra i trasferimenti attivi. Riducendo il numero di download, quelli già partiti possono completarsi.")}</small>
 <label className="check"><input type="checkbox" checked={v.defer} onChange={e=>V({...v,defer:e.target.checked})}/>{tr("Sospendi i download durante la generazione")}</label>
 <p className="muted">{tr("Dopo un riavvio le copie parziali rimangono in pausa. Scegli Riprendi per riattivarle.")}</p></Dialog>
}
function TransferGraph({range}:{range:string}){
 const sys=telemetry.use().at(-1),s=useStateData()
 const limits=s.downloads.settings||defaultLimits
 const current=s.transfers.reduce((n,t)=>n+(t.state==='running'?t.speed||0:0),0)
 return <TrafficChart key={range} range={range} binary={limits.binary} current={current} free={sys?.diskFree} formatBytes={formatBytes}/>
}

function EmptyHistory() {
  const s = useStateData()
  const trip = usePreparation()
  const agent = useAgentVisit()
  const profile = s.restored ? 'Copia ripristinata' : s.personalProfile ? 'Profilo personale' : 'Profilo standard'
  return <Empty icon={History} title={tr('Cronologia vuota')} action={
    <div className="download-empty-actions">
      {(!trip || trip.kind === 'routine') &&
        <Button data-download-models="" onClick={() => go('hub', 'installed')}>{tr('I miei modelli')} <ArrowRight size={16}/></Button>}
      {!agent && !trip && !s.restored &&
        <Button className="plain" data-download-profiles="" onClick={() => open('profiles')}>{tr('Cambia profilo')}</Button>}
    </div>
  }>
    <strong data-download-profile="">{tr(profile)} · <bdi>{userLabel(s.profile.name)}</bdi></strong><br/>
    {tr('Ogni profilo ha i suoi download. Svuotare la cronologia conserva i modelli installati.')}
  </Empty>
}

function revealHistory(section:HTMLElement|null) {
  if (!section) return
  // The sidebar layout already reserves the sticky title bar via root
  // scroll padding. Only add the missing inset for other window layouts.
  const header = document.querySelector('.shell > .topbar')
  const inset = Math.ceil(header?.getBoundingClientRect().height ?? 0)
  const rootStyle = getComputedStyle(document.documentElement)
  const reserved = Number.parseFloat(rootStyle.scrollPaddingTop) || 0
  const gap = Number.parseFloat(rootStyle.fontSize)
  section.style.scrollMarginBlockStart = Math.max(0,inset+gap-reserved)+'px'
  section.focus({preventScroll:true})
  section.scrollIntoView({block:'start',behavior:'instant'})
}

function HistoryWait({count}: {count:number}) {
  const [phase,setPhase] = useState<'waiting'|'ready'|'checking'|'retry'|'failed'>('waiting')
  useEffect(()=>{
    // Let the normal end-of-transfer snapshot arrive first. The timer only
    // reveals a button. It never polls, submits a selection or retries a file.
    const timer=window.setTimeout(()=>setPhase('ready'),500)
    return ()=>window.clearTimeout(timer)
  },[])
  async function read(button:HTMLButtonElement) {
    const region=button.closest<HTMLElement>('[data-download-history]')
    setPhase('checking')
    try {
      await refresh()
      setPhase('retry')
      // Keep keyboard focus near the user's selection when the notice
      // disappears. Never transfer focus to a newly enabled remove button.
      requestAnimationFrame(()=>{
        if(!button.isConnected && region?.isConnected && document.hasFocus() &&
          document.activeElement===document.body && !document.querySelector('dialog[open]'))
          region.focus({preventScroll:true})
      })
    } catch {setPhase('failed')}
  }
  const hint = phase==='failed' ? 'Aggiornamento della cronologia non riuscito. Riprova.' :
    phase==='checking' ? 'Aggiornamento della cronologia in corso…' :
    phase==='retry' ? 'Alcuni download sono ancora in attesa di conferma. Riprova tra poco.' :
    'Per rimuovere i risultati, attendi la conferma dei download o aggiorna la cronologia.'
  // Keep the description available without shifting the list during a
  // normal, short transition from a progress event to a confirmed receipt.
  if(phase==='waiting')return <span hidden id="download-history-wait">{tr(hint)}</span>
  return <div className="transfer-warning" data-history-wait={count}>
    <span id="download-history-wait" role={phase==='failed'?'alert':'status'} aria-atomic="true">
      <strong>{tr('Voci in attesa · {n}',{n:count})}</strong> {tr(hint)}
    </span>
    <Button className="small" data-history-refresh="" disabled={phase==='checking'}
      aria-describedby="download-history-wait" onClick={event=>read(event.currentTarget)}>
      <RefreshCw size={16} aria-hidden/>{tr('Aggiorna cronologia')}
    </Button>
  </div>
}

function DownloadHistory({items, hiddenPartials}: {items:Transfer[]; hiddenPartials:number}) {
  const section = useRef<HTMLElement>(null)
  const visit = route.use()
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [state, setState] = useState('')
  // Only an explicit navigation may replace filters or move focus. Progress
  // messages and subsequent snapshots must leave the current selection alone.
  useLayoutEffect(()=>{
    if (visit.view!=='downloads') return
    const errors = visit.target==='errors'
    if (errors ? !items.some(t=>t.state==='error') : visit.target!=='history') return
    setQuery(''); setType(''); setState(errors?'error':'')
    const frame = requestAnimationFrame(()=>revealHistory(section.current))
    return ()=>cancelAnimationFrame(frame)
  },[visit])
  const filtered = !!(query.trim() || type || state)
  const partialsOnly = state === 'partial'
  const shown = partialsOnly
    ? filterDownloads(items.filter(hasPartialFile),query,type,'')
    : filterDownloads(items,query,type,state)
  const waiting = shown.filter(t=>!hasHistoryEntry(t))
  const clearLabel = filtered ? tr('Rimuovi risultati') : tr('Svuota cronologia')
  function reset() {
    setType(''); setState(''); setQuery('')
    const root = section.current
    if (items.length) root?.querySelector<HTMLInputElement>('.download-filters input')?.focus()
    else root?.focus({preventScroll:true})
  }
  function revealPartials() {
    const list = document.querySelector<HTMLDetailsElement>('#download-partials')
    if (!list) return
    list.open = true
    revealHistory(list.querySelector('summary'))
  }
  return <section ref={section} className="panel download-list" id="download-history" data-download-history tabIndex={-1} aria-label={tr('Cronologia')}>
    <div className="download-heading">
      <div className="download-history-title">
        <h2 aria-live="polite" aria-atomic="true">{tr('Cronologia')} <span>{filtered ? shown.length+' / '+items.length : items.length}</span></h2>
        {(!!items.length || filtered) && <small id="download-history-safety">{tr('Rimuovere le voci dalla cronologia lascia i file sul PC.')}</small>}
      </div>
      {!!items.length && <Button data-download-clear disabled={!shown.length || !!waiting.length}
        aria-describedby={waiting.length?'download-history-wait':'download-history-safety'}
        onClick={()=>clearHistory(shown,clearLabel)}><ListMinus size={18}/>{clearLabel}</Button>}
    </div>
    {(!!items.length || filtered) && <div className="download-filters">
      <SearchBox value={query} onChange={setQuery} placeholder={tr('Cerca nei download')}/>
      <Select label={tr('Categoria download')} items={[
        ['',tr('Tutti i tipi')],['GGUF','GGUF'],['Pacchetti',tr('Pacchetti')],['Componenti',tr('Componenti')],
      ]} value={type} onChange={setType}/>
      <Select label={tr('Stato download')} items={[
        ['',tr('Tutti gli stati')],['done',tr('Completati')],['error',tr('Errori')],
        ['partial',tr('Download parziali')],['cancelled',statusLabel('cancelled')],['removed',statusLabel('removed')],
      ]} value={state} onChange={setState}/>
      {filtered && <Button className="plain" onClick={reset}><X size={15}/>{tr('Azzera filtri')}</Button>}
    </div>}
    {hiddenPartials > 0 && <Button className="plain download-recover" aria-controls="download-partials"
      onClick={revealPartials}><ArrowUp size={16} aria-hidden/>{tr('Mostra i file parziali nella coda · {n}', {n:hiddenPartials})}</Button>}
    {!!waiting.length && <HistoryWait key={JSON.stringify(waiting.map(t=>[t.id,t.state]))} count={waiting.length}/>}
    {shown.map(t=><TransferRow item={t} history key={t.id}/>)}
    {!shown.length && (items.length ? <small>{tr('Nessuna voce corrisponde ai filtri.')}</small> : <EmptyHistory/>)}
  </section>
}

export function Downloads() {
  const trip = usePreparation()
  const s = useStateData(), [range,setRange] = useState('5 min'), [edit,setEdit] = useState(false)
  const {queue, history, partials} = downloadLists(s.transfers,s.downloads.waiting)
  const visit = route.use()
  const focused = visit.target?.startsWith('vision:') ?
    s.transfers.find(t=>visit.target==='vision:'+t.id && visionTransferEngine(t)) : undefined
  // Cleared errors with no bytes have neither a history row nor a partial
  // file. Allow a targeted retry without putting them back in history.
  const hidden = focused?.state==='error' && !focused.done && focused.historyEntry===null
  useLayoutEffect(()=>{
    if(!focused || visit.view!=='downloads')return
    const frame=requestAnimationFrame(()=>{
      const link=document.querySelector('[data-download-vision="'+focused.id+'"]')
      const details=link?.closest('details')
      if(details)details.open=true
      revealHistory(link?.closest<HTMLElement>('.download-row')??null)
    })
    return ()=>cancelAnimationFrame(frame)
  },[visit])
  const failed = history.filter(t=>t.state==='error').length
  const queueNotice = stopping.use() > 0 ? 'Interruzione in corso' :
    s.stopped ? 'Arresto globale attivo. Riattiva la coda per proseguire.' :
    s.paused ? 'La coda è in pausa. Riattivala per proseguire.' :
    s.profile.offline ? 'Solo locale. Puoi verificare le copie complete senza scaricare dati.' : ''
  const limit = s.downloads.settings
  const advanced = s.profile.mode === 'advanced'
  // Pick a default once. Progress updates must not resize the queue or
  // move the history away from the user while they are reviewing it.
  const [chartOpen,setChartOpen] = useState(()=>queue.some(t=>t.state==='running'))
  const showChart = advanced && chartOpen
  return <>
    <PageHead title={tr('Download')}>
      <Button hint={tr('Impostazioni download')} onClick={()=>setEdit(true)}><SlidersHorizontal size={17}/>{tr('Limiti')}
        {!!limit?.mbps && <span data-total-limit>· {limit.mbps} {limit.binary?'MiB/s':'MB/s'}</span>}
      </Button>
      <Button data-guide="original-folder" onClick={()=>api('open.folder',{area:'models'})}><FolderOpen size={18}/>{tr('Apri cartella originale')}</Button>
      {(!trip||trip.kind==='routine') && <Button primary onClick={()=>go('hub',history.length?undefined:'installed')}>Model Hub<ArrowRight size={17}/></Button>}
    </PageHead>
    <div className="download-page">
      <div className={showChart?'download-grid with-graph':'download-grid'}>
          <section className="panel download-list" data-download-queue aria-label={tr('Coda download')}>
            <div className="download-heading">
              <h2>{tr('Coda download')} <span>{queue.length}</span></h2>
              {!queue.length && !failed && <small>{tr('Nessun download attivo')}</small>}
              <div className="download-tools">
                {advanced && <Button className="plain" aria-expanded={showChart} aria-controls={showChart?'download-chart':undefined}
                  onClick={()=>setChartOpen(value=>!value)}>
                  <ChartSpline size={17} aria-hidden/>{tr(showChart?'Nascondi grafico':'Mostra grafico')}
                </Button>}
                {!!queue.length && !!history.length && <Button className="small" data-download-jump aria-controls="download-history"
                  onClick={()=>revealHistory(document.getElementById('download-history'))}>
                  <History size={16}/>{tr('Cronologia')} · {history.length}<ArrowDown size={15}/></Button>}
              </div>
            </div>
            {!!failed && <div className="transfer-warning">
              <span><CircleAlert aria-hidden size={18}/>{tr('Download da controllare · {n}',{n:failed})}</span>
              <Button data-download-errors className="small" aria-controls="download-history"
                onClick={()=>go('downloads','errors')}>{tr('Mostra errori')} <ArrowDown size={16}/></Button>
            </div>}
            {queueNotice && <small id="download-queue-notice" role="status">{tr(queueNotice)}</small>}
            {queue.map(t=><TransferRow item={t} key={t.id}/>)}
            {hidden && focused && <TransferRow item={focused}/>}
            {!!partials.length && <details id="download-partials" className="download-partials">
              <summary>{tr('File parziali da recuperare')} · {partials.length}</summary>
              {partials.map(t=><TransferRow item={t} key={t.id}/>)}
            </details>}
          </section>
        {showChart && <aside id="download-chart" className="panel download-network" aria-label={tr('Velocità di rete')}>
          <div className="download-heading">
            <h2>{tr('Velocità di rete')} <Help topic={tr('Download')} text={tr('Le barre indicano i dati ricevuti e la linea le scritture confermate. La velocità è in tempo reale. Il grafico aggiunge solo intervalli completi e mantiene una scala non lineare stabile anche durante i picchi.')}/></h2>
            <Tabs items={['1 min','5 min','15 min']} value={range} onChange={setRange}/>
          </div>
          <TransferGraph range={range}/>
        </aside>}
        <DownloadHistory key={s.profile.id} items={history} hiddenPartials={partials.length}/>
      </div>
    </div>
    {edit && <TransferDialog done={()=>setEdit(false)}/>}
  </>
}

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, Box, Check, ChevronRight, Cpu, Eye, FileBox, FolderOpen, Mic, RefreshCw, ShieldCheck, Star, Volume2 } from 'lucide-react'
import { api, change, favorite, formatBytes, go, notify, open, refresh, route, snapshot, stopping, useStateData } from '../client'
import { tr, userLabel } from '../i18n'
import { openPersonalProfile } from '../ProfileSwitcher'
import { Button, Empty, Row, SearchBox } from '../ui'
import { PackageActions } from '../Catalog'
import { UseModel, usePreparation } from '../continuity'
import { useAgentVisit } from '../agents-guide/modelVisit'
import { useManaged, type Managed } from '../managed/useManaged'
import { followBasalt } from '../noca/SetupReturn'
import { MemoryButton, useResidents } from '../model-memory'
import { RemoveModelButton } from '../model-memory/RemoveModel'
import { useVerification } from './useVerification'
import { checkedInventory, currentInventory, engineOf, library, isVisionFile, matchesModel, visionRepairs,
  type Entry, type Inventory } from './logic'
import { rememberCheck, resolvedFiles, sameLibrary, useInventory } from './checks'
import RestorePackage from './RestorePackage'
import { OmniRuntime } from './OmniRuntime'
import { AudioFile, AudioParts } from './AudioFile'
import { audioParent, componentGroup, remainingAudio, removedComponents } from './component-files'
import './style.css'

const roles = {
  chat: 'Chat locale', engine: 'Servizio locale', general: 'Descrivi l’immagine', hud: 'Rileva icone e indicatori',
  voice: 'Voce locale', memory: 'Memoria', studio: 'Genera', file: 'Solo file', recover: 'Da recuperare',
}
const icons = { chat: Box, engine: Cpu, general: Eye, hud: Eye, voice: Mic, memory: Box, studio: Box, file: FileBox, recover: RefreshCw }

function role(item: Entry, managed: boolean) {
  if (item.missing) return tr('File non raggiungibile')
  if (item.unchecked) return tr('File non controllato')
  if (item.vision) return tr('Chat e visione')
  if (item.qwenReceipt) return tr('Chat locale') + ' · ' + tr('Da verificare')
  if (item.kind === 'general' && item.qwenPair !== 'paired') return tr('Da verificare')
  if (item.kind === 'voice') {
    const purpose = tr(item.meta?.code === 'voice-kit' ? 'Lettura a voce alta' : 'Dettatura')
    const state = item.audio?.some(part => part.issue === 'unchecked') ? 'Da verificare' :
      item.audio?.some(part => part.issue === 'missing') ? 'Installazione parziale' : ''
    return state ? purpose + ' · ' + tr(state) : purpose
  }
  return tr(roles[managed ? 'chat' : item.kind])
}

function QwenFiles({entry, restore}: {entry: Entry; restore?: boolean}) {
  const pair = entry.qwenPair
  if (!pair) return null
  if (pair === 'paired') return <>
    <Button primary={entry.kind === 'general'} onClick={() => go('desktop', 'vision:general')}>
      <Eye size={17} aria-hidden/>{tr('Descrivi l’immagine')}
    </Button>
    {entry.kind === 'general' && <p>{tr('Apri Visione locale per controllare i componenti e scegliere una sola immagine da analizzare.')}</p>}
  </>
  const setup = pair === 'needsProjector' || pair === 'needsModel'
  return <>
    <small>{tr(pair === 'needsProjector' || restore ?
      'La chat è disponibile. Per le immagini serve anche il file mmproj di Qwen3-VL.' : pair === 'needsModel' ?
        'Per usare il file mmproj serve il modello Qwen3-VL della stessa revisione.' :
        'Per Qwen3-VL verifica che il GGUF e il file mmproj siano della stessa revisione.')}</small>
    <Button primary={entry.kind === 'general'} data-qwen-pair={restore ? 'restore' : pair}
      onClick={() => setup ? go('components', 'vision') : go('desktop', 'vision:general')}>
      {tr(setup ? 'Configura Visione locale' : restore ? 'Ripristina in Visione locale' : 'Verifica i componenti di visione')}
      <ArrowRight size={17} aria-hidden/>
    </Button>
  </>
}

function ExtraFile({entry, managed, active, manager}: {entry: Entry; managed: boolean; active: boolean; manager: Managed}) {
  const s = useStateData()
  const t = entry.transfer!
  const engine = engineOf(t)
  // A slow or failed check of an installed engine must not offer a manual server by default.
  const checking = engine === 'Basalt' && !!manager.scope && (manager.reading || manager.stale || !manager.status)
  const install = engine === 'Basalt' && s.managedInstalled === false && !s.managedBusy && !manager.scope && !active
  return <>
    {checking ? <>
      <p role="status">{tr(manager.reading ? 'Verifica in corso…' : manager.error || 'Basalt non è disponibile in questo profilo.')}</p>
      {!manager.reading && <Button onClick={manager.read}>{tr('Riprova')}</Button>}
    </> : install ? <>
      <p>{tr('Il modello è scaricato. Installa Basalt in Componenti, poi seleziona il modello in Connessioni.')}</p>
      <div className="actions wrap">
        <Button primary data-install-engine="basalt" onClick={() => go('components', 'basalt')}>
          {tr('Installa Basalt')} <ArrowRight size={18} aria-hidden/>
        </Button>
        <Button data-connect-engine="Basalt" onClick={() => go('connections', 'Basalt')}>
          {tr('Configura server manuale')}
        </Button>
      </div>
    </> : engine && (active ?
      <Button primary onClick={() => go('chat')}>{tr('Apri chat')} <ArrowRight size={18}/></Button> :
      <Button primary data-connect-engine={engine} onClick={() => managed ? followBasalt('connections','managed:'+t.id) : go('connections',engine)}>
        {managed ? tr('Apri Basalt con questo modello') : tr('Configura {engine}', {engine})} <ArrowRight size={18}/>
      </Button>)}
    {engine && !checking && !install && <p>{managed ? tr('Controlla la memoria e collega il modello alla chat in Basalt.') :
      tr('Per usare questo file avvia il servizio {engine} e collega il nome del modello configurato nel server.', {engine})}</p>}
    {entry.kind === 'general' && <QwenFiles entry={entry}/>}
    {entry.kind === 'hud' && <OmniRuntime components={() => go('components', 'omnivision')}
      vision={() => go('desktop', 'vision:hud')}/>}
    {entry.kind === 'voice' && <AudioFile key={t.id} weight={t} parts={entry.audio || []}/>}
    {entry.kind === 'memory' && <div className="actions wrap">
      <Button primary onClick={() => go('components', 'recall-e5')}>{tr('Componenti')} <ArrowRight size={18}/></Button>
      <RemoveModelButton transfer={t}/>
    </div>}
    {entry.kind === 'studio' && <Button primary onClick={() => go('studio', 'generation')}>{tr('Genera')} <ArrowRight size={18}/></Button>}
    {entry.kind === 'file' && <p>{tr('File per un altro programma o parte di un modello. Non si può usare da solo nella chat.')}</p>}
    {t.meta.external && <PackageActions t={t} hideSetup/>}
  </>
}

type Props = {pick: () => Promise<void>; recommended: () => void}
export default function ModelLibrary({pick, recommended}: Props) {
  const s = useStateData()
  const page = route.use()
  const assignment = useAgentVisit()
  const trip = usePreparation() ?? assignment
  const canSwitch = !trip && !s.restored
  const manager = useManaged(!trip)
  const {rows: residents} = useResidents(manager)
  const status = manager.stale ? undefined : manager.status
  const [query, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  function search(text: string) {
    // A new search always includes the full profile, even if a different
    // category was previously selected.
    setSearch(text)
    setFilter('all')
  }
  const [selected, select] = useState(page.target?.startsWith('installed:') ? page.target.slice(10) : '')
  const heading = useRef<HTMLHeadingElement>(null)
  const [reveal, requestReveal] = useState<{id: string; button: HTMLButtonElement | undefined}>()
  const [backTo, setBackTo] = useState('')
  const inventory = useInventory(s)
  const checking = useRef(0)
  useEffect(() => () => { checking.current++ }, [])
  const halt = stopping.use()
  const profileBlocked = s.personalCount === 1 && (s.paused || s.stopped || !!halt)
  const entries = library(s, inventory)
  const elsewhere = canSwitch && !s.personalProfile && !!s.personalCount
  const managed = (item: Entry) => item.format === 'Basalt' && item.kind === 'engine' &&
    !!status?.choices.some(choice => choice.id === item.id && choice.bytes === item.bytes)
  const active = s.connection?.active && !trip ? s.connection.managed && status?.attached ? status.selected : '' : s.settings.model
  const matches = entries.filter(entry => matchesModel(entry, query, role(entry, managed(entry))))
  const categories = [
    {id:'all', title:'Tutti', files:matches},
    {id:'chat', title:'Chat', files:matches.filter(entry=>entry.kind==='chat'||entry.kind==='engine')},
    {id:'vision', title:'Visione', files:matches.filter(isVisionFile)},
    {id:'voice', title:'Voce locale', files:matches.filter(entry=>entry.kind==='voice')},
    {id:'loaded', title:'In memoria', files:matches.filter(entry=>residents.some(row=>row.id === entry.id))},
  ].filter(group=>group.id==='all' || group.files.length && group.files.length < matches.length)
  const category = categories.find(group=>group.id===filter) ?? categories[0]
  const items = category.files
  useEffect(()=>{ if(category.id !== filter)setFilter('all') },[category.id,filter])
  const chosen = items.find(item => item.id === selected) ?? items.find(item => item.id === active) ?? items[0]
  const model = chosen?.model
  const verification = useVerification(s, chosen?.missing || chosen?.unchecked ? undefined : model)
  const repairs = trip ? [] : visionRepairs(s, inventory)
  const removed = repairs.filter(entry => entry.removed && matchesModel(entry, query, tr(roles[entry.kind])))
  const repair = repairs.find(entry => entry.id === chosen?.id && !entry.removed)
  const audioVisible = !trip && (category.id === 'all' || category.id === 'voice')
  const support = audioVisible && !query.trim() ? remainingAudio(s.transfers, entries, inventory) : []
  const removedFiles = audioVisible ? removedComponents(s.transfers).filter(({group,name}) =>
    (category.id === 'all' || group !== 'recall-e5') && name.toLowerCase().includes(query.trim().toLowerCase())) : []
  const alternate = elsewhere && <Button primary={!items.length} className={items.length ? 'small plain' : ''}
    disabled={profileBlocked} hint={profileBlocked ? tr(s.stopped || halt ? 'Arresto globale attivo' : 'Riattiva coda') : undefined}
    data-open-personal="" onClick={s.personalCount === 1 ? openPersonalProfile : () => open('profiles')}>
    {tr(s.personalCount === 1 ? 'Apri profilo personale' : 'Scegli un profilo')} <ArrowRight size={17} aria-hidden/>
  </Button>
  const live = () => page === route.get() && sameLibrary(s, snapshot.get()) &&
    snapshot.get()?.project === s.project && snapshot.get()?.chat === s.chat
  function showDetails(id: string, button?: HTMLButtonElement) {
    select(id)
    requestReveal({id, button})
  }
  // Clearing a filter may need to mount the heading again, even for the
  // same selection. Schedule focus after React commits that render.
  useEffect(() => {
    if (!reveal) return
    const {id, button} = reveal
    const frame = requestAnimationFrame(() => {
      const title = heading.current
      const panel = title?.closest('aside')
      const list = panel?.previousElementSibling
      if (!title || !panel || !list || panel.dataset.modelId !== id || !live() || document.querySelector('dialog[open]')) return
      if (button && (!button.isConnected || button.getAttribute('aria-pressed') !== 'true' ||
        (document.activeElement !== button && document.activeElement !== document.body))) return
      // Only scroll when the details are stacked below the list.
      if (panel.getBoundingClientRect().top < list.getBoundingClientRect().bottom) {
        setBackTo('')
        return
      }
      setBackTo(id)
      title.focus({preventScroll: true})
      if (document.activeElement === title) panel.scrollIntoView({block: 'start', inline: 'nearest'})
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal])
  useEffect(() => {
    if (!page.target?.startsWith('installed:')) return
    search('')
    showDetails(page.target.slice(10))
  }, [page])
  function returnToList() {
    const row = heading.current?.closest('.model-library')?.querySelector<HTMLButtonElement>('.modelitem button.grow[aria-pressed="true"]')
    if (!row) return
    row.focus({preventScroll: true})
    if (document.activeElement === row) row.scrollIntoView({block: 'center', inline: 'nearest'})
  }
  async function check() {
    const before = snapshot.get()
    if (!before || !live()) return
    const attempt = ++checking.current
    verification.clear()
    const report = checkedInventory(before, await api<Inventory>('model.inventory'))
    if (!live() || attempt !== checking.current) return
    await refresh()
    if (!live() || attempt !== checking.current) return
    const state = snapshot.get()!
    const result = currentInventory(state, report)
    rememberCheck(state, report)
    search('')
    const selectedIssue = result.missing.includes(selected) || result.unchecked?.includes(selected) ||
      result.recoverable.some(t => t.id === selected)
    const next = selectedIssue ? selected : result.recoverable[0]?.id || result.missing[0] || result.unchecked?.[0]
    if (next) select(audioParent(next, library(snapshot.get()!, result)))
    await manager.read()
  }
  async function recover(t: TransferInfo, registered = false) {
    const result = await change<{id: string}>('model.recover', {id: t.id, updated: t.updated, consent: true,
      ...(registered ? {registered:true, profile:s.profile.id} : {})})
    if (!live()) return
    if (result?.id !== t.id) throw Error('Elenco cambiato. Aggiorna i file locali e riprova.')
    // Completing a Qwen receipt can unlock restoration of a missing projector.
    if (registered) await check()
    else resolvedFiles(s, [t.id])
    if (!live()) return
    verification.recovered(t.id)
    select(t.id)
    search('')
    notify('Modello recuperato senza scaricarlo di nuovo.')
    if (!registered) await manager.read()
  }
  async function restored(id: string) {
    if (!live()) return
    resolvedFiles(s, [id])
    select(id)
    notify('Modello recuperato senza scaricarlo di nuovo.')
    await manager.read()
  }
  return <div className="twocol hub model-library">
    <section className="panel column">
      <div className="inline spread wrap library-profile">
        <div><h2 data-library-count="">{tr('Voci in libreria')} · {items.length === entries.length ?
          entries.length : items.length + ' / ' + entries.length}</h2>
          <small>{tr(s.restored?'Copia ripristinata':s.personalProfile?'Profilo personale':'Profilo standard')} · <bdi>{userLabel(s.profile.name)}</bdi></small></div>
        <div className="actions wrap">
          {canSwitch && <Button className="small plain" onClick={() => open('profiles')}>{tr('Cambia profilo')}</Button>}
          <Button className="small" data-model-check="" onClick={check} disabled={s.stopped}>
            <RefreshCw size={16}/> {tr('Controlla i file locali')}
          </Button>
        </div>
        {s.restored ? <small className="library-hint">{tr('Questa copia ripristinata usa soltanto il suo profilo.')}</small> :
          elsewhere && !!items.length && s.personalCount === 1 ?
            <div className="library-hint inline spread wrap"><small>{tr('Ogni profilo ha la sua libreria.')}</small>{alternate}</div> :
          (!elsewhere || !!items.length) && !s.stopped && !inventory && <small className="library-hint">{canSwitch ?
            tr('Manca un modello? Controlla i file locali o cambia profilo.') :
            tr('Manca un modello? Controlla i file locali di questo profilo.')}</small>}
      </div>
      {inventory && <small role="status" data-library-report="">{tr('File recuperabili · {count} / Non raggiungibili · {missing}', {
        count: inventory.recoverable.length, missing: inventory.missing.length,
      })}{!!inventory.unchecked?.length && ' / ' + tr('Non controllati · {count}', {count: inventory.unchecked.length})}</small>}
      <div className="library-search">
        <SearchBox placeholder={tr('Cerca modelli…')} value={query} onChange={search}/>
        {categories.length>1&&<div className="library-filters" role="group" aria-label={tr('Filtra i file installati')}>
          {categories.map(group=><Button key={group.id} data-library-filter={group.id}
            aria-pressed={category.id===group.id} className="plain small" onClick={()=>setFilter(group.id)}>
            {tr(group.title)} <span>{group.files.length}</span>
          </Button>)}
        </div>}
      </div>
      {!!removed.length && <div className="library-vision-repairs inline wrap">
        <small>{tr('File di visione rimossi')}</small>
        {removed.map(entry => <Button key={entry.id} className="small plain" data-vision-repair={entry.kind}
          label={tr('Verifica {name} in Visione locale', {name: entry.name})}
          onClick={() => go('desktop', 'vision:' + entry.kind)}>
          <bdi>{entry.name}</bdi> <ArrowRight size={16} aria-hidden/>
        </Button>)}
      </div>}
      {!!removedFiles.length && <div className="library-vision-repairs inline wrap">
        <small>{tr('Modelli rimossi')}</small>
        {removedFiles.map(({group,name}) => <Button key={group} className="small plain" data-restore-component={group}
          label={tr('Apri {name} in Componenti', {name})} onClick={() => go('components', group)}>
          <bdi>{name}</bdi> <ArrowRight size={16} aria-hidden/>
        </Button>)}
      </div>}
      {!!support.length && <AudioParts parts={support}/>}
      <div className="list">
        {items.map(item => {
          const Icon = item.kind === 'voice' && item.meta?.code === 'voice-kit' ? Volume2 : icons[item.kind]
          const current = item.id === active && !item.missing && !item.unchecked && item.kind !== 'recover'
          const loaded = residents.some(row=>row.id === item.id)
          return <div className={'modelitem ' + (chosen?.id === item.id ? 'active' : '')} key={item.id}>
            <Button className="plain grow" aria-pressed={chosen?.id === item.id} onClick={e => showDetails(item.id, e.currentTarget)}>
              <Icon size={20} aria-hidden/><span><strong><bdi>{item.name}</bdi></strong>
                <small>{item.kind === 'hud' && 'HUD · '}{role(item, managed(item))} · {item.format} · {formatBytes(item.bytes)}</small>
                {(current || loaded) && <small className="library-current"><Check size={14} aria-hidden/>
                  {[current && tr('Selezionato'), loaded && tr('In memoria')].filter(Boolean).join(' · ')}
                </small>}
              </span>
              <ChevronRight className="library-direction" size={18} aria-hidden="true"/>
            </Button>
            {item.model && <Button className="icon" label={tr('Preferito')}
              aria-pressed={!!s.favorites?.includes(item.id)} onClick={() => favorite(item.id)}>
              <Star fill={s.favorites?.includes(item.id) ? 'currentColor' : 'none'}/>
            </Button>}
          </div>
        })}
        {!items.length && elsewhere ?
          <Empty icon={Box} title={tr(query ? 'Nessun modello corrispondente' : 'Il profilo standard non ha modelli')} action={
            <div className="actions wrap library-alternate">
              {alternate}
              {query ? <Button className="plain" onClick={() => search('')}>{tr('Pulisci ricerca')}</Button> :
                <Button className="plain" onClick={recommended}>{tr('Vedi i consigliati')}</Button>}
            </div>}>
            {tr('Hai già scaricato modelli in un altro profilo? Aprilo per usarli senza scaricarli di nuovo.')}
          </Empty> :
         !items.length && <Empty icon={Box} title={query ? tr('Nessun modello corrispondente') : tr('Nessun modello installato')}
          action={query ? <Button onClick={() => search('')}>{tr('Pulisci ricerca')}</Button> :
            <Button onClick={recommended}>{tr('Vedi i consigliati')}</Button>}/>}
      </div>
    </section>
    <aside className="panel column detail" data-model-id={chosen?.id}>
      {chosen ? <>
        {backTo === chosen.id ? <div className="inline spread wrap">
          <small>{role(chosen, managed(chosen))}</small>
          <Button className="small plain" data-library-back="" onClick={returnToList}>
            <ArrowUp size={16} aria-hidden/>{tr('Elenco modelli')}
          </Button>
        </div> : <small>{role(chosen, managed(chosen))}</small>}
        <h2 ref={heading} tabIndex={-1}><bdi>{chosen.name}</bdi></h2>
        {!trip && <MemoryButton manager={manager} modelId={chosen.id}/>}
        {chosen.kind === 'studio' && <small>{tr('Il controllo riguarda la copia in EDEN. I file esportati in ComfyUI restano esclusi.')}</small>}
        {chosen.unchecked ? <>
          <p>{tr('Impossibile controllare questa registrazione. Riprova al termine dei download.')}</p>
          <Button onClick={check} disabled={s.stopped}>{tr('Controlla i file locali')}</Button>
        </> : chosen.missingSecondary ? <>
          <p>{tr('Questo GGUF usa la seconda cartella. Ricollega il disco e controlla di nuovo i file locali.')}</p>
          <p>{tr('Se il disco non è disponibile, in Archiviazione scegli «{action}». EDEN verificherà tutti gli originali prima di cambiare cartella.',
            {action: tr('Torna agli originali…')})}</p>
          <Button primary onClick={() => go('storage')}>{tr('Archiviazione')} <ArrowRight size={18}/></Button>
        </> : !trip && chosen.canRestorePackage && chosen.transfer ?
          <RestorePackage key={chosen.id + ':' + chosen.transfer.updated} transfer={chosen.transfer} restored={restored}/>
        : repair ? <>
          <p>{tr('Il file manca. In Visione locale puoi verificare il download prima di confermarlo.')}</p>
          <Button primary data-vision-repair={repair.kind} onClick={() => go('desktop', 'vision:' + repair.kind)}>
            {tr('Apri Visione locale')} <ArrowRight size={18} aria-hidden/>
          </Button>
        </> : chosen.missing ? <>
          {chosen.kind === 'engine' ?
            <p>{tr('Il file è incompleto o non accessibile. Controlla la cartella e verifica di nuovo i file locali.')}</p> :
          ['memory', 'voice', 'studio'].includes(chosen.kind) ?
            <p>{tr('La copia in EDEN è assente, incompleta o non accessibile.')}</p> :
            <p>{tr('Ricollega il disco e controlla di nuovo i file locali.')}</p>}
          {!trip && (chosen.kind === 'voice' || chosen.kind === 'memory') && <>
            <small>{tr('In Componenti puoi importare la cartella o scaricare solo i file mancanti.')}</small>
            <Button primary data-restore-component={chosen.meta?.code}
              onClick={() => go('components', componentGroup(chosen.meta!.code!, s.transfers))}>
              {tr('Apri componenti')} <ArrowRight size={18}/>
            </Button>
          </>}
          {!trip && chosen.kind === 'studio' &&
            <Button primary onClick={() => go('studio', 'generation')}>{tr('Genera')} <ArrowRight size={18}/></Button>}
          {(model || chosen.kind === 'recover') && chosen.format === 'GGUF' && !chosen.meta?.external &&
            <Button primary onClick={pick}>{tr('Seleziona il GGUF originale')}</Button>}
          <Button onClick={() => go('storage')}>{tr('Archiviazione')} <ArrowRight size={18}/></Button>
        </> : chosen.kind === 'recover' ? <>
          <p>{tr('EDEN verifica il file del download in questo profilo. Se è completo, lo aggiunge alla libreria senza usare la rete.')}</p>
          {chosen.recoverable && chosen.transfer ?
            <Button primary disabled={s.stopped} onClick={() => recover(chosen.transfer!)}>{tr('Verifica e recupera')}</Button> :
            <Button primary disabled={s.stopped} onClick={check}>{tr('Cerca la copia locale')}</Button>}
        </> : model ? <>
          {!trip && s.connection?.active && <small>{tr('Scegliendo un GGUF scolleghi la chat da {name}.', {name: s.connection.engine})}</small>}
          <UseModel id={model.id} current={active === model.id} detail/>
          {!trip && (chosen.qwenReceipt ? <>
            <small>{tr(inventory && !chosen.recoverable ?
              'Non è stato possibile verificare la copia di Qwen3-VL. Controlla i download e riprova.' :
              'La chat resta disponibile. Verifica il file di Qwen3-VL per completare il controllo locale senza riscaricarlo.')}</small>
            <Button data-qwen-receipt={chosen.recoverable ? 'recover' : 'check'}
              disabled={s.stopped || s.paused} onClick={() => chosen.recoverable ? recover(chosen.qwenReceipt!, true) : check()}>
              <ShieldCheck size={17} aria-hidden/>{tr(chosen.recoverable ? 'Verifica e recupera' : 'Controlla i file locali')}
            </Button>
          </> : chosen.qwenPair && <QwenFiles entry={chosen} restore={repairs.some(entry => entry.kind === 'general')}/>)}
          <div className="actions wrap">
            {chosen.transfer?.meta.file?.toLowerCase().endsWith('.gguf') &&
              <Button data-guide="gguf-file" onClick={() => api('download.folder', {id: model.id})}>
                <FolderOpen size={17}/>{tr('Mostra file')}
              </Button>}
            {(trip || !chosen.qwenReceipt) && verification.button}
            {!trip && <RemoveModelButton model={model}/>}
          </div>
        </> : trip ? <p>{tr('Questo file non è un GGUF per la chat.')}</p> :
          <ExtraFile entry={chosen} managed={managed(chosen)} active={chosen.id === active} manager={manager}/>}
        {!trip && chosen.audio && (chosen.missing || chosen.unchecked) && <AudioParts parts={chosen.audio}/>}
        {!trip && chosen.audio?.some(part => part.issue) && <div className="inline wrap">
          <small>{tr('Hai già ripristinato il file?')}</small>
          <Button className="small" data-audio-recheck="" disabled={s.stopped} onClick={check}>
            <RefreshCw size={16} aria-hidden/>{tr('Controlla i file locali')}
          </Button>
        </div>}
        <div className="rows">
          <Row label={tr('Formato')}>{chosen.format}{chosen.meta?.quant && ' · ' + chosen.meta.quant}</Row>
          <Row label={tr('Dimensione')}>{formatBytes(chosen.bytes)}</Row>
          <Row label={tr('Origine')}>{model?.source === 'Importazione locale' ? tr('Importazione locale') :
            chosen.meta?.repo || model?.source || tr('File locale')}</Row>
          <Row label={tr('Licenza')}>{chosen.meta?.license || tr('Verifica alla fonte')}</Row>
        </div>
        <details key={chosen.id}><summary>{tr('Integrità e revisione')}</summary>
          {chosen.meta && <p className="mono">{chosen.meta.file} · {chosen.meta.revision}</p>}
          <p className="mono">SHA-256 · {chosen.id}</p>
        </details>
      </> : <>
        {elsewhere ? <>
          <h2>{tr('Profilo di avvio')}</h2>
          <p>{tr('Per ritrovare i modelli ogni volta, scegli il profilo che li contiene e premi «Usa all’avvio».')}</p>
          <div className="actions wrap"><Button onClick={()=>open('profiles')}>{tr('Imposta profilo di avvio')}</Button></div>
        </> : <>
          <h2>{tr('File locali')}</h2>
          <p>{tr('Puoi importare un singolo GGUF compatibile. Le voci esterne non verificate non vengono eseguite.')}</p>
        </>}
      </>}
    </aside>
  </div>
}

type TransferInfo = {id: string; updated: number}

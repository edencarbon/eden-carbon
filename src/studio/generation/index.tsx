import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowRight, Clapperboard, Dices, Image, ShieldCheck, SlidersHorizontal, X } from 'lucide-react'
import { initialText } from '../../launch/open'
import { useSetupSource } from '../../continuity'
import { continuity, generationExit, mediaCard, recoverMedia } from '../../continuity/session'
import { api, formatBytes, go, notify, open, route, useStateData } from '../../client'
import { regional, tr } from '../../i18n'
import { useFfmpeg } from '../useFfmpeg'
import { Button, Dialog, Select } from '../../ui'
import { generating } from './handoff'
import { errorText, Session } from './session'
import { dimension, draft, forbidden, length, modelBytes, randomSeed, validate } from './recipe'
import type { Catalog, Draft, Recipe, Stage } from './recipe'
import { Starter } from './Starter'
import WeightKit from '../weightkit'
import { PortableLaunch, PortableStatus, usePortable } from './Portable'
import { Review, Setup, duration } from './Review'
import { Output, Placeholder } from './Preview'
import './generation.css'

const phases: Record<Stage, string> = {
  choose: 'Scegli la cartella models',
  hash: 'Verifica dei file del modello',
  inspect: 'Verifica dei nodi ComfyUI',
  submit: 'Invio a ComfyUI',
  queue: 'Attesa del risultato di ComfyUI',
  frames: 'Lettura dei fotogrammi',
  save: 'Esportazione in corso',
  open: 'Preparazione anteprima',
}
function Pending({ session, managed }: { session: Session; managed: boolean }) {
  const { job } = session.get()
  if (!job) return null
  const p = job.progress
  const percentage = p && p.total > 0 ? Math.min(100, Math.floor(p.done * 100 / p.total)) : undefined
  const initial = job.method === 'save' ? 'Salvataggio in corso' :
    job.method === 'run' ? 'Verifica dei nodi ComfyUI' :
    managed ? 'Verifica dei file del modello' : 'Scegli la cartella models'
  const phase = job.cancelling ? 'Interruzione in corso' : p && p.stage !== 'choose' ? phases[p.stage] : initial
  return <div className="gen-pending">
    <div role="status">{tr(phase)}{percentage !== undefined && !job.cancelling && <b>{percentage}%</b>}</div>
    <progress max={100} value={percentage} aria-label={tr(phase)}/>
    <Button className="small" disabled={job.cancelling} onClick={session.cancel}><X size={15}/>{tr('Annulla')}</Button>
    <small>{tr(job.method === 'run' ? 'Se annulli, EDEN prova a fermare solo questo lavoro. Controlla la coda in ComfyUI.' :
      'Se è aperta una finestra di Windows, chiudila per continuare.')}</small>
  </div>
}
function Warning({ message }: { message: string }) {
  return <div className="gen-warning" role="alert">
    <strong>{tr('Operazione non riuscita')}</strong>
    <p>{tr(message)}</p>
  </div>
}

function Prompt({ value, change, video, negative = false }: {
  value: string; change: (value: string) => void; video: boolean; negative?: boolean
}) {
  const max = negative ? 350 : 700
  const count = length(value)
  const countId = useId()
  const label = tr(negative ? 'Prompt negativo' : video
    ? 'Descrivi la scena e il movimento del soggetto o della camera.'
    : 'Descrivi il soggetto, la luce e lo stile dell’immagine.')
  const hint = negative ? 'Elementi da evitare, se presenti' : video ?
    'Una barca di carta scivola sulla superficie di un lago al tramonto. La camera la segue.' :
    'Una casa di vetro immersa nella nebbia, luce soffusa del mattino, fotografia analogica'
  return <label className="gen-prompt">
    <span className={negative ? undefined : 'gen-title'}>
      {label}<small id={countId}>{count} / {max}</small>
    </span>
    <textarea rows={negative ? 2 : 4} dir="auto" spellCheck={false} autoComplete="off" maxLength={max * 2}
      value={value} aria-label={label} aria-describedby={countId} aria-invalid={count > max} placeholder={tr(hint)}
      onChange={event => change(event.currentTarget.value)}/>
  </label>
}
function Controls({ recipe, value, patch }: {
  recipe: Recipe; value: Draft; patch: (update: Partial<Draft>) => void
}) {
  const video = recipe.fps > 0
  return <>
    <Prompt value={value.prompt} video={video} change={prompt => patch({ prompt })}/>
    <div className="gen-inputs gen-format">
      <div>
        <span>{tr('Formato')}</span>
        <Select label={tr('Formato')} value={dimension(value.width, value.height)}
          items={recipe.sizes.map<[string, string]>(([width, height]) => {
            const orientation = tr(width === height ? 'Quadrato' : width > height ? 'Orizzontale' : 'Verticale')
            const size = dimension(width, height)
            return [size, orientation + ' · ' + size]
          })}
          onChange={text => {
            const size = recipe.sizes.find(([w, h]) => dimension(w, h) === text)
            if (size) patch({ width: size[0], height: size[1] })
          }}/>
      </div>
      {video && <div>
        <span>{tr('Durata')}</span>
        <Select label={tr('Durata')} value={String(value.frames)}
          items={recipe.frames.map(n => [String(n), duration(n, recipe.fps, false)])}
          onChange={n => patch({ frames: Number(n) })}/>
      </div>}
    </div>
    <details className="gen-tuning" key={recipe.recipe}>
      <summary><SlidersHorizontal size={16}/> {tr('Parametri di generazione')}</summary>
      <div className="gen-controls">
        <Prompt value={value.negative} negative video={video} change={negative => patch({ negative })}/>
        <div className="gen-inputs">
          <label>
            <span>{tr('Passi')}<b>{value.steps}</b></span>
            <input type="range" min={8} max={40} step={1} value={value.steps}
              onChange={event => patch({ steps: event.currentTarget.valueAsNumber })}/>
          </label>
          <label>
            <span>CFG<b>{value.cfg.toLocaleString(regional())}</b></span>
            <input type="range" min={1} max={12} step={0.5} value={value.cfg}
              onChange={event => patch({ cfg: event.currentTarget.valueAsNumber })}/>
          </label>
        </div>
        <div className="gen-seed">
          <label>{tr('Seed')}<input inputMode="numeric" autoComplete="off" maxLength={10} value={value.seed}
            onChange={event => patch({ seed: event.currentTarget.value })}/></label>
          <Button className="icon" label={tr('Seed casuale')} onClick={() => patch({ seed: randomSeed() })}><Dices/></Button>
        </div>
        <small>{recipe.sampler} · {recipe.scheduler} · {recipe.recipe}</small>
      </div>
    </details>
  </>
}

function Workspace({ catalog, project, blocked, offline }: {
  catalog: Catalog; project: string; blocked: string; offline: boolean
}) {
  const { phase, info, recheck } = useFfmpeg(project)
  const ffmpeg = phase === 'ready'
  const ffmpegNotice = phase === 'installing' ? 'Installazione di FFmpeg in corso. Puoi comunque salvare i fotogrammi in ZIP.' :
    phase === 'checking' ? 'Verifica di FFmpeg' :
    phase === 'unknown' ? 'Stato di FFmpeg non disponibile. Puoi comunque salvare i fotogrammi in ZIP.' : ''
  const [session] = useState(() => new Session(project, api, () => generating(project)))
  const { job, check, result, error, notice } = useSyncExternalStore(session.subscribe, session.get)
  const page = route.use()
  const previous = useRef(page)
  const offer = continuity.offered(page,project)
  const recovered = recoverMedia(offer,project,catalog)
  const requested = Math.max(0, catalog.recipes.findIndex(item =>
    (item.fps > 0) === (page.target === 'generate-video')))
  const [forms, setForms] = useState(() => catalog.recipes.map((recipe, i) => {
    const saved = recovered?.forms[i]
    if (saved) return saved
    const form = draft(recipe)
    if (i === requested) form.prompt = initialText(page, project) || form.prompt
    return form
  }))
  const [initial] = useState(() => catalog.recipes.map((recipe, i) =>
    draft(recipe, recovered?.seeds[i] ?? forms[i].seed)))
  const [selected, select] = useState(recovered?.selected ?? requested)
  const [port, setPort] = useState(recovered?.port ?? '8188')
  const [modal, show] = useState<'setup' | 'owned' | 'launch' | 'review' | 'remove' | ''>('')
  const portable = usePortable(project, !!blocked)
  const managed = portable.managed
  const ready = managed?.state === 'ready'
  const close = () => show('')
  const recipe = catalog.recipes[selected]
  const value = forms[selected]
  const patch = (change: Partial<Draft>) => setForms(all =>
    all.map((form, i) => i === selected ? { ...form, ...change } : form))
  const valid = validate(recipe, value)
  const video = recipe.fps > 0
  const locked = !!job || !!result
  useSetupSource(video ? 'video' : 'image',()=>locked || modal==='review' ? null :
    mediaCard(project,catalog,selected,forms,port,initial),
    () => generationExit(session.get(),initial,forms,port))
  useEffect(()=>{
    if (offer && !recovered) notify('La configurazione del generatore è cambiata. Controlla il formato e il prompt.',true)
  },[])
  useEffect(() => {
    if (previous.current === page) return
    previous.current = page
    if (!page.target?.startsWith('generate-') || requested === selected) return
    if (locked || modal) {
      notify('Termina il lavoro o salva l’anteprima prima di cambiare formato.')
      return
    }
    session.clear()
    select(requested)
  }, [page, requested, selected, locked, session, modal])
  useEffect(() => {
    if (blocked) { session.clear(); show('') }
    return session.clear
  }, [session, blocked])
  useEffect(() => {
    if (modal === 'review' && !check) show('')
  }, [check, modal])
  useEffect(() => {
    if (managed && managed.state !== 'ready' && session.get().check) session.clear()
    if (!ready && modal === 'owned') show('')
    if (managed && (modal === 'setup' || modal === 'launch')) show('')
  }, [managed, modal, ready, session])
  return <div className="gen-workspace">
    <section className="gen-editor" aria-label={tr('Generazione')}>
      {!!blocked && <div className="gen-warning inline wrap">
        <span className="grow" role="status">{tr(blocked)}</span>
        {offline && <Button className="small" onClick={() => open('profile')}>{tr('Profilo')}</Button>}
      </div>}
      <fieldset disabled={locked} className="gen-controls">
        <div role="group" aria-label={tr('Formato di uscita')} className="gen-switch">
          {catalog.recipes.map((item, index) => {
            const Icon = item.fps ? Clapperboard : Image
            return <Button key={item.recipe} className="plain" aria-pressed={index === selected}
              onClick={() => {
                if (selected === index) return
                session.clear()
                select(index)
              }}><Icon size={18}/>{tr(item.fps ? 'Video' : 'Immagine')}</Button>
          })}
        </div>
        <Controls recipe={recipe} value={value} patch={patch}/>
        <div className="gen-bar gen-recipe">
          <span>{tr(check || result ? 'Modello' : 'Modello richiesto')}</span>
          <h3>{recipe.name}</h3>
          <span>{formatBytes(modelBytes(recipe))}</span>
        </div>
      </fieldset>
      <div className="gen-submit">
        {portable.failure && <>
          <Warning message={portable.failure}/>
          <Button className="small" onClick={() => portable.sync()}>{tr('Riprova')}</Button>
        </>}
        {portable.other && <p className="gen-warning" role="status">{tr('ComfyUI è attivo in un altro progetto. Fermalo lì prima di avviare un’altra copia.')}</p>}
        {managed && <PortableStatus key={managed.session} service={managed} stop={async () => {
          await portable.stop(managed)
          const current = session.get()
          if (current.check || (current.job && current.job.method !== 'save')) session.clear()
        }}/>}
        {error && <Warning message={error}/>}
        {notice && <small role="status">{tr(notice)}</small>}
        {job ? <Pending session={session} managed={!!managed}/> : result ?
          <Button onClick={() => show('remove')}>{tr('Nuova generazione')}</Button> :
          check ? <>
            <div className="gen-check">
              <ShieldCheck size={18} aria-hidden/>
              <span role="status">
                {tr('Modello verificato')}
                {!managed && <small>ComfyUI · 127.0.0.1:{check.port}</small>}
              </span>
              <Button className="plain small" onClick={session.clear}>{tr('Disconnetti')}</Button>
            </div>
            <Button primary disabled={!!blocked || !valid.ok} onClick={() => show('review')}>
              {tr('Controlla e genera')}<ArrowRight size={18}/>
            </Button>
            {!valid.ok ? <small role="status">{tr(valid.reason)}</small> :
              <small>{tr('La verifica vale per un solo invio entro 10 minuti.')}</small>}
          </> : <>
            {managed ? ready && <>
              <Button primary disabled={!!blocked || !!portable.failure} onClick={() => show('owned')}>
                <ShieldCheck size={18}/>{tr('Verifica modello')}
              </Button>
              <WeightKit key={recipe.recipe} recipe={recipe}/>
            </> : <Starter recipe={recipe} version={catalog.version} port={port} setPort={setPort}
              blocked={!!blocked || portable.other || !!portable.failure}
              launch={() => show('launch')} setup={() => show('setup')}/>}
            {!valid.ok && !!value.prompt && <small role="status">{tr(valid.reason)}</small>}
          </>}
        {video && !ffmpeg && !job && !result && <div className="gen-ffmpeg">
          <small>{tr(ffmpegNotice || 'Puoi salvare i fotogrammi in ZIP. Per WebM installa FFmpeg prima di iniziare.')}
            {info && <><br/>{formatBytes(info.bytes)} · {info.license}</>}
          </small>
          {(phase === 'missing' || phase === 'unknown') &&
            <Button className="small" onClick={() => go('components', 'ffmpeg')}>
              {tr(phase === 'missing' ? 'Installa FFmpeg' : 'Apri Componenti')}
            </Button>}
        </div>}
        {video && !job && phase === 'unknown' &&
          <Button className="small" onClick={recheck}>{tr('Ricontrolla FFmpeg')}</Button>}
      </div>
    </section>
    {result && !blocked
      ? <Output key={result.result} session={session} project={project} result={result} ffmpeg={ffmpeg} ffmpegNotice={ffmpegNotice}
          busy={!!job || modal === 'remove'} remove={() => show('remove')}/>
      : <Placeholder recipe={recipe} draft={value}/>}
    {modal === 'remove' && result && !job &&
      <Dialog title={tr('Scarta anteprima')} onClose={close}
        footer={<><Button onClick={close}>{tr('Annulla')}</Button>
          <Button primary onClick={() => { close(); session.clear() }}>{tr('Scarta anteprima')}</Button></>}>
        <p>{tr('EDEN rilascia l’anteprima. Le copie esportate e i file in ComfyUI rimangono sul disco.')}</p>
      </Dialog>}
    {modal === 'launch' && !managed && !blocked && !locked && !check &&
      <PortableLaunch project={project} port={port} setPort={setPort} version={catalog.version} close={close}
        started={value => { setPort(String(value.port)); portable.sync(value); close() }}/>}
    {modal === 'owned' && managed && ready && !locked && !check &&
      <Setup key={managed.session} catalog={catalog} recipe={recipe} port={String(managed.port)} setPort={setPort} blocked={blocked} close={close} managed
        inspect={verified => { close(); void session.inspect(recipe.recipe, verified, managed.session) }}/>}
    {modal === 'setup' && !managed && !locked && !check &&
      <Setup catalog={catalog} recipe={recipe} port={port} setPort={setPort} blocked={blocked} close={close}
        inspect={verified => { close(); void session.inspect(recipe.recipe, verified) }}/>}
    {modal === 'review' && check && valid.ok && !blocked &&
      <Review recipe={recipe} check={check} options={valid.options} close={close}
        send={() => { close(); void session.run(check, valid.options) }}/>}
  </div>
}

export default function Generation() {
  const state = useStateData()
  const [catalog, load] = useState<Catalog>()
  const [failure, fail] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    fail('')
    void api<Catalog>('generation.catalog', { project: state.project }).then(data => {
      if (!data?.recipes?.length) throw Error('Catalogo di generazione non disponibile.')
      if (current) load(data)
    }).catch(error => { if (current) fail(errorText(error)) })
    return () => { current = false }
  }, [state.project, attempt])
  if (failure) return <div className="gen-loading"><Warning message={failure}/>
    <Button onClick={() => retry(n => n + 1)}>{tr('Riprova')}</Button></div>
  if (!catalog) return <div role="status">{tr('Apertura…')}</div>
  return <div className="gen-layout">
    <Workspace key={state.project} project={state.project} catalog={catalog}
      blocked={forbidden(state)} offline={state.profile.offline && !state.stopped && !state.paused}/>
  </div>
}

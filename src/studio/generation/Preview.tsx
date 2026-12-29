import { useEffect, useRef, useState } from 'react'
import { Download, FileImage, Film, ImagePlus, Pause, Pencil, Play, X } from 'lucide-react'
import { Button, Dialog } from '../../ui'
import { tr } from '../../i18n'
import { dimension, type Options, type Recipe, type Result } from './recipe'
import { duration } from './Review'
import { editGeneratedImage, editGeneratedVideo } from './handoff'
import { errorText, type Session } from './session'

export function Placeholder({ recipe, draft }: { recipe: Recipe; draft: Options | Omit<Options, 'seed'> }) {
  const { width, height, frames } = draft
  const video = recipe.fps > 0
  return <section className="gen-preview" aria-label={tr('Anteprima')}>
    <div className="gen-bar">
      <h3>{tr('Anteprima')}</h3>
      <span>{dimension(width, height)} · {video ? duration(frames, recipe.fps) : 'PNG'}</span>
    </div>
    <div className="gen-matte gen-empty">
      <div className="gen-guide" style={{ aspectRatio: width / height, width: 'min(86cqw, ' + 84 * width / height + 'cqh)' }}>
        <svg aria-hidden="true" viewBox="0 0 160 110" fill="none" stroke="currentColor" strokeLinejoin="round">
          <rect x="17" y="12" width="126" height="86" rx="8" opacity=".8"/>
          {video ? <>
            <path d="M17 28H143M17 82H143" opacity=".45"/>
            <path d="M27 20H134M27 90H134" strokeWidth="5" strokeDasharray="8 8" opacity=".55"/>
            <path d="M72 40 95 55 72 70Z" fill="currentColor" fillOpacity=".12" strokeWidth="1.5"/>
          </> : <>
            <circle cx="106" cy="38" r="11" fill="currentColor" fillOpacity=".12"/>
            <path d="M17 68 55 39 83 63 101 53 143 78" opacity=".5"/>
            <path d="M17 80Q49 59 82 73T143 65M17 88Q46 69 84 81T143 73" strokeWidth="1.3"/>
            <path d="M32 91Q55 80 77 88T130 88" opacity=".55"/>
          </>}
        </svg>
      </div>
    </div>
  </section>
}

type Frame = { index: number; png: string }
function useFrame(session: Session, result: Result) {
  const [frame, show] = useState<Frame>()
  const [index, seek] = useState(0)
  const [error, fail] = useState('')
  const [retry, refresh] = useState(0)
  const next = useRef(0)
  const loading = useRef(false)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    next.current = index
    fail('')
    if (loading.current || frame?.index === index) return
    loading.current = true
    void session.frame(result, index).then(png => {
      if (mounted.current && png && index === next.current) show({ index, png })
    }).catch(error => {
      if (mounted.current && next.current === index) fail(errorText(error))
    }).finally(() => {
      loading.current = false
      // Coalesce scrubbing into one outstanding PNG, even if the bridge is slow.
      if (mounted.current && index !== next.current) refresh(n => n + 1)
    })
  }, [session, result, index, retry, frame?.index])
  return { frame, index, seek, error, retry: () => refresh(n => n + 1) }
}

export function Output({ session, project, result, ffmpeg, ffmpegNotice, busy, remove }: {
  session: Session; project: string; result: Result; ffmpeg: boolean; ffmpegNotice: string; busy: boolean; remove: () => void
}) {
  const { frame, index, seek, error, retry } = useFrame(session, result)
  const [playing, play] = useState(false)
  const [modal, show] = useState(false)
  const [badFrame, broken] = useState<Frame>()
  const container = useRef<HTMLElement>(null)
  const last = result.frames - 1
  const video = last > 0
  const problem = error || (badFrame && badFrame === frame ? 'Anteprima non disponibile.' : '')
  const ready = frame && frame.index === index
  // During playback keep the previous image and its number together. A
  // manual seek moves the slider immediately and hides the old image.
  const displayed = playing && frame ? frame.index : index
  useEffect(() => {
    const node = container.current
    if (node && node.getBoundingClientRect().top > window.innerHeight * 0.7)
      node.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [])
  useEffect(() => {
    if (!playing) return
    if (busy || problem) { play(false); return }
    if (!ready) return
    if (index >= last) { play(false); return }
    const id = setTimeout(() => seek(index + 1), 1000 / result.fps)
    return () => clearTimeout(id)
  }, [busy, index, last, playing, problem, ready, result.fps, seek])
  const close = () => show(false)
  const save = (format: 'png' | 'zip' | 'webm', edit = false) => {
    play(false)
    return session.save(result, format, edit, clip => editGeneratedVideo(project, clip))
  }
  return <section className="gen-preview" ref={container} aria-label={tr('Risultato')}>
    <div className="gen-bar">
      <h3>{tr('Risultato')}</h3>
      <span>{dimension(result.width, result.height)} · {video ? duration(result.frames, result.fps) : 'PNG'}</span>
      <Button className="icon" label={tr('Scarta anteprima')} disabled={busy} onClick={remove}><X/></Button>
    </div>
    <div className="gen-matte">
      {problem ? <div className="gen-failure" role="alert">
        <p>{tr(problem)}</p>
        {error && <Button className="small" onClick={retry} disabled={busy}>{tr('Riprova')}</Button>}
      </div> : frame && frame.index === displayed ?
        <img src={'data:image/png;base64,' + frame.png} alt={tr(video ? 'Fotogramma generato' : 'Immagine generata')}
          onError={() => broken(frame)} draggable={false}/> :
        <span role="status">{tr('Preparazione anteprima')}</span>}
    </div>
    {video && <div className="gen-play">
      <Button className="icon" label={tr(playing ? 'Pausa' : 'Riproduci')}
        disabled={busy || !!problem || (!playing && !ready)} onClick={() => {
          if (playing) seek(displayed)
          else if (index === last) seek(0)
          play(!playing)
        }}>{playing ? <Pause/> : <Play/>}</Button>
      <input type="range" min={0} max={last} step={1} value={displayed} aria-label={tr('Fotogramma')}
        aria-valuetext={(displayed + 1) + ' / ' + result.frames} disabled={busy}
        onChange={event => { play(false); seek(event.currentTarget.valueAsNumber) }}/>
      <span>{displayed + 1} / {result.frames}</span>
    </div>}
    <div className="gen-saves">
      {video ? <>
        <Button primary={ffmpeg} disabled={busy || !ffmpeg} onClick={() => save('webm')}>
          <Film size={18}/>{tr('Salva WebM')}
        </Button>
        <Button primary={!ffmpeg} disabled={busy} onClick={() => save('zip')}>
          <Download size={18}/>{tr('Fotogrammi ZIP')}
        </Button>
        {ffmpeg && <Button disabled={busy} onClick={() => save('webm', true)}><Pencil size={17}/>{tr('Salva e monta')}</Button>}
      </> : <>
        <Button primary disabled={busy} onClick={() => save('png')}><FileImage size={18}/>{tr('Salva PNG')}</Button>
        <Button disabled={busy || !frame || !!problem} onClick={() => show(true)}>
          <ImagePlus size={18}/>{tr('Aggiungi come livello')}
        </Button>
      </>}
    </div>
    <p className="gen-help">{video && !ffmpeg && tr(ffmpegNotice || 'Per WebM serve FFmpeg. Salva lo ZIP prima di aprire Componenti.') + ' '}
      {tr('Salva il risultato prima di lasciare questa scheda.')}</p>
    {modal && <Dialog title={tr('Aggiungi come livello')} onClose={close}
      footer={<><Button onClick={close}>{tr('Annulla')}</Button>
        <Button primary disabled={busy} onClick={() => {
          close()
          if (frame && result === session.get().result) editGeneratedImage(project, frame.png)
        }}>{tr('Apri nell’editor di immagini')}</Button></>}>
      <p>{tr('L’immagine verrà aggiunta alla composizione del progetto e potrà essere salvata in automatico. Salva prima una copia PNG se vuoi conservarla a parte.')}</p>
    </Dialog>}
  </section>
}

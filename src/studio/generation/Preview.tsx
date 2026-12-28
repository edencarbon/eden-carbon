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
    <div className="gen-matte">
      <div className="gen-guide" style={{ aspectRatio: width / height, width: 'min(88%, ' + 44 * width / height + 'dvh)' }}>
        <svg aria-hidden="true" viewBox="0 0 240 240" fill="none" stroke="currentColor">
          {Array.from({ length: 19 }, (_, i) =>
            <ellipse key={i} cx="120" cy="120" rx={95 - i * 1.65} ry={41 + i * 0.6}
              strokeWidth="1.15" opacity={0.28 + i * 0.032}
              transform={'rotate(' + (video ? -20 + i * 2.4 : 12 + i * 5.3) + ' 120 120)'}/>)}
          {video ? <path d="M112 108 132 120 112 132Z" fill="currentColor"/> :
            <path d="M120 105v30M105 120h30" strokeWidth="2"/>}
        </svg>
      </div>
    </div>
    <p className="gen-help">{tr('L’anteprima resta in memoria finché rimani qui. Salvala prima di cambiare scheda o progetto.')}</p>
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

export function Output({ session, project, result, ffmpeg, busy, remove }: {
  session: Session; project: string; result: Result; ffmpeg: boolean; busy: boolean; remove: () => void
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
    <p className="gen-help">{video && !ffmpeg && tr('Per WebM serve FFmpeg. Salva lo ZIP prima di aprire Componenti.') + ' '}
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

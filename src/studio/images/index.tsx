import { takeGeneratedImage } from '../generation/handoff'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Brush,
  Check,
  Circle,
  Columns2,
  Crop,
  Download,
  Eraser,
  FilePlus2,
  FolderOpen,
  Grid3X3,
  History,
  ImagePlus,
  Maximize2,
  Minus,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Redo2,
  Save,
  Scan,
  Square,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import { api, date, fail, listObjects, notify, useStateData } from '../../client'
import { tr } from '../../i18n'
import { Button, Help } from '../../ui'
import {
  addPhoto,
  append,
  blank,
  crop,
  MAX_FILES,
  MAX_LAYERS,
  move,
  newLayer,
  RESOURCE_LIMIT,
  SAVE_LIMIT,
  wirePrefix,
  type Box,
  type Tool,
} from './model'
import { importRaster, optimize, pixels } from './raster'
import { autoText } from './paint'
import { ImageSession, type Recovery } from './session'
import { Layers, Inspector, Slider, removeLayer, duplicateLayer } from './Controls'
import { ExportDialog, Recent, SizeDialog, Versions, type Version } from './Dialogs'
import { Stage } from './Stage'
import './images.css'

type Modal = '' | 'resize' | 'create' | 'open' | 'export' | 'versions' | 'optimize'
const brushes = [
  ['move', 'Sposta livello', MousePointer2],
  ['ink', 'Pennello', Brush],
  ['erase', 'Gomma', Eraser],
  ['crop', 'Ritaglio', Crop],
] as const
const inserts = [
  ['text', 'Aggiungi testo', Type],
  ['rect', 'Aggiungi rettangolo', Square],
  ['ellipse', 'Aggiungi ellisse', Circle],
] as const
const quickHelp =
  'Trascina per spostare. Usa gli angoli per ruotare o ridimensionare. Le frecce spostano il livello. Ctrl+Z annulla e Ctrl+S salva una versione.'
export default function ImageStudio() {
  const { project } = useStateData()
  return <Editor key={project} project={project} />
}
function Editor({ project }: { project: string }) {
  const s = useStateData()
  const items = listObjects<Record<string, unknown>>(s, 'studio').filter(
    (i) => i.name.startsWith(wirePrefix) && (!i.data?.type || i.data.type === 'image'),
  )
  const newName = () => tr('Composizione') + ' ' + (items.length + 1)
  const [book] = useState(() => new ImageSession(project, newName()))
  const state = useSyncExternalStore(book.subscribe, book.get)
  const { sheet, images, id, rev, dirty, busy, selection, name, warning, draft } = state
  const [tool, choose] = useState<Tool>('move'),
    [zoom, setZoom] = useState(100),
    [grid, toggleGrid] = useState(false)
  const [split, compare] = useState<number | null>(null),
    [stroke, weight] = useState(22),
    [color, tint] = useState('#151515')
  const [box, setBox] = useState<Box | null>(null),
    [modal, show] = useState<Modal>(''),
    [versions, rows] = useState<Version[]>([])
  const [recovery, offer] = useState<Recovery | null>(null),
    [loading, load] = useState(true)
  const [task, info] = useState('')
  const [wide, focus] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  const active = sheet.layers.find((x) => x.id === selection)
  const hasSource = sheet.layers.some((l) => l.kind === 'photo')
  const empty = !sheet.layers.length && !sheet.background
  const changeTool = (next: Tool) => {
    choose(next)
    setBox(null)
    compare(null)
  }
  const reset = () => {
    changeTool('move')
    setZoom(100)
    focus(false)
  }
  const close = () => show('')
  const baseline = items[0]?.id
  useEffect(() => {
    mounted.current = true
    let current = true
    async function loadProject() {
      try {
        const saved = await book.findDraft()
        if (!current) return
        if (saved) offer(saved)
        else if (baseline) await book.open(baseline)
      } catch (error) {
        if (current) fail(error)
      } finally {
        if (current) load(false)
      }
    }
    void loadProject()
    const finish = () => {
      void book.flush()
    }
    window.addEventListener('blur', finish)
    return () => {
      current = false
      mounted.current = false
      window.removeEventListener('blur', finish)
      finish()
    }
    // Navigate lazily. Snapshot updates must never replace a composition in progress.
  }, [book])
  useEffect(() => {
    if (!dirty || busy || draft || warning) return
    const timer = setTimeout(() => void book.flush(), 950)
    return () => clearTimeout(timer)
  }, [book, dirty, busy, draft, warning, sheet, name])
  useEffect(() => {
    if (!hasSource) compare(null)
  }, [hasSource])
  async function perform(f: () => Promise<void>) {
    if (book.get().busy) return
    book.setBusy(true)
    try {
      await f()
    } finally {
      book.setBusy(false)
      info('')
    }
  }
  const save = (copy = false) =>
    perform(async () => {
      await book.save(copy)
      notify('Versione immagine salvata')
    })
  const run = (task: Promise<void>) => void task.catch(fail)
  async function resume(restore: boolean) {
    if (!recovery) return
    await perform(async () => {
      if (restore) await book.recover(recovery.data)
      else if (baseline) await book.open(baseline)
      else await book.clearDraft()
      offer(null)
    })
  }
  function files(list: File[]) {
    if (!list.length || busy || loading || recovery) return
    run(
      perform(async () => {
        if (list.length > MAX_FILES || list.length + sheet.layers.length > MAX_LAYERS) throw Error(RESOURCE_LIMIT)
        let composition = sheet
        let picked = selection
        const decoded = new Map(images)
        let n = 0
        for (const file of list) {
          info(tr('Apertura foto') + ' · ' + ++n + ' / ' + list.length)
          const source = await importRaster(file, pixels(composition, decoded))
          if (!mounted.current) return
          const size = { width: source.image.naturalWidth, height: source.image.naturalHeight }
          if (n === 1 && empty && !dirty && !id && sheet.width === 1080 && sheet.height === 1080)
            composition = blank(size.width, size.height)
          const result = addPhoto(composition, source.url, size)
          composition = result.sheet
          picked = result.selection
          decoded.set(composition.layers.at(-1)!.source, source.image)
        }
        book.setBusy(false)
        book.edit({ sheet: composition, images: decoded, selection: picked })
        reset()
      }),
    )
  }
  useEffect(() => {
    if (busy || loading || recovery || modal || book.get().busy) return
    const file = takeGeneratedImage(project)
    if (file) files([file])
  }, [project, busy, loading, recovery, modal, book])

  function add(kind: 'text' | 'ellipse' | 'rect') {
    if (kind === 'text') focus(false)
    const under = sheet.layers
      .slice()
      .reverse()
      .find((x) => x.visible && x.kind !== 'erase' && x.opacity > 40)
    const bg = under?.kind === 'photo' ? '#171717' : under?.color || sheet.background || '#e4e4e4'
    const [red, green, blue] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16))
    const light = red * 0.213 + green * 0.715 + blue * 0.072
    const l = newLayer(kind, sheet, light < 143 ? '#ffffff' : '#151515')
    if (kind === 'text') {
      l.text = tr('Il tuo testo')
      autoText(l, Math.min(sheet.width, sheet.height))
    } else if (kind === 'rect') l.height *= 0.72
    book.edit({ sheet: append(sheet, l), selection: l.id })
    changeTool('move')
  }
  function cover(portrait: boolean) {
    if (sheet.layers.length || sheet.background || dirty || id) return
    const scene = portrait ? blank(1080, 1920) : blank(1920, 1080)
    scene.background = '#151515'
    const { width: w, height: h } = scene
    const mark = {
      ...newLayer('ellipse', scene, '#e6e6e6'),
      width: 1000,
      height: 1000,
      x: portrait ? w * 0.5 : w * 0.83,
      y: portrait ? h * 0.81 : h * 0.37,
    }
    const accent = {
      ...newLayer('ellipse', scene, '#323232'),
      width: 800,
      height: 800,
      x: mark.x + 145,
      y: mark.y + 170,
    }
    const line = { ...newLayer('rect', scene, '#e6e6e6'), width: 140, height: 12, x: w * 0.09 + 70, y: h * 0.14 }
    const label = { ...newLayer('text', scene, '#ffffff'), text: tr('Il tuo testo'), height: 180 }
    autoText(label, w * (portrait ? 0.89 : 0.5))
    label.x = w * 0.09 + label.width / 2
    label.y = portrait ? h * 0.32 : h * 0.56
    book.edit({ sheet: append(scene, mark, accent, line, label), selection: label.id })
    reset()
  }
  function key(e: React.KeyboardEvent) {
    if (busy || modal || loading || recovery || document.querySelector('dialog[open]')) return
    const k = e.key.toLowerCase(),
      ctrl = e.ctrlKey || e.metaKey
    if (k === 's' && ctrl) {
      e.preventDefault()
      run(save())
      return
    }
    if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]')) return
    const prevent = () => {
      e.preventDefault()
      e.stopPropagation()
    }
    if (k === 'escape') {
      prevent()
      changeTool('move')
      focus(false)
      book.select('')
      return
    }
    if (ctrl && (k === 'z' || k === 'y')) {
      prevent()
      book.travel(k === 'y' || e.shiftKey)
      return
    }
    if (k === 'delete') {
      prevent()
      removeLayer(book)
      return
    }
    if (k === 'd' && ctrl && active && sheet.layers.length < MAX_LAYERS) {
      prevent()
      duplicateLayer(book)
      return
    }
    if (active && !active.locked && tool === 'move' && k.startsWith('arrow')) {
      prevent()
      const step = e.shiftKey ? 10 : 1
      book.edit(
        {
          sheet: move(
            sheet,
            active.id,
            active.x + (k === 'arrowright' ? step : k === 'arrowleft' ? -step : 0),
            active.y + (k === 'arrowdown' ? step : k === 'arrowup' ? -step : 0),
          ),
        },
        'arrow:' + active.id,
      )
    }
  }
  if (loading)
    return (
      <div role="status" className="im-message">
        {tr('Caricamento…')}
      </div>
    )
  if (recovery)
    return (
      <section className="im-recover panel" data-testid="image-recovery">
        <h3>{tr('Bozza immagine disponibile')}</h3>
        <small>{date(recovery.at)}</small>
        <p>
          {tr(
            'Scegli se riprendere la modifica o aprire l’ultima versione salvata. Scartare la bozza è definitivo.',
          )}
        </p>
        <div className="im-row">
          <Button primary disabled={busy} onClick={() => resume(true)}>
            {tr('Ripristina bozza')}
          </Button>
          <Button disabled={busy} onClick={() => resume(false)}>
            {tr('Scarta bozza')}
          </Button>
        </div>
      </section>
    )
  return (
    <section
      className="im-editor"
      data-testid="image-studio"
      data-rev={rev}
      data-draft={draft}
      aria-busy={busy}
      onKeyDown={key}
    >
      <input
        hidden
        ref={input}
        data-testid="image-input"
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const f = [...(e.target.files || [])]
          e.target.value = ''
          files(f)
        }}
      />
      <div className="im-tools">
        <div className="im-row">
          <Button
            className="plain icon"
            label={tr('Nuova composizione')}
            disabled={busy}
            onClick={() => show('create')}
          >
            <FilePlus2 />
          </Button>
          <Button
            className="plain icon"
            label={tr('Composizioni del progetto')}
            disabled={busy}
            onClick={() => show('open')}
          >
            <FolderOpen />
          </Button>
          <input
            className="im-title"
            value={name}
            disabled={busy}
            maxLength={48}
            aria-label={tr('Nome composizione')}
            onChange={(e) => book.edit({ name: e.target.value }, 'name')}
          />
          <Help topic={tr('Editor immagini')} text={tr(quickHelp)} />
        </div>
        <div className="im-row">
          <Button
            className="plain icon"
            disabled={!state.undo || busy}
            label={tr('Annulla modifica')}
            onClick={() => book.travel()}
          >
            <Undo2 />
          </Button>
          <Button
            className="plain icon"
            disabled={!state.redo || busy}
            label={tr('Ripeti modifica')}
            onClick={() => book.travel(true)}
          >
            <Redo2 />
          </Button>
          <Button
            className="plain icon"
            disabled={busy || !id || rev < 2}
            label={tr('Versioni immagine')}
            onClick={async () => {
              rows(await api<Version[]>('versions', { project, id }))
              show('versions')
            }}
          >
            <History />
          </Button>
          <Button
            className="small"
            disabled={busy || sheet.layers.length >= MAX_LAYERS}
            primary={empty}
            onClick={() => input.current?.click()}
          >
            <ImagePlus />
            {tr('Importa foto')}
          </Button>
          <Button className="small" disabled={busy || !name.trim() || !!(id && !dirty)} onClick={() => save()}>
            <Save />
            {tr('Salva versione')}
          </Button>
          <Button className="small" disabled={busy || empty} primary={!empty} onClick={() => show('export')}>
            <Download />
            {tr('Esporta')}
          </Button>
        </div>
      </div>
      {warning && (
        <div className="im-warn" role="alert">
          <span>{tr(warning)}</span>
          {warning === SAVE_LIMIT && hasSource ? (
            <Button className="small" disabled={busy} onClick={() => show('optimize')}>
              {tr('Ottimizza sorgenti')}
            </Button>
          ) : warning === SAVE_LIMIT ? null : (
            <Button className="small" disabled={busy} onClick={() => save(true)}>
              {tr('Salva come copia')}
            </Button>
          )}
        </div>
      )}
      {modal === 'optimize' && (
        <div className="im-warn">
          <p>
            {tr(
              'Le foto della composizione saranno convertite in WebP ed eventualmente ridotte. Puoi annullare la modifica. I file originali restano invariati.',
            )}
          </p>
          <Button disabled={busy} className="small" onClick={close}>
            {tr('Annulla')}
          </Button>
          <Button
            disabled={busy}
            primary
            className="small"
            onClick={() =>
              perform(async () => {
                const lighter = await optimize(sheet, images)
                book.setBusy(false)
                if (!mounted.current) return
                book.edit(lighter)
                close()
              })
            }
          >
            {tr('Ottimizza sorgenti')}
          </Button>
        </div>
      )}
      <div className="im-work" data-wide={wide} inert={busy}>
        <Layers
          book={book}
          pick={(id) => {
            book.select(id)
            changeTool('move')
          }}
        />
        <div className="im-main">
          <div className="im-palette">
            <Button
              className="plain icon"
              label={tr(wide ? 'Mostra pannelli' : 'Nascondi pannelli')}
              aria-pressed={wide}
              onClick={() => focus(!wide)}
            >
              {wide ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
            {brushes.map(([key, label, Icon]) => (
              <Button
                className="plain icon"
                key={key}
                aria-pressed={key === tool && split === null}
                label={tr(label)}
                onClick={() => changeTool(key)}
              >
                <Icon />
              </Button>
            ))}
            <span />
            {inserts.map(([kind, label, Icon]) => (
              <Button
                className="plain icon"
                key={kind}
                label={tr(label)}
                disabled={sheet.layers.length >= MAX_LAYERS}
                onClick={() => add(kind)}
              >
                <Icon />
              </Button>
            ))}
            <span />
            <Button
              className="plain icon"
              label={tr('Mostra griglia')}
              aria-pressed={grid}
              onClick={() => toggleGrid(!grid)}
            >
              <Grid3X3 />
            </Button>
            <Button
              className="plain icon"
              label={tr('Confronta originale')}
              disabled={!hasSource}
              aria-pressed={split !== null}
              onClick={() => {
                choose('move')
                compare(split === null ? 50 : null)
              }}
            >
              <Columns2 />
            </Button>
          </div>
          {tool === 'crop' && (
            <div className="im-row im-hint">
              <Button className="small" onClick={() => changeTool('move')}>
                <X />
                {tr('Annulla')}
              </Button>
              <Button
                className="small"
                primary
                disabled={!box}
                onClick={() => {
                  if (box) book.edit({ sheet: crop(sheet, box) })
                  changeTool('move')
                }}
              >
                <Check />
                {tr('Applica ritaglio')}
              </Button>
            </div>
          )}
          <Stage
            book={book}
            tool={tool}
            zoom={zoom}
            grid={grid}
            compare={split}
            color={color}
            stroke={stroke}
            box={box}
            setBox={setBox}
            onFiles={files}
          />
          {split !== null && (
            <div className="im-hint">
              <Slider label="Originale e modifica" value={split} set={compare} units="%" />
            </div>
          )}
          {empty && (
            <div className="im-hint im-starters">
              <small>{tr('Trascina qui una foto PNG, JPEG o WebP oppure aggiungi un livello.')}</small>
              {!dirty && !id && (
                <div className="im-row">
                  <Button className="small" onClick={() => cover(false)}>
                    {tr('Copertina')} · 16:9
                  </Button>
                  <Button className="small" onClick={() => cover(true)}>
                    {tr('Storia')} · 9:16
                  </Button>
                </div>
              )}
            </div>
          )}
          <div className="im-status">
            <Button className="plain small" label={tr('Formato tela')} onClick={() => show('resize')}>
              <Maximize2 />
              {sheet.width} × {sheet.height}
            </Button>
            <div className="im-row">
              <Button
                className="plain icon"
                label={tr('Riduci anteprima')}
                disabled={zoom <= 25}
                onClick={() => setZoom(Math.max(25, zoom - 25))}
              >
                <Minus />
              </Button>
              <Button className="plain small" label={tr('Adatta alla finestra')} onClick={() => setZoom(100)}>
                <Scan />
                {zoom}%
              </Button>
              <Button
                className="plain icon"
                label={tr('Ingrandisci anteprima')}
                disabled={zoom >= 400}
                onClick={() => setZoom(Math.min(400, zoom + 25))}
              >
                <Plus />
              </Button>
            </div>
          </div>
        </div>
        <Inspector
          book={book}
          advanced={s.profile.mode === 'advanced'}
          tool={tool}
          color={color}
          setColor={tint}
          stroke={stroke}
          setStroke={weight}
        />
      </div>
      <div className="im-sub">
        <small role="status">
          {task ||
            (busy
              ? tr('Caricamento…')
              : draft
                ? tr('Bozza salvata sul PC')
                : dirty
                  ? tr('Modifiche in corso')
                  : rev
                    ? tr('Versione') + ' ' + rev
                    : tr('Nuova composizione'))}
        </small>
        {id && (
          <Button className="plain small" disabled={busy} onClick={() => save(true)}>
            {tr('Salva come copia')}
          </Button>
        )}
      </div>
      {(modal === 'resize' || modal === 'create') && (
        <SizeDialog book={book} close={close} create={modal === 'create'} newName={newName()} reset={reset} />
      )}
      {modal === 'export' && <ExportDialog book={book} close={close} />}
      {modal === 'versions' && <Versions book={book} close={close} versions={versions} reset={reset} />}
      {modal === 'open' && <Recent book={book} close={close} reset={reset} blankName={newName()} items={items} />}
    </section>
  )
}

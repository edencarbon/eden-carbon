import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent } from 'react'
import {
  Box,
  Circle,
  Cylinder,
  Cone,
  Diamond,
  Pill,
  Torus,
  Orbit,
  Move3d,
  Rotate3d,
  Scaling,
  Magnet,
  Grid2x2,
  Focus,
  Scan,
  BoxSelect,
  Eye,
  EyeOff,
  FolderOpen,
  Save,
  Undo2,
  Redo2,
  Download,
  FileUp,
  History,
  Play,
  Pause,
  Expand,
  Shrink,
  CircleHelp,
  Plus,
  ChevronDown,
  Camera,
  Shapes,
  Waypoints,
} from 'lucide-react'
import { date, fail, formatBytes, useStateData } from '../../client'
import { regional, tr } from '../../i18n'
import { Button } from '../../ui'
import { readSource, summary } from './assets'
import { ExportDialog, FileDialog, type Modal } from './Dialogs'
import { Inspector, type Pane } from './Inspector'
import { freshId, limit, make, maxItems, rounded, shapes, tools } from './model'
import type { Item, Shape, Tool } from './model'
import { Session } from './session'
import { Viewport } from './viewport'
import './styles.css'

const palette = {
  cube: [Box, 'Cubo'],
  sphere: [Circle, 'Sfera'],
  ring: [Torus, 'Anello'],
  cylinder: [Cylinder, 'Cilindro'],
  cone: [Cone, 'Cono'],
  gem: [Diamond, 'Cristallo'],
  capsule: [Pill, 'Capsula'],
  knot: [Waypoints, 'Nodo torico'],
  asset: [Shapes, 'Modello importato'],
} as const
const actions = {
  orbit: [Orbit, 'Orbita', ''],
  translate: [Move3d, 'Sposta', 'W'],
  rotate: [Rotate3d, 'Ruota', 'E'],
  scale: [Scaling, 'Scala', 'R'],
} as const
const angles = [
  ['perspective', 'Prospettiva'],
  ['front', 'Fronte'],
  ['side', 'Destra'],
  ['top', 'Alto'],
] as const

export default function ThreeStudio() {
  const { project } = useStateData()
  return <Editor key={project} project={project} />
}
function Editor({ project }: { project: string }) {
  const s = useStateData()
  const saved = s.objects
    .filter((it) => it.kind === 'studio' && it.data?.type === 'three')
    .sort((a, b) => b.modified - a.modified)
  const advanced = s.profile.mode === 'advanced'
  const latest = useRef(saved[0]?.id)
  const [book] = useState(() => new Session(project, tr))
  const state = useSyncExternalStore(book.subscribe, book.get)
  const { id, name, scene, draft, dirty, rev, loading, previous, next } = state
  const busy = loading || !!draft
  const [selected, select] = useState(''),
    [tool, setTool] = useState<Tool>('orbit')
  const [pane, show] = useState<Pane>('object'),
    [dialog, modal] = useState<Modal>()
  const [snap, magnet] = useState(false),
    [guides, grid] = useState(false),
    [playing, play] = useState(false)
  const [expanded, expand] = useState(false),
    [gpu, accelerated] = useState(false),
    [failure, fault] = useState(false)
  const [dragging, drag] = useState(false),
    [discard, confirmDiscard] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null),
    file = useRef<HTMLInputElement>(null),
    map = useRef<HTMLInputElement>(null)
  const [viewer, setViewer] = useState<Viewport>()
  const [imported, fitImported] = useState('')
  const item = scene.items.find((i) => i.id === selected) ?? scene.items[0]
  const active = item?.id ?? ''
  const stats = summary(scene, book.bank)
  const visible = scene.items.some((i) => i.visible)
  const number = (n: number) => n.toLocaleString(regional())
  const full = scene.items.length >= maxItems
  const ready = () => {
    select('')
    setTool('orbit')
    show('object')
    play(false)
  }
  const choose = (id: string) => {
    select(id)
    show('object')
    play(false)
  }
  useLayoutEffect(() => {
    let view: Viewport
    try {
      view = new Viewport(canvas.current!, {
        select: choose,
        move: (id, pose) => book.patch(id, pose),
        view: (camera) => book.edit({ camera }, 'camera'),
        fault: () => accelerated(view.gpu),
      })
      setViewer(view)
      accelerated(view.gpu)
    } catch {
      fault(true)
    }
    void book.start(latest.current)
    return () => {
      view?.dispose()
      book.dispose()
    }
  }, [book])
  useLayoutEffect(() => {
    if (!viewer) return
    viewer.update(scene, book.bank, { tool, snap, guides, selected: active, playing })
    if (active && imported === active) {
      fitImported('')
      book.edit({ camera: viewer.fit(true) }, 'insert' + active)
    }
  }, [viewer, scene, book, tool, snap, guides, active, playing, imported])
  useEffect(() => {
    if (!active) return
    document
      .getElementById('td-' + active)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' } as ScrollIntoViewOptions)
  }, [active])
  function add(row: Item) {
    play(false)
    book.edit({ items: [...scene.items, row] }, 'insert' + row.id)
    choose(row.id)
    setTool(gpu ? 'translate' : 'orbit')
    if (!scene.items.length) fitImported(row.id)
  }
  function shape(key: Shape) {
    const count = scene.items.filter((i) => i.kind === key).length + 1
    const label = tr(palette[key][1]) + ' ' + count
    const target = scene.camera.target
    const where = (k: number) => [
      target[0] + Math.cos(k * 2.4) * 1.46 * Math.sqrt(1 + k * 0.22),
      target[2] + Math.sin(k * 2.4) * 1.46 * Math.sqrt(1 + k * 0.22),
    ]
    let [x, z] = scene.items.length ? where(0) : [0, 0]
    for (
      let i = 1;
      i < maxItems && scene.items.some((r) => Math.hypot(r.position[0] - x, r.position[2] - z) < 1.02);
      i++
    )
      [x, z] = where(i)
    x = limit(rounded(x), -10000, 10000)
    z = limit(rounded(z), -10000, 10000)
    add(make(key, label, { position: [x, 0.65, z] }))
  }
  function duplicate() {
    if (item)
      add({
        ...item,
        id: freshId(),
        visible: true,
        name: (item.name + ' · 2').slice(0, 90),
        position: [
          limit(rounded(item.position[0] + 1.2 * item.scale[0]), -10000, 10000),
          item.position[1],
          item.position[2],
        ],
      })
  }
  function remove() {
    if (!item) return
    const index = scene.items.indexOf(item)
    const items = scene.items.filter((i) => i.id !== item.id)
    book.edit({ items })
    choose(items[Math.min(index, items.length - 1)]?.id ?? '')
  }
  function frame(only = false, view = 'fit') {
    play(false)
    if (viewer) book.edit({ camera: viewer.fit(only, view) })
  }
  function open(name: Modal) {
    play(false)
    modal(name)
  }
  function undo(redo = false) {
    play(false)
    book.undo(redo)
  }
  async function files(list: File[], texture = false) {
    if (busy || !list.length) return
    play(false)
    try {
      const material = list.find((f) => /\.mtl$/i.test(f.name))
      const primary = list.filter((f) => f !== material)
      if (primary.length !== 1 || (material && !/\.obj$/i.test(primary[0].name)))
        throw Error('Scegli un solo modello ed eventualmente il suo file MTL')
      const source = await readSource(primary[0], material)
      if (texture !== (source.format === 'png' || source.format === 'jpg'))
        throw Error('Formato 3D non supportato')
      const target = await book.insert(source, primary[0].name, texture ? item : undefined)
      if (target) {
        fitImported(texture ? '' : target)
        choose(target)
        if (!texture) setTool('orbit')
      }
    } catch (error) {
      fail(error)
    }
  }
  function keys(e: KeyboardEvent<HTMLCanvasElement>) {
    if (e.altKey || busy || dialog) return
    const key = e.key.toLowerCase(),
      control = e.ctrlKey || e.metaKey
    const edit: Record<string, () => void> = {
      s: () => open('save'),
      z: () => undo(e.shiftKey),
      y: () => undo(true),
      d: duplicate,
    }
    const move: Record<string, () => void> = {
      f: () => frame(!!item?.visible),
      delete: remove,
      escape: () => {
        play(false)
        setTool('orbit')
        expand(false)
      },
    }
    if (gpu && item?.visible) {
      move.w = () => setTool('translate')
      move.e = () => setTool('rotate')
      move.r = () => setTool('scale')
    }
    const which = control ? edit : move
    if (!Object.hasOwn(which, key)) return
    e.preventDefault()
    e.stopPropagation()
    try {
      which[key]()
    } catch (e) {
      fail(e)
    }
  }
  return (
    <section className="td" data-three-editor="" aria-label={tr('Editor 3D')}>
      <input
        hidden
        ref={file}
        data-three-model=""
        type="file"
        multiple
        accept=".glb,.gltf,.obj,.stl,.mtl"
        onChange={(e) => {
          void files(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <input
        hidden
        ref={map}
        data-three-map=""
        type="file"
        accept=".png,.jpg,.jpeg"
        onChange={(e) => {
          void files(Array.from(e.target.files ?? []), true)
          e.target.value = ''
        }}
      />
      {draft && !loading && (
        <div className="td-banner" role="status">
          <div className="grow">
            <b>{tr('Bozza 3D disponibile')}</b> · {date(draft.at)}
          </div>
          {discard ? (
            <>
              <Button className="small" onClick={() => confirmDiscard(false)}>
                {tr('Annulla')}
              </Button>
              <Button className="small" onClick={() => book.dropDraft()}>
                {tr('Elimina definitivamente')}
              </Button>
            </>
          ) : (
            <>
              <Button className="small" onClick={() => confirmDiscard(true)}>
                {tr('Scarta bozza')}
              </Button>
              <Button
                className="small"
                primary
                onClick={async () => {
                  await book.load('draft')
                  ready()
                }}
              >
                {tr('Recupera bozza')}
              </Button>
            </>
          )}
        </div>
      )}
      {state.issue && (
        <div className="td-banner" role="alert">
          {tr(state.issue)}
        </div>
      )}
      <div className="td-bar" inert={busy}>
        <Button
          className="plain td-title"
          data-three-action="open"
          label={tr('Le mie scene')}
          onClick={() => open('open')}
        >
          <FolderOpen size={19} />
          <b>{name}</b>
          <ChevronDown size={16} />
        </Button>
        <small className="td-indicator" role="status">
          {loading
            ? tr('Caricamento…')
            : dirty
              ? tr(state.draftSaved ? 'Bozza salvata' : 'Modifiche non salvate')
              : rev
                ? 'v' + rev
                : tr(scene.items.length ? 'Scena di esempio' : 'Nuova scena')}
        </small>
        <div className="td-row td-changes">
          {!!id && (
            <Button className="icon" label={tr('Versioni della scena')} onClick={() => open('history')}>
              <History />
            </Button>
          )}
          <Button className="icon" label={tr('Guida 3D')} onClick={() => open('help')}>
            <CircleHelp />
          </Button>
          <Button
            className="icon"
            disabled={!previous}
            label={tr('Annulla modifica')}
            data-three-action="undo"
            onClick={() => undo()}
          >
            <Undo2 />
          </Button>
          <Button
            className="icon"
            disabled={!next}
            label={tr('Ripeti modifica')}
            data-three-action="redo"
            onClick={() => undo(true)}
          >
            <Redo2 />
          </Button>
        </div>
        <div className="td-row td-files">
          <Button className="small" onClick={() => file.current?.click()}>
            <FileUp size={17} />
            {tr('Importa')}
          </Button>
          <Button className="small" data-three-action="save" onClick={() => open('save')}>
            <Save size={17} />
            {tr('Salva')}
          </Button>
          <Button
            primary
            className="small"
            disabled={!visible}
            data-three-action="export"
            onClick={() => open('export')}
          >
            <Download size={17} />
            {tr('Esporta')}
          </Button>
        </div>
      </div>
      <div className="td-work" data-expand={expanded} inert={busy}>
        {!expanded && (
          <aside className="td-left">
            <div className="td-line">
              <h3>{tr('Forme')}</h3>
              <Plus size={16} />
            </div>
            <div className="td-palette">
              {shapes.map((key) => {
                const [Icon, label] = palette[key]
                return (
                  <Button
                    key={key}
                    className="small"
                    data-three-action={'add-' + key}
                    disabled={full}
                    onClick={() => shape(key)}
                  >
                    <Icon size={20} />
                    {tr(label)}
                  </Button>
                )
              })}
            </div>
            <div className="td-line">
              <h3>{tr('Scena')}</h3>
              <small>{scene.items.length}</small>
            </div>
            <div className="td-items">
              {!scene.items.length && (
                <p className="muted">{tr('Aggiungi una forma o importa un modello.')}</p>
              )}
              {scene.items.map((row) => {
                const Icon = palette[row.kind][0]
                return (
                  <div
                    key={row.id}
                    className="td-entry"
                    id={'td-' + row.id}
                    data-selected={active === row.id}
                    data-hidden={!row.visible}
                  >
                    <Button
                      className="plain"
                      aria-pressed={active === row.id}
                      title={row.name}
                      onClick={() => choose(row.id)}
                    >
                      <Icon size={16} />
                      <span>{row.name || tr(palette[row.kind][1])}</span>
                    </Button>
                    <Button
                      className="icon"
                      label={tr(row.visible ? 'Nascondi' : 'Mostra') + ' · ' + row.name}
                      onClick={() => book.patch(row.id, { visible: !row.visible })}
                    >
                      {row.visible ? <Eye /> : <EyeOff />}
                    </Button>
                  </div>
                )
              })}
            </div>
          </aside>
        )}
        <div
          className="td-stage"
          onDrop={(e) => {
            e.preventDefault()
            drag(false)
            void files(Array.from(e.dataTransfer.files))
          }}
          onDragOver={(e) => {
            e.preventDefault()
            if (e.dataTransfer.types.includes('Files')) drag(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) drag(false)
          }}
        >
          <div className="td-bar td-tools" role="group" aria-label={tr('Strumenti 3D')}>
            <div className="td-row">
              {tools.map((t) => {
                const [Icon, title, key] = actions[t]
                return (
                  <Button
                    key={t}
                    className="icon"
                    aria-pressed={tool === t}
                    label={tr(title)}
                    hint={tr(title) + (key ? ' · ' + key : '')}
                    disabled={playing || (t !== 'orbit' && (!gpu || !item?.visible))}
                    onClick={() => {
                      setTool(t)
                      canvas.current?.focus({ preventScroll: true })
                    }}
                  >
                    <Icon />
                  </Button>
                )
              })}
            </div>
            <div className="td-row">
              <Button
                className="icon"
                label={tr('Aggancia')}
                aria-pressed={snap}
                disabled={!gpu || playing}
                onClick={() => magnet(!snap)}
              >
                <Magnet />
              </Button>
              <Button
                className="icon"
                label={tr('Griglia e assi')}
                aria-pressed={guides}
                disabled={!gpu || playing}
                onClick={() => grid(!guides)}
              >
                <Grid2x2 />
              </Button>
            </div>
            <div className="td-row">
              <Button className="icon" label={tr('Inquadra tutto')} onClick={() => frame()}>
                <Scan />
              </Button>
              <Button
                className="icon"
                label={tr('Inquadra selezione')}
                disabled={!item?.visible}
                onClick={() => frame(true)}
              >
                <Focus />
              </Button>
              <Button
                className="icon"
                label={tr(expanded ? 'Mostra pannelli' : 'Nascondi pannelli')}
                aria-pressed={expanded}
                onClick={() => expand(!expanded)}
              >
                {expanded ? <Shrink /> : <Expand />}
              </Button>
            </div>
          </div>
          <div className="td-canvas">
            <canvas
              aria-label={tr('Vista della scena')}
              ref={canvas}
              tabIndex={0}
              onKeyDown={keys}
              onPointerDown={(e) => e.currentTarget.focus({ preventScroll: true })}
            />
            {dragging && (
              <div className="td-drop">
                <FileUp size={30} />
                {tr('Importa modello')}
              </div>
            )}
            {!visible && (
              <div className="td-drop">
                <BoxSelect size={34} />
                {tr('La scena non contiene oggetti visibili.')}
              </div>
            )}
            {(!gpu || failure) && !loading && (
              <div role="status" className="td-fallback">
                {tr(
                  failure
                    ? 'WebGL 2 non disponibile'
                    : 'Vista a filo di ferro. Usa i valori numerici. PNG e WebM richiedono WebGL 2.',
                )}
              </div>
            )}
          </div>
          <div className="td-bar td-camera">
            <div className="td-row">
              <Camera size={17} />
              {angles.map(([view, label]) => (
                <Button className="plain" key={view} onClick={() => frame(false, view)}>
                  {tr(label)}
                </Button>
              ))}
            </div>
            <Button
              primary
              className="small"
              disabled={!visible || failure}
              data-three-action="play"
              aria-pressed={playing}
              onClick={() => play(!playing)}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
              {tr(playing ? 'Pausa' : 'Anteprima')}
            </Button>
          </div>
        </div>
        {!expanded && (
          <Inspector
            book={book}
            data={scene}
            advanced={advanced}
            viewer={viewer}
            item={item}
            pane={pane}
            setPane={(p) => {
              play(false)
              show(p)
            }}
            duplicate={duplicate}
            remove={remove}
            chooseMap={() => map.current?.click()}
          />
        )}
      </div>
      <div className="td-footer">
        <small>
          {number(stats.meshes)} {tr('mesh')}
        </small>
        <small>
          {number(stats.triangles)} {tr('triangoli')}
        </small>
        <small>
          {number(stats.maps)} {tr('texture')}
        </small>
        {advanced && (
          <>
            <small>
              {tr('Memoria stimata')} · {formatBytes(stats.bytes)}
            </small>
            {!!stats.normalFixes && (
              <small>
                {tr('Normali rigenerate')} · {stats.normalFixes}
              </small>
            )}
            {!!stats.noUV && (
              <small>
                {tr('Mesh senza UV')} · {stats.noUV}
              </small>
            )}
            {!!stats.missing && (
              <small>
                {tr('Materiali mancanti')} · {stats.missing}
              </small>
            )}
          </>
        )}
        <small className="td-hint">{tr('Trascina per orbitare · Rotellina per zoom')}</small>
      </div>
      {dialog &&
        (dialog === 'export' ? (
          <ExportDialog book={book} viewer={viewer} close={() => modal(undefined)} />
        ) : (
          <FileDialog
            book={book}
            dialog={dialog}
            saved={saved}
            ready={ready}
            close={() => modal(undefined)}
          />
        ))}
    </section>
  )
}

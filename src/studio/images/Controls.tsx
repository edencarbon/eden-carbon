import { useEffect, useRef, useState } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  ArrowDown,
  ArrowUp,
  Brush,
  Circle,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Image as ImageIcon,
  LockKeyhole,
  LockKeyholeOpen,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  Type,
} from 'lucide-react'
import { Button, Select } from '../../ui'
import { tr } from '../../i18n'
import { autoText } from './paint'
import {
  append,
  blends,
  clamp,
  edit,
  fonts,
  layerNames,
  makeId,
  MAX_DIM,
  MAX_LAYERS,
  move,
  neutral,
  remove,
  reorder,
  toneValue,
  type Layer,
  type Tool,
  type Tone,
} from './model'
import type { ImageSession } from './session'

const icons = { photo: ImageIcon, text: Type, ellipse: Circle, rect: Square, ink: Brush, erase: Eraser }
const tones: Record<keyof Tone, string> = {
  exposure: 'Esposizione',
  contrast: 'Contrasto',
  saturation: 'Saturazione',
  shadows: 'Ombre',
  midtones: 'Mezzitoni',
  highlights: 'Luci',
}
const blendNames: Record<(typeof blends)[number], string> = {
  'source-over': 'Normale',
  multiply: 'Moltiplica',
  screen: 'Scolora',
  overlay: 'Sovrapponi',
  difference: 'Differenza',
  lighter: 'Somma',
}
function Curves({ tone }: { tone: Tone }) {
  const points = Array.from(
    { length: 65 },
    (_, i) => i * 4 + ',' + (255 - toneValue((i * 255) / 64, tone)).toFixed(2),
  ).join(' ')
  return (
    <div className="im-curve">
      <span>{tr('Curva tonale')}</span>
      <svg viewBox="0 0 256 255" preserveAspectRatio="none" aria-hidden="true">
        <path
          d="M0 64H256M0 128H256M0 192H256M64 0V255M128 0V255M192 0V255"
          stroke="var(--line)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M0 255L256 0"
          fill="none"
          stroke="var(--quiet)"
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          fill="none"
          points={points}
          stroke="var(--emphasis)"
          strokeWidth="1.7"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  )
}
function Thumbnail({ src }: { src: HTMLImageElement }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const k = 52 / Math.max(1, src.naturalWidth, src.naturalHeight)
    const w = src.naturalWidth * k,
      h = src.naturalHeight * k
    ctx.clearRect(0, 0, 52, 52)
    ctx.drawImage(src, (52 - w) / 2, (52 - h) / 2, w, h)
  }, [src])
  return <canvas aria-hidden="true" className="im-thumb" width="52" height="52" ref={ref} />
}
export function Color({ label, value, set }: { label: string; value: string; set: (v: string) => void }) {
  return (
    <label className="im-tint">
      <span>{tr(label)}</span>
      <input aria-label={tr(label)} value={value} type="color" onChange={(e) => set(e.target.value)} />
      <output>{value.toUpperCase()}</output>
    </label>
  )
}
export function Slider({
  label,
  value,
  min = 0,
  max = 100,
  set,
  units = '',
}: {
  label: string
  value: number
  min?: number
  max?: number
  set: (n: number) => void
  units?: string
}) {
  return (
    <label className="im-slide">
      <span>
        {tr(label)}
        <output>
          {Math.round(value)}
          {units}
        </output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        aria-label={tr(label)}
        onChange={(e) => set(+e.currentTarget.value)}
      />
    </label>
  )
}
export function Metric({
  name,
  value,
  min = -MAX_DIM * 4,
  max = MAX_DIM * 4,
  set,
}: {
  name: string
  value: number
  min?: number
  max?: number
  set: (n: number) => void
}) {
  const [draft, input] = useState(String(Math.round(value)))
  useEffect(() => input(String(Math.round(value))), [value])
  return (
    <label>
      {tr(name)}
      <input
        aria-label={tr(name)}
        type="number"
        min={min}
        max={max}
        value={draft}
        onChange={(e) => input(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
        onBlur={() => {
          const v = draft && Number.isFinite(+draft) ? clamp(Math.round(+draft), min, max) : Math.round(value)
          input(String(v))
          if (v !== Math.round(value)) set(v)
        }}
      />
    </label>
  )
}
export function removeLayer(book: ImageSession) {
  const { sheet, selection } = book.get()
  if (!selection || sheet.layers.find((l) => l.id === selection)?.locked) return
  const next = remove(sheet, selection)
  book.edit({ sheet: next, selection: next.layers.at(-1)?.id || '' })
}
export function duplicateLayer(book: ImageSession) {
  const { sheet, selection } = book.get()
  const l = sheet.layers.find((x) => x.id === selection)
  if (!l) return
  const n = {
    ...l,
    id: makeId(),
    x: l.x + sheet.width * 0.04,
    y: l.y + sheet.height * 0.04,
    group: '',
    locked: false,
    visible: true,
  }
  book.edit({ sheet: append(sheet, n), selection: n.id })
}
export function Layers({ book, pick }: { book: ImageSession; pick: (id: string) => void }) {
  const { sheet, selection } = book.get()
  const pos = sheet.layers.findIndex((l) => l.id === selection)
  const update = (id: string, data: Partial<Layer>) => book.edit({ sheet: edit(sheet, id, data) })
  const shift = (d: number) => book.edit({ sheet: reorder(sheet, selection, d) })
  return (
    <section className="im-panel im-stack">
      <header>
        <h3>{tr('Livelli')}</h3>
        <span>{sheet.layers.length}</span>
      </header>
      <div className="im-layers">
        {sheet.layers
          .slice()
          .reverse()
          .map((l, i) => {
            const Icon = icons[l.kind]
            const source = book.get().images.get(l.source)
            return (
              <div key={l.id} className="im-layer" data-active={selection === l.id} data-layer={l.kind}>
                <Button
                  className="plain icon"
                  label={tr(l.visible ? 'Nascondi livello' : 'Mostra livello')}
                  onClick={() => update(l.id, { visible: !l.visible })}
                >
                  {l.visible ? <Eye /> : <EyeOff />}
                </Button>
                <Button className="plain im-pick" aria-pressed={selection === l.id} onClick={() => pick(l.id)}>
                  {source ? <Thumbnail src={source} /> : <Icon />}
                  <span>
                    {l.kind === 'text' && l.text
                      ? l.text.split('\n')[0]
                      : tr(layerNames[l.kind]) + ' ' + (sheet.layers.length - i)}
                  </span>
                </Button>
                <Button
                  className="plain icon"
                  label={tr(l.locked ? 'Sblocca livello' : 'Blocca livello')}
                  onClick={() => update(l.id, { locked: !l.locked })}
                >
                  {l.locked ? <LockKeyhole /> : <LockKeyholeOpen />}
                </Button>
              </div>
            )
          })}
        {!sheet.layers.length && <p>{tr('Aggiungi una foto, una forma o del testo.')}</p>}
      </div>
      <div className="im-buttons">
        <Button
          className="plain icon"
          label={tr('Alza livello')}
          disabled={pos < 0 || pos === sheet.layers.length - 1 || sheet.layers[pos]?.locked}
          onClick={() => shift(1)}
        >
          <ArrowUp />
        </Button>
        <Button
          className="plain icon"
          label={tr('Abbassa livello')}
          disabled={pos <= 0 || sheet.layers[pos]?.locked}
          onClick={() => shift(-1)}
        >
          <ArrowDown />
        </Button>
        <Button
          className="plain icon"
          label={tr('Duplica livello')}
          disabled={pos < 0 || sheet.layers.length >= MAX_LAYERS}
          onClick={() => duplicateLayer(book)}
        >
          <Copy />
        </Button>
        <Button
          className="plain icon"
          label={tr('Rimuovi livello')}
          disabled={pos < 0 || sheet.layers[pos].locked}
          onClick={() => removeLayer(book)}
        >
          <Trash2 />
        </Button>
      </div>
    </section>
  )
}

interface Props {
  book: ImageSession
  advanced: boolean
  tool: Tool
  color: string
  setColor: (s: string) => void
  stroke: number
  setStroke: (n: number) => void
}
export function Inspector({ book, advanced, tool, color, setColor, stroke, setStroke }: Props) {
  const { sheet, selection } = book.get()
  const l = sheet.layers.find((x) => x.id === selection)
  const bg = (background: string) => book.edit({ sheet: { ...sheet, background } }, 'bg')
  const draw = tool === 'ink' || tool === 'erase'
  function adjust(patch: Partial<Layer>, key = '', text = false) {
    if (!l || l.locked) return
    if (text) patch = autoText({ ...l, ...patch }, sheet.width)
    book.edit({ sheet: edit(sheet, l.id, patch) }, key ? l.id + key : '')
  }
  const shift = (x: number, y: number) => l && book.edit({ sheet: move(sheet, l.id, x, y) })
  const lower = l && sheet.layers[sheet.layers.indexOf(l) - 1]
  const link = () => {
    if (!l || !lower) return
    const group = lower.group || makeId()
    const next = edit(sheet, l.id, { group })
    book.edit({ sheet: edit(next, lower.id, { group }) })
  }
  const unlink = () => adjust({ group: '' })
  const [lock, setLock] = useState(true)
  const size = (w: number, h: number) => {
    if (!l) return
    const fx = Math.min((MAX_DIM * 4) / l.width, w / l.width)
    const fy = Math.min((MAX_DIM * 4) / l.height, h / l.height)
    const k = clamp(
      lock ? (fx !== 1 ? fx : fy) : Math.min(fx, fy),
      0.001,
      (MAX_DIM * 4) / Math.max(l.width, l.height),
    )
    adjust({
      width: Math.max(1, l.width * (lock ? k : fx)),
      height: Math.max(1, l.height * (lock ? k : fy)),
      stroke: Math.max(0.01, l.stroke * k),
    })
  }
  return (
    <section className="im-panel im-props">
      <header>
        <h3>{tr(draw ? layerNames[tool] : tool === 'crop' ? 'Ritaglio' : l ? layerNames[l.kind] : 'Proprietà')}</h3>
      </header>
      {draw ? (
        <>
          <Slider
            label="Dimensione tratto"
            value={stroke}
            set={setStroke}
            min={1}
            max={Math.max(64, Math.min(800, Math.round(Math.min(sheet.width, sheet.height) / 3)))}
            units=" px"
          />
          {tool === 'ink' ? (
            <Color label="Colore tratto" value={color} set={setColor} />
          ) : (
            <p>{tr('La gomma rende trasparenti i livelli sotto la traccia. Rimuovi la traccia per annullare.')}</p>
          )}
        </>
      ) : tool === 'crop' ? (
        <p>{tr('Trascina un riquadro sulla tela e conferma il ritaglio.')}</p>
      ) : !l ? (
        <p>{tr('Seleziona un livello per modificarlo.')}</p>
      ) : l.locked ? (
        <p>{tr('Sblocca il livello dal pannello Livelli per modificarlo.')}</p>
      ) : (
        <>
          {l.kind === 'text' && (
            <>
              <label>
                {tr('Testo del livello')}
                <textarea
                  value={l.text}
                  maxLength={640}
                  rows={2}
                  onChange={(e) =>
                    adjust({ text: e.target.value.split('\n').slice(0, 24).join('\n') }, 'text', true)
                  }
                />
              </label>
              <div className="im-row">
                <Select
                  items={[...fonts]}
                  label={tr('Carattere')}
                  value={l.font}
                  onChange={(font) => adjust({ font: font as Layer['font'] }, '', true)}
                />
                <Button
                  className={'small ' + (l.bold ? 'selected' : '')}
                  label={tr('Grassetto')}
                  aria-pressed={l.bold}
                  onClick={() => adjust({ bold: !l.bold }, '', true)}
                >
                  <b>B</b>
                </Button>
              </div>
            </>
          )}
          {l.kind !== 'photo' && l.kind !== 'erase' && (
            <Color label="Colore livello" value={l.color} set={(color) => adjust({ color }, 'color')} />
          )}
          <Slider label="Opacità" units="%" value={l.opacity} set={(opacity) => adjust({ opacity }, 'opacity')} />
          {l.kind === 'photo' && (
            <>
              {(['exposure', 'contrast', 'saturation'] as const).map((key) => (
                <Slider
                  label={tones[key]}
                  key={key}
                  min={-100}
                  value={l[key]}
                  set={(v) => adjust({ [key]: v }, key)}
                />
              ))}
              {advanced && (
                <>
                  <Curves tone={l} />
                  {(['shadows', 'midtones', 'highlights'] as const).map((key) => (
                    <Slider
                      label={tones[key]}
                      key={key}
                      min={-100}
                      value={l[key]}
                      set={(v) => adjust({ [key]: v }, key)}
                    />
                  ))}
                </>
              )}
              <Button className="small" onClick={() => adjust(neutral)}>
                <RotateCcw />
                {tr('Azzera regolazioni')}
              </Button>
            </>
          )}
          <div className="im-buttons">
            <Button
              className="plain icon"
              label={tr('Centra orizzontalmente')}
              onClick={() => shift(sheet.width / 2, l.y)}
            >
              <AlignCenterHorizontal />
            </Button>
            <Button
              className="plain icon"
              label={tr('Centra verticalmente')}
              onClick={() => shift(l.x, sheet.height / 2)}
            >
              <AlignCenterVertical />
            </Button>
            <Button
              className="plain icon"
              label={tr('Ruota di 90°')}
              onClick={() => adjust({ angle: (l.angle + 90) % 360 })}
            >
              <RotateCw />
            </Button>
            <Button
              className="plain icon"
              label={tr('Rifletti in orizzontale')}
              onClick={() => adjust({ flipX: !l.flipX })}
            >
              <FlipHorizontal2 />
            </Button>
            <Button
              className="plain icon"
              label={tr('Rifletti in verticale')}
              onClick={() => adjust({ flipY: !l.flipY })}
            >
              <FlipVertical2 />
            </Button>
          </div>
          <details open={advanced || undefined}>
            <summary>{tr('Trasformazione')}</summary>
            <div className="im-fields">
              <Metric name="X" value={l.x} set={(x) => shift(x, l.y)} />
              <Metric name="Y" value={l.y} set={(y) => shift(l.x, y)} />
              <Metric name="Larghezza livello" min={1} value={l.width} set={(w) => size(w, l.height)} />
              <Metric name="Altezza livello" min={1} value={l.height} set={(h) => size(l.width, h)} />
            </div>
            <label className="check">
              <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />
              {tr('Mantieni proporzioni')}
            </label>
            <Slider
              label="Angolo"
              min={-360}
              max={360}
              units="°"
              value={l.angle}
              set={(angle) => adjust({ angle }, 'rotation')}
            />
          </details>
          {l.kind !== 'erase' && (
            <details open={advanced || undefined}>
              <summary>{tr('Maschera e fusione')}</summary>
              <label>
                {tr('Maschera')}
                <Select
                  label={tr('Maschera')}
                  items={[
                    ['none', tr('Nessuna')],
                    ['circle', tr('Ellisse')],
                    ['round', tr('Angoli arrotondati')],
                  ]}
                  value={l.mask}
                  onChange={(mask) => adjust({ mask: mask as Layer['mask'] })}
                />
              </label>
              <label>
                {tr('Fusione')}
                <Select
                  label={tr('Fusione')}
                  items={blends.map((k) => [k, tr(blendNames[k])])}
                  value={l.blend}
                  onChange={(blend) => adjust({ blend: blend as Layer['blend'] })}
                />
              </label>
              <Button
                className="small"
                disabled={!l.group && (!lower || lower.locked)}
                onClick={l.group ? unlink : link}
              >
                {tr(l.group ? 'Scollega movimento' : 'Muovi con il livello sotto')}
              </Button>
            </details>
          )}
        </>
      )}
      <div className="im-paper">
        <label className="check">
          <input
            type="checkbox"
            checked={!sheet.background}
            onChange={(e) => bg(e.target.checked ? '' : '#ffffff')}
          />
          {tr('Sfondo trasparente')}
        </label>
        {sheet.background && <Color label="Colore sfondo" value={sheet.background} set={bg} />}
      </div>
    </section>
  )
}

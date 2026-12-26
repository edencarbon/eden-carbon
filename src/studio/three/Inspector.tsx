import { useState } from 'react'
import { Box, SunMedium, ImagePlus, Trash2, Check, KeyRound, Copy, Focus, Camera } from 'lucide-react'
import { tr, regional } from '../../i18n'
import { Button, Select } from '../../ui'
import { fail } from '../../client'
import { finishes, palette, limit, poseOf, rounded } from './model'
import type { Item, SceneData, Vec } from './model'
import { pivotPatch } from './objects'
import { assetFor } from './assets'
import type { Session } from './session'
import type { Viewport } from './viewport'

export type Pane = 'object' | 'light' | 'motion'
type Props = {
  book: Session
  data: SceneData
  item?: Item
  advanced: boolean
  pane: Pane
  setPane: (p: Pane) => void
  viewer?: Viewport
  duplicate: () => void
  remove: () => void
  chooseMap: () => void
}
type Numeric = {
  label: string
  value: number
  onChange: (n: number) => void
  min: number
  max: number
  step: number
}
function Scalar({ label, value, min, max, step, onChange }: Numeric) {
  const [edit, type] = useState<string>()
  function commit() {
    if (edit === undefined) return
    const next = Number(edit)
    if (edit.trim() && Number.isFinite(next) && next !== value) onChange(limit(next, min, max))
    type(undefined)
  }
  return (
    <input
      aria-label={label}
      type="number"
      min={min}
      max={max}
      step={step}
      value={edit ?? rounded(value)}
      onChange={(e) => type(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
        if (e.key === 'Escape') {
          e.preventDefault()
          type(undefined)
        }
      }}
    />
  )
}
function Vector({
  value,
  label,
  change,
  min,
  max,
  factor,
  unit,
  step,
}: {
  value: Vec
  label: string
  change: (v: Vec) => void
  factor: number
  unit: string
  step: number
  min: number
  max: number
}) {
  return (
    <div className="td-vector">
      <small>
        {label}
        {unit ? ' · ' + unit : ''}
      </small>
      <div>
        {value.map((n, i) => (
          <label key={i}>
            <span>{'XYZ'[i]}</span>
            <Scalar
              label={label + ' ' + 'XYZ'[i]}
              min={min * factor}
              max={max * factor}
              step={step}
              value={n * factor}
              onChange={(v) => {
                const out: Vec = [...value]
                out[i] = rounded(v / factor)
                change(out)
              }}
            />
          </label>
        ))}
      </div>
    </div>
  )
}
function Slider({ label, value, min, max, step, onChange, suffix = '' }: Numeric & { suffix?: string }) {
  return (
    <label className="td-slider">
      <span>
        {label}
        <output>
          {value.toLocaleString(regional(), { maximumFractionDigits: 2 })}
          {suffix}
        </output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        step={step}
        aria-label={label}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
    </label>
  )
}
export function Inspector({
  book,
  data,
  item,
  advanced,
  pane,
  setPane,
  viewer,
  duplicate,
  remove,
  chooseMap,
}: Props) {
  const [unit, units] = useState('m')
  const factor = unit === 'm' ? 1 : unit === 'cm' ? 100 : 1000
  const patch = (delta: Partial<Item>, key = '') => {
    if (item)
      try {
        book.patch(item.id, delta, key)
      } catch (e) {
        fail(e)
      }
  }
  const paint = item?.finish
  const bounds = item ? assetFor(book.bank, item).bounds : undefined
  const dimensions =
    item && bounds
      ? bounds.max
          .clone()
          .sub(bounds.min)
          .toArray()
          .map((n, i) =>
            (n * item.scale[i] * factor).toLocaleString(regional(), { maximumSignificantDigits: 5 }),
          )
          .join(' × ')
      : ''
  const finish = (delta: Partial<Item['finish']>, key = '') => {
    if (paint) patch({ finish: { ...paint, ...delta }, original: false }, key)
  }
  const position = tr('Posizione'),
    rot = tr('Rotazione'),
    scale = tr('Scala')
  const keyframe = (camera: boolean, clear = false) => {
    if (camera) book.edit({ endCamera: clear ? undefined : (viewer?.camera ?? data.camera) })
    else if (item) patch({ end: clear ? undefined : poseOf(item) })
  }
  const views = [
    ['object', Box, 'Oggetto'],
    ['light', SunMedium, 'Luce'],
    ['motion', KeyRound, 'Movimento'],
  ] as const
  return (
    <aside className="td-right">
      <div className="td-pane" role="group" aria-label={tr('Proprietà 3D')}>
        {views.map(([key, Icon, text]) => (
          <Button key={key} className="plain" aria-pressed={pane === key} onClick={() => setPane(key)}>
            <Icon size={16} />
            {tr(text)}
          </Button>
        ))}
      </div>
      <div className="td-inspector">
        {pane === 'object' &&
          (!item || !paint ? (
            <p className="muted">{tr('Scegli un oggetto nella scena.')}</p>
          ) : (
            <>
              <div className="td-row">
                <input
                  aria-label={tr('Nome oggetto')}
                  maxLength={70}
                  value={item.name}
                  onChange={(e) => patch({ name: e.target.value }, 'name')}
                />
                <Button className="icon" label={tr('Duplica oggetto')} onClick={duplicate}>
                  <Copy />
                </Button>
                <Button className="icon" label={tr('Rimuovi oggetto')} onClick={remove}>
                  <Trash2 />
                </Button>
              </div>
              <div className="td-line">
                <b>{tr('Materiale')}</b>
                <div className="td-paint">
                  <output>{paint.color.toUpperCase()}</output>
                  <input
                    type="color"
                    aria-label={tr('Colore materiale')}
                    value={paint.color}
                    onChange={(e) => finish({ color: e.currentTarget.value }, 'color')}
                  />
                </div>
              </div>
              {item.asset && (
                <label className="td-switch">
                  <input
                    type="checkbox"
                    checked={item.original}
                    onChange={(e) => patch({ original: e.target.checked })}
                  />
                  {tr('Materiali originali')}
                </label>
              )}
              <div className="td-swatches">
                {palette.map((c) => (
                  <button
                    type="button"
                    className="td-swatch"
                    key={c}
                    aria-label={tr('Colore materiale') + ' ' + c}
                    style={{
                      backgroundColor: c,
                      color: ['#343944', '#51769e', '#a35554'].includes(c) ? 'white' : '#141414',
                    }}
                    onClick={() => finish({ color: c })}
                  >
                    {!item.original && paint.color === c && <Check size={17} />}
                  </button>
                ))}
              </div>
              <Select
                label={tr('Finitura')}
                value={
                  item.original
                    ? ''
                    : String(
                        finishes.findIndex(
                          (f) =>
                            f.color === paint.color && f.rough === paint.rough && f.metal === paint.metal,
                        ),
                      )
                }
                items={[
                  ['-1', tr('Personalizzata')],
                  ...(item.asset ? [['', tr('Materiali originali')] as [string, string]] : []),
                  ...['Acciaio', 'Ceramica', 'Rame', 'Basalto'].map(
                    (name, i) => [String(i), tr(name)] as [string, string],
                  ),
                ]}
                onChange={(v) => {
                  if (v === '') patch({ original: true })
                  else if (Number(v) >= 0) patch({ finish: finishes[Number(v)], original: false })
                  else patch({ original: false })
                }}
              />
              <Slider
                label={tr('Metallicità')}
                min={0}
                max={100}
                step={1}
                value={Math.round(100 * paint.metal)}
                onChange={(v) => finish({ metal: v / 100 }, 'metal')}
                suffix="%"
              />
              <Slider
                label={tr('Rugosità')}
                min={0}
                max={100}
                step={1}
                value={Math.round(100 * paint.rough)}
                onChange={(v) => finish({ rough: v / 100 }, 'rough')}
                suffix="%"
              />
              {advanced && (
                <>
                  <Slider
                    label={tr('Opacità')}
                    min={1}
                    max={100}
                    step={1}
                    value={Math.round(100 * paint.opacity)}
                    onChange={(v) => finish({ opacity: v / 100 }, 'opacity')}
                    suffix="%"
                  />
                  <div className="td-row">
                    <Button className="small" onClick={chooseMap}>
                      <ImagePlus size={16} />
                      {tr(paint.map ? 'Cambia trama' : 'Carica trama')}
                    </Button>
                    {paint.map && (
                      <Button
                        className="icon"
                        label={tr('Rimuovi trama')}
                        onClick={() => finish({ map: undefined })}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </>
              )}
              <details open={advanced} className="td-transform">
                <summary>{tr('Trasformazioni')}</summary>
                <div key={item.id}>
                  <div className="td-row">
                    <Select label={tr('Unità')} items={['m', 'cm', 'mm']} value={unit} onChange={units} />
                    <Select
                      label={tr('Perno')}
                      items={[
                        ['center', tr('Centro')],
                        ['base', tr('Base')],
                      ]}
                      value={item.pivot}
                      onChange={(v) => patch(pivotPatch(book.bank, item, v === 'base' ? 'base' : 'center'))}
                    />
                  </div>
                  <small>
                    {tr('Dimensioni locali')} · {dimensions} {unit}
                  </small>
                  <Vector
                    value={item.position}
                    label={position}
                    min={-10000}
                    max={10000}
                    step={0.01 * factor}
                    factor={factor}
                    unit={unit}
                    change={(p) => patch({ position: p })}
                  />
                  <Vector
                    value={item.rotation}
                    label={rot}
                    min={-3600}
                    max={3600}
                    step={1}
                    factor={1}
                    unit="°"
                    change={(p) => patch({ rotation: p })}
                  />
                  <Vector
                    value={item.scale}
                    label={scale}
                    min={0.001}
                    max={1000}
                    step={0.05}
                    factor={1}
                    unit="×"
                    change={(p) => patch({ scale: p })}
                  />
                  <Button className="small" onClick={() => patch({ rotation: [0, 0, 0], scale: [1, 1, 1] })}>
                    {tr('Ripristina rotazione e scala')}
                  </Button>
                </div>
              </details>
            </>
          ))}
        {pane === 'light' && (
          <>
            <div className="td-line">
              <b>{tr('Sfondo scena')}</b>
              <div className="td-paint">
                <output>{data.background.toUpperCase()}</output>
                <input
                  type="color"
                  aria-label={tr('Sfondo scena')}
                  value={data.background}
                  onChange={(e) => book.edit({ background: e.currentTarget.value }, 'sky')}
                />
              </div>
            </div>
            <div className="td-swatches">
              {['#0d0e10', '#25282d', '#3a4141', '#635347', '#45586a', '#b9bec5', '#ebe7df', '#ffffff'].map(
                (c) => (
                  <button
                    className="td-swatch"
                    type="button"
                    aria-label={tr('Sfondo scena') + ' ' + c}
                    key={c}
                    style={{ backgroundColor: c }}
                    onClick={() => book.edit({ background: c })}
                  />
                ),
              )}
            </div>
            <Slider
              label={tr('Luce principale')}
              min={0}
              max={10}
              step={0.05}
              value={data.light}
              onChange={(v) => book.edit({ light: v }, 'light')}
            />
            <Slider
              label={tr('Direzione della luce')}
              min={-180}
              max={180}
              step={1}
              value={data.rotation}
              onChange={(v) => book.edit({ rotation: v }, 'direction')}
              suffix="°"
            />
            <Slider
              label={tr('Luce ambiente')}
              min={0}
              max={4}
              step={0.05}
              value={data.ambient}
              onChange={(v) => book.edit({ ambient: v }, 'ambient')}
            />
            <label className="td-switch">
              <input
                type="checkbox"
                checked={data.shadows}
                onChange={(e) => book.edit({ shadows: e.target.checked })}
              />
              {tr('Ombre')}
            </label>
            <label className="td-switch">
              <input
                type="checkbox"
                disabled={!data.shadows}
                checked={data.floor}
                onChange={(e) => book.edit({ floor: e.target.checked })}
              />
              {tr('Ombra sul piano')}
            </label>
            <Button
              className="small"
              onClick={() =>
                book.edit({
                  light: 3.05,
                  rotation: -26,
                  ambient: 0.64,
                  shadows: true,
                  floor: true,
                  background: '#25282d',
                })
              }
            >
              {tr('Ripristina luce e sfondo')}
            </Button>
          </>
        )}
        {pane === 'motion' && (
          <>
            <b>{tr('Animazione di 6 secondi')}</b>
            <p className="muted">
              {tr(
                'Senza fotogrammi chiave la camera ruota intorno alla scena. Per creare un movimento, registra la posa finale e poi imposta quella iniziale.',
              )}
            </p>
            {item && (
              <>
                <div className="td-line">
                  <span>{item.name}</span>
                  {item.end && <Check size={16} />}
                </div>
                <div className="td-row">
                  <Button className="small" onClick={() => keyframe(false)}>
                    <Focus size={17} />
                    {tr('Registra posa finale')}
                  </Button>
                  {item.end && (
                    <Button
                      className="icon"
                      label={tr('Rimuovi posa finale')}
                      onClick={() => keyframe(false, true)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </>
            )}
            <div className="td-line">
              <span>{tr('Camera')}</span>
              {data.endCamera && <Check size={16} />}
            </div>
            <div className="td-row">
              <Button className="small" onClick={() => keyframe(true)}>
                <Camera size={17} />
                {tr('Registra vista finale')}
              </Button>
              {data.endCamera && (
                <Button
                  className="icon"
                  label={tr('Rimuovi vista finale')}
                  onClick={() => keyframe(true, true)}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
            <small>
              {tr('L’anteprima riproduce anche la prima animazione incorporata nei modelli importati.')}
            </small>
          </>
        )}
      </div>
    </aside>
  )
}

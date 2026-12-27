import { useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { Crop, Maximize2, Scan, Square, SquareDashed, ZoomIn, X } from 'lucide-react'
import { tr } from '../i18n'
import { Button } from '../ui'
import { adjust, areaOf, type Area, type ImageFrame } from './pixels'

type Props = {
  image: ImageFrame
  selection: Area | null
  choose: (a: Area | null) => void
  apply: (action: 'cover' | 'crop') => void
  editable: boolean
}
const keys = ['x', 'y', 'width', 'height'] as const
const labels = { x: 'Sinistra', y: 'Alto', width: 'Larghezza', height: 'Altezza' }

export default function ImagePanel({ image, selection, choose, apply, editable }: Props) {
  const { canvas } = image
  const host = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; id: number } | null>(null)
  const [zoom, setZoom] = useState(false)
  useLayoutEffect(() => {
    const node = host.current!
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', tr('Anteprima locale'))
    node.replaceChildren(canvas)
    setZoom(false)
    return () => canvas.remove()
  }, [canvas])
  function point(e: PointerEvent<HTMLDivElement>) {
    const bounds = e.currentTarget.getBoundingClientRect()
    return {
      x: ((e.clientX - bounds.left) / bounds.width) * canvas.width,
      y: ((e.clientY - bounds.top) / bounds.height) * canvas.height,
    }
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (!editable || e.button !== 0 || !e.isPrimary || drag.current) return
    e.preventDefault()
    const pos = point(e)
    drag.current = { ...pos, id: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
    choose(areaOf(canvas, pos.x, pos.y, pos.x, pos.y))
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const origin = drag.current
    if (!editable || !origin || origin.id !== e.pointerId) return
    const to = point(e)
    choose(areaOf(canvas, origin.x, origin.y, to.x, to.y))
  }
  function center() {
    const { width: w, height: h } = canvas
    choose(areaOf(canvas, w * 0.2, h * 0.2, w * 0.8, h * 0.8))
  }
  const a = selection
  const oneToOne = zoom ? canvas.width + 'px' : 'min(100%, ' + (canvas.width / canvas.height) * 56 + 'vh)'
  return (
    <section className="desk-card desk-editor" aria-label={tr('Anteprima locale')}>
      <header className="desk-row">
        <h2>{tr('Anteprima locale')}</h2>
        <Button className="small" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
          {zoom ? <Maximize2 /> : <ZoomIn />}
          {zoom ? tr('Adatta alla vista') : '100%'}
        </Button>
      </header>
      <div className="desk-viewport">
        <div
          className="desk-plane"
          style={{ width: oneToOne }}
          data-edit={editable}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={(e) => {
            move(e)
            drag.current = null
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
        >
          <div ref={host} className="desk-image" />
          {a && (
            <span
              className="desk-box"
              style={{
                left: (a.x / canvas.width) * 100 + '%',
                top: (a.y / canvas.height) * 100 + '%',
                width: (a.width / canvas.width) * 100 + '%',
                height: (a.height / canvas.height) * 100 + '%',
              }}
            />
          )}
        </div>
      </div>
      <div className="desk-row desk-meta">
        <span>
          <Scan />
          {tr(image.source === 'screen-still' ? 'Fotogramma dello schermo' : image.source === 'window' ? 'Finestra acquisita' : 'Immagine locale')} · {canvas.width} ×{' '}
          {canvas.height} px
        </span>
        <span>
          {tr('Coperture applicate')} · {image.covers}
        </span>
      </div>
      {editable &&
        (!a ? (
          <div className="desk-row">
            <p>{tr('Trascina per selezionare un’area oppure usa le coordinate.')}</p>
            <Button onClick={center} data-desk-area="">
              <SquareDashed />
              {tr('Definisci area')}
            </Button>
          </div>
        ) : (
          <>
            <div className="desk-coordinates" aria-label={tr('Area in pixel')} role="group">
              {keys.map((key) => {
                const max = {
                  x: canvas.width - 1,
                  y: canvas.height - 1,
                  width: canvas.width - a.x,
                  height: canvas.height - a.y,
                }[key]
                return (
                  <label key={key}>
                    {tr(labels[key])} · px
                    <input
                      data-desk-dim={key}
                      type="number"
                      step={1}
                      min={key === 'x' || key === 'y' ? 0 : 1}
                      max={max}
                      value={a[key]}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => choose(adjust(canvas, a, key, Number(e.target.value)))}
                    />
                  </label>
                )
              })}
            </div>
            <div className="desk-row">
              <div className="desk-actions">
                <Button primary onClick={() => apply('cover')} data-desk-cover="">
                  <Square fill="currentColor" />
                  {tr('Copri in modo permanente')}
                </Button>
                <Button
                  disabled={
                    a.width < 2 || a.height < 2 || (a.width === canvas.width && a.height === canvas.height)
                  }
                  onClick={() => apply('crop')}
                  data-desk-crop=""
                >
                  <Crop />
                  {tr('Ritaglia')}
                </Button>
              </div>
              <Button className="plain" onClick={() => choose(null)}>
                <X />
                {tr('Deseleziona area')}
              </Button>
            </div>
            <small>
              {tr('Le modifiche sono definitive per questa copia. Il file originale resta invariato.')}
            </small>
          </>
        ))}
    </section>
  )
}

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { RotateCw, Scaling } from 'lucide-react'
import { notify } from '../../client'
import { tr } from '../../i18n'
import {
  append,
  clamp,
  edit,
  finishPath,
  hit,
  localPoint,
  MAX_DIM,
  MAX_LAYERS,
  MAX_POINTS,
  move,
  RESOURCE_LIMIT,
  type Box,
  type Layer,
  type Point,
  type Sheet,
  type Tool,
} from './model.ts'
import type { Stock } from './raster.ts'
import { paint, compareBefore } from './paint.ts'
import type { ImageSession } from './session.ts'

interface Props {
  book: ImageSession
  tool: Tool
  zoom: number
  grid: boolean
  compare: number | null
  color: string
  stroke: number
  box: Box | null
  setBox: (r: Box | null) => void
  onFiles: (files: File[]) => void
}
type Drag = {
  point: Point
  pid: number
  mode: Tool | 'rotate' | 'scale'
  initial?: Layer
  path: Point[]
  base: Sheet
}
const percent = (n: number, d: number) => (100 * n) / d + '%'
const position = (r: Box, s: Sheet) => ({
  left: percent(r.x, s.width),
  top: percent(r.y, s.height),
  width: percent(r.width, s.width),
  height: percent(r.height, s.height),
})
function Rectangle({ box, sheet }: { box: Box; sheet: Sheet }) {
  return (
    <div className="im-crop" style={position(box, sheet)}>
      <span>
        {Math.round(box.width)} × {Math.round(box.height)}
      </span>
    </div>
  )
}
function Selection({ layer: l, sheet }: { layer: Layer; sheet: Sheet }) {
  return (
    <div
      className="im-selection"
      style={{ ...position(l, sheet), transform: `translate(-50%, -50%) rotate(${l.angle}deg)` }}
    >
      <span className="im-rotate" data-handle="rotate" title={tr('Ruota livello')}>
        <RotateCw size={14} />
      </span>
      <span className="im-scale" data-handle="scale" title={tr('Ridimensiona livello')}>
        <Scaling size={13} />
      </span>
    </div>
  )
}
function render(element: HTMLCanvasElement, sheet: Sheet, images: Stock, split: number | null) {
  const w = element.clientWidth,
    h = element.clientHeight
  if (!w || !h) return
  const dpr = Math.min(devicePixelRatio || 1, 2, 2048 / Math.max(w, h))
  const width = Math.max(1, Math.round(w * dpr)),
    height = Math.max(1, Math.round(h * dpr))
  if (element.width !== width || element.height !== height) {
    element.width = width
    element.height = height
  }
  const ctx = element.getContext('2d', { alpha: true, colorSpace: 'srgb' })
  if (!ctx) return
  paint(ctx, sheet, images, true)
  if (split !== null) compareBefore(ctx, sheet, images, split)
}
export function Stage({ book, tool, zoom, grid, compare, color, stroke, box, setBox, onFiles }: Props) {
  const { sheet, images, selection, busy } = book.get()
  const surface = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<Drag | null>(null)
  const [frame, setFrame] = useState({ w: 1, h: 1 })
  const [temp, preview] = useState<Sheet | null>(null)
  const [drop, dropping] = useState(false)
  const visible = temp || sheet
  const active = visible.layers.find((l) => l.id === selection)
  useLayoutEffect(() => {
    const el = viewport.current!
    const resize = () => setFrame({ w: el.clientWidth, h: el.clientHeight })
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const scale = Math.max(
    0.00001,
    (Math.min(Math.max(1, frame.w - 58) / sheet.width, Math.max(1, frame.h - 58) / sheet.height) * zoom) / 100,
  )
  const w = Math.max(1, Math.round(sheet.width * scale)),
    h = Math.max(1, Math.round(sheet.height * scale))
  useLayoutEffect(() => {
    const el = canvas.current!
    const frame = requestAnimationFrame(() => {
      try {
        render(el, visible, images, compare)
      } catch {
        notify('Anteprima non disponibile. Riduci la risoluzione.', true)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [visible, images, w, h, compare])
  useEffect(() => {
    if (zoom !== 100 && viewport.current) {
      const el = viewport.current
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2
    }
  }, [zoom])
  useEffect(() => {
    drag.current = null
    preview(null)
  }, [tool, sheet, compare])
  const point = (e: PointerEvent) => {
    const area = surface.current!.getBoundingClientRect()
    return {
      x: ((e.clientX - area.left) * sheet.width) / area.width,
      y: ((e.clientY - area.top) * sheet.height) / area.height,
    }
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || busy || compare !== null || drag.current) return
    e.currentTarget.focus({ preventScroll: true })
    const p = point(e)
    const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-handle]')?.dataset.handle
    const mode = handle === 'rotate' || handle === 'scale' ? handle : tool
    const initial = mode === 'move' ? [...sheet.layers].reverse().find((l) => hit(l, p)) : active
    if (mode === 'move') {
      book.select(initial?.id || '')
      if (!initial) return
    }
    if (mode === 'crop') setBox(null)
    if ((mode === 'erase' || mode === 'ink') && sheet.layers.length >= MAX_LAYERS) {
      notify(RESOURCE_LIMIT, true)
      return
    }
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pid: e.pointerId, mode, point: p, initial, base: sheet, path: [p] }
  }
  function transform(e: PointerEvent<HTMLDivElement>, d: Drag) {
    const pt = point(e)
    const { base, point: p, mode, initial: l } = d
    if (mode === 'ink' || mode === 'erase') {
      const last = d.path.at(-1)!
      if (Math.hypot(last.x - pt.x, last.y - pt.y) * scale > 0.65) {
        if (d.path.length >= MAX_POINTS) d.path = d.path.filter((_, i) => !(i % 2))
        d.path.push({ x: clamp(pt.x, -stroke, base.width + stroke), y: clamp(pt.y, -stroke, base.height + stroke) })
      }
      const next = finishPath(d.path, mode, base, stroke, color)
      return append(base, next)
    }
    if (mode === 'crop') {
      const x = clamp(pt.x, 0, base.width),
        y = clamp(pt.y, 0, base.height)
      setBox({
        x: Math.min(p.x, x),
        y: Math.min(p.y, y),
        width: Math.max(1, Math.abs(x - p.x)),
        height: Math.max(1, Math.abs(y - p.y)),
      })
      return
    }
    if (!l || l.locked) return
    if (mode === 'move') {
      const x = l.x + pt.x - p.x,
        y = l.y + pt.y - p.y
      return move(
        base,
        l.id,
        Math.abs(x - base.width / 2) * scale < 4 ? base.width / 2 : x,
        Math.abs(y - base.height / 2) * scale < 4 ? base.height / 2 : y,
      )
    }
    if (mode === 'scale') {
      const u = localPoint(l, pt),
        v = localPoint(l, p)
      const k = clamp(
        Math.hypot(u.x, u.y) / Math.max(0.0001, Math.hypot(v.x, v.y)),
        0.001,
        (MAX_DIM * 4) / Math.max(l.width, l.height),
      )
      return edit(base, l.id, {
        width: Math.max(1, l.width * k),
        height: Math.max(1, l.height * k),
        stroke: Math.max(0.01, l.stroke * k),
      })
    }
    const theta = (at: Point) => (Math.atan2(at.y - l.y, at.x - l.x) * 180) / Math.PI
    const angle = l.angle + theta(pt) - theta(p)
    return edit(base, l.id, { angle: (e.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle)) % 360 })
  }
  function movePointer(e: PointerEvent<HTMLDivElement>, end = false) {
    const d = drag.current
    if (!d || d.pid !== e.pointerId) return
    const next = transform(e, d)
    if (!end) {
      preview(next || null)
      return
    }
    preview(null)
    drag.current = null
    if (next) {
      const didMove =
        d.mode === 'ink' ||
        d.mode === 'erase' ||
        Math.hypot(point(e).x - d.point.x, point(e).y - d.point.y) * scale >= 1
      if (didMove)
        book.edit({
          sheet: next,
          selection: d.mode === 'ink' || d.mode === 'erase' ? next.layers.at(-1)!.id : selection,
        })
    }
  }
  return (
    <div
      ref={viewport}
      className={'im-viewport' + (drop ? ' im-dragging' : '')}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        dropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dropping(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        dropping(false)
        if (!busy) onFiles([...e.dataTransfer.files])
      }}
    >
      <div
        className="im-surface"
        aria-label={tr('Area di disegno')}
        role="region"
        tabIndex={0}
        ref={surface}
        style={{
          width: w,
          height: h,
          cursor: compare !== null ? 'default' : tool === 'move' ? 'move' : 'crosshair',
        }}
        onPointerDown={down}
        onPointerMove={(e) => movePointer(e)}
        onPointerUp={(e) => movePointer(e, true)}
        onLostPointerCapture={() => {
          if (drag.current) {
            drag.current = null
            preview(null)
          }
        }}
      >
        <canvas ref={canvas} role="img" aria-label={tr('Anteprima immagine')} />
        {grid && compare === null && <div className="im-grid" />}
        {tool === 'crop' && box && compare === null && <Rectangle box={box} sheet={sheet} />}
        {compare !== null && <div className="im-split" style={{ left: compare + '%' }} />}
        {tool === 'move' && active?.visible && !active.locked && compare === null && (
          <Selection layer={active} sheet={sheet} />
        )}
      </div>
    </div>
  )
}

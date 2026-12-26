import { useState } from 'react'
import { Download, FolderOpen, History, Image as ImageIcon, Trash2 } from 'lucide-react'
import { api, change, confirmAction, date, notify } from '../../client'
import { tr } from '../../i18n'
import { Button, Dialog, Select } from '../../ui'
import { Slider } from './Controls'
import { dimension, formats, MAX_DIM, newLayer, resize, type ImageFormat, type Sheet } from './model'
import { autoText, exportImage } from './paint'
import { unpack, type ImageSession } from './session'
import type { ObjectRow } from '../../types'

type Props = { book: ImageSession; close: () => void }
type Method = 'fit' | 'fill' | 'canvas' | 'stretch'
function Dimensions({ w, h, input }: { w: number; h: number; input: (w: number, h: number) => void }) {
  return (
    <div className="im-fields">
      <label>
        {tr('Larghezza in pixel')}
        <input
          type="number"
          min={1}
          max={MAX_DIM}
          value={w || ''}
          required
          step={1}
          onChange={(e) => input(+e.currentTarget.value, h)}
        />
      </label>
      <label>
        {tr('Altezza in pixel')}
        <input
          type="number"
          min={1}
          max={MAX_DIM}
          value={h || ''}
          required
          step={1}
          onChange={(e) => input(w, +e.currentTarget.value)}
        />
      </label>
    </div>
  )
}
export function SizeDialog({
  book,
  close,
  create,
  newName,
  reset,
}: { create: boolean; newName: string; reset: () => void } & Props) {
  const { sheet, dirty } = book.get()
  const [size, set] = useState(create ? { width: 1080, height: 1080 } : sheet)
  const [mode, method] = useState<Method>('fit')
  const [label, name] = useState(newName)
  const [transparent, clear] = useState(true)
  const [agree, replace] = useState(false)
  const { width: w, height: h } = size
  const input = (width: number, height: number) => set({ width, height })
  const save = async () => {
    if (create) {
      if (dirty && !agree) return
      if (!label.trim()) throw Error('Inserisci un nome')
      await book.create(label.trim(), w, h, transparent ? '' : '#ffffff')
    } else book.edit({ sheet: resize(sheet, w, h, mode) })
    reset()
    close()
  }
  return (
    <Dialog
      title={tr(create ? 'Nuova composizione' : 'Formato tela')}
      submit={save}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>{tr('Annulla')}</Button>
          <Button primary type="submit" disabled={create && dirty && !agree}>
            {tr(create ? 'Crea tela' : 'Applica formato')}
          </Button>
        </>
      }
    >
      {create && (
        <label>
          {tr('Nome composizione')}
          <input data-focus maxLength={48} required value={label} onChange={(e) => name(e.target.value)} />
        </label>
      )}
      <div className="im-formats">
        {formats.map(([title, width, height]) => (
          <Button key={title} aria-pressed={width === w && height === h} onClick={() => input(width, height)}>
            <i
              style={{
                width: (30 * width) / Math.max(width, height),
                height: (30 * height) / Math.max(width, height),
              }}
            />
            <span>{title}</span>
          </Button>
        ))}
      </div>
      <Dimensions w={w} h={h} input={input} />
      {create ? (
        <label className="check">
          <input type="checkbox" checked={transparent} onChange={(e) => clear(e.target.checked)} />
          {tr('Sfondo trasparente')}
        </label>
      ) : (
        <label>
          {tr('Adatta livelli')}
          <Select
            value={mode}
            label={tr('Adatta livelli')}
            onChange={(s) => method(s as Method)}
            items={[
              ['fit', tr('Contieni')],
              ['fill', tr('Riempi e ritaglia')],
              ['canvas', tr('Solo tela')],
              ['stretch', tr('Estendi')],
            ]}
          />
        </label>
      )}
      <small>{tr('Limite per immagine di 32 MB, 8192 px per lato e 16,7 MP.')}</small>
      {create && dirty && (
        <label className="check">
          <input type="checkbox" checked={agree} onChange={(e) => replace(e.target.checked)} />
          {tr('Sostituisci la bozza corrente senza salvarla come versione.')}
        </label>
      )}
    </Dialog>
  )
}
export function ExportDialog({ book, close }: Props) {
  const { sheet, images } = book.get()
  const [format, kind] = useState<ImageFormat>('png')
  const [quality, Q] = useState(92)
  const [width, w] = useState(sheet.width)
  const [height, h] = useState(sheet.height)
  const [locked, lock] = useState(true)
  const [watermark, mark] = useState('')
  const [variants, V] = useState<number[]>([])
  const [step, progress] = useState('')
  const input = (a: number, b: number) => {
    if (locked && a !== width) b = Math.max(1, Math.round((a * sheet.height) / sheet.width))
    else if (locked && b !== height) a = Math.max(1, Math.round((b * sheet.width) / sheet.height))
    w(a)
    h(b)
  }
  const submit = async () => {
    dimension(width, height)
    const scales = [1, ...variants.slice().sort((a, b) => b - a)]
    let output = sheet
    if (watermark.trim()) {
      const layer = newLayer('text', sheet, '#ffffff')
      layer.text = watermark.trim()
      layer.height = sheet.height * 0.042
      layer.opacity = 70
      autoText(layer, sheet.width * 0.65)
      layer.x = sheet.width * 0.96 - layer.width / 2
      layer.y = sheet.height * 0.96 - layer.height / 2
      output = { ...sheet, layers: [...sheet.layers, layer] }
    }
    const seen = new Set<string>()
    let done = 0
    try {
      for (const scale of scales) {
        const x = Math.max(1, Math.round(width * scale)),
          y = Math.max(1, Math.round(height * scale))
        const key = x + ' × ' + y
        if (seen.has(key)) continue
        seen.add(key)
        progress(key + ' · ' + (done + 1) + ' / ' + scales.length)
        const data = await exportImage(output, images, format, quality, x, y)
        if (!(await api<boolean>('studio.save', { project: book.project, format, data }))) {
          if (done) notify(tr('Copie esportate · {n}', { n: done }))
          return
        }
        done++
      }
      notify(tr('Copie esportate · {n}', { n: done }))
      close()
    } finally {
      progress('')
    }
  }
  return (
    <Dialog
      title={tr('Esporta immagine')}
      submit={submit}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>{tr('Annulla')}</Button>
          <Button primary type="submit">
            <Download size={18} />
            {tr('Salva file')}
          </Button>
        </>
      }
    >
      <fieldset className="im-output" disabled={!!step}>
        <label>
          {tr('Formato file')}
          <Select
            label={tr('Formato file')}
            value={format}
            onChange={(n) => kind(n as ImageFormat)}
            items={[
              ['png', 'PNG'],
              ['jpg', 'JPEG'],
              ['webp', 'WebP'],
            ]}
          />
        </label>
        {format !== 'png' && <Slider label="Qualità" value={quality} set={Q} min={10} units="%" />}
        <Dimensions w={width} h={height} input={input} />
        <label className="check">
          <input type="checkbox" checked={locked} onChange={(e) => lock(e.target.checked)} />
          {tr('Mantieni proporzioni')}
        </label>
        {format === 'jpg' && <small>{tr('Le aree trasparenti saranno bianche nel file JPEG.')}</small>}
        <details>
          <summary>{tr('Filigrana e copie ridotte')}</summary>
          <label>
            {tr('Testo filigrana')}
            <input value={watermark} maxLength={80} onChange={(e) => mark(e.target.value)} />
          </label>
          <div className="im-row">
            {[0.75, 0.5, 0.25].map((scale) => (
              <label key={scale} className="check">
                <input
                  type="checkbox"
                  checked={variants.includes(scale)}
                  onChange={(e) => V(e.target.checked ? [...variants, scale] : variants.filter((n) => n !== scale))}
                />
                {scale * 100}%
              </label>
            ))}
          </div>
          <small>{tr('Verrà richiesta una destinazione per ogni dimensione.')}</small>
        </details>
        <small>{tr('Esportazione in sRGB senza metadati originali. I file sorgente restano invariati.')}</small>
      </fieldset>
      {step && <p role="status">{step}</p>}
    </Dialog>
  )
}
export type Version = { rev: number; modified: number; data: Sheet }
export function Versions({ book, close, versions, reset }: Props & { versions: Version[]; reset: () => void }) {
  return (
    <Dialog title={tr('Versioni immagine')} onClose={close} footer={<Button onClick={close}>{tr('Chiudi')}</Button>}>
      <small>{tr('La versione scelta diventa una bozza modificabile. Puoi annullare il ripristino.')}</small>
      {!versions.length && <p>{tr('Nessuna versione precedente.')}</p>}
      {versions.map((v) => (
        <Button
          key={v.rev}
          className="im-open"
          onClick={async () => {
            await book.restoreVersion(v.data)
            reset()
            close()
          }}
        >
          <History />
          <span>
            {tr('Versione')} {v.rev}
            <small>{date(v.modified)}</small>
          </span>
          <span>{tr('Ripristina')}</span>
        </Button>
      ))}
    </Dialog>
  )
}
export function Recent({
  book,
  close,
  items,
  reset,
  blankName,
}: Props & { items: ObjectRow[]; reset: () => void; blankName: string }) {
  const { dirty, id } = book.get()
  const [agree, allow] = useState(false)
  async function erase(item: ObjectRow) {
    close()
    confirmAction(
      tr('Eliminare la composizione?'),
      tr('Saranno rimosse anche le versioni salvate. I file esportati restano sul PC.'),
      tr('Elimina'),
      async () => {
        await change('object.delete', { project: book.project, kind: 'studio', id: item.id, rev: item.rev })
        if (id === item.id) {
          await book.create(blankName, 1080, 1080, '')
          reset()
        }
      },
    )
  }
  return (
    <Dialog
      title={tr('Composizioni del progetto')}
      onClose={close}
      footer={<Button onClick={close}>{tr('Chiudi')}</Button>}
    >
      {dirty && (
        <label className="check">
          <input type="checkbox" checked={agree} onChange={(e) => allow(e.target.checked)} />
          {tr('Sostituisci la bozza corrente senza salvarla come versione.')}
        </label>
      )}
      {!items.length && <p>{tr('Salva una versione per ritrovarla qui.')}</p>}
      {items.map((item) => (
        <div key={item.id} className="im-row im-file">
          <Button
            className="im-open"
            disabled={dirty && !agree}
            onClick={async () => {
              await book.open(item.id)
              reset()
              close()
            }}
          >
            <ImageIcon />
            <span>
              {unpack(item.name)}
              <small>
                {date(item.modified)} · {tr('Versione')} {item.rev}
              </small>
            </span>
            <FolderOpen />
          </Button>
          <Button
            className="icon plain"
            label={tr('Elimina composizione')}
            disabled={item.id === id && dirty}
            onClick={() => erase(item)}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
    </Dialog>
  )
}

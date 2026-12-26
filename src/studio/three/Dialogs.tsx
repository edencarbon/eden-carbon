import { useEffect, useRef, useState } from 'react'
import { Box, Check, Plus, Download, History, Save, Square, FolderOpen } from 'lucide-react'
import { api, date, notify } from '../../client'
import { tr } from '../../i18n'
import { Button, Dialog, Select } from '../../ui'
import { encoded } from './model'
import type { ObjectRow } from '../../types'
import { exportScene, type MeshFormat } from './objects'
import type { Session, Revision } from './session'
import type { Viewport } from './viewport'

export type Modal = 'export' | 'save' | 'open' | 'help' | 'history'
type Base = { book: Session; close: () => void }
type Output = MeshFormat | 'png' | 'webm' | 'zip'
const options: [Output, string][] = [
  ['glb', 'GLB'],
  ['png', 'PNG'],
  ['zip', 'PNG · ZIP'],
  ['webm', 'WebM'],
  ['obj', 'OBJ'],
  ['stl', 'STL'],
]
const dimensions = ['1280 × 720', '1920 × 1080', '1080 × 1080', '1080 × 1920']
export function ExportDialog({ book, viewer, close }: Base & { viewer?: Viewport }) {
  const [format, pick] = useState<Output>('glb'),
    [size, resize] = useState(dimensions[0])
  const [alpha, clear] = useState(true),
    [busy, working] = useState(false),
    [error, issue] = useState('')
  const controller = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState(0),
    [fps, setFps] = useState('4')
  const raster = format === 'png' || format === 'webm' || format === 'zip'
  const unsupported = raster && (!viewer?.gpu || (format === 'webm' && !viewer.video))
  useEffect(() => () => controller.current?.abort(), [])
  const abort = () => {
    controller.current?.abort()
    close()
  }
  async function save() {
    if (unsupported || busy) return
    const c = new AbortController()
    controller.current = c
    working(true)
    setProgress(0)
    issue('')
    const [width, height] = size.split(' × ').map(Number)
    try {
      const bytes =
        format === 'png' || format === 'webm' || format === 'zip'
          ? await viewer!.render(
              format,
              width,
              height,
              format !== 'webm' && alpha,
              c.signal,
              setProgress,
              Number(fps) * 6,
            )
          : await exportScene(book.get().scene, book.bank, format)
      if (c.signal.aborted) return
      if (bytes.length > 64 * 1024 * 1024) throw Error('Esportazione oltre 64 MB')
      const result = await api<boolean>('studio.save', {
        format,
        data: encoded(bytes),
        project: book.project,
      })
      if (result) {
        notify('Esportazione 3D completata')
        close()
      }
    } catch (e) {
      if (!c.signal.aborted) issue(e instanceof Error ? e.message : String(e))
    } finally {
      working(false)
      controller.current = null
    }
  }
  return (
    <Dialog
      title={tr('Esporta scena')}
      onClose={abort}
      footer={
        <>
          <Button onClick={abort}>
            {busy ? <Square size={16} /> : null}
            {tr(busy ? 'Interrompi' : 'Annulla')}
          </Button>
          <Button primary disabled={unsupported || busy} data-output={format} onClick={save}>
            <Download size={17} />
            {tr('Salva file')}
          </Button>
        </>
      }
    >
      <div className="td-dialog">
        <div className="td-formats">
          {options.map(([id, text]) => (
            <Button
              key={id}
              disabled={busy}
              aria-pressed={id === format}
              className={id === format ? 'primary small' : 'small'}
              onClick={() => {
                pick(id)
                issue('')
              }}
            >
              {text}
            </Button>
          ))}
        </div>
        {format === 'glb' ? (
          <p>
            {tr(
              'Geometria, materiali e movimenti degli oggetti visibili in un singolo file. La luce e la camera restano nella scena EDEN.',
            )}
          </p>
        ) : format === 'obj' || format === 'stl' ? (
          <p>{tr('Solo geometria visibile in metri. I materiali e le animazioni andranno persi.')}</p>
        ) : (
          <>
            <Select
              label={tr('Dimensioni render')}
              disabled={busy}
              items={dimensions}
              value={size}
              onChange={resize}
            />
            {format === 'zip' && (
              <>
                <Select
                  label={tr('Frequenza fotogrammi')}
                  disabled={busy}
                  items={['4', '8', '12', '24'].map(
                    (f) => [f, `${f} fps · ${Number(f) * 6} PNG`] as [string, string],
                  )}
                  value={fps}
                  onChange={setFps}
                />
                <small>
                  {tr(
                    'Sequenza di 6 secondi in un archivio ZIP. Riduci dimensioni o frequenza se superi 64 MB.',
                  )}
                </small>
              </>
            )}
            {format !== 'webm' ? (
              <label className="td-switch">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={alpha}
                  onChange={(e) => clear(e.target.checked)}
                />
                {tr('Sfondo trasparente')}
              </label>
            ) : (
              <small>
                {tr(
                  'Video senza audio di circa 6 secondi. Mantieni aperta e visibile questa finestra durante il render.',
                )}
              </small>
            )}
          </>
        )}
        {unsupported && (
          <p role="alert">
            {tr(viewer?.gpu ? 'Registrazione WebM non disponibile' : 'WebGL 2 non disponibile')}
          </p>
        )}
        {error && <p role="alert">{tr(error)}</p>}
        {busy && (format === 'webm' || format === 'zip') && (
          <progress value={progress} max={100} aria-label={tr('Render 3D')} />
        )}
      </div>
    </Dialog>
  )
}
export function FileDialog({
  book,
  close,
  dialog,
  saved,
  ready,
}: { dialog: Exclude<Modal, 'export'>; saved: ObjectRow[]; ready: () => void } & Base) {
  const { id, rev, name, dirty } = book.get()
  const [title, type] = useState(name),
    [copy, fork] = useState(false)
  const [versions, list] = useState<Revision[]>(),
    [error, issue] = useState('')
  useEffect(() => {
    if (dialog !== 'history' || !id) return
    let active = true
    api<Revision[]>('versions', { id, project: book.project })
      .then((rows) => {
        if (active) list(rows)
      })
      .catch((e) => {
        if (active) issue(String(e))
      })
    return () => {
      active = false
    }
  }, [id, dialog, book])
  const restore = async (target: Parameters<Session['load']>[0]) => {
    try {
      await book.load(target)
      ready()
      close()
    } catch (e) {
      issue(e instanceof Error ? e.message : String(e))
    }
  }
  const titles = {
    open: 'Le mie scene',
    history: 'Versioni della scena',
    save: 'Salva scena',
    help: 'Guida 3D',
  }
  if (dialog === 'save')
    return (
      <Dialog
        title={tr('Salva scena')}
        onClose={close}
        submit={async () => {
          await book.save(title, copy)
          notify('Scena 3D salvata')
          close()
        }}
        footer={
          <>
            <Button onClick={close}>{tr('Annulla')}</Button>
            <Button primary type="submit" disabled={!title.trim()}>
              <Save size={17} />
              {tr('Salva versione')}
            </Button>
          </>
        }
      >
        <label>
          {tr('Nome scena')}
          <input data-focus required value={title} onChange={(e) => type(e.target.value)} maxLength={90} />
        </label>
        {id && (
          <label className="td-switch">
            <input type="checkbox" checked={copy} onChange={(e) => fork(e.target.checked)} />
            {tr('Salva come nuova scena')}
          </label>
        )}
        <small>{tr('La scena e le risorse incorporate restano nel progetto corrente.')}</small>
      </Dialog>
    )
  return (
    <Dialog
      title={tr(titles[dialog])}
      onClose={close}
      footer={<Button onClick={close}>{tr('Chiudi')}</Button>}
    >
      {dialog === 'help' ? (
        <div className="td-dialog">
          <p>
            {tr(
              'Trascina per orbitare, usa la rotellina per lo zoom e il tasto destro per spostare la vista. Seleziona un oggetto nella scena o nell’elenco.',
            )}
          </p>
          <p>
            {tr(
              'Scegli Sposta, Ruota o Scala e trascina un asse. Aggancia usa passi di 10 cm, 15° o 0,1×. Puoi anche inserire valori numerici in Trasformazioni.',
            )}
          </p>
          <p>
            {tr(
              'Importa un GLB o glTF autonomo, un OBJ con MTL facoltativo oppure uno STL. Sono accettate texture PNG e JPEG fino a 2048 px. Nessun collegamento esterno viene aperto.',
            )}
          </p>
          <small>
            {tr(
              'Fino a 64 oggetti, 300.000 triangoli e circa 5 MB totali di sorgenti. I materiali OBJ usano solo fattori numerici. Formati compressi, estensioni glTF e morph target non sono supportati.',
            )}
          </small>
          <small>
            {tr('Controlli con la vista attiva')} · W / E / R · F · Ctrl+D · Ctrl+Z · Ctrl+Y · Ctrl+S
          </small>
        </div>
      ) : (
        <>
          {error && <p role="alert">{tr(error)}</p>}
          {dirty && <p>{tr('Salva la scena prima di aprirne un’altra')}</p>}
          {dialog === 'history' && (
            <>
              <div className="td-line">
                <strong>{name}</strong>
                <small>v{rev}</small>
              </div>
              {!versions?.length && (
                <p className="muted">{tr(versions ? 'Nessuna versione precedente' : 'Caricamento…')}</p>
              )}
              <div className="td-dialog">
                {versions?.map((v) => (
                  <Button key={v.rev} disabled={dirty} onClick={() => restore({ revision: v })}>
                    <History size={17} />v{v.rev} · {date(v.modified)} · {tr('Ripristina')}
                  </Button>
                ))}
              </div>
            </>
          )}
          {dialog === 'open' && (
            <>
              <div className="inline wrap">
                <Button disabled={dirty} onClick={() => restore('blank')}>
                  <Plus size={17} />
                  {tr('Nuova scena')}
                </Button>
                <Button disabled={dirty} onClick={() => restore('example')}>
                  <Box size={17} />
                  {tr('Scena di esempio')}
                </Button>
              </div>
              <div className="td-dialog">
                {saved.map((row) => (
                  <Button
                    className="plain"
                    key={row.id}
                    disabled={dirty}
                    onClick={() => restore({ id: row.id })}
                  >
                    <FolderOpen size={18} />
                    <span className="grow">{row.name}</span>
                    <small>
                      v{row.rev} · {date(row.modified)}
                    </small>
                    {row.id === id && <Check size={17} />}
                  </Button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Dialog>
  )
}

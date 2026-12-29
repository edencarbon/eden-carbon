import ComfyPack from '../comfypack'
import { useState } from 'react'
import { FolderOpen, ShieldCheck, Sparkles } from 'lucide-react'
import { Button, Dialog } from '../../ui'
import { formatBytes } from '../../client'
import { regional, tr } from '../../i18n'
import { dimension, modelBytes, portNumber, type Catalog, type Inspection, type Options, type Recipe } from './recipe'
import { Port } from './Starter'

const endpoint = (port: number) => '127.0.0.1:' + port
const memory = (bytes: number | null) => bytes === null ? '—' : formatBytes(bytes)

export function duration(frames: number, fps: number, showFrames = true) {
  const seconds = (frames / fps).toLocaleString(regional(), { maximumFractionDigits: 2 }) + ' s'
  return showFrames ? seconds + ' · ' + tr('{n} fotogrammi', { n: frames }) : seconds
}

export function Setup({ catalog, recipe, port, setPort, blocked, close, inspect, managed = false }: {
  catalog: Catalog; recipe: Recipe; port: string; setPort: (value: string) => void
  blocked: string; close: () => void; inspect: (port: number) => void; managed?: boolean
}) {
  const valid = portNumber(port)
  const [trusted, trust] = useState(false)
  const connect = () => {
    if (valid && !blocked && trusted) inspect(valid)
  }
  return <Dialog wide title={tr('Verifica ComfyUI')} onClose={close} footer={<>
    <Button onClick={close}>{tr('Annulla')}</Button>
    <Button primary disabled={!valid || !!blocked || !trusted} onClick={connect}>
      <FolderOpen size={18}/>{tr(managed ? 'Verifica modello' : 'Scegli models e verifica')}
    </Button>
  </>}>
    <div className="gen-dialog">
      <section>
        <h3>1 · ComfyUI {catalog.version}</h3>
        {managed ? <>
          <p>{tr('EDEN controllerà la cartella ComfyUI/models della copia che hai avviato.')}</p>
          <code dir="ltr">127.0.0.1:{port}</code>
        </> : <>
          <p>{tr('Usa una copia dedicata di ComfyUI già avviata su questo PC. Inserisci la stessa porta usata per l’avvio.')}</p>
          <Port port={port} setPort={value => { trust(false); setPort(value) }}/>
        </>}
        <details>
          <summary>{tr('Opzioni di avvio richieste')}</summary>
          <code dir="ltr">{catalog.flags.join(' ')}</code>
        </details>
        {!managed && <ComfyPack port={port} primary={false} onOpen={() => trust(false)}/>}
      </section>
      <section>
        <h3>2 · {recipe.name} · {formatBytes(modelBytes(recipe))}</h3>
        <p>{tr('Usa questi file nella cartella models di ComfyUI. Controlla la licenza prima di usarli.')}</p>
        <ul className="gen-files">
          {recipe.files.map(file => <li key={file.name}>
            <code dir="ltr">{file.folder}/{file.name}</code><span>{formatBytes(file.bytes)}</span>
          </li>)}
        </ul>
        <small>{tr('Se manca un file, chiudi questa finestra e apri {path}.', {
          path: (managed ? '' : tr('Prima volta') + ' → ') + tr('Pesi per ComfyUI'),
        })}</small>
        <details>
          <summary>{tr('Origine, licenza e SHA-256')}</summary>
          <div className="gen-source">
            <span>{recipe.license}</span>
            <code dir="ltr">Hugging Face · {recipe.repository}<br/>{recipe.revision}</code>
            {recipe.files.map(file => <code key={file.name} dir="ltr">{file.name}<br/>{file.sha256}</code>)}
          </div>
        </details>
      </section>
      <section>
        <h3>3 · {tr('Autorizza la verifica')}</h3>
        <p>{tr('EDEN legge i file indicati e chiede a ComfyUI la configurazione, i nodi e i modelli disponibili. Il prompt resta in EDEN fino alla conferma successiva.')}</p>
        <label className="gen-consent">
          <input type="checkbox" checked={trusted} disabled={!!blocked || !valid} onChange={event => trust(event.currentTarget.checked)}/>
          <span>{tr('Mi fido di questa istanza e autorizzo la verifica su {host}.', { host: valid ? endpoint(valid) : '127.0.0.1' })}</span>
        </label>
        {blocked && <p role="alert">{tr(blocked)}</p>}
      </section>
    </div>
  </Dialog>
}

export function Review({ recipe, check, options, close, send }: {
  recipe: Recipe; check: Inspection; options: Options; close: () => void; send: () => void
}) {
  const video = recipe.fps > 0
  const [approved, approve] = useState(false)
  return <Dialog wide title={tr('Controlla prima di generare')} onClose={close} footer={<>
    <Button onClick={close}>{tr('Indietro')}</Button>
    <Button primary disabled={!approved} onClick={send}><Sparkles size={18}/>{tr('Invia e genera')}</Button>
  </>}>
    <div className="gen-dialog">
      <section>
        <h3><ShieldCheck size={18}/> ComfyUI {check.version} · {endpoint(check.port)}</h3>
        <p>{tr('{count} nodi verificati', { count: check.nodes })} · {check.cpu ? 'CPU' : 'GPU'} · {tr('RAM libera')} {memory(check.ram)}
          {!check.cpu && <> · {tr('VRAM libera')} {memory(check.free)} / {memory(check.total)}</>}</p>
        <p>{tr('La generazione può occupare molta memoria. Se il PC è instabile, interrompi qui.')}</p>
      </section>
      <section>
        <h3>{recipe.name} · {recipe.recipe}</h3>
        <div>{dimension(options.width, options.height)} · {video ? duration(options.frames, recipe.fps) + ' · ' + recipe.fps + ' fps' : 'PNG'}</div>
        <div>{tr('Passi')} {options.steps} · CFG {options.cfg.toLocaleString(regional())} · {tr('Seed')} {options.seed} · {recipe.sampler} / {recipe.scheduler}</div>
        <strong>{tr('Prompt')}</strong>
        <div dir="auto" className="gen-text">{options.prompt}</div>
        {options.negative && <><strong>{tr('Prompt negativo')}</strong>
          <div dir="auto" className="gen-text">{options.negative}</div></>}
      </section>
      <section>
        <p>{tr('ComfyUI può conservare il prompt nella cronologia e i file sul disco, anche se annulli o chiudi EDEN.')}</p>
        <label className="gen-consent">
          <input type="checkbox" checked={approved} onChange={event => approve(event.currentTarget.checked)}/>
          <span>{tr('Invia questi testi e parametri a ComfyUI su questo PC per una sola generazione.')}</span>
        </label>
      </section>
    </div>
  </Dialog>
}

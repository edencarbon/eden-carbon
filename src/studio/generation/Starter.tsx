import { useId, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronUp, Download, Play, Plug } from 'lucide-react'
import { tr } from '../../i18n'
import { Button } from '../../ui'
import ComfyPack from '../comfypack'
import { launchPreview } from '../comfypack/archive'
import { LaunchCopy } from '../comfypack/LaunchCopy'
import WeightKit from '../weightkit'
import { portNumber, type Recipe } from './recipe'

type PortProps = { port: string; setPort: (value: string) => void }

export function Port({ port, setPort }: PortProps) {
  const valid = portNumber(port)
  return <>
    <label className="gen-port">
      <span>{tr('Porta')}</span>
      <code dir="ltr">127.0.0.1:</code>
      <input type="text" inputMode="numeric" autoComplete="off" maxLength={5} value={port} aria-invalid={!valid}
        onChange={event => setPort(event.currentTarget.value)}/>
    </label>
    {!valid && <p role="alert">{tr('Inserisci una porta da 1024 a 65535.')}</p>}
  </>
}

// The same draft and port remain in Workspace throughout preparation.
// Only the separate verification dialog can request access to the service.
export function Starter({ recipe, version, port, setPort, setup, launch, blocked }: PortProps & {
  recipe: Recipe; version: string; setup: () => void; launch: () => void; blocked: boolean
}) {
  const [guided, guide] = useState(false)
  const steps = useId()
  const command = guided && launchPreview(port, false)
  return <section className="gen-resources">
    <div className="gen-bar">
      <strong>ComfyUI</strong>
      <span>{version} · Windows</span>
    </div>
    <small>{tr('ComfyUI crea immagini e video sul tuo PC. EDEN ti chiederà conferma prima di inviare il testo.')}</small>
    <div className="gen-paths" data-guided={guided}>
      <Button primary={!guided} className="gen-first" aria-expanded={guided} aria-controls={steps}
        aria-labelledby={steps + '-title'} aria-describedby={steps + '-hint'} onClick={() => guide(open => !open)}>
        <Download size={17} aria-hidden/>
        <span id={steps + '-title'}>{tr('Prima volta')}</span>
        <span id={steps + '-hint'}>{tr('Scarica ComfyUI e il modello')}</span>
        {guided ? <ChevronUp size={16} aria-hidden/> : <ChevronDown size={16} aria-hidden/>}
      </Button>
      <div id={steps} hidden={!guided}>
        {guided && <ol className="gen-steps">
          <li>
            <p>{tr('Scarica il pacchetto per Windows, esporta l’archivio ed estrailo in una cartella vuota.')}</p>
            <ComfyPack port={port} primary={false}/>
          </li>
          <li>
            <p>{tr('Controlla la cartella models di ComfyUI. Scarica e copia solo i file mancanti per {model}.', {model: recipe.name})}</p>
            <WeightKit key={recipe.recipe} recipe={recipe}/>
          </li>
          <li>
            <p>{tr('Avvia la copia estratta. Quando è pronta, verifica il modello.')}</p>
            <Button primary className="gen-auto" disabled={blocked} onClick={launch}>
              <Play size={16}/>{tr('Avvia da EDEN')}
            </Button>
            <details className="gen-startup">
              <summary>{tr('Comando per il pacchetto Windows · GPU')}</summary>
              <p>{tr('Per avviare manualmente, apri PowerShell nella cartella ComfyUI_windows_portable ed esegui il comando.')}</p>
              <Port port={port} setPort={setPort}/>
              {command && <code className="gen-command" dir="ltr" tabIndex={0}>{command}</code>}
              {command && <LaunchCopy key={command} port={port} cpu={false}/>}
              <small>{tr('Per usare la CPU con il pacchetto NVIDIA, scegli Prepara ComfyUI → Guida di avvio.')}</small>
              <small>{tr('Il processo esterno gestisce memoria e rete. L’opzione --offline non lo isola dalla rete. Su un PC instabile rimanda l’avvio.')}</small>
            </details>
          </li>
        </ol>}
      </div>
      {!guided && <Button className="gen-auto gen-path" disabled={blocked} onClick={launch}
        aria-labelledby={steps + '-start'} aria-describedby={steps + '-folder'}>
        <Play size={16} aria-hidden/>
        <span id={steps + '-start'}>{tr('Avvia da EDEN')}</span>
        <span id={steps + '-folder'}>{tr('Scegli la cartella già estratta')}</span>
      </Button>}
      {guided ?
        <Button disabled={blocked} onClick={setup}>{tr('Verifica ComfyUI')}<ArrowRight size={16} aria-hidden/></Button> :
        <Button className="gen-path" disabled={blocked} onClick={setup}
          aria-labelledby={steps + '-running'} aria-describedby={steps + '-connect'}>
          <Plug size={16} aria-hidden/>
          <span id={steps + '-running'}>{tr('Servizio già avviato')}</span>
          <span id={steps + '-connect'}>{tr('Collega e verifica ComfyUI')}</span>
        </Button>}
    </div>
  </section>
}

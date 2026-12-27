import { useId, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronUp, Play } from 'lucide-react'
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
    <strong>ComfyUI {version} · Windows</strong>
    <small>{tr('ComfyUI crea immagini e video sul tuo PC. EDEN ti chiederà conferma prima di inviare il testo.')}</small>
    {!guided && <Button primary className="gen-auto" disabled={blocked} onClick={launch}>
      <Play size={16}/>{tr('Avvia da EDEN')}
    </Button>}
    <div className="gen-paths" data-guided={guided}>
      <Button aria-expanded={guided} aria-controls={steps} onClick={() => guide(open => !open)}>
        {tr('Prima volta')}{guided ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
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
      <Button disabled={blocked} onClick={setup}>
        {tr(guided ? 'Verifica ComfyUI' : 'Servizio già avviato')}<ArrowRight size={16}/>
      </Button>
    </div>
  </section>
}

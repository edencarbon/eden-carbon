import { useState } from 'react'
import { Cpu, FileArchive, FolderOpen, Layers, Monitor, ShieldCheck } from 'lucide-react'
import { tr } from '../../i18n'
import { Button } from '../../ui'
import { launchPreview, type Archive } from './archive'
import { LaunchCopy } from './LaunchCopy'

export function Guide({file, port}: {file: Archive, port: string}) {
  const [cpu, setCpu] = useState(false)
  const preview = launchPreview(port, cpu && !!file.cuda)
  const accelerator = file.cuda ? 'CUDA' : file.variant === 'amd' ? 'ROCm' : 'XPU'
  return <ol className="cpk-guide">
    <li>
      <FileArchive aria-hidden="true"/>
      <div>
        <h3>1 · {tr('Estrai in una cartella vuota')}</h3>
        <code dir="ltr">{file.name}</code>
        <p>{tr('Usa un lettore 7z affidabile. Mantieni separati file personali e altre installazioni. ComfyUI può svuotare la sua cartella temporanea.')}</p>
        <small>{tr('Evita cartelle condivise, file extra_model_paths.yaml e script di aggiornamento.')}</small>
      </div>
    </li>
    <li>
      <Layers aria-hidden="true"/>
      <div>
        <h3>2 · {tr('Prepara il modello')}</h3>
        <p>{tr('Scegli Immagine per Stable Diffusion 1.5 o Video per Wan 2.1. I file del modello si scaricano a parte.')}</p>
        <p>{tr('Apri Genera → Prima volta → Pesi per ComfyUI e scegli la cartella models della nuova copia.')}</p>
        <div className="cpk-tree" dir="ltr">
          <code><FolderOpen size={16} aria-hidden="true"/>ComfyUI_windows_portable</code>
          <code>├─ python_embeded\python.exe</code>
          <code>└─ ComfyUI\</code>
          <code>   ├─ main.py</code>
          <code>   └─ <strong>models\</strong></code>
        </div>
      </div>
    </li>
    <li>
      <Monitor aria-hidden="true"/>
      <div>
        <h3>3 · {tr('Scegli come avviare ComfyUI')}</h3>
        <p>{tr('In Genera premi {start}. Scegli la cartella che contiene python_embeded e ComfyUI. Controlla la cartella e il comando prima di autorizzare l’avvio.', {start:tr('Avvia da EDEN')})}</p>
        <h4>{tr('Alternativa manuale in PowerShell')}</h4>
        <p>{tr('Se preferisci avviare ComfyUI a mano, esegui il comando dalla cartella estratta. I file batch standard possono omettere le protezioni richieste.')}</p>
        {!!file.cuda && <div role="group" aria-label={tr('Motore di inferenza')} className="cpk-controls">
          <Button className="small" primary={!cpu} aria-pressed={!cpu} onClick={() => setCpu(false)}>
            <Monitor size={16} aria-hidden="true"/>NVIDIA · CUDA
          </Button>
          <Button className="small" primary={cpu} aria-pressed={cpu} onClick={() => setCpu(true)}>
            <Cpu size={16} aria-hidden="true"/>CPU
          </Button>
        </div>}
        {preview ? <pre tabIndex={0} dir="ltr" aria-label={tr('Anteprima di avvio · {engine}', {engine: cpu ? 'CPU' : accelerator})}>
          {preview}
        </pre> : <p role="alert">{tr('Inserisci una porta da 1024 a 65535.')}</p>}
        {preview && <LaunchCopy key={preview} port={port} cpu={cpu && !!file.cuda}/>}
        <small>{tr('Il processo esterno gestisce memoria e rete. L’opzione --offline non lo isola dalla rete. Su un PC instabile rimanda l’avvio.')}</small>
      </div>
    </li>
    <li>
      <ShieldCheck aria-hidden="true"/>
      <div>
        <h3>4 · {tr('Verifica la connessione in Genera')}</h3>
        <p>{tr('Se hai avviato ComfyUI da EDEN, premi {check}. Per l’avvio manuale scegli {external}, indica la stessa porta e seleziona la cartella models.', {
          check:tr('Verifica modello'), external:tr('Servizio già avviato'),
        })}</p>
        <p>{tr('Controlla il testo prima di confermare l’invio a ComfyUI.')}</p>
        <small>{tr('ComfyUI può conservare testo e immagini. Al termine premi {stop} in EDEN o chiudi la copia che hai avviato a mano.', {stop:tr('Ferma ComfyUI')})}</small>
      </div>
    </li>
  </ol>
}

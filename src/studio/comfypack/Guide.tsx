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
        <h3>2 · {tr('Prepara i pesi della ricetta')}</h3>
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
        <h3>3 · {tr('Avvia ComfyUI separatamente')}</h3>
        <p>{tr('Anteprima di avvio dalla cartella estratta. EDEN non esegue il comando. I file batch standard possono omettere le protezioni richieste.')}</p>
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
        <p>{tr('Usa la stessa porta e scegli la stessa cartella models. Verifica il prompt prima di procedere.')}</p>
        <small>{tr('ComfyUI può conservare prompt e immagini. Al termine chiudi anche il servizio esterno.')}</small>
      </div>
    </li>
  </ol>
}

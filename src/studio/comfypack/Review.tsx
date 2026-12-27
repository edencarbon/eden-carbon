import { ExternalLink, FileArchive } from 'lucide-react'
import { formatBytes, statusLabel } from '../../client'
import { regional, tr } from '../../i18n'
import { Button } from '../../ui'
import { percent, pins, type Archive, type Page, type plan } from './archive'

export function variantName(file: Archive) {
  if (file.cuda) return 'NVIDIA · CUDA ' + file.cuda + ' / CPU'
  return (file.variant === 'amd' ? 'AMD · ROCm' : 'Intel · XPU') + ' · ' + tr('Sperimentale')
}

export function requirement(file: Archive) {
  switch (file.variant) {
    case 'nvidia': return tr('Per GPU NVIDIA recenti o CPU. Verifica il driver prima di usare CUDA.')
    case 'cu126': return tr('Per GTX serie 10 e precedenti o CPU. Verifica il driver prima di usare CUDA.')
    case 'amd': return tr('AMD sperimentale. Richiede Windows 11 e driver aggiornati. La compatibilità non è garantita.')
    case 'intel': return tr('Intel XPU sperimentale. La compatibilità con la GPU e i driver non è garantita.')
  }
}

const links: [Page, string][] = [
  ['release', 'GitHub · v' + pins.version], ['license', 'ComfyUI · GPL v3'],
  ['taesd', 'TAESD · MIT'], ['dependencies', 'Dipendenze incluse'],
]

export function Review({selection, canBrowse, page}: {
  selection: ReturnType<typeof plan>, canBrowse: boolean, page: (target: Page) => Promise<void>
}) {
  const {file, action, complete, transfer, conflict} = selection
  const queue = action === 'queue'
  const busy = transfer && ['running', 'paused', 'checking', 'queued'].includes(transfer.state)
  const meter = transfer && percent(transfer.done, file.bytes)
  return <>
    <section className="cpk-card">
      <div className="cpk-size">
        <FileArchive aria-hidden="true" size={20}/>
        <code dir="ltr">{file.name}</code>
        <strong>{formatBytes(file.bytes, 2)}</strong>
      </div>
      <div className="cpk-footnote">
        <small>{file.python ? 'Python ' + file.python + ' · ' : ''}PyTorch · {file.cuda ? 'CUDA ' + file.cuda : file.variant === 'amd' ? 'ROCm' : 'XPU'}</small>
        <small>{conflict ? tr('Dati del download incoerenti') : complete ? tr('Pronto da esportare')
          : transfer ? statusLabel(transfer.state) : tr('Da scaricare')}</small>
      </div>
      {!conflict && busy && <div className="cpk-progress">
        <progress value={meter} max={100} aria-label={tr('Avanzamento download')}/>
        {meter !== undefined && <span>{meter}%</span>}
      </div>}
      <details>
        <summary>{tr('Origine, licenza e SHA-256')}</summary>
        <div>
          <code dir="ltr">Comfy-Org/ComfyUI · v{pins.version} · Windows x64 · {file.bytes.toLocaleString(regional())} B</code>
          <code dir="ltr">SHA-256 · {file.id}</code>
          <small>{tr('La verifica confronta l’archivio con la versione prevista. Non garantisce la sicurezza dei programmi inclusi.')}</small>
        </div>
      </details>
    </section>
    <div className="cpk-text">
      <p>{tr('Il pacchetto contiene Python, PyTorch, dipendenze, script di aggiornamento e pesi TAESD per le anteprime. I modelli SD 1.5 e Wan sono separati.')}</p>
      <small>{tr('Potrebbe servire Microsoft Visual C++ x64. Prevedi spazio aggiuntivo per i file estratti.')}</small>
      <div className="cpk-links">
        {links.map(([kind, label]) => <Button key={kind} className="small" title={pins[kind]} disabled={!canBrowse}
          onClick={() => page(kind)}>
          {kind === 'dependencies' ? tr(label) : label}<ExternalLink size={14} aria-hidden="true"/>
        </Button>)}
      </div>
      {canBrowse && <small>{tr('I link aprono GitHub nel browser.')}</small>}
    </div>
    {action && <div className="cpk-text">
      <strong>{tr('Due copie complete su disco · {size}', {size: formatBytes(2 * file.bytes, 2)})}</strong>
      <p>{queue
        ? tr('GitHub riceverà il tuo IP e il nome del file. Puoi chiudere il pannello e gestire il trasferimento in Download.')
        : tr('Scegli una cartella vuota. EDEN verifica SHA-256 e copia l’archivio senza sovrascrivere file. Estrailo a mano, poi apri Genera per avviare ComfyUI.')}</p>
    </div>}
    {!action && <p role="status">{tr('Controlla lo stato del file in Download. Potrai esportarlo al termine della verifica.')}</p>}
  </>
}

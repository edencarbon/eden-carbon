import { useEffect, useRef, useState } from 'react'
import { BadgeAlert, CheckCircle2, ChevronDown, FileCheck2, FileSearch } from 'lucide-react'
import { tr } from '../i18n'
import { Button } from '../ui'
import { canReadInstaller, compareInstaller, type Comparison, type Installer } from './installer'
import './installer.css'

type Review = { file: string; status: Exclude<Comparison, 'cancelled'> | 'reading' }

function message(status: Review['status']) {
  switch (status) {
    case 'match': return tr('Il file corrisponde al Setup pubblicato su GitHub.')
    case 'size': return tr('La dimensione è diversa. Non avviare il file. Verifica la versione e attendi la fine del download.')
    case 'mismatch': return tr('Il codice SHA-256 è diverso. Non avviare il file. Scarica di nuovo il Setup dalla pagina della versione.')
    case 'extension': return tr('Scegli il file di installazione con estensione .exe.')
    case 'reading': return tr('Confronto del file in corso…')
    case 'unsupported': return tr('Confronta manualmente il codice SHA-256 del file con quello indicato qui.')
    case 'unreadable': return tr('Impossibile leggere il file. Controlla che il download sia completo e riprova.')
  }
}

export function InstallerCheck({ installer }: { installer: Installer }) {
  const supported = canReadInstaller(installer)
  const [review, show] = useState<Review>()
  const sequence = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  const result = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = result.current
    if (row && review?.status !== 'reading' && row.closest('details')?.open && !document.hidden)
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [review])
  useEffect(() => () => { sequence.current++ }, [])
  const reset = () => { sequence.current++; show(undefined) }

  async function check(file: File) {
    const key = ++sequence.current
    const active = () => sequence.current === key
    const label = file.name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    show({file:label, status:'reading'})
    const status = await compareInstaller(file, installer, active)
    if (active() && status !== 'cancelled') show({file:label, status})
  }

  return <details className="installer-check" data-installer-check="" onToggle={e => {
    if (!e.currentTarget.open) reset()
  }}>
    <summary><FileCheck2 size={18} aria-hidden/>{tr('Verifica il Setup scaricato')}<ChevronDown size={16} aria-hidden/></summary>
    <div>
      <small>{tr('EDEN confronta il file sul PC con il codice SHA-256 pubblicato da GitHub. Non invia né avvia il file. Il confronto non verifica la firma digitale.')}</small>
      <div className="installer-fingerprint">
        <bdi>{installer.name}</bdi>
        <code data-installer-sha="">{installer.sha256}</code>
      </div>
      {supported && <>
        <input ref={input} hidden type="file" accept=".exe" data-installer-input=""
          onChange={event => {
            const file = event.currentTarget.files?.item(0)
            event.currentTarget.value = ''
            if (file) void check(file)
          }}/>
        <Button className="small" data-installer-pick="" disabled={review?.status === 'reading'}
          onClick={() => { reset(); input.current?.click() }}>
          <FileSearch size={16} aria-hidden/>{tr('Scegli il Setup da verificare')}
        </Button>
      </>}
      {review && <div role="status" ref={result} data-installer-result={review.status}>
        {review.status === 'match' ? <CheckCircle2 size={18} aria-hidden/> :
          review.status !== 'reading' && <BadgeAlert size={18} aria-hidden/>}
        <div><bdi>{review.file}</bdi><strong>{message(review.status)}</strong></div>
      </div>}
      {(!supported || review?.status === 'unsupported' || review?.status === 'unreadable') &&
        <div className="installer-fingerprint" data-installer-manual="">
          <strong>{message('unsupported')}</strong>
          <small>{tr('Apri PowerShell nella cartella del Setup. Se hai rinominato il file, usa il suo nome nel comando. Confronta tutte le 64 cifre con il codice qui sopra.')}</small>
          <code dir="ltr">{"Get-FileHash -Algorithm SHA256 -LiteralPath '.\\" + installer.name + "'"}</code>
        </div>}
    </div>
  </details>
}

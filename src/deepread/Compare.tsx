import { useEffect, useRef, useState } from 'react'
import { BookOpen, Clipboard, X } from 'lucide-react'
import { api, confirmAction } from '../client'
import { tr } from '../i18n'
import { Button, Dialog, Select } from '../ui'
import { author, labels, names } from '../research/sources'
import type { Note } from '../types'
import { decisions, lineRange, refreshPair, sameNote } from './plan'
import type { Decision, Evidence, LocalSource, NoteSummary } from './plan'
import { linkTitle, stale } from './report'

type Props = {
  project: string
  entries: Evidence[]
  notes: Map<string, NoteSummary>
  edit: (n: number, patch: Partial<Pick<Evidence, 'decision' | 'finding' | 'location' | 'reason'>>) => void
  remove: (n: number) => void
  copy: (value: string) => Promise<void>
}

const unavailable = 'Una nota è cambiata o non è disponibile. Rimuovi il riferimento e scegli di nuovo la fonte.'

// This dialog is mounted only after the user asks to read this exact revision.
// Keep the original text out of the draft, report and clipboard actions.
function NoteDialog({ project, source, close, locate }: {
  project: string; source: LocalSource; close: () => void; locate: (s: string) => void
}) {
  const [note, setNote] = useState<Note>()
  const [failed, fail] = useState(false)
  const [selection, select] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    let active = true
    api<Note>('note.read', { project, id: source.id }).then(n => {
      if (!active) return
      if (sameNote(source, n)) setNote(n)
      else fail(true)
    }).catch(() => { if (active) fail(true) })
    return () => { active = false }
  }, [project, source.id, source.rev])
  function mark() {
    const field = area.current
    if (!field) return
    const lines = lineRange(field.value, field.selectionStart, field.selectionEnd)
    select(lines ? tr('Righe {a}–{b}', lines) : '')
  }
  return <Dialog wide title={note?.title || tr('Nota')} onClose={close} footer={<>
    <Button onClick={close}>{tr('Chiudi')}</Button>
    <Button primary disabled={!selection} onClick={() => { locate(selection); close() }}>
      {tr('Usa i numeri di riga')}
    </Button>
  </>}>
    {failed ? <p role="alert">{tr(unavailable)}</p> : note ? <div className="dr-reader">
      <small>{tr('Seleziona un passaggio per indicare le righe senza copiare il testo.')}</small>
      <textarea data-focus aria-label={tr('Nota')} readOnly ref={area} dir="auto"
        value={note.content} onSelect={mark} spellCheck={false} />
      <small role="status">{tr('Versione')} {note.rev}{selection && ' · ' + selection}</small>
    </div> : <p role="status">{tr('Apertura della nota…')}</p>}
  </Dialog>
}

function SourceCard({ project, notes, entry, edit, remove, copy }: Omit<Props, 'entries'> & { entry: Evidence }) {
  const { source, decision, finding, location, reason, n } = entry
  const [reading, show] = useState(false)
  const note = source.type === 'note' ? notes.get(source.id) : undefined
  const item = source.type === 'result' ? source.item : undefined
  const changed = stale(entry, notes)
  const heading = linkTitle(source, notes, tr)
  const identifier = '[' + n + '] '
  const removeThis = () => {
    if (finding.trim() || reason.trim() || location.trim() || decision !== 'pending') {
      confirmAction(tr('Rimuovi fonte'), tr('Verranno rimossi anche i tuoi appunti per questa fonte.'),
        tr('Rimuovi'), () => remove(n))
    } else remove(n)
  }
  return <article className="dr-source" aria-label={identifier + heading}>
    <div className="dr-line">
      <small>{identifier}{item ? names[item.provider] + ' · ' + tr(labels[item.provider]) : tr('Nota')}</small>
      <Button className="icon plain" label={tr('Rimuovi fonte') + ' ' + n} onClick={removeThis}><X size={17} /></Button>
    </div>
    <h3 dir="auto">{heading}</h3>
    {changed ? <p role="alert">{tr(unavailable)}</p> : <>
      {item ? <div className="dr-material">
        <small dir="auto">{[author(item, tr) || tr('Autore non indicato'), item.venue, item.published ||
          tr('Data non indicata')].filter(Boolean).join(' · ')}</small>
        {!!item.excerpt && <p dir="auto">{item.excerpt}</p>}
        <small>{tr('Rilevato il')} {new Date(item.at).toISOString().slice(0, 10)} UTC</small>
        <div className="dr-url">
          <span dir="ltr">{item.url}</span>
          <Button className="icon plain" label={tr('Copia URL della fonte') + ' ' + n}
            onClick={() => copy(item.url)}><Clipboard size={16} /></Button>
        </div>
      </div> : source.type === 'note' && note && <div className="dr-material">
        <small>{tr('Versione')} {note.rev}</small>
        <p dir="auto">{note.excerpt}</p>
        <Button className="small" onClick={() => show(true)}>
          <BookOpen size={16}/>{tr('Leggi e indica le righe')}
        </Button>
        {reading && <NoteDialog project={project} source={source} close={() => show(false)}
          locate={value => edit(n, { location: value })}/>}
      </div>}
      <label>{tr('Come incide sulla risposta?')}
        <Select label={tr('Come incide sulla risposta?') + ' ' + n}
          value={decision} items={Object.entries(decisions).map(([v, k]): [string, string] => [v, tr(k)])}
          onChange={v => edit(n, { decision: v as Decision })} />
      </label>
      {decision !== 'skip' && <label>{tr('Punto di riferimento')}
        <input value={location} maxLength={320} dir="auto"
          placeholder={tr('Pagina, sezione o righe')} onChange={e => edit(n, { location: e.target.value })}/>
      </label>}
    </>}
    <label>{tr(decision === 'skip' ? 'Motivo di esclusione' : 'La mia osservazione')}
      <textarea rows={4} maxLength={3000} dir="auto" value={decision === 'skip' ? reason : finding} readOnly={changed}
        required={!changed && decision !== 'pending'} onChange={e => edit(n,
          decision === 'skip' ? { reason: e.target.value } : { finding: e.target.value })}/>
    </label>
  </article>
}

export default function Compare(props: Props) {
  const { entries, notes } = props
  const [selected, choose] = useState<[number, number]>([0, 0])
  const [first, second] = refreshPair(entries, selected)
  if (!entries.length) return <p>{tr('Scegli una nota del progetto o aggiungi le fonti raccolte.')}</p>
  return <div className="dr-pair">
    {[first, second].map((n, i) => {
      const row = entries.find(e => e.n === n)
      if (!row) return null
      const other = i === 0 ? second : first
      return <div key={i} className="dr-column">
        <Select value={String(n)} label={tr('Fonte da confrontare · {n}', { n: i + 1 })}
          items={entries.map((e): [string, string] => [
            String(e.n), '[' + e.n + '] ' + tr(decisions[e.decision]) + ' · ' + linkTitle(e.source, notes, tr),
          ])}
          onChange={v => {
            const next = Number(v)
            const adjacent = next === other ? n : other
            choose(i === 0 ? [next, adjacent] : [adjacent, next])
          }}/>
        <SourceCard key={n} {...props} entry={row}/>
      </div>
    })}
  </div>
}

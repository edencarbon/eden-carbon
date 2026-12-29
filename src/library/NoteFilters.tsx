import {useId, useMemo, useState} from 'react'
import {Check, Tag, X} from 'lucide-react'
import {regional, tr} from '../i18n'
import {Button, SearchBox, Select} from '../ui'
import type {Note} from '../types'
import {NotePage} from './NotePage'
import type {NoteFilterState} from './useNoteFilters'
import './note-filters.css'

const count = (n: number) => n.toLocaleString(regional())

function TagGuide() {
  return <details className="nt-guide">
    <summary>{tr('Come usare i tag')}</summary>
    <p>{tr('Metti questo blocco all’inizio della nota e salvala. I tag si riferiscono alla versione salvata.')}</p>
    <pre>{'---\ntags: [demo, design/ui]\n---'}</pre>
    <p>{tr('Puoi anche usare un elenco con trattini sotto la proprietà tags. Intestazione fino a 8 KiB, 32 tag di 64 caratteri ciascuno.')}</p>
  </details>
}

function Choices({model}: {model: NoteFilterState}) {
  const {base, entries, activeTag, tags, search} = model
  const [term, find] = useState('')
  const locale = regional()
  const options = useMemo(() => {
    const counts = new Map<string, number>()
    for (const n of base) {
      for (const tag of entries?.get(n.id)?.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
    const compare = new Intl.Collator(locale, {numeric: true})
    return [...counts].sort(([a, x], [b, y]) => y - x || compare.compare(a, b))
  }, [base, entries, locale])
  const needle = term.trim().toLowerCase().replace(/^#/, '')
  const visible = useMemo(() => options.filter(([name]) => name.includes(needle)), [options, needle])
  if (activeTag) return <Button className="nt-choice primary" data-note-tags="selection"
    label={tr('Rimuovi filtro tag · {tag}', {tag: activeTag})} onClick={() => tags.select('')}>
    <span>#{activeTag}</span><X size={16} aria-hidden="true"/>
  </Button>
  return <>
    {(options.length > 6 || term) && <SearchBox placeholder={tr('Cerca tra i tag…')} value={term} onChange={find}/>}
    {!visible.length && !search.pending && <small>{tr('Nessun tag per questa selezione.')}</small>}
    <div className="nt-choices" data-note-tags="choices" role="group" aria-label={tr('Scegli un tag')}>
      <NotePage key={needle} rows={visible} perPage={6} render={([tag, n]) =>
        <Button key={tag} className="nt-choice" onClick={() => { find(''); tags.select(tag) }}>
          <span>#{tag}</span><span>{count(n)}</span>
        </Button>}/>
    </div>
  </>
}

function TagPanel({model, id}: {model: NoteFilterState; id: string}) {
  const {panel, close, start} = model.tags
  if (!panel) return null
  return <section className="nt-panel" id={id} aria-label={tr('Tag delle note')} data-note-tags="panel">
    {panel.stage === 'running' && <>
      <small role="status">{tr('Lettura dei tag')} · {count(panel.done)} / {count(panel.total)}</small>
      <progress aria-label={tr('Lettura dei tag')} max={panel.total || 1} value={panel.done}/>
      <Button className="small" data-note-tags="cancel" onClick={close}>{tr('Annulla')}</Button>
    </>}
    {panel.stage === 'stale' && <>
      <small role="status">{tr('Le note sono cambiate. Aggiorna i tag per filtrare di nuovo.')}</small>
      <Button className="small" onClick={start}>{tr('Aggiorna tag')}</Button>
    </>}
    {panel.stage === 'error' && <>
      <small role="alert">{tr('Impossibile leggere i tag delle note.')}</small>
      <Button className="small" onClick={start}>{tr('Riprova')}</Button>
    </>}
    {panel.stage === 'ready' && <>
      <Choices model={model}/>
      {panel.partial > 0 && <small role="status" data-note-tags="partial">
        {tr('Note con tag incompleti · {count}', {count: count(panel.partial)})}
      </small>}
      {panel.missing > 0 && <div className="nt-notice">
        <small role="status">{tr('Versioni non disponibili · {count}', {count: count(panel.missing)})}</small>
        <Button className="small" onClick={start}>{tr('Aggiorna tag')}</Button>
      </div>}
      <TagGuide/>
    </>}
  </section>
}

export function NoteTagLine({model, id}: {model: NoteFilterState; id: string}) {
  const row = model.entries?.get(id)
  if (!row || !row.tags.length) return null
  const first = row.tags.slice(0, 3)
  return <span className="nt-labels" title={row.tags.map(tag => '#' + tag).join(' · ')}>
    {first.map(tag => <span key={tag}>#{tag}</span>)}
    {row.tags.length > first.length && <span>+{count(row.tags.length - first.length)}</span>}
  </span>
}

export default function NoteFilters({model, hiddenNote, switching, onReset}: {
  model: NoteFilterState
  hiddenNote?: Note
  switching: boolean
  onReset: () => void
}) {
  const {query, setQuery, filter, choose, archived, search, tags, activeTag, list} = model
  const panelId = useId()
  const filtered = query.trim() || activeTag || filter !== 'Tutte'
  return <div className="note-filters" data-note-filters>
    <SearchBox placeholder={tr(archived ? 'Cerca nei titoli archiviati…' : 'Cerca nelle note…')} value={query} onChange={setQuery}/>
    <div className="nt-tools">
      <Select label={tr('Filtra note')} items={['Tutte','Preferite','Archivio'].map(x => [x, tr(x)])}
        value={filter} onChange={choose}/>
      <Button data-note-tags="toggle" aria-expanded={!!tags.panel} aria-controls={tags.panel ? panelId : undefined}
        onClick={tags.panel ? tags.close : tags.start} primary={!!tags.panel}>
        {tags.panel ? <Check size={16} aria-hidden="true"/> : <Tag size={16} aria-hidden="true"/>}{tr('Tag')}
      </Button>
    </div>
    <TagPanel model={model} id={panelId}/>
    <div className="nt-notice" data-note-matches role="status">
      {search.pending ? <small>{tr('Ricerca in corso…')}</small> : <>
        {search.partial && <small>{tr('Ricerca parziale. Prova con meno parole o termini più specifici.')}</small>}
        {search.long && <small>{tr('Oltre 512 caratteri la ricerca considera solo i titoli.')}</small>}
        {search.failed && <>
          <small>{tr('Ricerca nel testo non disponibile. Vedi solo i titoli corrispondenti.')}</small>
          <Button className="small" onClick={search.retry}>{tr('Riprova')}</Button>
        </>}
        {!!filtered && <small>{tr('Risultati')} · {count(list.length)}</small>}
        {hiddenNote && <small>{tr('La nota aperta è fuori dal filtro.')}</small>}
      </>}
    </div>
    {!search.pending && (hiddenNote || (filtered && !list.length)) && (
      <Button className="small nt-reset" disabled={switching} onClick={onReset}>
        {hiddenNote ? tr(hiddenNote.archived ? 'Mostra in archivio' : 'Mostra in elenco') : tr('Azzera filtri')}
      </Button>
    )}
  </div>
}

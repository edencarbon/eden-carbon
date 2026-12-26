import { useMemo, useRef, useState } from 'react'
import { ArrowRight, BookPlus, Check, CopyPlus, FilePlus2, Plus, Save, Trash2 } from 'lucide-react'
import { api, change, confirmAction, current, go, notify, useStateData } from '../client'
import { language, regional, tr } from '../i18n'
import { Button, Select, Tabs } from '../ui'
import type { ObjectRow } from '../types'
import type { Citation } from '../research/sources'
import { addSources, alias, blank, complete, localNotes, sourceKey, validPlan, validResult } from './plan'
import type { Draft, Source } from './plan'
import { stale } from './report'
import { Outline } from './Outline'
import Compare from './Compare'
import Writeup from './Writeup'
import './panel.css'

type Props = {
  project: string
  projectName: string
  open: boolean
  disabled: boolean
  basket: Citation[]
  prepare: (terms: string, language: string) => void
  copy: (value: string) => Promise<void>
}
type Stamp = Pick<ObjectRow, 'id' | 'rev'>

const pages = ['Piano di ricerca', 'Confronto', 'Report']
const unreadable = 'Bozza non valida per questo progetto.'
const outdated = 'La bozza è cambiata. Riaprila o crea una copia.'

// Mounted by the project-keyed search view. Switching between search and
// comparison preserves edits in this component but sends nothing to a provider.
export default function DeepRead({ project, projectName, open, disabled, basket, prepare, copy }: Props) {
  const s = useStateData()
  const [draft, write] = useState(() => blank(project, language(), tr))
  const [baseline, sync] = useState(draft)
  const [stamp, mark] = useState<Stamp>()
  const [page, tab] = useState(pages[0])
  const [edition, reset] = useState(0)
  const [noteId, pick] = useState('')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const dirty = baseline !== draft
  const notes = useMemo(() => localNotes(s.notes), [s.notes])
  const saved = s.objects.filter(o => o.kind === 'research')
  const ok = !stamp || saved.some(item => item.id === stamp.id && item.rev === stamp.rev)
  const active = saved.find(o => o.id === stamp?.id)
  const patch = (change: Partial<Draft>) => write(d => ({ ...d, ...change }))

  function replace(next: Draft, id?: Stamp) {
    write(next)
    sync(next)
    mark(id)
    reset(n => n + 1)
    pick('')
    setTarget(id?.id || '')
    tab(pages[0])
  }
  async function exclusive(operation: () => Promise<void>) {
    if (lock.current || current().project !== project) return
    lock.current = true
    setBusy(true)
    try { await operation() } finally { lock.current = false; setBusy(false) }
  }
  const read = () => exclusive(async () => {
    const row = await api<ObjectRow>('object.read', { project, id: target })
    if (current().project !== project) return
    if (row.id !== target || row.kind !== 'research' || !validPlan(row.data, project)) throw Error(tr(unreadable))
    replace(row.data, { id: row.id, rev: row.rev })
  })
  const save = (asCopy: boolean) => exclusive(async () => {
    if (!draft.question.trim() || !validPlan(draft, project)) throw Error(tr(unreadable))
    if (new TextEncoder().encode(JSON.stringify(draft)).length >= 8_000_000) {
      throw Error(tr('La bozza è troppo grande. Dividi la ricerca.'))
    }
    const previous = asCopy ? undefined : stamp
    if (previous && !current().objects.some(o =>
      o.kind === 'research' && o.id === previous.id && o.rev === previous.rev)) throw Error(tr(outdated))
    const result = await change<Stamp>('object.save', {
      project, kind: 'research', id: previous?.id, rev: previous?.rev, name: alias(draft.question), data: draft,
    })
    if (current().project !== project) return
    mark({ id: result.id, rev: result.rev })
    setTarget(result.id)
    sync(draft)
    notify('Bozza di ricerca salvata')
  })
  function erase() {
    if (!active || !stamp || !ok) return
    confirmAction(tr('Elimina bozza'), active.name + ' · ' +
      tr('Saranno eliminate tutte le revisioni e le modifiche in corso. Le note e i report resteranno nel progetto.'),
      tr('Elimina'), () => exclusive(async () => {
        await change('object.delete', { project, id: stamp.id, rev: stamp.rev, kind: 'research' })
        if (current().project === project) replace(blank(project, language(), tr))
      }))
  }
  function guard(then: () => void | Promise<void>) {
    if (!dirty) return then()
    confirmAction(tr('Modifiche non salvate'), tr('Uscendo perderai le modifiche alla bozza.'), tr('Scarta modifiche'), then)
  }
  if (!open) return dirty ? <div className="dr-hint">
    <span>{tr('Modifiche non salvate')} · {tr('Ricerca approfondita')}</span>
    <Button className="small" onClick={() => go('research', 'deep')}>{tr('Riprendi la ricerca')}</Button>
  </div> : null

  const { entries } = draft
  const used = new Set(entries.map(e => sourceKey(e.source)))
  const extra: Source[] = basket.filter(validResult)
    .map((item): Source => ({ type: 'result', item })).filter(source => !used.has(sourceKey(source)))
  const options = [...notes.values()].filter(n => !used.has('note.' + n.id))
  const note = options.find(n => n.id === noteId)
  const done = entries.filter(e => complete(e) && (e.decision === 'skip' || !stale(e, notes))).length
  function collect(sources: Source[]) {
    const fresh = addSources(draft, sources)
    if (fresh === draft) return
    write(fresh)
    pick('')
    tab(pages[1])
  }
  const next = pages.indexOf(page) + 1
  return <section className="panel dr-root" data-testid="research-deep" aria-label={tr('Ricerca approfondita')}>
    <fieldset disabled={busy} aria-busy={busy}>
      <div className="dr-line">
        <div>
          <h2>{tr('Bozza di ricerca')}</h2>
          <small>{projectName} · {active?.name || tr('Nuova bozza')}{stamp && ' · ' + tr('Versione') + ' ' + stamp.rev}</small>
        </div>
        <div className="dr-tools">
          <Button className="small" onClick={() => guard(() => replace(blank(project, language(), tr)))}>
            <FilePlus2 size={16}/> {tr('Nuova bozza')}
          </Button>
          {stamp && <Button className="small" disabled={!draft.question.trim()} onClick={() => save(true)}>
            <CopyPlus size={16}/>{tr('Crea copia')}
          </Button>}
          {stamp && <Button className="icon plain" label={tr('Elimina bozza')} disabled={!ok} onClick={erase}>
            <Trash2 size={16}/>
          </Button>}
          <Button className="small" primary={dirty} disabled={!ok || !dirty || !draft.question.trim()}
            onClick={() => save(false)}>
            {dirty || !stamp ? <Save size={16}/> : <Check size={16}/>}
            {tr('Salva bozza')}
          </Button>
        </div>
      </div>
      {!!saved.length && <div className="dr-fill">
        <Select value={target} label={tr('Bozze')}
          items={[['', tr('Scegli una ricerca salvata')], ...saved.map((o): [string, string] => [
            o.id, o.name + ' · ' + new Date(o.modified).toLocaleString(regional(), { dateStyle: 'medium', timeStyle: 'short' }),
          ])]} onChange={setTarget}/>
        <Button className="small" disabled={!target} onClick={() => guard(read)}>{tr('Apri')}</Button>
      </div>}
      {!ok && <p role="alert">{tr(outdated)}</p>}
      <small role="status">{dirty ? tr('Salva la bozza prima di cambiare sezione o progetto.') :
        tr('Organizza le fonti e scrivi la tua analisi. Il confronto funziona anche offline.')}</small>
      <div className="dr-line dr-head">
        <Tabs items={pages} value={page} onChange={tab}/>
        <small>{tr('Fonti esaminate · {done} su {all}', { done, all: entries.length })}</small>
      </div>
      {page === pages[0] && <Outline draft={draft} patch={patch} prepare={prepare} disabled={disabled}/>}
      {page !== pages[2] && <div className="dr-stack dr-intake">
        <div className="dr-line">
          <h3>{tr('Fonti')} · {entries.length}</h3>
          <div className="dr-tools">
            <Button className="small" onClick={() => go('research')}>{tr('Ricerca web')}</Button>
            {!!basket.length && <Button className="small" primary={!!extra.length} disabled={!extra.length}
              onClick={() => collect(extra)}>
              <Plus size={16}/>{tr('Aggiungi dai risultati · {n}', { n: extra.length })}
            </Button>}
          </div>
        </div>
        <div className="dr-fill">
          <Select label={tr('Note del progetto')} value={note?.id || ''} disabled={!options.length}
            items={[['', tr(options.length ? 'Scegli una nota' : 'Nessun’altra nota disponibile')],
              ...options.map((n): [string, string] => [n.id, n.title + ' · ' + tr('Versione') + ' ' + n.rev])]}
            onChange={pick}/>
          <Button className="small" disabled={!note} onClick={() =>
            note && collect([{ type: 'note', id: note.id, rev: note.rev }])}>
            <BookPlus size={16}/>{tr('Aggiungi nota')}
          </Button>
        </div>
        <small>{tr('Le note escluse o archiviate restano fuori. I risultati web mostrano solo estratti o dati bibliografici.')}</small>
      </div>}
      {page === pages[1] && <Compare key={edition} project={project} entries={entries} notes={notes} copy={copy}
        edit={(n, delta) => patch({ entries: entries.map(e => n === e.n ? { ...e, ...delta } : e) })}
        remove={n => patch({ entries: entries.filter(e => e.n !== n) })}/>}
      {page === pages[2] && <Writeup key={edition} draft={draft} projectName={projectName} copy={copy} dirty={dirty} patch={patch}/>}
      {next < pages.length && <Button className="small dr-next" onClick={() => tab(pages[next])}>
        {tr(pages[next])} <ArrowRight size={16}/>
      </Button>}
    </fieldset>
  </section>
}

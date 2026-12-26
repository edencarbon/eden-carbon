import { useState } from 'react'
import { BookMarked, BookOpen, Clipboard } from 'lucide-react'
import { change, current, confirmAction, go, notify, useStateData } from '../client'
import { tr } from '../i18n'
import { Button, Dialog } from '../ui'
import SendDraft from '../routines/SendDraft'
import type { Note } from '../types'
import type { Draft } from './plan'
import { complete, localNotes } from './plan'
import { linkTitle, report, stale } from './report'

type Props = {
  draft: Draft
  dirty: boolean
  projectName: string
  patch: (values: Partial<Pick<Draft, 'summary' | 'uncertainty'>>) => void
  copy: (value: string) => Promise<void>
}

export default function Writeup({ draft, dirty, projectName, patch, copy }: Props) {
  const state = useStateData()
  const [last, remember] = useState('')
  const [shared, share] = useState('')
  const [preview, review] = useState('')
  const [title, name] = useState(() => tr('Ricerca approfondita') + ' · ' + new Date().toISOString().slice(0, 10))
  const result = report(draft, state.project, state.notes, tr)
  const notes = localNotes(state.notes)
  const citations = draft.entries.filter(e => complete(e) && e.decision !== 'skip' && !stale(e, notes))
  function check(text: string) {
    const s = current()
    const exact = report(draft, s.project, s.notes, tr)
    if (!exact.ready || exact.body !== text) throw new Error(tr('Le fonti sono cambiate. Riapri il report.'))
    return text
  }
  async function save() {
    if (!preview || !title.trim()) return
    const saved = await change<Note>('note.save', {
      project: draft.project, kind: 'report', title: title.trim(), content: check(preview),
    })
    review('')
    if (current().project === draft.project) {
      remember(saved.id)
      notify('Nota salvata')
    }
  }
  function visit() {
    const open = () => go('library', last)
    if (dirty) confirmAction(tr('Modifiche non salvate'), tr('Uscendo perderai le modifiche alla bozza.'), tr('Apri nota'), open)
    else open()
  }
  return <div className="dr-stack">
    <strong dir="auto">{draft.question}</strong>
    <div className="dr-pair">
      <label>{tr('La mia conclusione')}
        <textarea value={draft.summary} maxLength={12000} dir="auto" rows={4}
          placeholder={tr('Collega le affermazioni ai numeri delle fonti.')}
          onChange={e => patch({ summary: e.target.value })}/>
      </label>
      <label>{tr('Limiti e dubbi')}
        <textarea value={draft.uncertainty} maxLength={6000} dir="auto" rows={4}
          placeholder={tr('Che cosa resta da controllare?')}
          onChange={e => patch({ uncertainty: e.target.value })}/>
      </label>
    </div>
    {!!citations.length && <div className="dr-tools">
      {citations.map(e => {
        const label = tr('Cita [{n}]', { n: e.n })
        const value = (draft.summary.trimEnd() + ' [' + e.n + ']').trimStart()
        return <Button key={e.n} className="small" disabled={value.length > 12000}
          label={label + ' · ' + linkTitle(e.source, notes, tr)} onClick={() => patch({ summary: value })}>
          {label}
        </Button>
      })}
    </div>}
    {result.ready ? <>
      <small>{tr('Il report usa i tuoi appunti e i riferimenti scelti. Restano nella bozza i termini di ricerca e le fonti scartate o da verificare.')}</small>
      <textarea className="dr-body" readOnly aria-label={tr('Contenuto Markdown')}
        rows={13} spellCheck={false} value={result.body} dir="auto"/>
      <div className="dr-line">
        <Button onClick={() => copy(check(result.body))}><Clipboard size={17}/>{tr('Copia Markdown')}</Button>
        <Button disabled={dirty} hint={dirty ? tr('Salva la bozza prima di continuare.') : undefined}
          onClick={() => share(check(result.body))}>{tr('Apri come bozza')}</Button>
        <Button primary onClick={() => review(result.body)}>
          <BookMarked size={17}/>{tr('Salva report')}
        </Button>
      </div>
    </> : <p role="status">{result.reason}</p>}
    {last && state.notes.some(n => n.id === last && !n.archived && !n.excluded) &&
      <Button className="plain small" onClick={visit}><BookOpen size={16}/>{tr('Apri nota salvata')}</Button>}
    {!!shared && !dirty && result.ready && shared===result.body && <SendDraft project={draft.project}
      choices={['automations','chat','image','video']} text={shared} untrusted close={()=>share('')}/>}
    {!!preview && <Dialog wide title={tr('Salva report')} onClose={() => review('')} submit={save}
      footer={<>
        <Button onClick={() => review('')}>{tr('Annulla')}</Button>
        <Button type="submit" primary disabled={!title.trim() || !result.ready || preview !== result.body}>
          {tr('Salva nella biblioteca')}
        </Button>
      </>}>
      <div className="dr-reader">
        <small>{projectName} / {tr('Report')}</small>
        <label>{tr('Titolo della nota')}
          <input data-focus maxLength={96} required value={title} onChange={e => name(e.target.value)}/>
        </label>
        {result.ready && preview === result.body ?
          <textarea readOnly aria-label={tr('Contenuto Markdown')} rows={12} value={preview} spellCheck={false}/> :
          <p role="alert">{tr('Le fonti sono cambiate. Riapri il report.')}</p>}
        <small>{tr('Verrà creata una nuova nota. Salva la bozza a parte per riprendere la ricerca.')}</small>
      </div>
    </Dialog>}
  </div>
}

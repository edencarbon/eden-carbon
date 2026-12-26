import { useEffect, useState } from 'react'
import { BookMarked, ExternalLink, Globe2, ShieldCheck } from 'lucide-react'
import { Button, Dialog } from '../ui'
import { change, notify } from '../client'
import { languages, tr } from '../i18n'
import type { Note } from '../types'
import { bibliography, names, type Preview, type Citation } from './sources'

export function Confirmation({
  preview,
  accept,
  close,
}: {
  preview: Preview
  accept: () => void
  close: () => void
}) {
  const { request, expiresIn, destinations } = preview
  const [expired, expire] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => expire(true), Math.max(1, expiresIn - 1) * 1000)
    return () => clearTimeout(t)
  }, [expiresIn])
  return (
    <Dialog
      title={tr('Controlla la richiesta web')}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>{tr('Annulla')}</Button>
          <Button disabled={expired} primary onClick={accept}>
            <Globe2 size={18} />
            {tr('Invia e cerca')}
          </Button>
        </>
      }
    >
      <div className="rs-confirm" data-testid="research-preview">
        <strong>{tr('Termini inviati')}</strong>
        <div className="rs-query-text" dir="auto">
          {request.query}
        </div>
        {destinations.map(({ provider, host, path }) => (
          <div key={host} className="rs-origin">
            <strong>{names[provider]}</strong>
            <small>{host + path}</small>
            <span>
              {tr('Fino a {n} risultati', { n: request.limit })}
              {provider === 'wikipedia'
                ? ' · ' + languages.find(([code]) => code === request.language)?.[1]
                : request.from || request.to
                  ? ' · ' + (request.from || '…') + ' – ' + (request.to || '…')
                  : ''}
            </span>
          </div>
        ))}
        <div className="rs-disclosure">
          <ShieldCheck size={19} />
          <p>
            {tr(
              'Una richiesta per servizio. I servizi vedranno i termini, i filtri e il tuo indirizzo IP. Le chat e le note restano sul PC.',
            )}
          </p>
        </div>
        <small>
          {tr('Accesso pubblico senza chiavi. Nessun invio automatico o accesso alle pagine dei risultati.')}
        </small>
        {expired && <p role="alert">{tr('Anteprima scaduta. Controlla di nuovo i termini.')}</p>}
      </div>
    </Dialog>
  )
}
export function Review({
  sources,
  project,
  projectName,
  close,
  saved,
}: {
  sources: Citation[]
  project: string
  projectName: string
  close: () => void
  saved: (n: Note) => void
}) {
  const [title, name] = useState(() => tr('Fonti raccolte') + ' · ' + new Date().toISOString().slice(0, 10))
  const [body, edit] = useState(() => bibliography(sources, tr))
  const save = async () => {
    if (!title.trim() || !body.trim()) return
    const result = await change<Note>('note.save', { project, kind: 'source', title: title.trim(), content: body })
    saved(result)
    notify('Nota con fonti salvata')
  }
  return (
    <Dialog
      title={tr('Rivedi la nota con le fonti')}
      wide
      onClose={close}
      submit={save}
      footer={
        <>
          <Button onClick={close}>{tr('Annulla')}</Button>
          <Button primary type="submit" disabled={!title.trim() || !body.trim()}>
            <BookMarked size={18} />
            {tr('Salva nella biblioteca')}
          </Button>
        </>
      }
    >
      <div className="rs-review" data-testid="research-review">
        <p>
          <ExternalLink size={16} /> {projectName} / {tr('Fonti')} · {sources.length}
        </p>
        <label>
          {tr('Titolo della nota')}
          <input data-focus maxLength={96} required value={title} onChange={(e) => name(e.target.value)} />
        </label>
        <label>
          {tr('Contenuto Markdown')}
          <textarea value={body} required spellCheck={false} onChange={(e) => edit(e.target.value)} />
        </label>
        <small>
          {tr('Sono inclusi i riferimenti bibliografici e gli URL. Verifica le fonti prima di usare la nota.')}
        </small>
      </div>
    </Dialog>
  )
}

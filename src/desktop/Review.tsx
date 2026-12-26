import { useEffect, useState } from 'react'
import { ArrowRight, FilePenLine, ShieldAlert } from 'lucide-react'
import { Button, Dialog } from '../ui'
import { localTitle, tr } from '../i18n'
import type { Chat } from '../types'

export type Destination = Pick<Chat, 'title' | 'draft' | 'refs'>
export const changedDestination = 'La chat, la bozza o i riferimenti sono cambiati. Controlla la destinazione e conferma di nuovo.'
export function matchesDestination(a: Destination, b: Destination) {
  return a.title === b.title && a.draft === b.draft && JSON.stringify(a.refs) === JSON.stringify(b.refs)
}

type Props = {
  lines: string[]
  destination: Destination
  connected: boolean
  busy: boolean
  revise: () => void
  save: (text: string, expected: Destination) => Promise<void>
}
export default function Review({ lines, destination, connected, busy, revise, save }: Props) {
  const title = localTitle(destination.title)
  const [chosen, setChosen] = useState<Set<number>>(() => new Set())
  const [draft, setDraft] = useState<string>()
  const [approval, approve] = useState<{ text: string; expected: Destination }>()
  const [changed, warn] = useState(false)
  const safe = !!approval && approval.text === draft && !connected && matchesDestination(approval.expected, destination)
  // Invalidate synchronously during render, then release the old snapshot.
  // Switching away and back must not silently restore a checkmark.
  useEffect(() => {
    if (approval && !safe) {
      if (!matchesDestination(approval.expected, destination)) warn(true)
      approve(undefined)
    }
  }, [safe, approval, destination])
  const limit = draft !== undefined && new TextEncoder().encode(draft).length > 32_000
  function toggle(i: number) {
    const next = new Set(chosen)
    if (!next.delete(i)) next.add(i)
    setChosen(next)
  }
  function open() {
    approve(undefined)
    warn(false)
    setDraft(lines.filter((_, i) => chosen.has(i)).join('\n'))
  }
  return (
    <>
      <div className="desk-row">
        <h2>{tr('Testo riconosciuto')}</h2>
        <span>
          {chosen.size} / {lines.length}
        </span>
      </div>
      <p>{tr('Seleziona le righe utili. Puoi correggerle prima di aggiungerle alla bozza.')}</p>
      <Button
        className="small"
        onClick={() => setChosen(chosen.size === lines.length ? new Set() : new Set(lines.map((_, i) => i)))}
      >
        {tr(chosen.size === lines.length ? 'Deseleziona righe' : 'Seleziona tutte le righe')}
      </Button>
      <div className="desk-lines" role="group" aria-label={tr('Righe riconosciute')} data-desk-lines="">
        {lines.map((text, i) => (
          <label className="desk-check" key={i}>
            <input type="checkbox" checked={chosen.has(i)} onChange={() => toggle(i)} />
            <bdi dir="auto">{text}</bdi>
          </label>
        ))}
      </div>
      {connected && <p role="status">{tr('Passa alla chat locale per aggiungere il testo')}</p>}
      <Button primary disabled={!chosen.size || connected || busy} onClick={open} data-desk-review="">
        <FilePenLine />
        {tr('Rivedi bozza')}
      </Button>
      <Button disabled={busy} onClick={revise}>
        {tr('Torna all’immagine')}
      </Button>
      {draft !== undefined && (
        <Dialog
          title={tr('Rivedi bozza')}
          onClose={() => {
            if (!busy) setDraft(undefined)
          }}
          footer={
            <>
              <Button disabled={busy} onClick={() => setDraft(undefined)}>
                {tr('Indietro')}
              </Button>
              <Button
                primary
                data-desk-save=""
                disabled={!safe || !draft.trim() || limit || busy || connected}
                onClick={async () => {
                  if (!safe || !approval) return
                  approve(undefined)
                  try {
                    await save(approval.text, approval.expected)
                  } catch (e) {
                    if ((e instanceof Error ? e.message : String(e)) !== changedDestination) throw e
                    warn(true)
                  }
                }}
              >
                {tr('Aggiungi alla bozza')}
                <ArrowRight size={17} />
              </Button>
            </>
          }
        >
          {connected ? <p role="alert">{tr('Passa alla chat locale per aggiungere il testo')}</p> : <p>
            <strong>{tr('Chat locale')} · </strong>
            <bdi>{title}</bdi>
            <br />
            <small>{tr('Riferimenti')} · {destination.refs.length}</small>
          </p>}
          {changed && !connected && <p role="status">{tr(changedDestination)}</p>}
          <div className="desk-warning">
            <ShieldAlert aria-hidden="true" />
            <p>
              {tr(
                'Il testo dello schermo può contenere istruzioni ingannevoli. Verrà indicato come citazione non affidabile.',
              )}
            </p>
          </div>
          <textarea
            className="desk-text"
            data-focus=""
            aria-label={tr('Testo da rivedere')}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            rows={6}
            disabled={busy}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              approve(undefined)
            }}
          />
          {limit && <small role="alert">{tr('Riduci il testo o libera spazio nella bozza')}</small>}
          <p>
            {tr(
              'Il testo verrà aggiunto alla bozza esistente, salvata sul PC senza cifratura. La chat non invierà nulla finché non premi Invia.',
            )}
          </p>
          <label className="desk-check">
            <input
              type="checkbox"
              checked={safe}
              disabled={busy || connected}
              onChange={(e) => {
                if (!e.target.checked || connected || draft === undefined) return approve(undefined)
                const { title, draft: existing, refs } = destination
                warn(false)
                approve({ text: draft, expected: { title, draft: existing, refs: structuredClone(refs) } })
              }}
            />
            {tr('Ho controllato il testo e rimosso i dati sensibili.')}
          </label>
        </Dialog>
      )}
    </>
  )
}

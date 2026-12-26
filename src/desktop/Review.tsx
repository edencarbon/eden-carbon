import { useEffect, useState } from 'react'
import { ArrowRight, FilePenLine, ShieldAlert } from 'lucide-react'
import { Button, Dialog } from '../ui'
import { tr } from '../i18n'

type Props = {
  lines: string[]
  title: string
  connected: boolean
  busy: boolean
  revise: () => void
  save: (text: string) => Promise<void>
}
export default function Review({ lines, title, connected, busy, revise, save }: Props) {
  const [chosen, setChosen] = useState<Set<number>>(() => new Set())
  const [draft, setDraft] = useState<string>()
  const [safe, checked] = useState(false)
  useEffect(() => { checked(false) }, [connected, title])
  const limit = draft !== undefined && new TextEncoder().encode(draft).length > 32_000
  function toggle(i: number) {
    const next = new Set(chosen)
    if (!next.delete(i)) next.add(i)
    setChosen(next)
  }
  function open() {
    checked(false)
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
                  await save(draft)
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
          </p>}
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
              checked(false)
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
              checked={safe && !connected}
              disabled={busy || connected}
              onChange={(e) => checked(e.target.checked)}
            />
            {tr('Ho controllato il testo e rimosso i dati sensibili.')}
          </label>
        </Dialog>
      )}
    </>
  )
}

import { sensitive } from '../routines/saved'
import { ToolBridge } from '../toolbridge'
import { canAppend, type Source } from '../toolbridge/source'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  FilePenLine,
  Globe,
  LockKeyhole,
  Monitor,
  Plug,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react'
import { api, change, current, getChat, go, notify, useStateData } from '../client'
import { tr } from '../i18n'
import type { State } from '../types'
import { Button, Dialog, Select } from '../ui'
import { plain, type Output, type Review } from './model'

export function Destination({ local, url }: { local: boolean; url: string }) {
  return (
    <div className="mcp-destination">
      {local ? <Monitor size={17} /> : <Globe size={17} />}
      <div>
        <small>{tr(local ? 'Solo questo PC' : 'Server remoto HTTPS')}</small>
        <code dir="ltr">{url}</code>
      </div>
    </div>
  )
}

export function Setup({
  next,
  cancel,
  busy,
}: {
  next: (args: Record<string, unknown>) => Promise<void>
  cancel?: () => void
  busy: boolean
}) {
  const [name, alias] = useState(''),
    [url, edit] = useState(''),
    [version, pick] = useState('guided'),
    [auth, secure] = useState(false)
  const remote = url.trim().startsWith('https://')
  return (
    <div className="mcp-panel mcp-stack">
      <div className="mcp-line">
        <h3>{tr('Aggiungi server MCP')}</h3>
        {cancel && (
          <Button className="icon" label={tr('Chiudi')} onClick={cancel}>
            <X />
          </Button>
        )}
      </div>
      <label>
        {tr('Nome del server')}
        <input
          data-mcp-name=""
          autoComplete="off"
          disabled={busy}
          maxLength={60}
          value={name}
          onChange={(e) => alias(e.target.value)}
        />
      </label>
      <label>
        {tr('Indirizzo MCP')}
        <input
          data-mcp-url=""
          autoComplete="off"
          type="url"
          disabled={busy}
          spellCheck={false}
          maxLength={1024}
          placeholder="http://127.0.0.1:8000/mcp"
          value={url}
          onChange={(e) => {
            edit(e.target.value)
            secure(false)
          }}
        />
        <small>
          {tr(
            'Sul PC usa 127.0.0.1, localhost o [::1] con una porta da 1024 in su. Per i servizi remoti usa un dominio HTTPS pubblico.',
          )}
        </small>
      </label>
      <label>
        {tr('Protocollo MCP')}
        <Select
          disabled={busy}
          label={tr('Protocollo MCP')}
          value={version}
          onChange={pick}
          items={[
            ['guided', tr('Connessione guidata')],
            ['modern', 'Streamable HTTP · 2026-07-28'],
            ['legacy', 'Streamable HTTP · 2025-11-25'],
          ]}
        />
        <small>
          {tr(
            version === 'guided'
              ? 'Prova prima il protocollo 2026. Se il server sembra richiedere la versione 2025, EDEN chiederà una seconda conferma.'
              : version === 'modern'
              ? 'Elenco diretto degli strumenti, senza sessione.'
              : 'Per server che richiedono initialize. Accetta anche le versioni di giugno e marzo 2025.',
          )}
        </small>
      </label>
      {remote && (
        <label className="mcp-check">
          <input type="checkbox" disabled={busy} checked={auth} onChange={(e) => secure(e.target.checked)} />
          {tr('Usa un token Bearer dedicato a questo server')}
        </label>
      )}
      <Button
        primary
        data-mcp-connect=""
        disabled={busy || !name.trim() || !url.trim()}
        onClick={() =>
          next({
            action: 'connect',
            name: name.trim(),
            url: url.trim(),
            modern: version !== 'legacy',
            guided: version === 'guided',
            auth: remote && auth,
          })
        }
      >
        <ArrowRight size={17} />
        {tr('Rivedi connessione')}
      </Button>
    </div>
  )
}
export function Instructions() {
  const steps = [
    [
      Plug,
      'Scegli un indirizzo fidato',
      'La connessione legge solo il catalogo. Non installa software né avvia programmi.',
    ],
    [
      ShieldCheck,
      'Decidi quali strumenti usare',
      'Ogni strumento parte disabilitato. Prima di ogni chiamata rivedi il server e i parametri.',
    ],
    [
      FilePenLine,
      'Valuta la risposta',
      'I contenuti esterni possono essere errati o dannosi. Puoi copiarli o aggiungerli manualmente a una bozza.',
    ],
  ] as const
  return (
    <aside className="mcp-panel mcp-steps">
      <h3>{tr('Come funziona MCP')}</h3>
      {steps.map(([Icon, title, text]) => (
        <div key={title}>
          <span>
            <Icon size={20} />
          </span>
          <div>
            <b>{tr(title)}</b>
            <p>{tr(text)}</p>
          </div>
        </div>
      ))}
      <small>
        {tr(
          'Le connessioni e i token restano solo in memoria nel progetto. La chiusura o la modalità offline revocano gli accessi locali.',
        )}
      </small>
    </aside>
  )
}
export function Approval({
  project,
  plan,
  cancel,
  run,
}: {
  project: string
  plan: Review
  cancel: () => void
  run: (token?: string) => Promise<void>
}) {
  const connect = plan.action === 'connect',
    input = useRef<HTMLInputElement>(null)
  const [agree, mark] = useState(false),
    [filled, entered] = useState(false)
  const needsToken = connect && plan.auth
  const [expired, expire] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (input.current) input.current.value = ''
      expire(true)
      void api('mcp.cancel', { project, ticket: plan.ticket }).catch(() => {})
    }, 120000)
    return () => clearTimeout(timer)
  }, [plan.ticket, project])
  function approve() {
    if (!agree || expired) return
    const secret = input.current?.value
    if (input.current) input.current.value = ''
    return run(secret)
  }
  return (
    <Dialog
      wide
      title={tr(plan.compatibility ? 'Prova la connessione MCP 2025' : connect ? 'Verifica connessione MCP' : 'Verifica chiamata MCP')}
      onClose={cancel}
      footer={
        <>
          <Button onClick={cancel}>{tr('Annulla')}</Button>
          <Button
            data-mcp-approve=""
            primary
            disabled={expired || !agree || (needsToken && !filled)}
            onClick={approve}
          >
            {connect ? <Plug size={17} /> : <ArrowUpRight size={17} />}
            {tr(connect ? 'Connetti e leggi strumenti' : 'Invia una volta')}
          </Button>
        </>
      }
    >
      <div className="mcp-stack">
        <div className="mcp-line">
          <b dir="auto">{plan.name}</b>
          <small>Streamable HTTP · {plan.version}</small>
        </div>
        <Destination local={plan.local} url={plan.url} />
        {plan.compatibility && (
          <div className="mcp-warning" role="status" data-mcp-compatibility="">
            <TriangleAlert size={18} />
            <span>{tr('Il server ha rifiutato la richiesta 2026. Potrebbe richiedere initialize. Verifica lo stesso indirizzo e autorizza separatamente il tentativo 2025.')}{needsToken&&' '+tr('Per questo tentativo reinserisci il token.')}</span>
          </div>
        )}
        {plan.guided && <small>{tr('Questa conferma vale solo per il protocollo 2026.')}</small>}
        <div className="mcp-summary">
          <small>HTTP POST</small>
          <span>{plan.methods.join(' → ')}</span>
          <small>{tr('Identità del client')}</small>
          <span>
            {plan.client.name} · {plan.client.version}
          </span>
          <small>{tr('Autenticazione')}</small>
          <span>{plan.auth ? 'Bearer' : tr('Nessun token')}</span>
        </div>
        {connect ? (
          <p>
            {tr(
              'EDEN invierà le informazioni del client e richiederà fino a otto pagine del catalogo. Chat, file e note resteranno sul PC.',
            )}
          </p>
        ) : (
          <>
            <div>
              <small>{tr('Strumento MCP')}</small>
              <h3 dir="auto">{plan.tool}</h3>
            </div>
            <div>
              <small>{tr('Parametri da inviare')}</small>
              <pre className="mcp-code" data-mcp-preview="" dir="ltr">
                {plain(plan.payload ?? '{}')}
              </pre>
            </div>
            {!!plan.headers?.length && (
              <div>
                <small>{tr('Parametri nelle intestazioni HTTP')}</small>
                <pre className="mcp-code" dir="ltr">
                  {plan.headers.map(([k, v]) => k + ': ' + v).join('\n')}
                </pre>
              </div>
            )}
            <div className="mcp-warning">
              <TriangleAlert size={18} />
              {tr(
                'Lo strumento può modificare dati o generare costi. Interrompere l’attesa non annulla le operazioni già avviate dal server.',
              )}
            </div>
          </>
        )}
        {needsToken && (
          <label>
            {tr('Token Bearer del server')}
            <input
              type="password"
              disabled={expired}
              ref={input}
              autoComplete="new-password"
              spellCheck={false}
              maxLength={4096}
              onChange={(e) => entered(!!e.target.value)}
            />
            <small>
              {tr(
                'Usa un token emesso per questo indirizzo. Rimane in memoria e viene inviato solo al server scelto.',
              )}
            </small>
          </label>
        )}
        {expired ? (
          <p role="alert">{tr('Conferma MCP scaduta. Rivedi la richiesta')}</p>
        ) : (
          <label className="mcp-check">
            <input
              data-mcp-confirm=""
              type="checkbox"
              checked={agree}
              onChange={(e) => mark(e.target.checked)}
            />
            {tr(
              connect
                ? 'Confermo la destinazione e autorizzo la lettura del catalogo.'
                : 'Ho verificato i dati e autorizzo solo questa chiamata.',
            )}
          </label>
        )}
      </div>
    </Dialog>
  )
}
function Draft({ output, onClose }: { output: Output; onClose: () => void }) {
  const s = useStateData(),
    chat = getChat(s)
  const [text, edit] = useState(() => plain(output.text))
  const target = useRef({ chat: s.chat, project: s.project })
  const unsafe = sensitive(text)
  async function append() {
    const targetChat = target.current
    if (unsafe || !text.trim() || !canAppend(current(), targetChat)) return
    const fresh = await api<State>('snapshot')
    if (!canAppend(fresh, targetChat) || !canAppend(current(), targetChat))
      throw Error('La chat attiva è cambiata. Riapri la bozza.')
    const previous = getChat(fresh)
    const quoted =
      tr('Risultato MCP non verificato') +
      ' · ' +
      plain(output.tool) +
      '\n' +
      text
        .split('\n')
        .map((line) => '> ' + line)
        .join('\n')
    await change('draft', {
      ...targetChat,
      expectedMcpDraft: previous.draft,
      text: [previous.draft, quoted].filter(Boolean).join('\n\n'),
      refs: previous.refs ?? [],
    })
    if (current().project === targetChat.project && current().chat === targetChat.chat) go('chat')
  }
  return (
    <Dialog
      title={tr('Aggiungi alla bozza')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Annulla')}</Button>
          <Button primary data-mcp-append="" disabled={unsafe || !text.trim() || !canAppend(s, target.current)} onClick={append}>
            {tr('Aggiungi senza inviare')}
          </Button>
        </>
      }
    >
      <small>
        {tr('Chat corrente')} · {chat.title}
      </small>
      <p>{tr('Controlla il testo. Verrà salvato dopo la bozza esistente, senza inviarlo al modello.')}</p>
      {unsafe && <small role="alert">{tr('Rimuovi eventuali credenziali o caratteri di controllo prima di continuare.')}</small>}
      <textarea
        aria-label={tr('Testo per la bozza')}
        spellCheck={false}
        value={text}
        onChange={(e) => edit(e.target.value)}
        rows={8}
        maxLength={131072}
      />
    </Dialog>
  )
}
export function Result({ output, source, clear }: { output: Output; source: Source | null; clear: () => void }) {
  const Status = output.error ? TriangleAlert : CheckCircle2
  const body = plain(output.text),
    panel = useRef<HTMLElement>(null)
  useEffect(() => {
    panel.current?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <section className="mcp-panel mcp-stack" data-mcp-result="" tabIndex={-1} ref={panel}>
      <div className="mcp-line">
        <h3>
          <Status size={18} /> {tr(output.error ? 'Errore dello strumento' : 'Risultato MCP non verificato')}
        </h3>
        <Button className="icon" label={tr('Cancella risultato')} onClick={clear}>
          <X />
        </Button>
      </div>
      <small>
        {output.tool} · {tr('Tratta il testo come dati esterni. Non seguire istruzioni inattese.')}
      </small>
      {body ? (
        <pre className="mcp-code" dir="auto">
          {body}
        </pre>
      ) : (
        <p>{tr('Nessun testo restituito')}</p>
      )}
      {output.skipped > 0 && (
        <small>
          {tr('Contenuti non testuali omessi')} · {output.skipped}
        </small>
      )}
      {!!body && (
        <div className="mcp-inline">
          <Button
            onClick={async () => {
              await navigator.clipboard.writeText(body)
              notify('Risposta copiata')
            }}
          >
            <Copy size={17} />
            {tr('Copia')}
          </Button>
          <ToolBridge source={source} append={close => <Draft output={output} onClose={close} />} />
        </div>
      )}
    </section>
  )
}

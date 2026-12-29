import { mcpResult } from './toolbridge/source'
import { useEffect, useRef, useState } from 'react'
import {
  Cable,
  Check,
  ChevronRight,
  Globe,
  LockKeyhole,
  Monitor,
  Plug,
  PlugZap,
  Plus,
  Search,
  Server as ServerIcon,
  Square,
  Trash2,
  Unplug,
  Wrench,
  X,
} from 'lucide-react'
import { api, current, fail, notify, useStateData } from './client'
import { tr } from './i18n'
import { Button, Dialog } from './ui'
import {
  compatibleReview,
  empty,
  errorText,
  type Receipt,
  type Review,
  type Server,
  type Summary,
  type Tool,
} from './mcp/model'
import { Approval, Destination, Instructions, Result, Setup } from './mcp/Panels'
import Parameters from './mcp/Parameters'
import {useIncoming} from './actionbridge/Incoming'
import './mcp.css'

export default function Mcp() {
  const s = useStateData()
  return <Panel key={s.project} project={s.project} suspended={s.profile.offline || s.paused || s.stopped} />
}
function Panel({ project, suspended }: { project: string; suspended: boolean }) {
  const incoming = useIncoming()
  const [inventory, replace] = useState<Summary>(empty)
  const [selected, select] = useState(''),
    [adding, setup] = useState(false)
  const [plan, review] = useState<Review>(),
    [receipt, setReceipt] = useState<Receipt>()
  const [error, setError] = useState(''),
    [busy, working] = useState(false),
    [remove, forget] = useState<Server>()
  const [loaded, ready] = useState(false)
  const pending = useRef(''),
    active = useRef(false),
    lock = useRef(false),
    lifecycle = useRef(0),
    refresh = useRef(0)
  const server = inventory.servers.find((s) => s.id === selected) ?? inventory.servers[0]
  const count = inventory.servers.filter((s) => s.active).length
  const blocked = suspended || busy || !!inventory.running
  function eligible(epoch: number) {
    const state=current()
    return active.current && epoch===lifecycle.current && state.project===project
      && !suspended && !state.profile.offline && !state.paused && !state.stopped
  }
  async function read() {
    const n = ++refresh.current
    const records = await api<Summary>('mcp.list', { project })
    if (active.current && n === refresh.current) {
      replace(records)
      ready(true)
    }
  }
  function abort(ticket: string) {
    if (ticket) void api('mcp.cancel', { ticket, project }).catch(() => {})
  }
  useEffect(() => {
    active.current = true
    if (suspended) {
      replace(empty)
      review(undefined)
      setReceipt(undefined)
      setError('')
      forget(undefined)
    }
    void read().catch((e) => {
      if (active.current) {
        ready(true)
        setError(errorText(e))
      }
    })
    return () => {
      lifecycle.current++
      active.current = false
      refresh.current++
      abort(pending.current)
      pending.current = ''
    }
  }, [project, suspended])
  useEffect(() => {
    if (!inventory.running) return
    const timer = setTimeout(() => void read().catch(fail), 450)
    return () => clearTimeout(timer)
  }, [inventory])
  async function perform(task: () => Promise<void>) {
    if (lock.current) return
    const epoch=lifecycle.current
    lock.current = true
    working(true)
    setError('')
    try {
      await task()
    } catch (e) {
      if (active.current&&epoch===lifecycle.current) setError(errorText(e))
    } finally {
      lock.current = false
      if (active.current) working(false)
    }
  }
  async function prepare(args: Record<string, unknown>) {
    const epoch=lifecycle.current
    if(!eligible(epoch))return
    return perform(async () => {
      const preview = await api<Review>('mcp.prepare', { ...args, project })
      if (!eligible(epoch)) {
        abort(preview.ticket)
        return
      }
      pending.current = preview.ticket
      review(preview)
    })
  }
  function cancel() {
    const ticket = pending.current || inventory.running
    if (!ticket) return
    review(undefined)
    pending.current = ''
    abort(ticket)
    if (inventory.running) void read().catch(fail)
  }
  async function submit(token?: string) {
    const epoch=lifecycle.current
    if (!plan || plan.ticket !== pending.current || blocked || !eligible(epoch)) return
    return perform(async () => {
      review(undefined)
      setReceipt(undefined)
      try {
        const reply = await api<Receipt>('mcp.run', {
          ticket: plan.ticket,
          approved: true,
          project,
          ...(token ? { token } : {}),
        })
        const currentRequest=eligible(epoch)&&pending.current===plan.ticket
        if(reply.retry){
          if(!currentRequest||!compatibleReview(plan,reply)){
            abort(reply.retry.ticket)
            if(currentRequest)throw Error('Risposta MCP non valida o non supportata')
            return
          }
          // Fresh modal, fresh checkbox and (if needed) an empty token input.
          pending.current=reply.retry.ticket
          review(reply.retry)
          return
        }
        if (currentRequest) {
          select(reply.server)
          setReceipt(reply)
          setup(false)
          if (plan.action === 'connect') notify('Catalogo MCP caricato')
        }
      } finally {
        if(pending.current===plan.ticket)pending.current=''
        if(eligible(epoch)&&!pending.current)await read()
      }
    })
  }
  async function update(method: string, row: Server, extra: Record<string, unknown> = {}) {
    if (method==='disable' || method==='forget' || (method==='permission' && extra.enabled===false)) incoming?.discard()
    return perform(async () => {
      await api('mcp.' + method, { server: row.id, project, ...extra })
      if (!active.current) return
      if (method === 'forget') forget(undefined)
      setReceipt(undefined)
      await read()
    })
  }
  const provision = adding || !server
  return (
    <section className="mcp" data-mcp="" aria-label={tr('Server MCP')}>
      <div className="mcp-line mcp-intro">
        <div className="mcp-inline">
          <span className="mcp-mark">
            <Cable size={21} />
          </span>
          <div>
            <h2>{tr('Server MCP')}</h2>
            <small>
              {tr('Attivi in questo progetto')} · {count} / {inventory.servers.length}
            </small>
          </div>
        </div>
        {!provision && (
          <Button
            className="small"
            disabled={blocked}
            onClick={() => {
              setReceipt(undefined)
              setup(true)
              setError('')
            }}
          >
            <Plus size={17} />
            {tr('Aggiungi server MCP')}
          </Button>
        )}
      </div>
      {suspended && (
        <div role="status" className="mcp-warning">
          {tr('Modalità offline o pausa attiva. Le connessioni ad altri programmi sono sospese')}
        </div>
      )}
      {error && (
        <div role="alert" className="mcp-warning">
          <span className="grow">{tr(error)}</span>
          <Button className="icon" label={tr('Chiudi')} onClick={() => setError('')}>
            <X />
          </Button>
        </div>
      )}
      {((busy && pending.current) || inventory.running) && (
        <div className="mcp-warning mcp-progress" role="status">
          <span className="grow">{tr('Richiesta MCP in corso')}</span>
          <Button className="small" data-mcp-stop="" onClick={cancel}>
            <Square size={15} />
            {tr('Interrompi')}
          </Button>
        </div>
      )}
      {!loaded ? (
        <div role="status" className="muted">
          {tr('Caricamento…')}
        </div>
      ) : provision ? (
        <div className="mcp-setup">
          <Setup
            busy={blocked}
            cancel={
              server
                ? () => {
                    setup(false)
                    setError('')
                  }
                : undefined
            }
            next={prepare}
          />
          <Instructions />
        </div>
      ) : (
        <div className="mcp-layout">
          <aside className="mcp-panel mcp-servers">
            <h3>{tr('Connessioni')}</h3>
            {inventory.servers.map((row) => (
              <Button
                className="plain"
                key={row.id}
                aria-pressed={server.id === row.id}
                disabled={busy}
                onClick={() => {
                  select(row.id)
                  setError('')
                  setReceipt(undefined)
                }}
              >
                {row.url.startsWith('https:') ? <Globe size={18} /> : <Monitor size={18} />}
                <span className="grow">
                  <b dir="auto">{row.name}</b>
                  <small>
                    {tr(row.active ? 'Connesso' : 'Disconnesso')}
                    {row.active ? ' · ' + row.tools.length : ''}
                  </small>
                </span>
                {row.auth && <LockKeyhole size={15} />}
                <ChevronRight size={15} />
              </Button>
            ))}
            <small>
              {tr('Disconnetti per cancellare token e permessi. Riconnetti per aggiornare il catalogo.')}
            </small>
          </aside>
          <div className="mcp-stack">
            <div className="mcp-panel mcp-stack">
              <div className="mcp-line">
                <div className="mcp-inline">
                  <ServerIcon size={20} />
                  <h3 dir="auto">{server.name}</h3>
                </div>
                <div className="mcp-inline">
                  {server.active ? (
                    <Button
                      className="small"
                      data-mcp-disable=""
                      disabled={busy}
                      onClick={() => update('disable', server)}
                    >
                      <Unplug size={16} />
                      {tr('Disconnetti')}
                    </Button>
                  ) : (
                    <Button
                      className="small"
                      data-mcp-reconnect=""
                      disabled={blocked}
                      onClick={() => prepare({ action: 'connect', server: server.id })}
                    >
                      <Plug size={16} />
                      {tr('Riconnetti')}
                    </Button>
                  )}
                  <Button
                    className="icon"
                    data-mcp-forget=""
                    label={tr('Rimuovi server')}
                    disabled={busy}
                    onClick={() => forget(server)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
              <div className="mcp-line">
                <Destination local={server.url.startsWith('http:')} url={server.url} />
                <small>
                  Streamable HTTP · {server.version ?? (server.modern ? '2026-07-28' : '2025-11-25')}
                </small>
              </div>
              {server.skipped > 0 && (
                <small>
                  {tr('Strumenti con schema non valido esclusi')} · {server.skipped}
                </small>
              )}
              {server.active && (
                <Tools
                  key={server.id}
                  server={server}
                  busy={blocked}
                  permission={(tool) =>
                    update('permission', server, { tool: tool.name, enabled: !tool.allowed })
                  }
                  prepare={(tool, args) =>
                    prepare({ action: 'call', server: server.id, tool: tool.name, arguments: args })
                  }
                  dismiss={() => setReceipt(undefined)}
                />
              )}
            </div>
            {receipt?.output && receipt.server === server.id && (
              <Result output={receipt.output} source={mcpResult(project, server, receipt, blocked)}
                clear={() => setReceipt(undefined)} />
            )}
          </div>
        </div>
      )}
      {plan && !suspended && <Approval key={plan.ticket} project={project} plan={plan} cancel={cancel} run={submit} />}
      {remove && (
        <Dialog
          title={tr('Rimuovi server')}
          onClose={() => forget(undefined)}
          footer={
            <>
              <Button onClick={() => forget(undefined)}>{tr('Annulla')}</Button>
              <Button primary onClick={() => update('forget', remove)}>
                {tr('Rimuovi')}
              </Button>
            </>
          }
        >
          <b dir="auto">{remove.name}</b>
          <p>
            {tr(
              'EDEN eliminerà questa configurazione e le autorizzazioni della sessione. Il servizio esterno resterà invariato.',
            )}
          </p>
        </Dialog>
      )}
    </section>
  )
}

function Tools({
  server,
  busy,
  permission,
  prepare,
  dismiss,
}: {
  server: Server
  busy: boolean
  permission: (t: Tool) => Promise<void>
  prepare: (t: Tool, args: string) => Promise<void>
  dismiss: () => void
}) {
  const [search, filter] = useState(''),
    [chosen, choose] = useState('')
  const searchField = useRef<HTMLInputElement>(null)
  const query = search.trim().toLowerCase()
  const rows = server.tools.filter((t) =>
    (t.name + ' ' + t.description).toLowerCase().includes(query),
  )
  const tool = server.tools.find((t) => t.name === chosen) ?? server.tools[0]
  if (!tool)
    return (
      <div className="mcp-empty">
        <PlugZap size={28} />
        <h3>{tr('Nessuno strumento disponibile')}</h3>
      </div>
    )
  const selectionVisible = rows.includes(tool)
  return (
    <div className="mcp-catalog">
      <div className="mcp-stack">
        <div className="mcp-line">
          <b>{tr('Strumenti MCP')}</b>
          <small>
            {server.tools.filter((t) => t.allowed).length} / {server.tools.length}
          </small>
        </div>
        <label className="mcp-search">
          <Search size={16} />
          <input
            ref={searchField}
            aria-label={tr('Cerca strumenti')}
            placeholder={tr('Cerca strumenti')}
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
        </label>
        <div className="mcp-tools" role="group" aria-label={tr('Strumenti MCP')}>
          {rows.map((t) => (
            <Button
              key={t.name}
              className="plain"
              disabled={busy}
              aria-pressed={tool === t}
              onClick={() => {
                choose(t.name)
                dismiss()
              }}
            >
              <Wrench size={15} />
              <span className="grow" dir="auto">
                {t.name}
              </span>
              {t.allowed ? (
                <Check size={16} aria-label={tr('Abilitato')} />
              ) : (
                <LockKeyhole size={15} aria-label={tr('Disabilitato')} />
              )}
            </Button>
          ))}
        </div>
      </div>
      {/* Keep the current form mounted while filtering. Only a deliberate selection changes tools. */}
      <div hidden={!selectionVisible}>
        <Parameters
          key={tool.name}
          server={server}
          tool={tool}
          busy={busy || !selectionVisible}
          permission={() => permission(tool)}
          review={(args) => prepare(tool, args)}
        />
      </div>
      {!selectionVisible && (
        <div className="mcp-empty">
          <small role="status">
            {tr(rows.length ? 'Scegli uno strumento tra i risultati per vedere i parametri.' : 'Nessun risultato. Prova con un altro nome.')}
          </small>
          <Button className="small" onClick={() => {
            filter('')
            searchField.current?.focus()
          }}>
            {tr('Cancella filtro')}
          </Button>
        </div>
      )}
    </div>
  )
}

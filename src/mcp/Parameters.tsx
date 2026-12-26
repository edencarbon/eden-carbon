import { useEffect, useState } from 'react'
import { Braces, SlidersHorizontal, Eye, LockKeyhole, UnlockKeyhole, TriangleAlert } from 'lucide-react'
import { Button, Select } from '../ui'
import { tr } from '../i18n'
import { json, parseObject, plain, type Server, type Tool } from './model'
import { editable, options, serializeFields } from './payload'
import { IncomingField } from '../actionbridge/IncomingField'

type Props = {
  server: Server
  tool: Tool
  busy: boolean
  permission: () => Promise<void>
  review: (payload: string) => Promise<void>
}
export default function Parameters({ server, tool, busy, permission, review }: Props) {
  const schema = tool.inputSchema
  const fields = Object.entries(schema.properties ?? {})
  const entry = editable(schema)
  const [raw, mode] = useState(!entry)
  const [values, set] = useState<Record<string, string>>({})
  const [body, edit] = useState('{}')
  const [inserted, mark] = useState('')
  useEffect(()=>{
    if (inserted && !tool.allowed) {
      // The old permission cannot carry a transferred value into a later grant.
      set(old=>Object.fromEntries(Object.entries(old).filter(([key])=>key!==inserted)))
      edit('{}')
      mode(!entry)
      mark('')
    }
  },[tool.allowed,inserted,entry])
  function payload() {
    return raw ? body : serializeFields(schema, values)
  }
  function toggle() {
    if (!raw) edit(payload())
    else {
      let params: Record<string, unknown>
      try {
        params = parseObject(body)
      } catch {
        throw Error('Inserisci un oggetto JSON valido')
      }
      const display = Object.entries(params).map(([k, v]) => {
        const field = schema.properties?.[k]
        if (
          !field ||
          typeof v !== (field.type === 'integer' ? 'number' : field.type) ||
          v === '' ||
          (options(field) && !options(field)!.includes(v))
        )
          throw Error('Questi valori richiedono la modalità JSON')
        return [k, options(field) ? JSON.stringify(v) : String(v)]
      })
      set(Object.fromEntries(display))
    }
    mode(!raw)
  }
  const update = (key: string, value: string) => set((prev) => ({ ...prev, [key]: value }))
  return (
    <div className="mcp-tool">
      <div className="mcp-line">
        <h3 dir="auto">{tool.name}</h3>
        <Button
          className="small"
          disabled={busy}
          data-mcp-permission=""
          aria-pressed={tool.allowed}
          onClick={permission}
        >
          {tool.allowed ? <LockKeyhole size={15} /> : <UnlockKeyhole size={15} />}
          {tr(tool.allowed ? 'Disabilita strumento' : 'Abilita strumento')}
        </Button>
      </div>
      {tool.description && (
        <p dir="auto" className="mcp-description">
          {plain(tool.description)}
        </p>
      )}
      {tool.destructive && (
        <div className="mcp-warning">
          <TriangleAlert size={18} />
          {tr('Il server dichiara che questo strumento può modificare o eliminare dati.')}
        </div>
      )}
      {!tool.allowed && (
        <small>
          {tr('Strumento disabilitato. Anche dopo averlo abilitato dovrai confermare ogni richiesta.')}
        </small>
      )}
      {tool.mirrors.length > 0 && (
        <small>{tr('Alcuni parametri vengono ripetuti nelle intestazioni HTTP.')}</small>
      )}
      <details className="mcp-schema">
        <summary>{tr('Schema dei parametri')}</summary>
        <pre>{json(schema)}</pre>
      </details>
      <div className="mcp-line">
        <b>{tr('Parametri')}</b>
        {entry && (
          <Button className="plain small" disabled={busy} onClick={toggle}>
            {raw ? <SlidersHorizontal size={16} /> : <Braces size={16} />}
            {tr(raw ? 'Usa i campi' : 'Modifica JSON')}
          </Button>
        )}
      </div>
      <IncomingField server={server} tool={tool} values={values} raw={raw} busy={busy}
        apply={(name,next)=>{mark(name);set(next)}}/>
      {raw ? (
        <textarea
          spellCheck={false}
          aria-label={tr('Parametri JSON')}
          data-mcp-args=""
          disabled={busy}
          rows={7}
          maxLength={32768}
          value={body}
          onChange={(e) => edit(e.target.value)}
        />
      ) : (
        <div className="mcp-fields">
          {fields.map(([name, field]) => {
            const value = Object.hasOwn(values, name) ? values[name] : ''
            const choices = options(field),
              required = schema.required?.includes(name)
            return (
              <label key={name}>
                <span>
                  <bdi>{name}</bdi>
                  <small>
                    {String(field.type)}
                    {required ? ' · ' + tr('Obbligatorio') : ''}
                  </small>
                </span>
                {choices ? (
                  <Select
                    disabled={busy}
                    value={value}
                    onChange={(v) => update(name, v)}
                    label={name}
                    items={[
                      ['', tr('Nessun valore')],
                      ...choices.map((v) => [JSON.stringify(v), plain(String(v))] as [string, string]),
                    ]}
                  />
                ) : inserted===name || (field.type==='string' && /[\r\n]/.test(value)) ? (
                  <textarea className="ab-multiline" rows={4} aria-label={name} dir="auto"
                    disabled={busy} autoComplete="off" maxLength={32768} spellCheck={false}
                    value={value} onChange={(e)=>update(name,e.target.value)}/>
                ) : (
                  <input
                    aria-label={name}
                    disabled={busy}
                    autoComplete="off"
                    spellCheck={false}
                    type={field.type === 'string' ? 'text' : 'number'}
                    min={typeof field.minimum === 'number' ? field.minimum : undefined}
                    max={typeof field.maximum === 'number' ? field.maximum : undefined}
                    step={field.type === 'integer' ? 1 : 'any'}
                    maxLength={32768}
                    value={value}
                    onChange={(e) => update(name, e.target.value)}
                  />
                )}
                {typeof field.description === 'string' && (
                  <small dir="auto">{plain(field.description).slice(0, 350)}</small>
                )}
              </label>
            )
          })}
        </div>
      )}
      <small>
        {tr(
          'Controlla i dati inseriti. EDEN verifica i tipi di base, il server convalida lo schema completo.',
        )}
      </small>
      <Button
        primary
        className="mcp-wide"
        disabled={!tool.allowed || busy}
        data-mcp-review=""
        onClick={() => review(payload())}
      >
        <Eye size={18} />
        {tr('Rivedi chiamata')}
      </Button>
    </div>
  )
}

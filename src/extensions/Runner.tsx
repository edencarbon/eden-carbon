import { ToolBridge } from '../toolbridge'
import { pluginResult } from '../toolbridge/source'
import { useEffect, useRef, useState } from 'react'
import { BookOpenText, Copy, MessageSquarePlus, Play, X } from 'lucide-react'
import { api, current, newChat, useStateData } from '../client'
import { tr } from '../i18n'
import { Button } from '../ui'
import { blocked, titleOf } from './content'
import { useIncoming } from '../actionbridge/Incoming'
import { acceptsExtension } from '../actionbridge/logic'
import { copy } from './Dialogs'
import type { ExtensionRow, ToolResult } from './types'

export function Runner({ row, project, reloading = false }: { row: ExtensionRow; project: string; reloading?: boolean }) {
  const incoming = useIncoming()
  const inserted = useRef(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const s = useStateData()
  const skill = row.manifest.kind === 'skill'
  const [input, write] = useState('')
  const [out, result] = useState<ToolResult>()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const stopped = s.stopped || s.paused
  const bytes = new TextEncoder().encode(input).length
  const limit = bytes > 65536
  const disabled = stopped || !row.enabled || busy || limit || (!skill && !input.trim())
  const canInsert = incoming && !busy && !reloading && !stopped && incoming.offer.project===project &&
    acceptsExtension(row, incoming.offer, input)
  function insert() {
    if (!incoming || !canInsert || !incoming.take()) return
    inserted.current = true
    write(incoming.offer.text)
    result(undefined)
    warn('')
    field.current?.focus()
  }
  useEffect(()=>{
    if (inserted.current && (stopped || !row.enabled)) {
      inserted.current = false
      write('')
      result(undefined)
      warn('')
    }
  },[stopped,row.enabled])
  const submit = async (open = false) => {
    if (disabled) return
    wait(true)
    warn('')
    try {
      // Always validate the live revision and permission on the native side,
      // including the second click that promotes a visible draft to chat.
      const response = await api<ToolResult>('extension.run', { project, id: row.id, rev: row.rev, input })
      if (!mounted.current || current().project !== project || current().stopped || current().paused) return
      if (open && skill && out?.text === response.text) {
        await newChat(response.text)
        return
      }
      result(response)
    } catch (e) {
      if (mounted.current) {
        warn(String(e))
        result(undefined)
      }
    } finally {
      if (mounted.current) wait(false)
    }
  }
  return (
    <div className="ex-run" data-testid="extension-run">
      {incoming && <div className="ab-line">
        <small>{input ? tr('Svuota il campo per inserire il risultato.') :
          <><bdi>{titleOf(row.manifest)}</bdi> · v{row.manifest.version}</>}</small>
        <Button className="small" data-agent-insert="" disabled={!canInsert} onClick={insert}>
          {tr('Inserisci qui')}
        </Button>
      </div>}
      <label>
        {tr(skill ? 'Testo da aggiungere alla skill (facoltativo)' : 'Testo da elaborare')}
        <textarea ref={field}
          rows={4}
          disabled={busy}
          maxLength={65536}
          value={input}
          spellCheck={false}
          placeholder={tr('Incolla o scrivi qui…')}
          onChange={(e) => {
            inserted.current = false
            write(e.target.value)
            result(undefined)
            warn('')
          }}
        />
      </label>
      <div className="ex-row">
        <Button primary={!out} className="small" disabled={disabled} onClick={() => submit()}>
          {skill ? <BookOpenText size={17} /> : <Play size={16} />}
          {tr(skill ? 'Prepara bozza' : 'Elabora testo')}
        </Button>
        {input && (
          <Button
            className="small plain"
            disabled={busy}
            onClick={() => {
              inserted.current = false
              write('')
              result(undefined)
              warn('')
            }}
          >
            <X size={15} />
            {tr('Pulisci testo')}
          </Button>
        )}
        <small>{bytes} / 65536 B</small>
      </div>
      {(stopped || limit || error) && (
        <p role="alert">{tr(stopped ? blocked : limit ? 'Usa testo semplice fino a 64 KiB.' : error)}</p>
      )}
      {out && (
        <div className="ex-out">
          <strong>{tr(skill ? 'Bozza della chat' : 'Risultato')}</strong>
          <pre dir="auto">{out.text}</pre>
          <div className="ex-row">
            {skill && (
              <Button className="small" primary disabled={disabled} onClick={() => submit(true)}>
                <MessageSquarePlus size={18} />
                {tr('Apri bozza in chat')}
              </Button>
            )}
            <Button className="small" onClick={() => copy(out.text)}>
              <Copy size={17} />
              {tr('Copia')}
            </Button>
            {!skill && <ToolBridge source={pluginResult(project, row, out, disabled)} />}
          </div>
          {skill && (
            <small>{tr('Si aprirà una nuova conversazione. Potrai modificare la bozza prima di inviarla.')}</small>
          )}
        </div>
      )}
    </div>
  )
}

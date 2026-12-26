import {useEffect, useId, useMemo, useRef, useState, type KeyboardEvent} from 'react'
import {ArrowDown, ArrowUp, Folder, MessageSquare, Search, Star, X} from 'lucide-react'
import {change, chooseProject, current, dismiss, favorite, open, selectChat, useStateData} from './client'
import {localTitle, tr} from './i18n'
import {runCommand, searchCommands, serviceAction, type CommandItem} from './registry'
import {Button, Dialog, Help} from './ui'
import type {State} from './types'

type Match = {key: string; title: string; hint: string} & (
  | {kind: 'command'; command: CommandItem}
  | {kind: 'chat' | 'project'; id: string}
)

// Navigation, click targets and the visible order share the same results.
// Explicit slash commands take priority even if a chat has the same name.
function matches(s: State, query: string, guide: boolean): Match[] {
  const commands = searchCommands(s, query, s.profile.mode !== 'advanced').map<Match>(command => ({
    kind: 'command', key: 'command/' + command.id, title: tr(command.name), hint: '/' + command.id, command,
  }))
  const term = query.trim().toLowerCase()
  if (guide || !term) return commands
  const hits: Match[] = []
  for (const chat of s.chats) {
    const title = localTitle(chat.title)
    if (title.toLowerCase().includes(term)) {
      hits.push({kind: 'chat', key: 'chat/' + chat.id, id: chat.id, title, hint: tr('Chat')})
    }
  }
  const visible = new Set(s.spaces.filter(space => !space.private).map(space => space.id))
  for (const project of s.projects) {
    if (project.archived || project.id === s.project || !visible.has(project.space)) continue
    const title = localTitle(project.name)
    if (title.toLowerCase().includes(term)) {
      hits.push({kind: 'project', key: 'project/' + project.id, id: project.id, title, hint: tr('Progetto')})
    }
  }
  return term.startsWith('/') ? commands.concat(hits) : hits.concat(commands)
}

export default function Palette({guide = false}: {guide?: boolean}) {
  const s = useStateData()
  const [query, search] = useState('')
  const [choice, choose] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const busy = useRef(false)
  const grid = useId()
  const title = guide ? tr('Guida offline') : tr('Cerca comandi, chat e progetti')
  const favorites = s.favorites ?? []
  const invalid = !!serviceAction(query)?.extra
  const rows = useMemo(() => invalid ? [] : matches(s, query, guide), [s, query, guide, invalid])
  const index = choice === undefined && rows.length ? 0 : rows.findIndex(row => row.key === choice)
  const rowId = (i: number) => grid + '-row-' + i
  const active = rows[index]
  const activeId = active && rowId(index)

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({block: 'nearest', inline: 'nearest'})
  }, [activeId, active?.key, query])

  function update(text: string) {
    search(text)
    choose(undefined)
  }

  async function pick(row: Match) {
    if (busy.current || invalid || current().project !== s.project) return
    busy.current = true
    try {
      if (row.kind === 'command') {
        if (guide || row.command.disabled) open('help', {title: row.title, text: tr(row.command.help)})
        else {
          dismiss()
          await runCommand(row.command)
        }
      } else if (row.kind === 'chat') await selectChat(row.id)
      else await chooseProject(row.id)
    } finally { busy.current = false }
  }

  // Button temporarily disables an asynchronous action. Restore keyboard focus
  // on the same command after it moves, unless the user has left the control.
  async function edit(button: HTMLButtonElement, task: Promise<unknown>) {
    try { await task } finally {
      requestAnimationFrame(() => {
        if (button.isConnected && document.activeElement === document.body) button.focus()
      })
    }
  }

  function move(id: string, delta: number) {
    const next = [...favorites]
    const from = next.indexOf(id)
    const to = from + delta
    if (from < 0 || to < 0 || to >= next.length) return Promise.resolve()
    next.splice(from, 1)
    next.splice(to, 0, id)
    return change('preferences', {key: 'favorites', value: next})
  }

  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    const inSearch = e.target === input.current
    if (inSearch && e.key === 'Enter') {
      e.preventDefault()
      // Use the very same button as a pointer click, including its busy guard.
      if (activeId && !e.repeat) document.getElementById(activeId)?.querySelector<HTMLButtonElement>('[data-palette-pick]')?.click()
      return
    }
    if (!rows.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    if (!inSearch && !(e.target instanceof Element && e.target.closest('[data-palette-pick]'))) return
    e.preventDefault()
    const delta = e.key === 'ArrowDown' ? 1 : -1
    const next = index < 0 ? (delta > 0 ? 0 : rows.length - 1) : (index + delta + rows.length) % rows.length
    choose(rows[next].key)
    if (!inSearch) document.getElementById(rowId(next))?.querySelector<HTMLButtonElement>('[data-palette-pick]')?.focus()
  }

  return <Dialog title={title}>
    <div className="palette" onKeyDown={keyboard}>
      <div className="searchbox">
        <Search size={20} aria-hidden="true"/>
        <input ref={input} data-focus role="combobox" aria-label={title} aria-autocomplete="list"
          aria-haspopup="grid" aria-expanded={rows.length > 0} aria-controls={rows.length ? grid : undefined}
          aria-activedescendant={activeId} autoComplete="off" spellCheck={false}
          placeholder={guide ? tr('Cerca nella guida…') : tr('Cerca…')}
          value={query} onChange={event => update(event.currentTarget.value)}/>
        {query && <Button className="icon" label={tr('Pulisci ricerca')} onClick={() => {
          update('')
          input.current?.focus()
        }}><X size={17}/></Button>}
      </div>
      {rows.length ? <div id={grid} className="list" role="grid" aria-label={tr('Risultati')}>
        {rows.map((row, i) => {
          const command = row.kind === 'command' ? row.command : undefined
          const Icon = command ? command.icon : row.kind === 'chat' ? MessageSquare : Folder
          const saved = command && favorites.includes(command.id)
          return <div key={row.key} id={rowId(i)} role="row" aria-selected={i === index}
            aria-label={row.title + ' · ' + row.hint} onFocusCapture={() => choose(row.key)}>
            <div role="gridcell" className={command ? 'suggestion' : 'palette-match'}>
              <Button className={command ? 'plain grow' : 'listrow'} data-palette-pick="" onClick={() => pick(row)}>
                <Icon size={18} aria-hidden="true"/>{row.title}<small>{row.hint}</small>
              </Button>
              {command && saved && <>
                <Button className="icon" label={tr('Sposta su') + ' · ' + row.title}
                  onClick={e => edit(e.currentTarget, move(command.id, -1))}><ArrowUp size={15}/></Button>
                <Button className="icon" label={tr('Sposta giù') + ' · ' + row.title}
                  onClick={e => edit(e.currentTarget, move(command.id, 1))}><ArrowDown size={15}/></Button>
              </>}
              {command && !guide && <Button className="icon" label={tr('Preferito') + ' · ' + row.title}
                aria-pressed={saved} onClick={e => edit(e.currentTarget, favorite(command.id))}>
                <Star size={15} fill={saved ? 'currentColor' : 'none'}/>
              </Button>}
              {command && <Help topic={row.title} text={tr(command.help)}/>}
            </div>
          </div>
        })}
      </div> : <p role="status">{invalid
        ? tr('Usa il comando da solo. Inserisci le chiavi solo nel campo dedicato.')
        : tr('Nessun risultato.')}</p>}
    </div>
  </Dialog>
}

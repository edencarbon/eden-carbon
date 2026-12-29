import {useEffect, useId, useMemo, useRef, useState, type KeyboardEvent} from 'react'
import {ArrowDown, ArrowUp, Box, Folder, MessageSquare, Search, SearchX, Star, X} from 'lucide-react'
import {change, chooseProject, current, dismiss, favorite, go, open, selectChat, useStateData} from './client'
import {guideDestination, preferenceLabel, preferenceTarget} from './command-phrases'
import {localTitle, regional, spaceName, tr} from './i18n'
import {chatCaption, chatPositions} from './chat-layout/chatTitles'
import {titleSearch} from './titleSearch'
import {library, matchesModel} from './model-library/logic'
import {runCommand, searchCommands, serviceAction, type CommandItem} from './registry'
import {nocaSuggestions} from './noca/command'
import {Button, Dialog, Help} from './ui'
import type {State} from './types'
import './palette-hud.css'

type Match = {key: string; title: string; hint: string} & (
  | {kind: 'command'; command: CommandItem; group: string}
  | {kind: 'chat' | 'project' | 'model'; id: string}
)

// Browse by goal without changing the order of ranked searches or slash commands.
// IDs in favorites or recent activity appear only once. Unlisted commands remain
// reachable as new features land in the registry.
const sections: [string, string[]][] = [
  ['Azioni rapide', ['nuova','installati','modello','api-keys','lavoro','noca','genera-immagine','genera-video']],
  ['Chat e progetti', ['chat','storia','spazi','file','memoria','esporta','riassumi','traduci','studio','codice','analizza','verifica','cestino','space-bin']],
  ['Modelli e servizi', ['componenti','download','connessioni','basalt','libera','benchmark','confronta','api-usage','mappa']],
  ['Agenti e strumenti', ['agente','coordina','automations','incarichi','squadra','parallela','live','schermi','desktop','visione','voce','nodi','flusso','mcp','plugin','skill']],
  ['Studio creativo', ['studio-creativo','genera','immagine','video','audio','3d']],
  ['Note e ricerca', ['biblioteca','nota','cerca','fonti','deepresearch','grafo','canvas','vault','report']],
  ['Impostazioni', ['impostazioni','profilo','cambia-profilo','preset','contesto','token','aiuto']],
  ['Sistema', ['home','sistema','gpu-monitor','storage','backup','remote','aggiornamenti','offline','pausa','stop']],
]

function commandResults(s: State, query: string, search: ReturnType<typeof titleSearch>): Match[] {
  const enabledOnly = s.profile.mode !== 'advanced'
  const commands = searchCommands(s, query, enabledOnly)
  // Keep exact command phrases ahead of unordered words. Never reinterpret
  // a slash command or its arguments as a set of search terms.
  if (search.multi) {
    const found = new Set(commands.map(c => c.id))
    const others = searchCommands(s, '', enabledOnly).filter(c => !found.has(c.id))
    const extra = search.matching(others, c => [tr(c.name), c.name, c.id, c.aliases].join(' '))
    commands.push(...extra.map(hit => hit.item))
  }
  const preference = preferenceTarget(query)
  const row = (command: CommandItem, group: string): Match => ({
    kind: 'command', key: 'command/' + command.id, title: tr(command.name),
    hint: command.id === 'impostazioni' && preference ? tr(preferenceLabel[preference]) : command.usage || '/' + command.id, command, group,
  })
  if (query.trim()) return commands.map(command => row(command, 'Comandi'))
  const remaining = new Map(commands.map(command => [command.id, command]))
  const result: Match[] = []
  function append(group: string, ids: readonly string[]) {
    for (const id of ids) {
      const command = remaining.get(id)
      if (!command || command.disabled) continue
      result.push(row(command, group))
      remaining.delete(id)
    }
  }
  append('Preferiti', s.favorites ?? [])
  append('Recenti', s.recent ?? [])
  for (const [group, ids] of sections) append(group, ids)
  append('Comandi', [...remaining.keys()])
  for (const command of remaining.values()) result.push(row(command, 'Non disponibile'))
  return result
}

function sectionOf(row: Match) {
  if (row.kind === 'command') return row.group
  return row.kind === 'chat' ? 'Chat' : row.kind === 'model' ? 'Modelli locali' : 'Progetti'
}

// Navigation, click targets and the visible order share the same results.
// Explicit slash commands take priority even if a chat has the same name.
function matches(s: State, query: string, guide: boolean, positions: ReadonlyMap<string,string>): Match[] {
  const search = titleSearch(query)
  const {term} = search
  const commands = commandResults(s, query, search)
  // Keep goals and command arguments out of local search. Bare navigation
  // commands still rank above matching chats or projects.
  const action = serviceAction(query)
  if (guide || !term || action?.noca || action?.extra || action?.command.id === 'coordina') return commands
  // Keep each heading together, but put the group with the closest title
  // first. A model named in a chat is still directly reachable by its name.
  const groups: {score: number; rows: Match[]}[] = []
  function group<T extends {score: number}>(items: T[], row: (item: T) => Match) {
    if (items.length) groups.push({score: items[0].score, rows: items.map(row)})
  }
  const stamp = new Intl.DateTimeFormat(regional(), {day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit'})
  group(search.matching(s.chats, chat => localTitle(chat.title)), ({item: chat, title}) => ({
    kind: 'chat', key: 'chat/' + chat.id, id: chat.id,
    title: chatCaption(chat, positions.get(chat.id), title),
    hint: Number.isFinite(new Date(chat.modified).getTime()) ? stamp.format(chat.modified) : tr('Chat'),
  }))
  const visible = new Map(s.spaces.filter(space => !space.private).map(space => [space.id, spaceName(space.name)]))
  const projects = s.projects.filter(p => !p.archived && p.id !== s.project && visible.has(p.space))
  group(search.matching(projects, p => localTitle(p.name)), ({item: project, title}) => ({
    kind: 'project', key: 'project/' + project.id, id: project.id, title,
    hint: visible.get(project.space) || tr('Progetto'),
  }))
  // Only current-profile receipts and registrations. No filesystem checks,
  // service lookups, online searches or recommendations while typing.
  if (!term.startsWith('/') && /[\p{L}\p{N}]/u.test(term)) {
    const models = library(s).filter(entry => matchesModel(entry, term))
      .map(entry => ({entry, score: search.rank(entry.name) ?? 4}))
    const byName = new Intl.Collator(regional(), {numeric: true, sensitivity: 'base'})
    models.sort((a, b) => a.score - b.score ||
      byName.compare(a.entry.name, b.entry.name) || a.entry.id.localeCompare(b.entry.id))
    group(models, ({entry}) => ({
      kind: 'model', key: 'model/' + entry.id, id: entry.id, title: entry.name,
      hint: tr('Modello') + ' · ' + entry.format,
    }))
  }
  const hits = groups.sort((a, b) => a.score - b.score).flatMap(group => group.rows)
  if (term.startsWith('/')) return commands.concat(hits)
  // A chat can itself be named “change background” or “delete chat”.
  // Put the matching guide destination first and leave all titles reachable.
  const goal=guideDestination(query)
  if(goal&&commands[0]?.kind==='command'&&commands[0].command.id===goal)
    return [commands[0],...hits,...commands.slice(1)]
  return hits.concat(commands)
}

export default function Palette({guide = false}: {guide?: boolean}) {
  const s = useStateData()
  const [query, search] = useState('')
  const [choice, choose] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const busy = useRef(false)
  const grid = useId()
  const title = guide ? tr('Guida offline') : tr('Cerca modelli, comandi, chat e progetti')
  const favorites = s.favorites ?? []
  const local = serviceAction(query)
  const invalid = !!local?.extra && !(local.noca && nocaSuggestions(query).length)
  const positions = useMemo(() => guide ? new Map<string,string>() : chatPositions(s.chats), [s.chats, s.profile.locale, guide])
  const rows = useMemo(() => invalid ? [] : matches(s, query, guide, positions), [s, query, guide, invalid, positions])
  const index = rows.length ? Math.max(0,rows.findIndex(row => row.key === choice)) : -1
  const rowId = (i: number) => grid + '-row-' + i
  const active = rows[index]
  const activeId = active && rowId(index)
  // A sidebar question opens the explanation directly. /aiuto still opens
  // the complete guide, with no change to how the navigation toggle works.
  const sidebarHelp = guideDestination(query) === 'aiuto'
  const readsHelp = (command: CommandItem) => guide || !!command.disabled || (sidebarHelp && command.id === 'aiuto')
  const readHelp = active?.kind === 'command' && readsHelp(active.command)

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({block: 'nearest', inline: 'nearest'})
  }, [activeId, active?.key, query])

  function update(text: string) {
    search(text)
    choose(undefined)
  }

  async function pick(row: Match) {
    const now = current()
    if (busy.current || invalid || now?.project !== s.project ||
      now.profile.id !== s.profile.id || now.chat !== s.chat) return
    busy.current = true
    try {
      if (row.kind === 'command') {
        if (readsHelp(row.command)) open('help', {title: row.title, text: tr(row.command.help)})
        else {
          dismiss()
          await runCommand(row.command,preferenceTarget(query))
        }
      } else if (row.kind === 'model') {
        if (!library(now).some(entry => entry.id === row.id)) return
        go('hub', 'installed:' + row.id)
      } else if (row.kind === 'chat') await selectChat(row.id)
      else await chooseProject(row.id)
    } finally { busy.current = false }
  }

  // Button temporarily disables an asynchronous action. Restore keyboard focus
  // on the same command after it moves. At either end the move button
  // stays disabled, so return to the command rather than losing focus.
  async function edit(button: HTMLButtonElement, task: Promise<unknown>) {
    try { await task } finally {
      requestAnimationFrame(() => {
        const focused = document.activeElement
        if (!button.isConnected || (focused !== document.body && focused !== button)) return
        if (button.disabled) button.closest('[role=gridcell]')?.querySelector<HTMLButtonElement>('[data-palette-pick]')?.focus()
        else button.focus()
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
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.metaKey || e.altKey || e.shiftKey) return
    const inSearch = e.target === input.current
    if (e.ctrlKey && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      input.current?.focus()
      input.current?.select()
      return
    }
    if (e.key === 'F1' && !e.ctrlKey &&
      (inSearch || (e.target instanceof Element && e.target.closest('[data-palette-pick], .question')))) {
      // The window handler would otherwise try to look up the concatenated
      // title and shortcut. Use the same command as the active row's ? button.
      e.preventDefault()
      if (e.repeat || busy.current) return
      if (active?.kind === 'command' && (!inSearch || query.trim() || choice)) {
        open('help', {title: active.title, text: tr(active.command.help)})
      } else {
        open('help', {title, text: tr('Scrivi cosa cerchi e usa le frecce per scorrere i risultati. F1 spiega il comando selezionato. Invio attiva la voce o, nella guida, ne mostra la spiegazione. Esc chiude la ricerca.')})
      }
      return
    }
    const edge = e.key === 'Home' || e.key === 'End'
    if (e.ctrlKey && !edge) return
    if (inSearch && e.key === 'Enter') {
      e.preventDefault()
      // Use the very same button as a pointer click, including its busy guard.
      if (activeId && !e.repeat) document.getElementById(activeId)?.querySelector<HTMLButtonElement>('[data-palette-pick]')?.click()
      return
    }
    if (!rows.length) return
    if (!inSearch) {
      const cell = e.target instanceof Element && e.target.closest('[role=gridcell]')
      if (!cell) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const buttons = Array.from(cell.querySelectorAll<HTMLButtonElement>('button:enabled'))
        const at = buttons.findIndex(button => button === e.target)
        buttons[at + (e.key === 'ArrowLeft' ? -1 : 1)]?.focus()
        return
      }
    }
    let next: number
    if (edge && (e.ctrlKey || !inSearch)) {
      // Plain Home/End still move the caret in the search field.
      next = e.key === 'Home' ? 0 : rows.length - 1
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      const area = document.getElementById(grid)
      const height = activeId && document.getElementById(activeId)?.offsetHeight
      const page = area && height ? Math.max(1, Math.floor(area.clientHeight / height) - 1) : 1
      next = Math.min(rows.length - 1, Math.max(0, index + (e.key === 'PageDown' ? page : -page)))
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const delta = e.key === 'ArrowDown' ? 1 : -1
      next = index < 0 ? (delta > 0 ? 0 : rows.length - 1) : (index + delta + rows.length) % rows.length
    } else return
    e.preventDefault()
    choose(rows[next].key)
    if (!inSearch) document.getElementById(rowId(next))?.querySelector<HTMLButtonElement>('[data-palette-pick]')?.focus()
  }

  return <Dialog title={title}>
    <div className="palette palette-hud" onKeyDown={keyboard}>
      <div className="searchbox">
        <Search size={20} aria-hidden="true"/>
        <input ref={input} data-focus role="combobox" aria-label={title} aria-autocomplete="list"
          aria-haspopup="grid" aria-expanded={rows.length > 0} aria-controls={rows.length ? grid : undefined}
          aria-activedescendant={activeId} aria-keyshortcuts="Control+k ArrowUp ArrowDown PageUp PageDown Control+Home Control+End Enter F1"
          aria-describedby={rows.length ? undefined : grid + '-feedback'} aria-invalid={invalid || undefined}
          autoComplete="off" spellCheck={false}
          placeholder={guide ? tr('Cerca nella guida…') : tr('Prova «scarica un modello»')}
          value={query} onChange={event => update(event.currentTarget.value)}/>
        {query.trim() && rows.length > 1 && <span className="palette-position" aria-hidden="true">
          {tr('{index} di {total}', {index:index + 1, total:rows.length})}
        </span>}
        {query && <Button className="icon" label={tr('Pulisci ricerca')} onClick={() => {
          update('')
          input.current?.focus()
        }}><X size={17}/></Button>}
      </div>
      {rows.length ? <div id={grid} className="list" role="grid" aria-label={tr('Risultati')}>
        {rows.map((row, i) => {
          const tabIndex = i === index ? 0 : -1
          const command = row.kind === 'command' ? row.command : undefined
          const Icon = command ? command.icon : row.kind === 'chat' ? MessageSquare : row.kind === 'model' ? Box : Folder
          const saved = command && favorites.includes(command.id)
          const section = sectionOf(row)
          const first = !i || section !== sectionOf(rows[i - 1])
          const caption = command?.disabled ? tr('Non disponibile') : tr(section)
          const label = caption === row.hint ? row.title + ' · ' + row.hint : row.title + ' · ' + row.hint + ' · ' + caption
          return <div key={row.key} id={rowId(i)} role="row" data-palette-kind={row.kind} aria-selected={i === index}
            aria-label={label} onFocusCapture={() => choose(row.key)}>
            {first && <span className="palette-section-title" aria-hidden="true">{tr(section)}</span>}
            <div role="gridcell" className={command ? 'suggestion' : 'palette-match'}>
              <Button className={command ? 'plain grow' : 'listrow'} data-palette-pick="" tabIndex={tabIndex} onClick={() => pick(row)}>
                <Icon size={17} aria-hidden="true"/>
                <span>{row.title}{command?.disabled && query.trim() && <span className="palette-unavailable"> · {caption}</span>}</span>
                <small>{row.hint}</small>
              </Button>
              {command && saved && !guide && !command.disabled && <>
                <Button className="icon" tabIndex={tabIndex} label={tr('Sposta su') + ' · ' + row.title} disabled={favorites[0] === command.id}
                  onClick={e => edit(e.currentTarget, move(command.id, -1))}><ArrowUp size={15}/></Button>
                <Button className="icon" tabIndex={tabIndex} label={tr('Sposta giù') + ' · ' + row.title} disabled={favorites.at(-1) === command.id}
                  onClick={e => edit(e.currentTarget, move(command.id, 1))}><ArrowDown size={15}/></Button>
              </>}
              {command && !guide && !command.usage && (!command.disabled || saved) && <Button className="icon" tabIndex={tabIndex} label={tr('Preferito') + ' · ' + row.title}
                aria-pressed={saved} onClick={e => edit(e.currentTarget, favorite(command.id))}>
                <Star size={15} fill={saved ? 'currentColor' : 'none'}/>
              </Button>}
              {command && !guide && !command.disabled && <Help tabIndex={tabIndex} topic={row.title} text={tr(command.help)}/>}
            </div>
          </div>
        })}
      </div> : <div className="palette-empty" id={grid + '-feedback'}>
        {!invalid && <SearchX size={25} strokeWidth={1.6} aria-hidden="true"/>}
        <p role="status">{invalid ? tr(local!.issue!) : tr('Nessun risultato.')}</p>
        {!invalid && <small>{tr('Prova con meno parole o con una parte del nome.')}</small>}
      </div>}
      {!!rows.length && <div className="palette-keys" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd>{tr('Seleziona')}</span>
        <span><kbd>{tr('Invio')}</kbd>{readHelp ? tr('Guida offline') : tr('Apri')}</span>
        {query && <span><kbd>Ctrl K</kbd>{tr('Cerca di nuovo')}</span>}
        <span><kbd>Esc</kbd>{tr('Chiudi')}</span>
      </div>}
    </div>
  </Dialog>
}

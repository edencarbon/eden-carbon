import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { forgetProjectDrafts } from './library/drafts'
import { Folder, FolderPlus, Trash2, Undo2 } from 'lucide-react'
import { api, change, date, notify, open } from './client'
import { Button, Dialog, Empty, SearchBox } from './ui'
import { tr, spaceName } from './i18n'
import type { Space } from './types'
import './spaces-refine.css'

// Match only the displayed names, with the same word and accent rules as the chat project picker.
export function spaceFilter(query: string) {
  const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const term = normalize(query).trim()
  const words = term.split(/\s+/)
  return {
    term,
    matches(name: string) {
      if (!term) return true
      const label = normalize(name)
      return words.every((word) => label.includes(word))
    },
  }
}

type SpaceSearchProps = {
  value: string
  onChange: (value: string) => void
  placeholder: string
  shown: number
  total: number
}
export function SpaceSearch({ value, onChange, placeholder, shown, total }: SpaceSearchProps) {
  return (
    <div
      className="space-filter"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !value || e.nativeEvent.isComposing) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.querySelector('input')?.focus()
        onChange('')
      }}
    >
      <SearchBox value={value} onChange={onChange} placeholder={placeholder} />
      <small role="status" aria-atomic="true" title={tr('Risultati visualizzati · {shown} su {total}', { shown, total })}>
        {value.trim() ? tr('{shown} su {total}', { shown, total }) : null}
      </small>
    </div>
  )
}

interface Overview extends Space {
  digest: string
  projects: number
  archived: number
  removed: number
  chats: number
  notes: number
  assets: number
  objects: number
  busy: number
  stamp?: number
}
export type SpaceAction =
  { type: 'remove'; space: string } | { type: 'bin' } | { type: 'purge'; item: Overview }
export type Context = { row: Space; x: number; y: number; origin: HTMLElement }
export function SpaceMenu({ menu, close, remove }: { menu: Context; close: () => void; remove: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = ref.current!
    const snap = () => {
      root.style.left = Math.max(8, Math.min(menu.x, innerWidth - root.offsetWidth - 12)) + 'px'
      root.style.top = Math.max(8, Math.min(menu.y, innerHeight - root.offsetHeight - 12)) + 'px'
    }
    snap()
    root.querySelector('button')?.focus({ preventScroll: true })
    const resize = new ResizeObserver(snap)
    resize.observe(root)
    return () => resize.disconnect()
  }, [menu])
  useEffect(() => {
    const dismiss = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const hide = () => close()
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', hide)
    window.addEventListener('blur', hide)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', hide)
      window.removeEventListener('blur', hide)
    }
  }, [close])
  return (
    <div
      ref={ref}
      className="space-menu"
      role="menu"
      aria-label={spaceName(menu.row.name)}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.stopPropagation()
          if (e.key === 'Escape') e.preventDefault()
          close()
          menu.origin.focus({ preventScroll: true })
          return
        }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
          e.preventDefault()
          const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
          const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
          buttons[
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? buttons.length - 1
                : (i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
          ]?.focus()
        }
      }}
    >
      <small>{spaceName(menu.row.name)}</small>
      <Button
        role="menuitem"
        className="plain"
        onClick={() => {
          close()
          open('newProject', { space: menu.row.id })
        }}
      >
        <FolderPlus size={18} />
        {tr('Nuovo progetto')}
      </Button>
      <Button
        role="menuitem"
        className="plain"
        onClick={() => {
          close()
          remove()
        }}
      >
        <Trash2 size={18} />
        {tr('Elimina spazio')}
      </Button>
    </div>
  )
}
function Summary({ item }: { item: Overview }) {
  return (
    <div className="space-summary">
      <strong>{spaceName(item.name)}</strong>
      <small>
        <span>
          {tr('Progetti')} · {item.projects}
        </span>
        <span>
          {tr('Archivio')} · {item.archived}
        </span>
        <span>
          {tr('Cestino')} · {item.removed}
        </span>
      </small>
      <small>
        <span>
          {tr('Chat')} · {item.chats}
        </span>
        <span>
          {tr('Note')} · {item.notes}
        </span>
        <span>
          {tr('Allegati')} · {item.assets}
        </span>
        <span>
          {tr('Elementi')} · {item.objects}
        </span>
      </small>
    </div>
  )
}
type RestoredSpace = Pick<Overview, 'id' | 'projects' | 'archived' | 'removed'>
type Props = {
  action: SpaceAction
  show: (next?: SpaceAction) => void
  done: (restored?: RestoredSpace) => void
}
export function ManageSpace({ action, show, done }: Props) {
  const [rows, set] = useState<Overview[]>(),
    [typed, type] = useState(''),
    [error, issue] = useState(''),
    [retry, refresh] = useState(0),
    [query, search] = useState('')
  useEffect(() => {
    let active = true
    const get = async () => {
      if (action.type === 'bin') return api<Overview[]>('space.bin')
      if (action.type === 'purge') return [action.item]
      return [await api<Overview>('space.inspect', { space: action.space })]
    }
    get()
      .then((r) => {
        if (active) set(r)
      })
      .catch((e) => {
        if (active) issue(String(e))
      })
    return () => {
      active = false
    }
  }, [action, retry])
  const pending = error ? (
    <div className="space-summary">
      <p role="alert">{tr(error)}</p>
      <Button
        onClick={() => {
          issue('')
          refresh((value) => value + 1)
        }}
      >
        {tr('Riprova')}
      </Button>
    </div>
  ) : (
    <p role="status">{tr('Caricamento…')}</p>
  )
  const filter = spaceFilter(query)
  const matching = rows?.filter((item) => filter.matches(spaceName(item.name)))
  if (action.type === 'bin')
    return (
      <Dialog
        title={tr('Cestino spazi')}
        onClose={() => show()}
        footer={
          <Button data-focus onClick={() => show()}>
            {tr('Chiudi')}
          </Button>
        }
      >
        {rows && matching && rows.length > 4 && (
          <SpaceSearch
            value={query}
            onChange={search}
            placeholder={tr('Cerca spazio eliminato…')}
            shown={matching.length}
            total={rows.length}
          />
        )}
        {!matching ? (
          pending
        ) : !matching.length ? (
          <Empty icon={Folder} title={tr(filter.term ? 'Nessun risultato' : 'Nessuno spazio nel cestino')} />
        ) : (
          matching.map((item) => (
            <article key={item.id} className="space-retired" aria-label={spaceName(item.name)}>
              <Summary item={item} />
              <div className="inline spread wrap">
                <small>{date(item.stamp!)}</small>
                <div className="item-actions">
                  <Button
                    className="small"
                    onClick={async () => {
                      await change('space.restore', { space: item.id, digest: item.digest })
                      notify('Spazio ripristinato')
                      done(item)
                    }}
                  >
                    <Undo2 size={17} />
                    {tr('Ripristina')}
                  </Button>
                  <Button
                    className="icon plain"
                    label={tr('Elimina definitivamente')}
                    onClick={() => show({ type: 'purge', item })}
                  >
                    <Trash2 size={18} />
                  </Button>
                </div>
              </div>
            </article>
          ))
        )}
      </Dialog>
    )
  const purge = action.type === 'purge'
  const item = rows?.[0]
  const close = () => show(purge ? { type: 'bin' } : undefined)
  const submit = async () => {
    if (!item || item.busy || (purge && typed !== item.name)) return
    const response = await change<{ kept: boolean; projects: string[] }>(
      purge ? 'space.purge' : 'space.trash',
      { space: item.id, digest: item.digest, confirmed: true, name: typed },
    )
    if (purge) for (const pid of response.projects) forgetProjectDrafts(pid)
    notify(
      !purge
        ? 'Spazio spostato nel cestino'
        : response.kept
          ? 'Spazio eliminato. I file esterni o modificati sono rimasti nella cartella.'
          : 'Spazio eliminato definitivamente',
    )
    done()
  }
  return (
    <Dialog
      title={tr(purge ? 'Eliminare lo spazio definitivamente?' : 'Eliminare lo spazio?')}
      onClose={close}
      submit={submit}
      footer={
        <>
          <Button data-focus={!purge || undefined} onClick={close}>
            {tr('Annulla')}
          </Button>
          <Button
            primary
            type="submit"
            disabled={!item || !!item.busy || !!error || (purge && typed !== item.name)}
          >
            {tr(purge ? 'Elimina definitivamente' : 'Sposta nel cestino')}
          </Button>
        </>
      }
    >
      {!item ? (
        pending
      ) : (
        <>
          <div className="project-target">
            <Summary item={item} />
          </div>
          {item.busy > 0 ? (
            <p role="alert">{tr('Termina i lavori in questo spazio prima di rimuoverlo')}</p>
          ) : purge ? (
            <>
              <p>
                {tr(
                  'Verranno eliminati tutti i progetti dello spazio, anche quelli archiviati e nel cestino. I modelli condivisi e i backup restano sul PC.',
                )}
              </p>
              <p className="muted">
                {tr('I file modificati fuori da EDEN o aggiunti a mano sono conservati.')}
              </p>
              <label>
                {tr('Per confermare, scrivi il nome esatto dello spazio.')}
                <strong>{item.name}</strong>
                <input
                  data-focus
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  value={typed}
                  onChange={(e) => type(e.target.value)}
                />
              </label>
            </>
          ) : (
            <>
              <p>
                {tr(
                  'Lo spazio e tutti i suoi progetti andranno nel Cestino spazi. Potrai ripristinarli insieme, compresi quelli archiviati.',
                )}
              </p>
              <small>{tr('Se necessario EDEN aprirà un altro progetto o ne creerà uno vuoto.')}</small>
            </>
          )}
        </>
      )}
    </Dialog>
  )
}

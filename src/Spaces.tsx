import { useEffect, useState } from 'react'
import { forgetProjectDrafts } from './library/drafts'
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  ArrowUpRight,
  Check,
  CodeXml,
  Eye,
  FileText,
  Folder,
  Layers,
  MessageSquare,
  Monitor,
  Plus,
  Search,
  Star,
  FolderOpen,
  Trash2,
  Undo2,
  LockKeyhole,
  SlidersHorizontal,
} from 'lucide-react'
import { ConfigBar } from './controls'
import { Button, PageHead, Select, Dialog, Empty, SearchBox } from './ui'
import {
  api,
  change,
  chooseProject,
  getSpace,
  getProject,
  go,
  open,
  useStateData,
  notify,
  date,
  route,
  fail,
} from './client'
import { tr, spaceName, localTitle } from './i18n'
import { ManageSpace, SpaceMenu, type SpaceAction, type Context } from './SpaceActions'
import type { Project } from './types'

const icons: Record<string, React.ElementType> = {
  book: FileText,
  message: MessageSquare,
  folder: Folder,
  code: CodeXml,
  monitor: Monitor,
  search: Search,
  eye: Eye,
}
type BinItem = {
  id: string
  name: string
  space: string
  modified: number
  chats: number
  notes: number
  assets: number
  objects: number
}
type Action = { type: 'remove' | 'archive'; item: Project } | { type: 'purge'; item: BinItem }
type Section = 'projects' | 'archive' | 'trash'
const sections = [
  ['projects', 'Progetti', Folder],
  ['archive', 'Archivio', Archive],
  ['trash', 'Cestino', Trash2],
] as const

function ConfirmProject({ action, close, done }: { action: Action; close: () => void; done: () => void }) {
  const s = useStateData(),
    item = action.item
  const [typed, typeName] = useState('')
  const area = s.spaces.find((x) => x.id === item.space)!
  const purge = action.type === 'purge',
    archive = action.type === 'archive'
  const title = purge
    ? 'Eliminare definitivamente?'
    : archive
      ? 'Archiviare il progetto?'
      : 'Rimuovere il progetto?'
  const submit = async () => {
    if (purge) {
      const result = await change<{ kept: boolean }>('project.purge', {
        project: item.id,
        name: typed,
        modified: item.modified,
        confirmed: true,
      })
      forgetProjectDrafts(item.id)
      notify(
        result.kept
          ? 'Progetto eliminato. I file esterni, modificati o in uso sono rimasti nella cartella.'
          : 'Progetto eliminato definitivamente',
      )
    } else if (archive) {
      await change('project.archive', { project: item.id, archived: true }, 'Progetto archiviato')
    } else {
      await change('project.trash', { project: item.id, confirmed: true }, 'Progetto spostato nel cestino')
    }
    done()
  }
  return (
    <Dialog
      title={tr(title)}
      onClose={close}
      submit={submit}
      footer={
        <>
          <Button data-focus={!purge || undefined} onClick={close}>
            {tr('Annulla')}
          </Button>
          <Button primary type="submit" disabled={purge && typed !== item.name}>
            {tr(purge ? 'Elimina definitivamente' : archive ? 'Archivia' : 'Sposta nel cestino')}
          </Button>
        </>
      }
    >
      <div className="project-target">
        <small>{spaceName(area.name)}</small>
        <h3>{purge ? item.name : localTitle(item.name)}</h3>
      </div>
      {purge ? (
        <>
          <p>
            {tr(
              'Le chat, le note, gli allegati, le versioni e i lavori del progetto verranno eliminati. I modelli condivisi e i backup restano sul PC.',
            )}
          </p>
          <p className="muted">{tr('I file modificati fuori da EDEN o aggiunti a mano sono conservati.')}</p>
          <label>
            {tr('Per confermare, scrivi il nome esatto del progetto.')}
            <input
              data-focus
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={(e) => typeName(e.target.value)}
            />
          </label>
        </>
      ) : (
        <>
          <p>
            {tr(
              archive
                ? 'Troverai il progetto in Archivio. Potrai ripristinarlo in qualsiasi momento.'
                : 'Chat, note e file restano sul PC. Per recuperare il progetto apri il Cestino di questo spazio.',
            )}
          </p>
          {item.id === s.project && (
            <p className="muted">
              {tr('EDEN passerà a un altro progetto disponibile o ne creerà uno vuoto.')}
            </p>
          )}
        </>
      )}
    </Dialog>
  )
}

function Details({ project, close }: { project: Project; close: () => void }) {
  const [data, set] = useState(project.data)
  return (
    <Dialog
      title={tr('Dettagli progetto')}
      onClose={close}
      submit={async () => {
        await change(
          'project.update',
          { project: project.id, data, favorite: !!project.favorite },
          'Dettagli salvati',
        )
        close()
      }}
      footer={
        <>
          <Button onClick={close}>{tr('Annulla')}</Button>
          <Button primary type="submit">
            {tr('Salva dettagli')}
          </Button>
        </>
      }
    >
      <h3>{localTitle(project.name)}</h3>
      <label>
        {tr('Obiettivo')}
        <input
          data-focus
          value={data.goal || ''}
          maxLength={1024}
          onChange={(e) => set({ ...data, goal: e.target.value })}
        />
      </label>
      <label>
        {tr('Prossima azione')}
        <input
          value={data.next || ''}
          maxLength={1024}
          onChange={(e) => set({ ...data, next: e.target.value })}
        />
      </label>
      <label>
        {tr('Scadenza')}
        <input
          type="date"
          value={data.deadline || ''}
          onChange={(e) => set({ ...data, deadline: e.target.value })}
        />
      </label>
    </Dialog>
  )
}

export default function Spaces() {
  const s = useStateData(),
    space = getSpace(s),
    project = getProject(s),
    r = route.use()
  const [spaceAction, manageSpace] = useState<SpaceAction>()
  const [context, menu] = useState<Context>()
  const [selected, select] = useState(space.id),
    [section, show] = useState<Section>(r.target === 'trash' ? 'trash' : 'projects')
  const [details, edit] = useState(false),
    [request, ask] = useState<Action>(),
    [query, search] = useState('')
  const [bin, load] = useState<BinItem[]>(),
    [reload, tick] = useState(0)
  const area = s.spaces.find((row) => row.id === selected) || space
  const active = area.id === space.id && section === 'projects'
  const all = s.projects.filter((x) => x.space === area.id && !!x.archived === (section === 'archive'))
  const matches = (p: Project | BinItem) =>
    localTitle(p.name).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  const entries = all.filter(matches),
    removed = bin?.filter(matches)
  useEffect(() => {
    if (r.target === 'space-bin') manageSpace({ type: 'bin' })
    select(space.id)
    show(r.target === 'trash' ? 'trash' : 'projects')
    search('')
  }, [r])
  useEffect(() => {
    search('')
    load(undefined)
  }, [area.id, section])
  useEffect(() => {
    if (section !== 'trash') return
    let live = true
    void api<BinItem[]>('project.bin', { space: area.id })
      .then((result) => {
        if (live) load(result)
      })
      .catch(fail)
    return () => {
      live = false
    }
  }, [section, area.id, reload])
  const create = () => open('newProject', { space: area.id })
  const selectArea = async (id: string) => {
    const p = s.projects.find((x) => x.space === id && !x.archived)
    if (section === 'projects' && p && id !== space.id) await chooseProject(p.id)
    else select(id)
  }
  const restore = async (p: Project | BinItem) => {
    if (section === 'trash') await change('project.restore', { project: p.id })
    else await change('project.archive', { project: p.id, archived: false })
    await chooseProject(p.id)
    notify('Progetto ripristinato')
  }
  const done = () => {
    ask(undefined)
    tick((i) => i + 1)
    search('')
  }
  return (
    <>
      <PageHead title={tr('Spazi e progetti')}>
        {!!s.removedSpaces && (
          <Button className="space-bin-button" onClick={() => manageSpace({ type: 'bin' })}>
            <Trash2 size={17} />
            {tr('Cestino spazi')}
            <span>{s.removedSpaces}</span>
          </Button>
        )}
        <Button className="space-mobile-create" onClick={() => open('newSpace')}>
          <Layers />
          {tr('Nuovo spazio')}
        </Button>
        <Button primary onClick={create}>
          <Plus />
          {tr('Nuovo progetto')}
        </Button>
      </PageHead>
      {s.profile.mode === 'advanced' && <ConfigBar />}
      <div className="project-layout">
        <div className="spacegrid">
          {s.spaces.map((row) => {
            const Icon = icons[row.icon] || Folder
            const total = s.projects.filter((p) => p.space === row.id && !p.archived).length
            return (
              <Button
                className={'spacecard ' + (area.id === row.id ? 'active' : '')}
                key={row.id}
                aria-pressed={area.id === row.id}
                onClick={() => selectArea(row.id)}
                aria-haspopup="menu"
                data-space={row.id}
                onContextMenu={(e) => {
                  e.preventDefault()
                  menu({ row, x: e.clientX, y: e.clientY, origin: e.currentTarget })
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Delete') {
                    e.preventDefault()
                    manageSpace({ type: 'remove', space: row.id })
                    return
                  }
                  if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                    e.preventDefault()
                    const rect = e.currentTarget.getBoundingClientRect()
                    menu({ row, x: rect.left + 20, y: rect.top + rect.height / 2, origin: e.currentTarget })
                  }
                }}
              >
                <span>
                  <Icon />
                  {row.private ? <LockKeyhole /> : <small>{total}</small>}
                </span>
                <span>
                  {spaceName(row.name)}
                  {area.id === row.id ? <Check /> : <ArrowUpRight />}
                </span>
              </Button>
            )
          })}
          <Button className="spacecard create-space" onClick={() => open('newSpace')}>
            <Plus />
            <span>{tr('Nuovo spazio')}</span>
          </Button>
        </div>
        <section className="panel column project-browser">
          <div className="project-area">
            <h2>{spaceName(area.name)}</h2>
            <div className="mobile-space">
              <Select
                label={tr('Spazio')}
                items={s.spaces.map((a) => [a.id, spaceName(a.name)])}
                value={area.id}
                onChange={selectArea}
              />
            </div>
            <Button
              className="plain small space-remove"
              label={tr('Elimina spazio')}
              onClick={() => manageSpace({ type: 'remove', space: area.id })}
            >
              <Trash2 size={17} />
              <span>{tr('Elimina spazio')}</span>
            </Button>
          </div>
          <div className="project-tabs" role="group" aria-label={tr('Gestisci progetti')}>
            {sections.map(([key, title, Icon]) => (
              <Button className="plain" key={key} aria-pressed={section === key} onClick={() => show(key)}>
                <Icon size={16} />
                {tr(title)}
              </Button>
            ))}
          </div>
          {((section === 'trash' ? bin?.length || 0 : all.length) > 4 || query) && (
            <SearchBox value={query} onChange={search} placeholder={tr('Cerca progetto…')} />
          )}
          <div className="project-list">
            {section === 'trash' ? (
              <>
                {removed?.map((p) => (
                  <article className="project-item" key={p.id}>
                    <div>
                      <strong>{localTitle(p.name)}</strong>
                      <small>
                        {date(p.modified)} · {p.chats} {tr('Chat')} · {p.notes} {tr('Note')} · {p.assets}{' '}
                        {tr('Allegati')} · {p.objects} {tr('Elementi')}
                      </small>
                    </div>
                    <div className="item-actions">
                      <Button className="small" onClick={() => restore(p)}>
                        <Undo2 size={16} />
                        {tr('Ripristina')}
                      </Button>
                      <Button
                        className="plain icon"
                        label={tr('Elimina definitivamente')}
                        onClick={() => ask({ type: 'purge', item: p })}
                      >
                        <Trash2 size={18} />
                      </Button>
                    </div>
                  </article>
                ))}
                {removed && !removed.length && (
                  <Empty icon={Trash2} title={tr(query ? 'Nessun risultato' : 'Cestino vuoto')}>
                    {tr('Qui trovi solo i progetti rimossi da questo spazio.')}
                  </Empty>
                )}
                {!removed && <small>{tr('Caricamento…')}</small>}
              </>
            ) : (
              <>
                {entries.map((p) => (
                  <article className={'project-item' + (project.id === p.id ? ' is-current' : '')} key={p.id}>
                    {section === 'projects' ? (
                      <Button
                        className="plain project-pick"
                        aria-pressed={project.id === p.id}
                        onClick={() => chooseProject(p.id)}
                      >
                        {project.id === p.id ? <Check size={18} /> : <Folder size={18} />}
                        <span>
                          <strong>{localTitle(p.name)}</strong>
                          <small>
                            {p.favorite ? <Star size={13} fill="currentColor" /> : null}
                            {project.id === p.id ? tr('Progetto attivo') : date(p.modified)}
                          </small>
                        </span>
                      </Button>
                    ) : (
                      <div>
                        <strong>{localTitle(p.name)}</strong>
                        <small>{date(p.modified)}</small>
                      </div>
                    )}
                    <div className="item-actions">
                      {section === 'archive' ? (
                        <Button className="small" onClick={() => restore(p)}>
                          <ArchiveRestore size={16} />
                          {tr('Ripristina')}
                        </Button>
                      ) : (
                        <Button
                          className="plain icon"
                          label={tr('Archivia progetto')}
                          onClick={() => ask({ type: 'archive', item: p })}
                        >
                          <Archive size={18} />
                        </Button>
                      )}
                      <Button
                        className="plain icon"
                        label={tr('Rimuovi progetto')}
                        onClick={() => ask({ type: 'remove', item: p })}
                      >
                        <Trash2 size={18} />
                      </Button>
                    </div>
                  </article>
                ))}
                {!entries.length && (
                  <Empty
                    icon={section === 'archive' ? Archive : Folder}
                    title={tr(
                      query
                        ? 'Nessun risultato'
                        : section === 'archive'
                          ? 'Archivio vuoto'
                          : 'Nessun progetto',
                    )}
                    action={
                      !query && section === 'projects' ? (
                        <Button onClick={create}>
                          <Plus size={17} />
                          {tr('Crea qui')}
                        </Button>
                      ) : null
                    }
                  >
                    {!query && section === 'projects'
                      ? tr('Crea un progetto o ripristinalo dal cestino.')
                      : null}
                  </Empty>
                )}
              </>
            )}
          </div>
          {active && (
            <div className="project-actions">
              {!!(project.data.goal || project.data.next || project.data.deadline) && (
                <div className="project-preview">
                  <b>{project.data.goal}</b>
                  <span>{project.data.next}</span>
                  <small>{project.data.deadline}</small>
                </div>
              )}
              <div className="inline spread">
                <Button className="plain small" onClick={() => edit(true)}>
                  <SlidersHorizontal size={17} />
                  {tr('Dettagli progetto')}
                </Button>
                <div className="item-actions">
                  <Button
                    className="plain icon"
                    label={tr('Progetto preferito')}
                    aria-pressed={!!project.favorite}
                    onClick={() =>
                      change('project.update', { data: project.data, favorite: !project.favorite })
                    }
                  >
                    <Star size={18} fill={project.favorite ? 'currentColor' : 'none'} />
                  </Button>
                  <Button
                    className="plain icon"
                    label={tr('Apri cartella del progetto')}
                    onClick={() => api('open.folder', { area: 'project' })}
                  >
                    <FolderOpen size={18} />
                  </Button>
                </div>
              </div>
              <Button primary onClick={() => go('chat')}>
                <MessageSquare size={18} />
                {tr('Apri chat')}
                <ArrowRight size={17} />
              </Button>
            </div>
          )}
        </section>
      </div>
      {context && (
        <SpaceMenu
          menu={context}
          close={() => menu(undefined)}
          remove={() => manageSpace({ type: 'remove', space: context.row.id })}
        />
      )}
      {spaceAction && (
        <ManageSpace
          key={spaceAction.type}
          action={spaceAction}
          show={manageSpace}
          done={(restored) => {
            manageSpace(undefined)
            if (restored) select(restored)
            else select('')
            show('projects')
            done()
          }}
        />
      )}
      {details && <Details project={project} close={() => edit(false)} />}
      {request && <ConfirmProject action={request} close={() => ask(undefined)} done={done} />}
    </>
  )
}

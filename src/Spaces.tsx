import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { forgetProjectDrafts } from './library/drafts'
import {
  Archive,
  ArchiveRestore,
  Check,
  CodeXml,
  Eye,
  FileText,
  Folder,
  FolderPlus,
  LocateFixed,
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
import { Button, PageHead, Select, Dialog, Empty } from './ui'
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
import { ManageSpace, SpaceMenu, SpaceSearch, spaceFilter, type SpaceAction, type Context } from './SpaceActions'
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
  const area = s.spaces.find((x) => x.id === item.space)
  if (!area) return null
  const purge = action.type === 'purge',
    archive = action.type === 'archive'
  const title = purge
    ? 'Eliminare definitivamente?'
    : archive
      ? 'Archiviare il progetto?'
      : 'Rimuovere il progetto?'
  const submit = async () => {
    if (purge) {
      if (typed !== item.name) return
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

function ProjectTools({ project, edit }: { project: Project; edit: () => void }) {
  const { goal, next, deadline } = project.data
  return (
    <div className="project-actions">
      {(goal || next || deadline) && (
        <dl className="project-preview">
          {goal && (
            <div>
              <dt>{tr('Obiettivo')}</dt>
              <dd>{goal}</dd>
            </div>
          )}
          {next && (
            <div>
              <dt>{tr('Prossima azione')}</dt>
              <dd>{next}</dd>
            </div>
          )}
          {deadline && (
            <div>
              <dt>{tr('Scadenza')}</dt>
              <dd><time dateTime={deadline}>{deadline}</time></dd>
            </div>
          )}
        </dl>
      )}
      <div className="item-actions">
        <Button className="plain small" onClick={edit}>
          <SlidersHorizontal size={16} />
          {tr('Dettagli progetto')}
        </Button>
        <Button
          className="plain small"
          label={tr('Apri cartella del progetto')}
          onClick={() => api('open.folder', { area: 'project', project: project.id })}
        >
          <FolderOpen size={16} />
          {tr('Apri cartella')}
        </Button>
        <Button
          className="plain icon"
          label={tr('Progetto preferito')}
          aria-pressed={!!project.favorite}
          onClick={() =>
            change('project.update', { project: project.id, data: project.data, favorite: !project.favorite })
          }
        >
          <Star size={16} fill={project.favorite ? 'currentColor' : 'none'} />
        </Button>
      </div>
    </div>
  )
}

// Scroll just the list. Selecting a project must leave the page header and space index in place.
function revealRow(row: HTMLElement | null) {
  const list = row?.parentElement
  if (!row || !list) return
  const { top, bottom } = row.getBoundingClientRect()
  const bounds = list.getBoundingClientRect()
  if (top < bounds.top || bottom - top > list.clientHeight) list.scrollTop += top - bounds.top
  else if (bottom > bounds.bottom) list.scrollTop += bottom - bounds.bottom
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
  const [opened, enter] = useState('')
  const [details, edit] = useState<Project>(),
    [request, ask] = useState<Action>(),
    [query, search] = useState<string>(),
    [spaceQuery, findSpace] = useState('')
  const spaceList = useRef<HTMLDivElement>(null)
  const projectList = useRef<HTMLDivElement>(null)
  const currentProject = useRef<HTMLElement>(null)
  const [locate, requestLocate] = useState(0)
  const [trash, load] = useState<{ space: string; version: number; items: BinItem[] | null }>(),
    [reload, tick] = useState(0)
  const area = s.spaces.find((row) => row.id === selected) || space
  // Restoring a space does not activate a project. Reveal private previews only
  // inside the active space or after a deliberate visit to that space.
  const hidden = !!area.private && area.id !== space.id && opened !== area.id
  const bin = trash?.space === area.id && trash.version === reload ? trash.items : undefined
  const listLabel = section === 'projects' ? 'Progetti' : section === 'archive' ? 'Archivio' : 'Cestino progetti'
  const counts = new Map<string, number>()
  const all: Project[] = []
  for (const p of s.projects) {
    if (!p.archived) counts.set(p.space, (counts.get(p.space) || 0) + 1)
    if (!hidden && section !== 'trash' && p.space === area.id && !!p.archived === (section === 'archive')) {
      all.push(p)
    }
  }
  const spaceNames = spaceFilter(spaceQuery)
  const spaces = s.spaces.filter((row) => spaceNames.matches(spaceName(row.name)))
  const projectNames = spaceFilter(query ?? '')
  const matches = (p: Project | BinItem) => projectNames.matches(localTitle(p.name))
  const entries = all.filter(matches),
    removed = hidden ? undefined : bin?.filter(matches)
  const total = section === 'trash' ? bin?.length : all.length
  const shown = section === 'trash' ? removed?.length ?? 0 : entries.length
  // An empty, edited field stays mounted if removals bring this list below the search threshold.
  const searchable = !hidden && total != null && (total > 4 || query !== undefined)
  const canLocate = area.id !== space.id || (section === 'projects' && searchable) || !!spaceNames.term
  useEffect(() => {
    if (r.target === 'space-bin') manageSpace({ type: 'bin' })
    enter('')
    select(space.id)
    show(r.target === 'trash' ? 'trash' : 'projects')
    search(undefined)
    findSpace('')
  }, [r])
  useEffect(() => {
    search(undefined)
    load(undefined)
  }, [area.id, section, hidden])
  useEffect(() => {
    edit(undefined)
    ask(undefined)
  }, [area.id, project.id])
  useLayoutEffect(() => {
    const list = spaceList.current
    if (!list) return
    if (spaceNames.term) list.scrollTop = 0
    else revealRow(list.querySelector<HTMLElement>('[aria-pressed="true"]'))
  }, [area.id, spaceNames.term, locate])
  useLayoutEffect(() => {
    if (projectList.current) projectList.current.scrollTop = 0
  }, [projectNames.term])
  useLayoutEffect(() => {
    if (!projectNames.term) revealRow(currentProject.current)
  }, [area.id, section, project.id, project.favorite, projectNames.term, locate])
  useLayoutEffect(() => {
    if (!locate) return
    const button = currentProject.current?.querySelector<HTMLButtonElement>('.project-pick')
    button?.focus({ preventScroll: true })
    // At high zoom the page itself can scroll in addition to the list.
    button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [locate])
  useEffect(() => {
    if (section !== 'trash' || hidden) return
    let live = true
    void api<BinItem[]>('project.bin', { space: area.id })
      .then((items) => {
        if (live) load({ space: area.id, version: reload, items })
      })
      .catch((error) => {
        if (!live) return
        load({ space: area.id, version: reload, items: null })
        fail(error)
      })
    return () => {
      live = false
    }
  }, [section, area.id, reload, hidden])
  const create = () => open('newProject', { space: area.id })
  // Return to the existing selection, without activating the first project in a different space.
  const locateCurrent = () => {
    select(space.id)
    enter('')
    show('projects')
    search(undefined)
    findSpace('')
    requestLocate((value) => value + 1)
  }
  const selectArea = async (id: string) => {
    const p = s.projects.find((x) => x.space === id && !x.archived)
    if (section === 'projects' && p && id !== space.id) await chooseProject(p.id)
    else {
      select(id)
      enter(id === space.id ? '' : id)
      findSpace('')
    }
  }
  const restore = async (p: Project | BinItem) => {
    if (section === 'trash') await change('project.restore', { project: p.id })
    else await change('project.archive', { project: p.id, archived: false })
    // The restore is committed even if the subsequent project switch is blocked.
    tick((i) => i + 1)
    notify('Progetto ripristinato')
    await chooseProject(p.id)
  }
  const done = () => {
    ask(undefined)
    tick((i) => i + 1)
    // Keep a useful filter for the next row. Reveal the replacement if the active project changed.
    if (!request || request.item.id === project.id || shown <= 1) search(undefined)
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
        <Button className="create-space" onClick={() => open('newSpace')}>
          <FolderPlus size={17} />
          {tr('Nuovo spazio')}
        </Button>
        <Button primary onClick={create}>
          <Plus size={17} />
          {tr('Nuovo progetto')}
        </Button>
      </PageHead>
      {s.profile.mode === 'advanced' && area.id === space.id && section === 'projects' && (
        <ConfigBar expanded={false} />
      )}
      <div className="project-layout">
        <section className="space-index" aria-label={tr('Spazi')}>
          <h2>{tr('Spazi')}</h2>
          {(s.spaces.length > 9 || spaceQuery) && (
            <SpaceSearch
              value={spaceQuery}
              onChange={findSpace}
              placeholder={tr('Cerca spazio…')}
              shown={spaces.length}
              total={s.spaces.length}
            />
          )}
          <div className="space-list" ref={spaceList}>
            {spaces.map((row) => {
              const Icon = icons[row.icon] || Folder
              const info = row.private
                ? tr('Anteprime nascoste fuori dallo spazio')
                : tr('Progetti') + ' · ' + (counts.get(row.id) || 0)
              return (
                <Button
                  className="plain space-link"
                  key={row.id}
                  aria-pressed={area.id === row.id}
                  aria-current={space.id === row.id || undefined}
                  label={[spaceName(row.name), space.id === row.id && tr('Spazio attivo'), info].filter(Boolean).join(' · ')}
                  onClick={() => selectArea(row.id)}
                  aria-haspopup="menu"
                  aria-keyshortcuts="Shift+F10 Delete"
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
                  {space.id === row.id && area.id !== row.id ? <Check size={17} /> : <Icon size={17} />}
                  <span>{spaceName(row.name)}</span>
                  {row.private ? <LockKeyhole size={15} /> : <small>{counts.get(row.id) || 0}</small>}
                </Button>
              )
            })}
            {!spaces.length && <small>{tr('Nessun risultato')}</small>}
          </div>
        </section>
        <section className="project-browser" aria-label={spaceName(area.name)}>
          <div className="project-area">
            <h2>{spaceName(area.name)}</h2>
            <div className="mobile-space" title={spaceName(area.name)}>
              <Select
                label={tr('Spazio')}
                items={s.spaces.map((a) => [
                  a.id,
                  a.id === space.id && area.id !== space.id
                    ? spaceName(a.name) + ' · ' + tr('Spazio attivo')
                    : spaceName(a.name),
                ])}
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
          {(searchable || canLocate) && (
            <div className="space-project-navigation">
              {searchable && (
                <SpaceSearch
                  value={query ?? ''}
                  onChange={search}
                  placeholder={tr('Cerca progetto…')}
                  shown={shown}
                  total={total}
                />
              )}
              {canLocate && (
                <Button
                  className="plain small locate-project"
                  label={tr('Mostra il progetto attivo')}
                  hint={space.private && area.id !== space.id
                    ? tr('Mostra il progetto attivo')
                    : tr('Mostra il progetto attivo') + ' · ' + localTitle(project.name)}
                  onClick={locateCurrent}
                >
                  <LocateFixed size={17} />
                  <span>{tr('Progetto attivo')}</span>
                </Button>
              )}
            </div>
          )}
          <div
            className="project-list"
            ref={projectList}
            key={area.id + section}
            aria-label={tr(listLabel)}
            role="region"
            aria-busy={!hidden && section === 'trash' && bin === undefined}
          >
            {hidden ? (
              <Empty
                icon={LockKeyhole}
                title={tr('Anteprime nascoste fuori dallo spazio')}
                action={<Button onClick={() => selectArea(area.id)}>{tr('Apri spazio')}</Button>}
              />
            ) : section === 'trash' ? (
              <>
                {removed?.map((p) => (
                  <article className="project-item" key={p.id} aria-label={localTitle(p.name)}>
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
                  <Empty icon={Trash2} title={tr(projectNames.term ? 'Nessun risultato' : 'Cestino vuoto')}>
                    {!projectNames.term && tr('Qui trovi solo i progetti rimossi da questo spazio.')}
                  </Empty>
                )}
                {bin === undefined && <small role="status">{tr('Caricamento…')}</small>}
                {bin === null && (
                  <Empty
                    icon={Trash2}
                    title={tr('Impossibile aprire il cestino di questo spazio.')}
                    action={<Button onClick={() => tick((i) => i + 1)}>{tr('Riprova')}</Button>}
                  />
                )}
              </>
            ) : (
              <>
                {entries.map((p) => (
                  <article
                    className={'project-item' + (project.id === p.id ? ' is-current' : '')}
                    key={p.id}
                    ref={project.id === p.id ? currentProject : undefined}
                    aria-label={localTitle(p.name)}
                  >
                    {section === 'projects' ? (
                      <Button
                        className="plain project-pick"
                        aria-pressed={project.id === p.id}
                        hint={project.id === p.id ? tr('Dettagli progetto') : tr('Attiva progetto')}
                        onClick={() => project.id === p.id ? edit(p) : chooseProject(p.id)}
                      >
                        {project.id === p.id ? <Check size={18} /> : <Folder size={18} />}
                        <span>
                          <strong>{localTitle(p.name)}</strong>
                          <small>
                            {!!p.favorite && project.id !== p.id && <Star size={13} fill="currentColor" />}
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
                      {section === 'projects' && (
                        <Button
                          className="small project-chat"
                          primary={project.id === p.id}
                          label={project.id === p.id
                            ? tr('Apri chat')
                            : tr('Apri chat · {title}', { title: localTitle(p.name) })}
                          onClick={() => project.id === p.id ? go('chat') : chooseProject(p.id, 'chat')}
                        >
                          <MessageSquare size={16} />
                          {tr('Apri chat')}
                        </Button>
                      )}
                      {section === 'archive' ? (
                        <Button
                          className="small"
                          hint={tr('Ripristina un progetto per riaprire le sue chat.')}
                          onClick={() => restore(p)}
                        >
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
                    {section === 'projects' && project.id === p.id && (
                      <ProjectTools project={p} edit={() => edit(p)} />
                    )}
                  </article>
                ))}
                {!entries.length && (
                  <Empty
                    icon={section === 'archive' ? Archive : Folder}
                    title={tr(
                      projectNames.term
                        ? 'Nessun risultato'
                        : section === 'archive'
                          ? 'Archivio vuoto'
                          : 'Nessun progetto',
                    )}
                    action={
                      !projectNames.term && section === 'projects' ? (
                        <Button onClick={create}>
                          <Plus size={17} />
                          {tr('Crea qui')}
                        </Button>
                      ) : null
                    }
                  >
                    {!projectNames.term && section === 'projects'
                      ? tr('Crea un progetto o ripristinalo dal cestino.')
                      : null}
                  </Empty>
                )}
              </>
            )}
          </div>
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
            findSpace('')
            enter('')
            select(restored?.id || '')
            // Whole-space recovery preserves each project's previous state.
            if (restored && restored.projects === restored.archived + restored.removed && restored.projects > 0) {
              show(restored.archived ? 'archive' : 'trash')
            } else show('projects')
            done()
          }}
        />
      )}
      {details && details.id === project.id && <Details project={details} close={() => edit(undefined)} />}
      {request && request.item.space === area.id && (
        <ConfirmProject action={request} close={() => ask(undefined)} done={done} />
      )}
    </>
  )
}

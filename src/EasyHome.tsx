import {
  ArrowUpRight,
  BookOpen,
  Box,
  ChevronDown,
  FilePlus2,
  FileText,
  Folder,
  History,
  Import,
  MessageSquare,
  NotebookPen,
  Plug,
  Search,
} from 'lucide-react'
import { Goal } from './launch/Goal'
import { ManagedHome } from './managed'
import type { Managed } from './managed/useManaged'
import { date, getModel, getProject, getSpace, go, open, selectChat, useStateData } from './client'
import { greet, localTitle, spaceName, tr, userLabel } from './i18n'
import { pickModel } from './Hub'
import { Button, PageHead } from './ui'
import './easy.css'

function StartHere({manager}: {manager: Managed}) {
  const s = useStateData()
  return <>
    <Goal key={s.project}/>
    <ManagedHome owner={manager}/>
    {!s.connection?.active && !getModel(s) && !manager.status?.choices.length &&
      <div className="goal-setup">
        <p>{tr('Scarica un modello sul PC per chattare anche senza Internet. Se ne hai già uno, puoi importarlo.')}</p>
        <div className="actions wrap">
          <Button primary onClick={() => go('hub')}><Box size={18}/>{tr('Scegli modello')}</Button>
          <Button onClick={pickModel}><Import size={18}/>{tr('Importa GGUF')}</Button>
          <Button className="plain" onClick={() => go('connections', 'api')}><Plug size={18}/>{tr('Collega API')}</Button>
        </div>
      </div>}
  </>
}

export default function EasyHome({manager}: {manager: Managed}) {
  const s = useStateData()
  const recent = [
    ...s.chats
      .filter((c) => c.title !== 'Nuova chat' || c.draft)
      .map((c) => ({
        id: c.id,
        title: c.title === 'Nuova chat' ? tr('Bozza') : c.title,
        time: c.modified,
        icon: MessageSquare,
        open: () => selectChat(c.id),
      })),
    ...s.notes
      .filter((n) => !n.archived)
      .map((n) => ({
        id: n.id,
        title: n.title,
        time: n.modified,
        icon: FileText,
        open: () => go('library', n.id),
      })),
  ]
    .sort((a, b) => b.time - a.time)
    .slice(0, 4)
  const shortcuts = [
    [MessageSquare, 'Apri chat', () => go('chat')],
    [NotebookPen, 'Nuova nota', () => go('library', 'new')],
    [FilePlus2, 'Analizza file', () => go('chat', 'attach')],
    [Search, 'Cerca nelle note', () => go('search')],
  ] as const
  return (
    <div className="easy-home">
      <PageHead
        title={
          s.profile.name === 'Utente' && s.profile.greeting === 'Bentornato'
            ? tr('Benvenuto in EDEN Carbon')
            : greet(s.profile.greeting) + ', ' + userLabel(s.profile.name)
        }
      >
        <Button
          className="project-shortcut"
          onClick={() => open('chooseProject')}
          hint={tr('Scegli spazio e progetto')}
        >
          <Folder size={18} />
          <span>
            {spaceName(getSpace(s).name)} / {localTitle(getProject(s).name)}
          </span>
          <ChevronDown size={17} />
        </Button>
      </PageHead>
      <StartHere manager={manager} />
      <div className="easy-columns">
        <section className="easy-links">
          <h2>{tr('Azioni rapide')}</h2>
          <div>
            {shortcuts.map(([Icon, label, handler]) => (
              <Button key={label} onClick={handler}>
                <Icon size={22} />
                <span>{tr(label)}</span>
                <ArrowUpRight size={17} />
              </Button>
            ))}
          </div>
        </section>
        <section className="easy-recents">
          <div className="inline spread">
            <h2>{tr('Recenti')}</h2>
            <Button className="plain small" onClick={() => open('history')}>
              <History size={17} />
              {tr('Cronologia')}
            </Button>
          </div>
          {recent.length ? (
            recent.map(({ id, title, open, time, icon: Icon }) => (
              <Button key={id} className="plain" onClick={open}>
                <Icon size={18} />
                <span>{title}</span>
                <small>{date(time)}</small>
              </Button>
            ))
          ) : (
            <div className="empty-recents">
              <BookOpen size={24} />
              <div>
                <h3>{tr('Un nuovo progetto')}</h3>
                <p>{tr('Le chat e le note di questo progetto appariranno qui.')}</p>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

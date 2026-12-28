import {
  ArrowUpRight,
  BookOpen,
  Box,
  ChevronDown,
  FilePlus2,
  FileText,
  Folder,
  History,
  MessageSquare,
  Boxes,
  Monitor,
  Plug,
  Search,
} from 'lucide-react'
import type {ReactNode} from 'react'
import { Goal } from './launch/Goal'
import { ManagedHome } from './managed'
import { homeStart } from './managed/engineSwitch'
import { MemoryButton } from './model-memory'
import type { Managed } from './managed/useManaged'
import { date, getModel, getProject, getSpace, go, open, selectChat, useStateData } from './client'
import { greet, localTitle, spaceName, tr, userLabel } from './i18n'
import { pickModel } from './Hub'
import { ModelSetup } from './ModelSetup'
import { Button, PageHead } from './ui'
import './easy.css'

function StartHere({manager,advanced}: {manager: Managed;advanced:boolean}) {
  const s = useStateData()
  return <>
    <Goal key={s.project} compact={advanced}/>
    <ManagedHome owner={manager}/>
    {!s.connection?.active && !getModel(s) && !manager.status?.choices.length && <ModelSetup place="home" onImport={pickModel}/>}
  </>
}

export default function EasyHome({manager,advanced=false,children}: {manager: Managed; advanced?:boolean;children?:ReactNode}) {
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
    [Box, 'I miei modelli', 'Trova i file già scaricati', () => go('hub','installed')],
    [Plug, 'Connessioni', 'Collega Basalt o una chiave API', () => go('connections')],
    [Boxes, 'Agenti', 'Scegli un ruolo e assegna un compito', () => go('agents')],
    [Monitor, 'Schermi', 'Guarda uno schermo o passa a un’app', () => go('desktop','screens')],
  ] as const
  return (
    <div className="easy-home start-desk">
      <PageHead
        title={
          s.profile.name === 'Utente' && s.profile.greeting === 'Bentornato'
            ? tr('Benvenuto in EDEN Carbon')
            : greet(s.profile.greeting) + ', ' + userLabel(s.profile.name)
        }
      >
        {!homeStart(s, manager) && <MemoryButton manager={manager} kind="gguf"/>}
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
      <StartHere manager={manager} advanced={advanced} />
      <div className="easy-columns">
        <section className="easy-links">
          <header className="inline spread start-heading"><h2>{tr('Azioni rapide')}</h2>
            {!(s.connection?.managed && s.connection.active && manager.status?.ready) && <Button className="plain small" onClick={()=>go('chat')}><MessageSquare size={16}/>{tr('Apri chat')}</Button>}
          </header>
          <div>
            {shortcuts.map(([Icon, label, detail, handler]) => (
              <Button key={label} label={tr(label)} onClick={handler}>
                <Icon size={22} />
                <span>{tr(label)}<small>{tr(detail)}</small></span>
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
                <Button className="plain small" onClick={()=>go('library','new')}>{tr('Nuova nota')}<ArrowUpRight size={15}/></Button>
              </div>
            </div>
          )}
        </section>
      </div>
      <div className="start-extras">
        <Button className="plain small" onClick={()=>go('chat','attach')}><FilePlus2 size={16}/>{tr('Analizza file')}</Button>
        <Button className="plain small" onClick={()=>go('search')}><Search size={16}/>{tr('Cerca nelle note')}</Button>
        {recent.length>0&&<Button className="plain small" onClick={()=>go('library','new')}><FileText size={16}/>{tr('Nuova nota')}</Button>}
      </div>
      {children}
    </div>
  )
}

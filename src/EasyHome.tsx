import {
  Activity, ChevronDown, ChevronRight, FilePlus2, FileText, Folder, History,
  MessageSquare, Monitor, Plug, Search, SlidersHorizontal,
} from 'lucide-react'
import { Goal } from './launch/Goal'
import { ParticleField } from './hud/ParticleField'
import { DeleteChat } from './chat-layout/DeleteChat'
import { chatCaption, chatPositions, isChatDraft } from './chat-layout/chatTitles'
import { ManagedHome } from './managed'
import { homeStart } from './managed/engineSwitch'
import { controls, defaults } from './managed/logic'
import { MemoryButton } from './model-memory'
import type { Managed } from './managed/useManaged'
import { date, getChat, getModel, getProject, getSpace, go, open, selectChat, useStateData } from './client'
import { greet, localTitle, spaceName, tr, userLabel } from './i18n'
import { pickModel } from './Hub'
import { ModelSetup } from './ModelSetup'
import { parameterTarget } from './model-library/parameterTarget'
import { Button, Mark } from './ui'
import './easy.css'

function RecentWork({ starting, resume }: { starting: boolean; resume: boolean }) {
  const s = useStateData()
  const positions = chatPositions(s.chats)
  const recent = [
    ...s.chats
      .filter(c => c.title !== 'Nuova chat' || isChatDraft(c) || (c.id === s.chat && s.messages.length))
      .map(c => ({
        chat: c,
        key: 'chat-' + c.id,
        title: chatCaption(c, positions.get(c.id)),
        time: c.modified,
        kind: tr('Chat'),
        icon: MessageSquare,
        disabled: starting && c.id !== s.chat,
        open: () => c.id === s.chat ? go('chat') : selectChat(c.id),
      })),
    ...s.notes
      .filter(n => !n.archived)
      .map(n => ({
        chat: undefined,
        key: 'note-' + n.id,
        title: n.title,
        time: n.modified,
        kind: tr('Nota'),
        icon: FileText,
        disabled: false,
        open: () => go('library', n.id),
      })),
  ].sort((a, b) => b.time - a.time).slice(0, 4)
  if (!recent.length) return null
  return (
    <section className="easy-recents" aria-label={tr('Recenti')}>
      <header>
        <h2>{tr('Recenti')}</h2>
        <div className="recent-actions">
          {resume && <Button className="plain small" onClick={() => go('chat')} hint={tr('Apri la chat attiva di questo progetto.')}>
            <MessageSquare size={15} aria-hidden />{tr('Riprendi chat')}
          </Button>}
          <Button className="plain small" onClick={() => open('history')}>
            <History size={15} aria-hidden />{tr('Cronologia')}
          </Button>
        </div>
      </header>
      <ul>
        {recent.map(({ key, title, time, kind, icon: Icon, open, disabled, chat }) => (
          <li key={key} className={chat?'chat-list-item':'recent-note'}>
            <Button className="plain recent-work" disabled={disabled} onClick={open} title={title}
              label={kind + ' · ' + title + ' · ' + date(time)}>
              <Icon size={16} aria-hidden />
              <bdi>{title}</bdi>
              <small>{date(time)}</small>
              <ChevronRight size={14} aria-hidden />
            </Button>
            {chat && <DeleteChat chat={chat} displayTitle={title}/>}
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function EasyHome({ manager, advanced = false }: { manager: Managed; advanced?: boolean }) {
  const s = useStateData()
  const project = spaceName(getSpace(s).name) + ' / ' + localTitle(getProject(s).name)
  const welcome = s.profile.name === 'Utente' && s.profile.greeting === 'Bentornato'
    ? tr('Cosa vuoi fare oggi?')
    : greet(s.profile.greeting) + ', ' + userLabel(s.profile.name)
  const checking = !!s.connection?.pending || (manager.reading && !manager.status)
  const needsSetup = !checking && !s.connection?.active && !getModel(s) && !manager.status?.choices.length
  function parameters() {
    open('settings', {...parameterTarget(s, manager), expanded: true})
  }
  const active = getChat(s)
  const canResume = !!active && !!(s.messages.length || active.draft || active.refs?.length || active.title !== 'Nuova chat')
  const managedChatLink = !manager.stale && manager.status && controls(s, manager.status, defaults(manager.status)).attached
  // Selecting a different chat cancels a start in the native application.
  const starting = manager.action === 'start' || manager.action === 'attach' ||
    (!manager.stale && manager.status?.state === 'starting')
  const releaseByStart = homeStart(s, manager)
  // Keep the stop/recovery controls available if the user switches to Studio
  // while a local engine is running. An idle chat engine is optional there.
  const keepEngine = manager.action || manager.stale || manager.error || s.managedBusy ||
    manager.status?.ready || manager.status?.state !== 'idle'
  const links = [
    [FilePlus2, 'Analizza file', 'Scegli un file da allegare alla chat', () => go('chat', 'attach')],
    [FileText, 'Nuova nota', 'Scrivi una nota nel progetto attuale', () => go('library', 'new')],
    [Monitor, 'Schermi', 'Guarda uno schermo o passa a un’app', () => go('desktop', 'screens')],
    [Plug, 'Connessioni', 'Collega Basalt, un server o un servizio API', () => go('connections')],
  ] as const
  const decorated = s.profile.backdrop !== 'off'
  return (
    <div className="easy-home start-desk">
      <div className="start-context">
        <Button className="plain small project-shortcut" onClick={() => open('chooseProject')}
          aria-haspopup="dialog" hint={tr('Scegli spazio e progetto') + ' · ' + project}>
          <Folder size={16} aria-hidden /><bdi>{project}</bdi><ChevronDown size={14} aria-hidden />
        </Button>
        <div className="start-controls">
          {!releaseByStart && <MemoryButton manager={manager} kind="gguf" />}
          {advanced && <Button className="plain small" onClick={() => go('system')} hint={tr('Risorse di sistema')}>
            <Activity size={16} aria-hidden />{tr('Sistema')}
          </Button>}
          <Button className="plain small" disabled={!!s.connection?.pending}
            onClick={parameters} aria-haspopup="dialog"
            hint={tr('Parametri del progetto')}>
            <SlidersHorizontal size={15} aria-hidden />{tr('Parametri')}
          </Button>
        </div>
      </div>
      <div className="start-stage">
        {decorated && <div className="home-wave"><ParticleField profile={s.profile}/></div>}
        <div className="start-work">
        <h1 className="start-welcome">{!decorated && <Mark size={31}/>}<span>{welcome}</span></h1>
        <Goal key={JSON.stringify([s.profile.id,s.project])} compact={advanced} manager={manager} starting={starting}>
          {chat => <>
            {chat || keepEngine ? <ManagedHome owner={manager} condensed={chat&&!s.connection?.pending&&(!getModel(s)||!!s.connection?.managed)} /> :
              releaseByStart && <MemoryButton manager={manager} kind="gguf" />}
            {chat && needsSetup && <ModelSetup place="home" onImport={pickModel} />}
          </>}
        </Goal>
        <div className="easy-links" role="group" aria-label={tr('Azioni rapide')}>
          {links.map(([Icon, name, hint, action]) => (
            <Button key={name} className="plain small" hint={tr(hint)} onClick={action}>
              <Icon size={15} aria-hidden />{tr(name)}
            </Button>
          ))}
          {advanced && <Button className="plain small" hint={tr('Cerca nel testo, nei titoli e nelle chat…')} onClick={() => go('search')}>
            <Search size={15} aria-hidden />{tr('Cerca nelle note')}
          </Button>}

        </div>
        <RecentWork starting={starting} resume={canResume&&!managedChatLink} />
        </div>
      </div>
    </div>
  )
}

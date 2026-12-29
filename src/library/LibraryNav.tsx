import {ChevronDown,Folder,Notebook,ScrollText,Search} from 'lucide-react'
import {getProject,getSpace,go,open,useStateData} from '../client'
import {tr,localTitle,spaceName} from '../i18n'
import {Button} from '../ui'

type Section = 'library' | 'reports' | 'search'
const destinations = [
  ['library', 'Note', Notebook],
  ['reports', 'Report', ScrollText],
  ['search', 'Ricerca locale', Search],
] as const

export function LibraryNav({mode, blocked = false}: {mode: Section; blocked?: boolean}) {
  const s = useStateData()
  return (
    <nav className="library-nav" aria-label={tr('Documenti del progetto')}>
      <div className="library-destinations">
        {destinations.map(([id, name, Icon]) => (
          <Button
            key={id}
            className="plain"
            aria-current={mode === id ? 'page' : undefined}
            disabled={blocked && mode !== id}
            onClick={() => { if (mode !== id) go(id) }}
          >
            <Icon size={16} aria-hidden />
            {tr(name)}
          </Button>
        ))}
      </div>
      <Button
        className="plain library-project"
        disabled={blocked}
        hint={tr('Scegli spazio e progetto')}
        onClick={() => open('chooseProject')}
      >
        <Folder size={16} aria-hidden />
        <span><bdi>{spaceName(getSpace(s).name)}</bdi> / <bdi>{localTitle(getProject(s).name)}</bdi></span>
        <ChevronDown size={14} aria-hidden />
      </Button>
    </nav>
  )
}

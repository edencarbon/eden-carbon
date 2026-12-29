import { lazy, Suspense, useEffect } from 'react'
import { Image, Clapperboard, Box, Folder, LoaderCircle, Sparkles } from 'lucide-react'
import { tr, localTitle } from './i18n'
import { route, go, getProject, useStateData } from './client'
import { Button } from './ui'
import { releaseStaleTransfer } from './studio/generation/handoff'
import './studio.css'

const images = lazy(() => import('./studio/images'))
const three = lazy(() => import('./studio/three'))
const media = lazy(() => import('./studio/media'))
const generation = lazy(() => import('./studio/generation'))
const tabs = [
  ['generation', 'Genera', Sparkles, generation],
  ['images', 'Modifica immagini', Image, images],
  ['media', 'Modifica video e audio', Clapperboard, media],
  ['three', '3D', Box, three],
] as const


export default function Studio() {
  const state = useStateData()
  const page = route.use()
  const { target } = page
  const project = getProject(state)
  useEffect(() => {
    releaseStaleTransfer()
    return releaseStaleTransfer
  }, [project.id, target, state.paused, state.stopped, state.profile.offline])
  const [selected, , , Editor] = tabs.find(([name]) => name === target) || tabs[0]
  function switchTab(name: typeof tabs[number][0]) {
    if (name !== selected) go('studio', name)
  }
  return (
    <>
      <div className="studio-bar">
        <h1>{tr('Studio creativo')}</h1>
        <div role="group" aria-label={tr('Area di lavoro creativa')} className="studio-views">
          {tabs.map(([name, label, Icon]) => (
            <Button
              className="plain"
              aria-pressed={name === selected}
              key={name}
              onClick={() => switchTab(name)}
            >
              <Icon size={16} aria-hidden />
              <span>{tr(label)}</span>
            </Button>
          ))}
        </div>
        <Button
          className="studio-project plain small"
          onClick={() => go('spaces')}
          title={tr('Progetto attivo') + ' · ' + localTitle(project.name)}
        >
          <Folder size={15} aria-hidden />
          <span>{localTitle(project.name)}</span>
        </Button>
      </div>
      <Suspense
        fallback={
          <div className="splash">
            <LoaderCircle className="spin" />
            {tr('Apertura…')}
          </div>
        }
      >
        <Editor key={project.id + ':' + selected} />
      </Suspense>
    </>
  )
}

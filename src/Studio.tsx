import { lazy, Suspense, useEffect } from 'react'
import { Image, Clapperboard, Box, LoaderCircle, Sparkles } from 'lucide-react'
import { tr, localTitle } from './i18n'
import { confirmAction, route, go, getProject, notify, snapshot, useStateData } from './client'
import { continuity, type StudioExit } from './continuity/session'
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

const warning: Record<StudioExit, string> = {
  draft: 'Cambiare scheda elimina le bozze di immagini e video, inclusi i prompt e le impostazioni.',
  preview: 'Perderai le bozze e l’anteprima. Salva il risultato prima di uscire. Le copie già salvate restano sul PC.',
  inspect: 'La verifica del modello si interromperà e perderai le bozze.',
  run: 'Perderai le bozze e il risultato. Il lavoro potrebbe continuare in ComfyUI.',
  save: 'Perderai le bozze e l’anteprima. Il salvataggio è in corso. Controlla la cartella di destinazione prima di riprovare.',
}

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
    if (name === selected) return
    // Explicit transfers from the preview and trips to Components have
    // their own lifecycle. Only a manual tab click can discard this work.
    const reason = selected === 'generation' && continuity.beforeStudioTab(project.id, page)
    if (!reason) return go('studio', name)
    confirmAction(tr('Uscire da Genera?'), tr(warning[reason]), tr('Scarta ed esci'), () => {
      if (route.get() !== page || snapshot.get()?.project !== project.id) return
      if (continuity.beforeStudioTab(project.id, page) !== reason) {
        notify('Il lavoro è cambiato. Controlla lo stato.')
        return
      }
      go('studio', name)
    })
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
              <Icon size={18} aria-hidden />
              <span>{tr(label)}</span>
            </Button>
          ))}
        </div>
        <Button
          className="studio-project plain small"
          onClick={() => go('spaces')}
          title={tr('Progetto attivo')}
        >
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

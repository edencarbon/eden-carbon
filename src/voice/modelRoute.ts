import { go, open } from '../client'
import { library } from '../model-library/logic'
import { hasChatWeights } from '../ModelSetup'
import type { State } from '../types'

type Destination = 'memory' | 'installed' | 'recommended'
type ModelRoute = { to: Destination; label: string; hint?: string }

// Only help the user find a destination. A transfer or profile registration
// is never evidence that a model is usable. callTarget still decides that.
export function voiceModelRoute(s: State): ModelRoute {
  if (s.managedBusy && !s.connection?.active) return {
    to: 'memory', label: 'Modelli in memoria',
    hint: s.managedInstalled
      ? 'In Gestisci Basalt controlla se puoi ricollegare la chat. Per usare un GGUF, libera prima Basalt da Modelli in memoria.'
      : 'Basalt occupa il motore locale. Prima di usare un GGUF, apri Modelli in memoria e libera Basalt quando è possibile.',
  }
  if (hasChatWeights(s)) return {
    to: 'installed', label: s.connection?.active ? 'Scegli un modello locale' : 'Apri Model Hub',
  }
  if (library(s).some(entry => entry.kind === 'recover')) return {
    to: 'installed', label: 'I miei modelli',
    hint: 'Un GGUF risulta scaricato. Controlla la copia locale in Installati prima di scaricarlo di nuovo.',
  }
  if (!s.restored && !s.personalProfile && s.personalCount) return {
    to: 'installed', label: 'I miei modelli',
    hint: 'Controlla il profilo in Installati. Il modello potrebbe essere nel profilo personale.',
  }
  if (s.profile.offline || s.restored) return {
    to: 'installed', label: 'I miei modelli',
    hint: 'Controlla i file locali in Installati o importa un GGUF dal PC.',
  }
  return { to: 'recommended', label: 'Vedi i consigliati' }
}

export function openVoiceModelRoute(to: Destination) {
  if (to === 'memory') open('modelMemory')
  else go('hub', to)
}

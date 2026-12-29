import { Box, Folder, Import, Plug } from 'lucide-react'
import { go, open, useStateData } from './client'
import { tr, userLabel } from './i18n'
import { engineOf, library } from './model-library/logic'
import { pendingSwitch } from './model-memory/chatSession'
import type { State } from './types'
import { Button } from './ui'

type Props = { place: 'home'; onImport: () => Promise<void> } | { place: 'chat' | 'thread' }

// Audio and vision support files alone can't answer a chat message.
export function hasChatWeights(s: Pick<State, 'models' | 'transfers'>) {
  return s.models.length > 0 || s.transfers.some(t => !!engineOf(t))
}

export function ModelSetup(props: Props) {
  const s = useStateData()
  const profile = s.restored ? 'Copia ripristinata' : s.personalProfile ? 'Profilo personale' : 'Profilo standard'
  const home = props.place === 'home'
  const compact = props.place === 'thread'
  const previous = pendingSwitch(s)
  // The composer already offers to reopen the exact Basalt package. Do not
  // put another setup panel below the last message of an existing thread.
  // Keep the recovery options if the weights or profile have changed.
  if (compact && !s.connection && s.managedInstalled && previous?.managed &&
      s.transfers.some(t => (!previous.model || t.id === previous.model) && engineOf(t) === 'Basalt')) return null
  const installed = hasChatWeights(s)
  const recover = installed ? [] : library(s).filter(entry => entry.kind === 'recover')
  const candidate = recover.length === 1 ? recover[0].id : undefined
  const basalt = !home && !s.connection && s.managedInstalled && !previous?.managed &&
    s.transfers.some(t => engineOf(t) === 'Basalt')
  const elsewhere = !s.restored && !s.personalProfile && !!s.personalCount
  const showHub = !compact && !installed && !recover.length && !elsewhere
  const align = { justifyContent: home ? 'flex-start' : 'center', gap: '.6rem' }
  return (
    <div
      data-model-setup={props.place}
      className={home ? 'goal-setup' : 'column'}
      style={home ? undefined : { gap: '.45rem', maxWidth: '100%' }}
    >
      {recover.length > 0 && <small role="status" data-chat-recover="">
        {tr('Un GGUF risulta scaricato. Controlla la copia locale in Installati prima di scaricarlo di nuovo.')}
      </small>}
      {elsewhere && !installed && !recover.length && <small data-chat-personal="">
        {tr('Se hai scaricato il modello nel profilo personale, cambia profilo.')}
      </small>}
      <div className="actions wrap" style={align}>
        <Button primary className={compact ? 'small' : undefined} data-existing-model="" onClick={() => go('hub', candidate ? 'installed:' + candidate : 'installed')}>
          <Folder size={17} aria-hidden/>{tr(installed ? 'I miei modelli' : 'Ho già un modello')}
        </Button>
        {basalt && <Button className={compact ? 'small' : undefined} data-chat-basalt="" onClick={() => go('connections', 'managed')}>
          {tr('Gestisci Basalt')}
        </Button>}
        {showHub && (
          <Button data-recommended-model="" onClick={() => go('hub', 'recommended')}><Box size={17} aria-hidden/>{tr('Apri Model Hub')}</Button>
        )}
        {home ? (
          <>
            <Button onClick={props.onImport}><Import size={17} aria-hidden/>{tr('Importa GGUF')}</Button>
            <Button className="plain" onClick={() => go('connections', 'api')}><Plug size={17} aria-hidden/>{tr('Collega API')}</Button>
          </>
        ) : !compact && (
          <Button onClick={() => go('connections')}><Plug size={17} aria-hidden/>{tr('Collega servizio')}</Button>
        )}
      </div>
      <div className="inline wrap" style={align}>
        <small className="muted" style={{ overflowWrap: 'anywhere' }}>{tr(profile)} · <bdi>{userLabel(s.profile.name)}</bdi></small>
        {!s.restored && <Button className="small plain" onClick={() => open('profiles')}>{tr('Cambia profilo')}</Button>}
      </div>
    </div>
  )
}

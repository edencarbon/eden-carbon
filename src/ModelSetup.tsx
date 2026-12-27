import { Box, Folder, Import, Plug } from 'lucide-react'
import { go, open, useStateData } from './client'
import { tr, userLabel } from './i18n'
import { library } from './model-library/logic'
import { Button } from './ui'

type Props = { place: 'home'; onImport: () => Promise<void> } | { place: 'chat' | 'thread' }

// Model Hub opens Installed by default if the profile has library entries.
// In that case the first button already leads there.
export function ModelSetup(props: Props) {
  const s = useStateData()
  const profile = s.restored ? 'Copia ripristinata' : s.personalProfile ? 'Profilo personale' : 'Profilo standard'
  const home = props.place === 'home'
  const compact = props.place === 'thread'
  const showHub = !compact && !s.models.length && !library(s).length
  const align = { justifyContent: home ? 'flex-start' : 'center', gap: '.6rem' }
  return (
    <div
      data-model-setup={props.place}
      className={home ? 'goal-setup' : 'column'}
      style={home ? undefined : { gap: '.45rem', maxWidth: '100%' }}
    >
      <div className="actions wrap" style={align}>
        <Button primary className={compact ? 'small' : undefined} data-existing-model="" onClick={() => go('hub', 'installed')}>
          <Folder size={17} aria-hidden/>{tr('Ho già un modello')}
        </Button>
        {showHub && (
          <Button onClick={() => go('hub')}><Box size={17} aria-hidden/>{tr('Apri Model Hub')}</Button>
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

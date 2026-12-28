import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { api, useStateData } from '../client'
import { tr } from '../i18n'
import { Button } from '../ui'
import { useSetup } from '../setup/service'
import { installingRuntime, omniRuntimeState } from './logic'

type Props = { components: () => void; vision?: () => void; disabled?: boolean }
type Check = { scope: string; state: ReturnType<typeof omniRuntimeState> }

// Only mounted for a downloaded detector, never for a generic ONNX file.
// Read local receipts on scope changes. Never poll or retain the inventory.
export function OmniRuntime({ components, vision, disabled }: Props) {
  const { profile, project, chat } = useStateData()
  const installing = installingRuntime(useSetup(), profile.id, 'omnivision')
  const scope = JSON.stringify([profile.id, project, chat, installing])
  const [check, setCheck] = useState<Check>()
  useEffect(() => {
    let live = true
    void api('component.status', { project, chat })
      .then(omniRuntimeState, () => 'unknown' as const)
      .then(state => { if (live) setCheck({ scope, state }) })
    return () => { live = false }
  }, [scope, project, chat])
  if (check?.scope !== scope) return <small role="status">{tr('Verifica in corso…')}</small>
  const { state } = check
  const inspect = state === 'installed' && vision
  const message = state === 'missing' ? 'Modello ONNX scaricato. Il runtime OmniVision-2 non risulta installato in questo profilo.' :
    state === 'unknown' ? 'Modello ONNX scaricato. Impossibile verificare il runtime OmniVision-2.' :
    inspect ? 'Modello ONNX scaricato e runtime OmniVision-2 installato. Visione locale li verificherà insieme.' :
    'Il runtime OmniVision-2 è installato, ma la verifica non è riuscita. Controlla il file ONNX e il runtime.'
  return <>
    <small role="status" data-vision-runtime-state={state}>{tr(message)}</small>
    <Button primary={!!vision} disabled={disabled} data-vision-runtime={inspect ? 'vision' : 'components'}
      onClick={inspect || components}>
      {tr(inspect ? 'Rileva icone e indicatori' : 'Apri OmniVision-2 in Componenti')} <ArrowRight size={17} aria-hidden/>
    </Button>
  </>
}

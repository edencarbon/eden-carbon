import { Download, FolderHeart, Languages, ShieldCheck } from 'lucide-react'
import { needsVoiceCheck } from '../setup/voice-recheck'
import { go, open, useStateData } from '../client'
import { tr } from '../i18n'
import { Button } from '../ui'
import type { Language } from './signal'

export const voiceInventoryError = 'Impossibile verificare le voci locali. Riprova per aggiornare l’elenco.'

type Props = {
  language: Language
  inputMissing: boolean
  // Dictation alone does not need a reader and must not claim one is installed.
  readerMissing?: boolean
  whisperRepair?: 'missing' | 'blocked'
  disabled?: boolean
  onLeave?: () => void
}

export function VoiceCheckHint({ disabled, onLeave }: Pick<Props, 'disabled' | 'onLeave'>) {
  const s = useStateData()
  if (!needsVoiceCheck(s.profile.id)) return null
  return <div className="column voice-setup-options" data-voice-check="">
    <small role="status">{tr('Whisper Turbo e Kokoro non hanno superato la verifica del pacchetto. Controlla i file prima di usarli.')}</small>
    <Button className="small" disabled={disabled || s.stopped || s.paused} data-voice-verify=""
      onClick={() => { onLeave?.(); go('components', 'voice') }}>
      <ShieldCheck size={16} aria-hidden/>{tr('Verifica pacchetto voce')}
    </Button>
  </div>
}

export function VoiceSetup({language, inputMissing, readerMissing, whisperRepair, disabled, onLeave}: Props) {
  const s = useStateData()
  const windowsOnly = language === 'de' && readerMissing
  const light = inputMissing && (!readerMissing || windowsOnly)
  const needsCheck = needsVoiceCheck(s.profile.id)
  const alternate = !needsCheck && !s.restored && (s.personalProfile || !!s.personalCount)
  const showPackage = (packageName: string) => {
    onLeave?.()
    go('components', packageName)
  }
  return <div className="column voice-setup-options" data-voice-options="">
    {alternate && (!windowsOnly || inputMissing) && <div className="inline wrap" data-voice-profile="">
      <small>{tr('Mancano file in questo profilo. Prima di scaricarli, controlla se li hai già in un altro profilo.')}</small>
      <Button className="small plain" disabled={disabled || s.stopped || s.paused}
        onClick={() => { onLeave?.(); open('profiles') }}>
        <FolderHeart size={16} aria-hidden/>{tr('Cambia profilo')}
      </Button>
    </div>}
    {windowsOnly && <>
      <small role="status" data-voice-windows="">
        {tr('Per ascoltare le risposte in tedesco, aggiungi una voce tedesca nelle impostazioni vocali di Windows o cambia lingua.')}
      </small>
      <Button className="small" data-voice-windows-guide="" disabled={disabled}
        onClick={() => showPackage('Necessari')}>
        <Languages size={16} aria-hidden/>{tr('Driver e lingue di Windows')}
      </Button>
    </>}
    {inputMissing && whisperRepair && <small>{tr('Whisper Turbo è sul PC. Controlla il motore prima di scaricare un altro modello.')}</small>}
    {inputMissing && <Button primary={light||!!whisperRepair} className="small" data-voice-light="" disabled={disabled}
      onClick={() => showPackage('whisper')}>
      <Download size={16} aria-hidden/>{tr(whisperRepair?'Controlla il motore Whisper':'Whisper Tiny · dettatura leggera')}
    </Button>}
    {!windowsOnly && !needsCheck && <Button className="small" primary={!light&&!whisperRepair} data-voice-full="" disabled={disabled}
      onClick={() => showPackage('voice')}>
      <Download size={16} aria-hidden/>{tr('Whisper Turbo e Kokoro · pacchetto completo')}
    </Button>}
    {inputMissing && readerMissing === false && !whisperRepair && <small>{tr('Hai già una voce di lettura. Per iniziare basta Whisper Tiny.')}</small>}
  </div>
}

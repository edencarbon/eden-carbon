import { Eye, FileText, Scan, ScanText, Settings2 } from 'lucide-react'
import { useStateData } from '../../client'
import { tr } from '../../i18n'
import { library } from '../../model-library/logic'
import { useInventory } from '../../model-library/checks'
import { Button, Dialog } from '../../ui'

export type VisionAction = 'vision:general' | 'vision:hud' | 'setup' | 'ocr'

// These shortcuts use the existing inventory in the open profile. No engine
// probe, file read or screen capture runs on entering Chat or opening the menu.
// The destination verifies what is actually on disk before accepting any image.
export function ChatVision({ choose }: { choose: (action: VisionAction) => void }) {
  const state = useStateData()
  const entries = library(state, useInventory(state))
  const general = entries.some(entry => entry.vision)
  const hud = entries.some(entry => entry.kind === 'hud' && !entry.missing && !entry.unchecked)
  return <>
    {general && <Button data-chat-vision="general" onClick={() => choose('vision:general')}>
      <Eye aria-hidden/><span>{tr('Descrivi l’immagine')}<small>Qwen3-VL</small></span>
    </Button>}
    {hud && <Button data-chat-vision="hud" onClick={() => choose('vision:hud')}>
      <Scan aria-hidden/><span>{tr('Verifica OmniParser V2')}<small>{tr('Rileva icone e indicatori')} · OmniVision-2</small></span>
    </Button>}
    {/* A complete ONNX transfer cannot prove that the local runtime is installed. */}
    <Button data-chat-vision="setup" onClick={() => choose('setup')}>
      <Settings2 aria-hidden/><span>{tr('Configura Visione locale')}</span>
    </Button>
  </>
}

export function ChatAttachments({ choose, file, close }: {
  choose: (action: VisionAction) => void
  file: () => void
  close: () => void
}) {
  return <Dialog title={tr('Allega file')} onClose={close}
    footer={<Button onClick={close}>{tr('Annulla')}</Button>}>
    <Button className="chat-tool" data-chat-attach="text" onClick={file}>
      <FileText aria-hidden/>{tr('Scegli un file di testo')}
    </Button>
    <h3>{tr('Esamina un’immagine sul PC')}</h3>
    <small>{tr('Rivedi l’immagine prima di analizzarla. Nessuna foto viene allegata alla chat.')}</small>
    <div className="chat-toolbox">
      <ChatVision choose={choose}/>
      <Button data-chat-vision="ocr" onClick={() => choose('ocr')}>
        <ScanText aria-hidden/><span>{tr('Leggi il testo da un’immagine')}<small>Windows OCR</small></span>
      </Button>
    </div>
  </Dialog>
}

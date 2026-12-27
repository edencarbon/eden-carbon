import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { tr } from '../../i18n'
import { Button } from '../../ui'
import { launchPreview } from './archive'

// Only copy the local startup line. Never include a prompt, a file path
// supplied by the user, a remote address or shell text provided by a model.
export function LaunchCopy({port, cpu}: {port: string; cpu: boolean}) {
  const line = launchPreview(port, cpu)
  const [last, remember] = useState<{line: string; success: boolean}>()
  if (!line) return null
  const result = line === last?.line ? last.success : undefined
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      remember({line: value, success: true})
    } catch {
      remember({line: value, success: false})
    }
  }
  return <div className="cpk-controls">
    <Button className="small" onClick={() => copy(line)} data-launch-copy>
      {result ? <Check size={16}/> : <Copy size={16}/>}
      {tr('Copia comando')}
    </Button>
    <small role="status">{result === true ? tr('Copiato') : result === false
      ? tr('Seleziona il comando e premi Ctrl+C.') : ''}</small>
  </div>
}

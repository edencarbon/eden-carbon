import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { api, formatBytes, go, useStateData } from '../client'
import { tr } from '../i18n'
import { Button } from '../ui'
import { RemoveModelButton } from '../model-memory/RemoveModel'
import type { Inventory as Packages } from '../package-state'
import type { Transfer } from '../types'
import { useSetup } from '../setup/service'
import { installingRuntime } from './logic'
import { componentGroup, fileTitle, inspectAudio, partialSpeechHint, type AudioPart } from './component-files'

export function AudioParts({parts}: {parts: AudioPart[]}) {
  const rows = parts.filter(p => p.receipt)
  if (!rows.length) return null
  return <details className="audio-support">
    <summary>{tr('File audio di supporto')} · {rows.length}</summary>
    {rows.map(({code, receipt, issue}) => receipt && <div className="inline spread wrap" key={code} data-audio-file={code}>
      <div>
        <bdi>{fileTitle(receipt.meta)}</bdi>
        <small>{issue ? tr(issue === 'unchecked' ? 'File non controllato' : 'File non raggiungibile') :
          formatBytes(receipt.size)}</small>
        {code === 'whisper' && <small>{tr('Condiviso da Whisper Tiny e Turbo.')}</small>}
      </div>
      {!issue && <RemoveModelButton transfer={receipt}/>}
    </div>)}
  </details>
}

type Result = {scope: string; inv?: Packages}
export function AudioFile({weight, parts}: {weight: Transfer; parts: AudioPart[]}) {
  const {profile, project, chat, transfers} = useStateData()
  const [result, setResult] = useState<Result>()
  const code = weight.meta.code!
  const installing = installingRuntime(useSetup(), profile.id, code)
  const scope = JSON.stringify([profile.id, project, chat, weight.id, weight.updated, installing,
    parts.map(p => [p.code, p.issue, p.receipt?.id, p.receipt?.updated])])
  useEffect(() => {
    // Read local component receipts only. No model or audio device is opened.
    let live = true
    void api<Packages>('component.status', {project, chat}).then(
      inv => { if (live) setResult({scope, inv}) },
      () => { if (live) setResult({scope}) },
    )
    return () => { live = false }
  }, [scope, project, chat])
  const checked = result?.scope === scope
  const inv = checked ? result?.inv : undefined
  const group = componentGroup(code, transfers, inv?.whisperRepair)
  function problem(t: Transfer): AudioPart['issue'] {
    const issue = inv?.packageIssues?.[t.id]
    if (issue && issue.updated === t.updated) return issue.kind === 'missing' ? 'missing' : 'unchecked'
  }
  const visible = parts.map<AudioPart>(part => part.receipt && !part.issue ?
    {...part, issue: problem(part.receipt)} : part)
  const state = !checked ? 'pending' : inspectAudio(weight, visible, inv)
  const ready = state === 'available' || state === 'partial'
  const hint = state === 'pending' ? 'Verifica in corso…' :
    state === 'partial' ? partialSpeechHint :
    state === 'setup' ? 'Il modello è presente. Configura la lettura in Componenti.' :
    state === 'repair' ? 'In Componenti puoi importare la cartella o scaricare solo i file mancanti.' :
    state === 'check' ? 'Controlla i file audio in Componenti prima di usare la voce.' : ''
  return <>
    {hint && <small role="status">{tr(hint)}</small>}
    <div className="actions wrap" data-audio-model={code} data-audio-state={state}>
      {ready && <Button primary onClick={() => go('voice')}>{tr('Voce locale')} <ArrowRight size={17} aria-hidden/></Button>}
      <Button primary={!ready} disabled={!checked} data-audio-setup={checked ? group : undefined} onClick={() => go('components', group)}>
        {tr(state === 'partial' ? 'Ripristina file audio' : 'Apri componenti')} <ArrowRight size={17} aria-hidden/>
      </Button>
    </div>
    {!problem(weight) && <div className="actions wrap model-file-tools component-file-removal">
      <RemoveModelButton transfer={weight}/>
    </div>}
    <AudioParts parts={visible}/>
  </>
}

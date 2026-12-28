import { useMemo, useState, type ReactNode } from 'react'
import { FilePenLine, Split } from 'lucide-react'
import { date, snapshot, useStateData } from '../client'
import { tr } from '../i18n'
import SendDraft from '../routines/SendDraft'
import {actionTargets} from '../routines/handoff'
import type {Run} from '../routines/plan'
import type {Job} from '../types'
import { Button, Dialog, Select } from '../ui'
import {
  agentResult, available, currentResult, flowOptions, flowResult, inspect, sameResult, shown, stepResult,
  type Review, type Slice, type Source,
} from './source'

const choices = ['chat', 'automations', 'image', 'video', 'note'] as const
const agentChoices = [...choices, 'coordinator', ...actionTargets] as const
const stepChoices = ['chat', 'image', 'video', 'coordinator', ...actionTargets] as const
type DraftFlags = { dirty?: boolean }
type Close = DraftFlags & { close: () => void }
type Append = (close: () => void) => ReactNode

function warning(issue: 'sensitive' | 'invalid') {
  return issue === 'sensitive'
    ? tr('Possibili credenziali o caratteri nascosti. Per sicurezza questo risultato non può diventare una bozza.')
    : tr('Testo vuoto o troppo lungo per la revisione.')
}

function Unavailable({ close, message }: Close & { message?: string }) {
  return <Dialog title={tr('Apri come bozza')} onClose={close}
    footer={<Button onClick={close}>{tr('Chiudi')}</Button>}>
    <p role="alert">{message ?? tr('Il risultato non è più disponibile. Riapri la selezione.')}</p>
  </Dialog>
}

function ReadResult({ source, review, close, dirty }: Close & { source: Source; review: Review }) {
  if (!review.ok) return <Unavailable close={close} message={warning(review.issue)} />
  return <ChoosePart source={source} parts={review.parts} close={close} dirty={dirty} />
}

function ChoosePart({ source, parts, close, dirty }: Close & { source: Source; parts: Slice[] }) {
  const [index, select] = useState(-1)
  const [confirmed, choose] = useState(false)
  const part = parts.length === 1 ? parts[0] : parts[index]
  const text = part ? shown(source, part) : ''
  if (part && (parts.length === 1 || confirmed)) {
    // SendDraft owns editing, manual selection, destination limits, consent,
    // credential detection after edits, and the final project check.
    const targets = source.kind==='step' ? stepChoices : source.kind==='agent' ? agentChoices : choices
    return <SendDraft project={source.project} text={text} choices={targets} untrusted dirty={dirty} close={close}
      validateSource={()=>currentResult(snapshot.get(),source)} />
  }
  const label = tr('Scegli un blocco di testo')
  return <Dialog wide title={label} onClose={close} footer={<>
    <Button onClick={close}>{tr('Annulla')}</Button>
    <Button primary disabled={!part || !text.trim()} onClick={() => {
      if (part && text.trim() && available(snapshot.get(), source)) choose(true)
    }}>{tr('Rivedi questo blocco')}</Button>
  </>}>
    <p>{tr('Il risultato supera 128 KiB. Scegli un blocco e controllalo. Solo il blocco scelto passerà alla bozza modificabile.')}</p>
    <Select label={label} value={String(index)} onChange={value => select(Number(value))}
      items={[['-1', label], ...parts.map((_, n): [string, string] => [
        String(n), tr('Blocco {index} di {count}', { index: n + 1, count: parts.length }),
      ])]} />
    {part && <textarea aria-label={tr('Anteprima del blocco')} readOnly dir="auto"
      rows={9} spellCheck={false} autoComplete="off" value={text} />}
  </Dialog>
}

function Actions({ source, append, dirty }: DraftFlags & { source: Source; append?: Append }) {
  const [active, open] = useState<{ source: Source; current: boolean }>()
  const close = () => open(undefined)
  const useCurrent = source.kind === 'mcp' && append
  // Preflight the MCP quick action too. Defer the potentially larger flow
  // report until a user requests it. No body is scanned in a list of jobs.
  const ready = source.kind === 'mcp' || !!active
  const review = useMemo(() => ready ? inspect(source) : null,
    [ready, source.kind, source.text, source.project, source.id, source.revision])
  if (active && !sameResult(active.source, source)) return <Unavailable close={close} />
  if (review && !review.ok) {
    return active ? <Unavailable close={close} message={warning(review.issue)} /> :
      <small role="alert">{warning(review.issue)}</small>
  }
  const quick = useCurrent && review?.parts.length === 1
  function start(current: boolean) {
    const state = snapshot.get()
    if (!currentResult(state,source)) return
    open({ source, current })
  }
  return <>
    {quick && <Button onClick={() => start(true)} data-mcp-draft="">
      <FilePenLine size={17} />{tr('Aggiungi alla bozza')}
    </Button>}
    <Button className={source.kind === 'plugin' ? 'small' : ''} data-toolbridge={source.kind}
      onClick={() => start(false)} aria-haspopup="dialog">
      <Split size={17} aria-hidden="true" />{tr('Apri come bozza')}
    </Button>
    {active && review && (active.current && quick && append
      ? append(close)
      : <ReadResult source={active.source} review={review} close={close} dirty={dirty} />)}
  </>
}

// Keeping the active dialog below the eligibility gate discards its local
// edits as soon as the source, project or effective permission goes away.
export function ToolBridge({ source, append, dirty }: DraftFlags & { source: Source | null; append?: Append }) {
  const s = useStateData()
  return source && available(s, source) ? <Actions source={source} append={append} dirty={dirty} /> : null
}

export function AgentDraft({project,job,output}:{project:string; job:Job; output:string}) {
  return <ToolBridge source={agentResult(project,job,output)}/>
}

export function StepDraft({run,index,dirty,disabled}:{
  run:Run; index:number; dirty:boolean; disabled:boolean
}) {
  return <ToolBridge source={disabled ? null : stepResult(run,index)} dirty={dirty}/>
}

export function FlowDraft({ id, output }: { id: string; output: string }) {
  const s = useStateData()
  return <ToolBridge source={flowResult(s, id, output)} />
}

function Picker({ close }: Close) {
  const s = useStateData()
  const options = useMemo(() => flowOptions(s), [s.project, s.jobs, s.notes, s.chats])
  const [selected, pick] = useState('')
  const [opened, open] = useState<Source>()
  const [stale, invalidate] = useState(false)
  const review = useMemo(() => opened ? inspect(opened) : null, [opened])
  if (stale) return <Unavailable close={close} />
  if (opened && review) {
    if (!sameResult(opened, flowResult(s, opened.id))) return <Unavailable close={close} />
    return <ReadResult source={opened} review={review} close={close} />
  }
  const selectedJob = options.find(job => job.id === selected)
  function view() {
    const state = snapshot.get()
    const source = selectedJob && flowResult(s, selectedJob.id)
    if (!source || !state || !available(state, source) || !sameResult(source, flowResult(state, source.id))) {
      invalidate(true)
      return
    }
    open(source)
  }
  const label = tr('Scegli un risultato del progetto')
  return <Dialog title={tr('Risultati dei flussi')} onClose={close} footer={<>
    <Button onClick={close}>{tr('Annulla')}</Button>
    <Button primary disabled={!selectedJob} onClick={view}>{tr('Apri come bozza')}</Button>
  </>}>
    {options.length ? <>
      <p>{tr('Scegli un’esecuzione recente già salvata. Vedrai la risposta originale del flusso. Le modifiche successive alla nota o alla chat restano separate.')}</p>
      <Select label={label} value={selectedJob?.id ?? ''} onChange={pick}
        items={[['', label], ...options.map((job, i): [string, string] => [
          job.id, [i + 1, job.title, date(job.modified), tr(job.destination)].filter(Boolean).join(' · '),
        ])]} />
    </> : <p>{tr('Nessun flusso recente con un risultato salvato e disponibile in questo progetto.')}</p>}
  </Dialog>
}

export function FlowResults({ project, close }: Close & { project: string }) {
  const s = useStateData()
  return s.project !== project || s.stopped || s.paused
    ? <Unavailable close={close} /> : <Picker close={close} />
}

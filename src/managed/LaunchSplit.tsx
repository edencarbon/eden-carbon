import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Play } from 'lucide-react'
import { kilo, useStateData } from '../client'
import { regional, tr } from '../i18n'
import { Button, Select } from '../ui'
import { contextsFor, controls, levels, memory, type Options, type Reasoning, type Status } from './logic'
import './launch-split.css'

type Props = {
  status: Status
  options: Options
  disabled?: boolean
  primary?: boolean
  describedBy?: string
  onStart: (next: Options) => void
  onChange?: (next: Options) => void
  compact?: boolean
  picker?: boolean
}

const effort = { none: 'Basso', medium: 'Medio', high: 'Livello alto' }
const tokens = (n: number) => tr('{count} token', { count: kilo(n) })
const mib = (n: number) => n.toLocaleString(regional()) + ' MiB'

export function LaunchSplit({ status, options, disabled, primary = true, describedBy,
  onStart, onChange, compact = false, picker = false }: Props) {
  const s = useStateData()
  const panel = useId()
  const root = useRef<HTMLDivElement>(null)
  const [draft, edit] = useState<Options>()
  const model = status.choices.find(item => item.id === options.id)
  const open = !!draft
  const next = draft ?? options
  const valid = controls(s, status, next).valid
  const estimate = draft && model?.hybrid ? memory(status, draft) : undefined
  const title = picker ? tr('Carica') : tr('Avvia e collega Basalt')
  const settings = tr('Opzioni di avvio di Basalt')
  const context = tr('{count} token', { count: next.context.toLocaleString(regional()) })

  // Only an explicit confirmation can change the caller's selection. Do
  // not reuse a draft after a model switch or a change in the main form.
  useLayoutEffect(() => {
    edit(undefined)
  }, [s.profile.id, s.project, options.id, options.context, options.reasoning, options.parallel, model?.hybrid])
  useLayoutEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLSelectElement>('[data-launch-context] select')?.focus({ preventScroll: true })
    root.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }, [open])
  function cancel() {
    edit(undefined)
    root.current?.querySelector<HTMLButtonElement>('.launch-split-actions [aria-expanded]')?.focus({ preventScroll: true })
  }
  function confirm() {
    if (!draft || disabled || !valid || draft.id !== options.id) return
    edit(undefined)
    onChange?.(draft)
    return onStart(draft)
  }

  return <div className="launch-split" ref={root} data-picker={picker || undefined}
    data-compact={compact || undefined} data-open={open || undefined}
    onKeyDown={e => {
      if (!draft || e.defaultPrevented || e.nativeEvent.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) cancel()
      }
      // The picker is already a dialog form. Editing a number must never
      // submit it or start an engine.
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault()
    }}>
    <div className="launch-split-actions">
      <Button data-managed={picker ? 'picker-start' : 'start'} primary={primary} disabled={disabled || open || !valid}
        label={picker ? [title, model?.name, tokens(next.context)].filter(Boolean).join(' · ') : title}
        aria-description={context} aria-describedby={describedBy} hint={title + ' · ' + context}
        onClick={() => onStart(options)}>
        <Play size={16} aria-hidden /><span>{title}</span>
        <span className="launch-split-count" aria-hidden>{kilo(next.context)}</span>
      </Button>
      <Button data-managed={picker ? 'picker-launch-options' : 'launch-options'} primary={primary}
        label={picker && model ? settings + ' · ' + model.name : settings}
        disabled={!open && (disabled || !model)} aria-expanded={open} aria-controls={open ? panel : undefined}
        onClick={() => open ? cancel() : edit({ ...options })}>
        <ChevronDown size={17} aria-hidden />
      </Button>
    </div>
    {draft && model && <div className="launch-split-options" id={panel} role="group" aria-label={settings}>
      <div className="launch-split-fields">
        <div data-launch-context="">
          <span>{tr('Token all’avvio')}</span>
          <Select label={tr('Token all’avvio')} disabled={disabled} value={String(draft.context)}
            items={contextsFor(model).map(n => [String(n), tokens(n)] as [string, string])}
            onChange={value => edit({ ...draft, context: Number(value) })} />
        </div>
        <div data-launch-reasoning="">
          <span>{tr('Ragionamento')}</span>
          <Select label={tr('Ragionamento')} disabled={disabled} value={draft.reasoning}
            items={levels.filter(level => !model.hybrid || level !== 'medium')
              .map(level => [level, tr(effort[level])] as [string, string])}
            onChange={value => edit({ ...draft, reasoning: value as Reasoning })} />
        </div>
        {!model.hybrid && <label>
          {tr('Richieste simultanee')}
          <input type="number" data-launch-parallel="" min={1} max={64} step={1} inputMode="numeric"
            disabled={disabled} aria-invalid={!valid} value={draft.parallel || ''}
            onChange={e => edit({ ...draft, parallel: Number(e.currentTarget.value) })} />
        </label>}
      </div>
      {!model.hybrid && !valid && <small role="alert">{tr('Scegli un numero intero da 1 a 64.')}</small>}
      {model.hybrid && estimate?.requiredMiB !== undefined && <small role="status" data-launch-memory="">
        {tr('Soglie di avvio con riserva · VRAM {vram} · RAM {ram}', {
          vram: mib(estimate.requiredMiB), ram: mib(model.hostRequiredMiB),
        })}
      </small>}
      <div className="launch-split-footer">
        <Button data-launch-cancel="" className="plain" onClick={cancel}>{tr('Annulla')}</Button>
        <Button data-launch-start="" primary disabled={disabled || !valid} aria-describedby={describedBy} onClick={confirm}>
          <Play size={15} aria-hidden />{tr('Carica con {count} token', { count: kilo(draft.context) })}
        </Button>
      </div>
    </div>}
  </div>
}

import { Check } from 'lucide-react'
import { useId, useState } from 'react'
import { change, current, useStateData, fail } from './client'
import { tr } from './i18n'
import { Button } from './ui'
import { queueDisplayChange } from './ViewControls'

const options = [
  ['simple', 'Essenziale', 'Meno comandi sotto le risposte. Apri Strumenti per le sezioni aggiuntive.'],
  ['advanced', 'Avanzata', 'Consulta i dati delle risposte e delega attività agli agenti dalla chat.'],
] as const

type Mode = (typeof options)[number][0]

export function ModeSwitch({ explain = false, onSelect }: { explain?: boolean; onSelect?: (mode: Mode) => Promise<void> }) {
  const s = useStateData(),
    hard = s.profile.mode === 'advanced'
  const [pending, setPending] = useState(0)
  const hintId = useId()
  async function select(mode: Mode) {
    // Both switches share the profile queue. A click on the still-active
    // choice can reverse an earlier click whose write has not finished yet.
    setPending(count => count + 1)
    try {
      if (onSelect) await onSelect(mode)
      else await queueDisplayChange(async () => {
        const profile = current().profile
        if (profile.id === s.profile.id && profile.mode !== mode)
          await change('profile', { value: { ...profile, mode } })
      })
    } finally {
      setPending(count => count - 1)
    }
  }
  return (
    <div className={explain ? 'mode-field' : 'mode-compact'}>
      <div className="mode-switch" role="group" aria-label={tr('Modalità interfaccia')}
        aria-describedby={explain ? hintId : undefined} aria-busy={pending > 0 || undefined}>
        {options.map(([value, name, hint]) => {
          const selected = (value === 'advanced') === hard
          return (
            <Button
              key={value}
              className="plain"
              aria-pressed={selected}
              hint={tr(hint)}
              onClick={() => {
                void select(value).catch(fail)
              }}
            >
              {selected && <Check size={15} strokeWidth={2.6} aria-hidden="true" />}
              <span>{tr(name)}</span>
            </Button>
          )
        })}
      </div>
      {explain && <small id={hintId} aria-live="polite">{tr(options[hard ? 1 : 0][2])}</small>}
    </div>
  )
}

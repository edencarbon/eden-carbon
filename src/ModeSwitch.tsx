import { Check } from 'lucide-react'
import { useState } from 'react'
import { change, current, useStateData, fail } from './client'
import { tr } from './i18n'
import { Button } from './ui'
import { queueDisplayChange } from './ViewControls'

const options = [
  ['simple', 'Essenziale', 'In chat i parametri sono raccolti. Apri Altro per trovare le altre sezioni.'],
  ['advanced', 'Avanzata', 'Se c’è spazio, la chat mostra più parametri. Trovi Sistema in Altro.'],
] as const

type Mode = (typeof options)[number][0]

export function ModeSwitch({ explain = false, onSelect }: { explain?: boolean; onSelect?: (mode: Mode) => Promise<void> }) {
  const s = useStateData(),
    hard = s.profile.mode === 'advanced'
  const [busy, setBusy] = useState(false)
  async function select(mode: Mode) {
    if (busy || current().profile.mode === mode) return
    setBusy(true)
    try {
      if (onSelect) await onSelect(mode)
      else await queueDisplayChange(async () => {
        const profile = current().profile
        if (profile.id === s.profile.id && profile.mode !== mode)
          await change('profile', { value: { ...profile, mode } })
      })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={explain ? 'mode-field' : 'mode-compact'}>
      <div className="mode-switch" role="group" aria-label={tr('Modalità interfaccia')}>
        {options.map(([value, name, hint]) => {
          const selected = (value === 'advanced') === hard
          return (
            <Button
              key={value}
              className="plain"
              aria-pressed={selected}
              aria-disabled={busy}
              hint={tr(hint)}
              onClick={() => {
                void select(value).catch(fail)
              }}
            >
              {selected && <Check size={15} strokeWidth={2.6} />}
              <span>{tr(name)}</span>
            </Button>
          )
        })}
      </div>
      {explain && <small>{tr(options[hard ? 1 : 0][2])}</small>}
    </div>
  )
}

import { useId, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { accents, accentId, type Accent } from './accent'
import { fail } from './client'
import { tr } from './i18n'

type Props = {
  value?: Accent
  onChange: (choice: Accent) => Promise<void>
}

// Native radios preserve the single tab stop and arrow-key navigation. Keep
// selection responsive while the serialized preference writes catch up.
export default function AccentPicker({ value, onChange }: Props) {
  const name = useId()
  const [pending, setPending] = useState<Accent>()
  const latest = useRef(0)
  const selected = pending ?? accentId(value)

  async function choose(id: Accent) {
    if (id === selected) return
    const order = ++latest.current
    setPending(id)
    try {
      await onChange(id)
    } catch (error) {
      if (latest.current === order) fail(error)
    } finally {
      if (latest.current === order) setPending(undefined)
    }
  }

  return <fieldset className="accent-picker" aria-busy={pending !== undefined || undefined}>
    <legend>{tr('Colore in evidenza')}</legend>
    <div className="accent-strip">
      {accents.map(([id, label]) => <label key={id} className="accent-choice" data-swatch={id}>
        <input type="radio" name={name} value={id} checked={selected === id} onChange={() => void choose(id)} />
        <span className="accent-chip">
          <span className="accent-dot" aria-hidden="true">
            {selected === id && <Check size={14} strokeWidth={3} />}
          </span>
          <span className="accent-name">{tr(label)}</span>
        </span>
      </label>)}
    </div>
  </fieldset>
}

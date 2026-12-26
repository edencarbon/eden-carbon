import { Plus, Search, Trash2 } from 'lucide-react'
import { confirmAction } from '../client'
import { languages, language, tr } from '../i18n'
import { Button, Select } from '../ui'
import { step } from './plan'
import type { Draft, Step } from './plan'

export function Outline({ draft, patch, prepare, disabled }: {
  draft: Draft
  patch: (values: Partial<Pick<Draft, 'question' | 'steps'>>) => void
  prepare: (terms: string, language: string) => void
  disabled: boolean
}) {
  const { question, steps } = draft
  const edit = (index: number, patchStep: Partial<Step>) =>
    patch({ steps: steps.map((s, i) => i === index ? { ...s, ...patchStep } : s) })
  function remove(index: number) {
    const omit = () => patch({ steps: steps.filter((_, i) => i !== index) })
    if (!steps[index].terms.trim() && !steps[index].aim.trim()) return omit()
    confirmAction(tr('Rimuovi passaggio'), steps[index].aim || steps[index].terms, tr('Rimuovi'), omit)
  }
  return <div className="dr-stack">
    <label>{tr('Domanda')}
      <textarea rows={2} maxLength={1200} value={question} dir="auto"
        placeholder={tr('Che cosa vuoi verificare?')} onChange={e => patch({ question: e.target.value })}/>
    </label>
    <div className="dr-line">
      <h3>{tr('Passaggi')} · {steps.filter(s => s.done).length}/{steps.length}</h3>
      <Button className="small" onClick={() => patch({ steps: [...steps, step(language())] })}>
        <Plus size={16}/> {tr('Aggiungi passaggio')}
      </Button>
    </div>
    <small>{tr('Usa solo termini pubblici. Puoi copiarli nel campo di ricerca web prima di confermare ogni invio.')}</small>
    {steps.map((s, i) => <div key={i} className="dr-step">
      <label className="dr-check">
        <input type="checkbox" checked={s.done} onChange={e => edit(i, { done: e.target.checked })}
          aria-label={tr('Passaggio completato · {n}', { n: i + 1 })} />
        {String(i + 1).padStart(2, '0')}
      </label>
      <div className="dr-step-fields">
        <input value={s.aim} maxLength={300} dir="auto" aria-label={tr('Obiettivo del passaggio · {n}', { n: i + 1 })}
          placeholder={tr('Che cosa vuoi verificare?')} onChange={e => edit(i, { aim: e.target.value })}/>
        <div className="dr-fill">
          <input value={s.terms} maxLength={180} spellCheck={false} autoComplete="off" dir="auto"
            aria-label={tr('Termini di ricerca pubblici') + ' ' + (i + 1)} placeholder={tr('Termini di ricerca pubblici')}
            onChange={e => edit(i, { terms: e.target.value })}/>
          <Select value={s.language} label={tr('Lingua Wikipedia') + ' ' + (i + 1)}
            items={languages.map(([k, name]) => [k, name])} onChange={v => edit(i, { language: v })}/>
          <Button className="small" disabled={disabled || s.terms.trim().length < 2}
            onClick={() => prepare(s.terms.trim(), s.language)}>
            <Search size={16}/>{tr('Prepara ricerca')}
          </Button>
        </div>
      </div>
      <Button className="icon plain" label={tr('Rimuovi passaggio') + ' ' + (i + 1)} onClick={() => remove(i)}>
        <Trash2 size={16}/>
      </Button>
    </div>)}
  </div>
}

import { regional, tr } from '../i18n'
import { Button, Row } from '../ui'
import { maxTeamBudget, validBudget } from './plan'
import type { TeamUsage } from './plan'

type Field = {
  value?: number; minimum: number; started: boolean; initial: number
  disabled: boolean; update: (value: number) => void
}

const number = (n: number) => n.toLocaleString(regional())

export function BudgetField({value, minimum, started, initial, disabled, update}: Field) {
  if (value === undefined) return started
    ? <small>{tr('Questa squadra applica solo i limiti per incarico. Crea una copia per impostare un budget condiviso.')}</small>
    : <div><Button disabled={disabled} onClick={() => update(initial)}>{tr('Imposta budget condiviso')}</Button></div>
  const valid = validBudget(value, minimum)
  return <div className="team-fields">
    <label>{tr('Budget di squadra in token')}
      <input type="text" inputMode="numeric" disabled={disabled} maxLength={9}
        aria-invalid={!valid} value={value || ''} onChange={event => {
          const digits = event.currentTarget.value
          if (/^\d{0,9}$/.test(digits)) update(Number(digits))
        }}/>
    </label>
    <div className="list">
      <small>{tr('Il totale comprende domande, risposte e tentativi di tutti gli incarichi. Ogni incarico mantiene il proprio limite.')}</small>
      {started && <small>{tr('Dopo il primo avvio puoi solo aumentare il totale. Nessun lavoro riparte da solo.')}</small>}
      {!valid && <small role="alert">{tr('Inserisci un valore intero da {min} a {max}.', {
        min: number(minimum), max: number(maxTeamBudget)
      })}</small>}
    </div>
  </div>
}

export function BudgetSummary({usage, output, edit}: {
  usage?: TeamUsage | null; output: number; edit: () => void
}) {
  if (!usage) return <small>{tr('Squadra senza budget condiviso. Restano attivi i limiti per incarico.')}</small>
  return <div className="list">
    <div className="inline wrap spread">
      <strong>{tr('Budget di squadra · {left} token disponibili su {max}', {
        left: number(usage.remaining), max: number(usage.limit)
      })}</strong>
      {usage.limit < maxTeamBudget && <Button className="small" onClick={edit}>{tr('Aumenta budget')}</Button>}
    </div>
    {usage.remaining <= output
      ? <small className="callout" role="status">{tr('Budget di squadra insufficiente. Attendi gli altri lavori o aumenta il budget.')}</small>
      : usage.warning && <small role="status">{tr('Almeno l’80% del budget è utilizzato o riservato.')}</small>}
    <details className="team-settings">
      <summary>{tr('Misurati {used} · Prenotati {reserved} · Trattenuti {held}', {
        used: number(usage.used), reserved: number(usage.reserved), held: number(usage.withheld)
      })}</summary>
      <div className="rows">
        <Row label={tr('Token in ingresso')}>{number(usage.input)}</Row>
        <Row label={tr('Token in uscita')}>{number(usage.output)}</Row>
      </div>
      <small>{tr('I token prenotati coprono i lavori in coda e in corso. Se il conteggio finale manca o non coincide, la differenza resta trattenuta.')}</small>
    </details>
  </div>
}

import { modelNames } from '../model-library/labels'
import {useId, useMemo, useState} from 'react'
import {telemetry, useStateData} from '../client'
import {regional, tr} from '../i18n'
import type {DeviceList} from '../types'
import {compareSeries, displayed, matchesSelection, projectHistory} from './history'
import type {Metric, Series} from './history'
import './history.css'

function Exclusions({excluded}: Pick<ReturnType<typeof projectHistory>, 'excluded'>) {
  const {incomplete, missingHardware, duplicate} = excluded
  const count = incomplete + missingHardware + duplicate
  if (!count) return null
  return <details>
    <summary>{tr('Esecuzioni escluse · {count}',{count})}</summary>
    <ul className="bv-reasons">
      {incomplete > 0 && <li>{tr('Interrotte, incomplete o con campioni non verificabili · {count}',{count:incomplete})}</li>}
      {missingHardware > 0 && <li>{tr('Dati hardware o driver mancanti · {count}',{count:missingHardware})}</li>}
      {duplicate > 0 && <li>{tr('ID o orari di completamento duplicati · {count}',{count:duplicate})}</li>}
    </ul>
  </details>
}

function Measurements({group,metric}: {group: Series, metric: Metric}) {
  const [open, setOpen] = useState(false)
  const {rows,higher,leader,wins,enough} = compareSeries(group,metric)
  const count = group.sessions.length
  const number = new Intl.NumberFormat(regional(),{maximumFractionDigits:2})
  const unit = higher ? tr('Token/s') : 'ms'
  const value = (n: number) => number.format(n) + ' ' + unit
  const max = Math.max(...rows.map(row => row.value))
  const label = metric === 'tps' ? tr('Token/s') : metric === 'ttft' ? tr('Primo token') : tr('Tempo per 64 token')
  const date = new Intl.DateTimeFormat(regional(),{dateStyle:'medium',timeStyle:'medium'})
  return <>
    <div className="bv-summary" role="status" aria-label={label} aria-atomic="true">
      <div>
        <span className="muted">{tr('Esecuzioni a parità di configurazione · {count}',{count})}</span>
        <strong>{leader
          ? tr('In testa nello storico · {device}',{device:leader.id})
          : enough ? tr('Parità sulla mediana') : tr('Confronto storico in attesa')}</strong>
      </div>
      <div>
        {leader && <strong>{value(leader.value)}</strong>}
        <span>{leader ? tr('Vittorie senza pari merito · {wins} su {count}',{wins,count})
          : enough ? tr('Le migliori mediane coincidono alla precisione mostrata.')
          : tr('Servono due esecuzioni complete con almeno due dispositivi nello stesso ordine.')}</span>
      </div>
    </div>
    <div>
      <p className="bv-guide">
        <strong>{label}</strong>
        <span className="muted">{higher ? tr('Più alto è meglio') : tr('Più basso è meglio')}</span>
      </p>
      <ul className="bv-bars" aria-label={label}>
        {rows.map(row => <li key={row.id}>
          <strong>{row.id}</strong>
          <span className="bv-track" aria-hidden="true">
            <span style={{width:(max > 0 ? 100*row.value/max : 0)+'%'}}/>
          </span>
          <strong>{value(row.value)}</strong>
          {count > 1 && <span className="muted">{tr('Min–max · {range}',{
            range:number.format(row.min)+'–'+value(row.max),
          })}</span>}
        </li>)}
      </ul>
    </div>
    <p className="muted">{tr('Ogni barra mostra la mediana delle singole esecuzioni. Ogni esecuzione comprende tre risposte da 64 token dopo il riscaldamento. Il carico del PC può variare.')}</p>
    <details onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>{tr('Mediane per esecuzione')}</summary>
      {open && <div className="bv-scroll" role="region" aria-label={tr('Mediane per esecuzione')} tabIndex={0}>
        <table>
          <caption>{higher ? label : label+' · '+unit}</caption>
          <thead><tr>
            <th scope="col">{tr('Fine della prova')}</th>
            {group.sessions[0].rows.map(row => <th key={row.id} scope="col">{row.id}</th>)}
          </tr></thead>
          <tbody>{group.sessions.map(session => <tr key={session.id}>
            <th scope="row"><time dateTime={new Date(session.at).toISOString()}>{date.format(session.at)}</time></th>
            {session.rows.map(row => <td key={row.id}>{number.format(displayed(metric,row[metric]))}</td>)}
          </tr>)}</tbody>
        </table>
      </div>}
    </details>
  </>
}

export default function BenchHistory({data}: {data: DeviceList}) {
  const s = useStateData(), title = useId()
  const [reference, choose] = useState('')
  const [metric, setMetric] = useState<Metric>('elapsed')
  const {series, total, excluded} = useMemo(() => projectHistory(s.jobs), [s.jobs])
  if (!total) return null
  const threads = telemetry.get().at(-1)?.threads
  const matches = (group: Series) => matchesSelection(group,s.settings,data,threads)
  const comparable = (group: Series) => group.sessions.length > 1 && group.sessions[0].rows.length > 1
  const active = series.filter(matches)
  const group = series.find(g => g.sessions.some(session => session.id === reference))
    ?? active.find(comparable) ?? active[0] ?? series.find(comparable) ?? series[0]
  const names = modelNames(s.models)
  const name = (g: Series) => names.get(g.model) || g.model.slice(0,12)
  const context = (g: Series) => tr('Contesto · {size}',{size:g.context.toLocaleString(regional())})
  const date = new Intl.DateTimeFormat(regional(),{dateStyle:'short',timeStyle:'medium'})
  const separate = series.reduce((n,g) => g === group ? n : n + g.sessions.length, 0)
  return <article className="panel column bv" aria-labelledby={title}>
    <h2 id={title}>{tr('Storico locale GGUF')}</h2>
    <p className="muted">{tr('Dalle attività recenti del progetto. Ogni configurazione ha una serie distinta. La scelta automatica del motore resta invariata.')}</p>
    {!group && <p className="bv-notice">{tr('Le prove recenti non contengono una serie completa e verificabile.')}</p>}
    {group && <>
      <div className="bv-controls">
        <label>{tr('Serie di misure')}
          <select value={group.sessions[0].id} onChange={e => choose(e.target.value)}>
            {series.map(g => <option key={g.sessions[0].id} value={g.sessions[0].id}>
              ×{g.sessions.length} · {date.format(g.sessions[0].at)} · {name(g)} · {context(g)} · {tr('Thread · {count}',{count:g.threads})} · {g.sessions[0].rows.map(row => row.id).join(' / ')}
            </option>)}
          </select>
        </label>
        <label>{tr('Metrica')}
          <select value={metric} onChange={e => setMetric(e.target.value as Metric)}>
            <option value="elapsed">{tr('Tempo per 64 token')}</option>
            <option value="ttft">{tr('Primo token')}</option>
            <option value="tps">{tr('Token/s')}</option>
          </select>
        </label>
      </div>
      <p><strong>{name(group)}</strong> · {context(group)} · {tr('Thread · {count}',{count:group.threads})} · {group.engine}</p>
      {separate > 0 && <p className="muted">{tr('Misure tenute separate perché la configurazione è diversa · {count}',{count:separate})}</p>}
      {!matches(group) && <p className="bv-notice">{tr('Questa serie usa un modello, un profilo o dispositivi diversi da quelli rilevati ora.')}</p>}
      <Measurements group={group} metric={metric}/>
      <details>
        <summary>{tr('Hardware e criteri di confronto')}</summary>
        <p>{group.hardware.cpu} · {tr('Processori logici · {count}',{count:group.hardware.logicalCores})} · RAM {(group.hardware.ram/2**30).toLocaleString(regional(),{maximumFractionDigits:2})} GiB</p>
        <p>{group.hardware.os} · EDEN {group.hardware.app} · {tr('Token della richiesta · {count}',{count:group.input})}</p>
        {group.hardware.adapters.map(card => <p key={card.index}>{card.name} · {tr('Driver {version}',{version:card.driver!})}</p>)}
        <p>SHA-256 · <code>{group.model}</code></p>
        <p>{tr('Confrontiamo lo stesso file, le stesse versioni, hardware e driver, contesto, thread, ordine dei dispositivi, richiesta e conteggi esatti dei token.')}</p>
        <p>{tr('Gli ID identificano i motori di calcolo. Con più GPU lo storico non certifica quale scheda fisica abbia eseguito ogni prova.')}</p>
      </details>
    </>}
    <Exclusions excluded={excluded}/>
  </article>
}

import { regional, tr } from '../i18n'
import type { BasaltInfo } from '../model-library/ModelFacts'
import type { ServiceConnection, Settings } from '../types'

const tokens = (n: number) => tr('{count} token', {count:n.toLocaleString(regional())})

export function ContextSummary({link, planned, modelMaximum, settings}: {
  link?: ServiceConnection | null
  planned?: BasaltInfo | false
  modelMaximum?: number
  settings: Settings
}) {
  const managed = link?.managed && link.engine === 'Basalt' && !link.cloud
  const loaded = managed ? link.residentContext : planned ? planned.residentContext : undefined
  if (!managed && !planned) return null
  const cap = planned ? planned.modelContext ?? planned.contextLimit : modelMaximum
  const {context,limit} = settings
  const valid = loaded && Number.isSafeInteger(context) && context >= 512 && context <= loaded &&
    Number.isSafeInteger(limit) && limit >= 1 && limit <= 16384 && context >= limit + 128

  return <section className="context-summary" data-context-summary="">
    {!!loaded && <div>
      <span>{tr('Contesto caricato')}</span>
      <strong>{tokens(loaded)}</strong>
    </div>}
    {!!cap && <div>
      <span>{tr('Contesto massimo')}</span>
      <strong>{tokens(cap)}</strong>
    </div>}
    {valid ? <div className="context-allocation">
      <span>{tr('Fino a {input} per testo e cronologia', {input:(context-limit).toLocaleString(regional())})}</span>
      <span>{tr('{max} per la risposta', {max:limit.toLocaleString(regional())})}</span>
      <div className="context-breakdown" aria-hidden="true">
        <i style={{width:100*(context-limit)/loaded+'%'}}/>
        <i style={{width:100*limit/loaded+'%'}}/>
      </div>
    </div> : !loaded && <small>{tr('Per scegliere la finestra, usa la freccia accanto a Carica nel selettore del modello.')}</small>}
  </section>
}

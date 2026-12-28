import {ArrowRight, Cloud, Cpu, Server} from 'lucide-react'
import {go} from '../client'
import {regional, tr} from '../i18n'
import type {State} from '../types'
import {Button} from '../ui'
import {MemoryButton} from '../model-memory'
import type {Managed} from './useManaged'

// The chat binding is in the project snapshot. A passing connection test
// alone does not select a service. GGUF telemetry describes a separate process.
export function activeService(s: Pick<State, 'connection'>) {
  const link = s.connection
  if (!link?.active || link.pending) return
  const target = link.cloud ? 'api' : link.managed ? 'managed' : 'local'
  const limit = target === 'managed' ? link.residentContext : null
  return {
    target,
    engine: tr(link.engine),
    model: link.model?.trim(),
    context: limit && Number.isSafeInteger(limit) && limit > 0 ? limit : undefined,
    manage: () => go('connections', target),
  }
}

type Active = NonNullable<ReturnType<typeof activeService>>

export default function SystemService({service, manager}: {service: Active; manager: Managed}) {
  const {target, engine, model, context, manage} = service
  const Icon = target === 'managed' ? Cpu : target === 'api' ? Cloud : Server
  const description = target === 'managed' ? 'Gestito da EDEN' : target === 'api' ? 'Servizio online' : 'Servizio locale'
  return <section className="panel inline spread wrap" data-system-service={target} aria-label={tr('Servizio attivo')}>
    <div className="inline wrap">
      <Icon aria-hidden size={22}/>
      <div style={{minWidth: 0, overflowWrap: 'anywhere'}}>
        <small className="muted">{tr('Chat collegata')} · {tr(description)}</small>
        <div><strong><bdi>{engine}</bdi></strong>{model && <> · <bdi data-service-model="">{model}</bdi></>}</div>
      </div>
    </div>
    {context && <div data-service-context="">
      <small className="muted">{tr('Contesto del modello')}</small>
      <div>{tr('{count} token', {count: context.toLocaleString(regional())})}</div>
    </div>}
    {target === 'managed' && <MemoryButton manager={manager} kind="basalt"/>}
    <Button primary data-service-manage="" onClick={manage}>
      {tr(target === 'managed' ? 'Gestisci Basalt' : 'Gestisci connessione')} <ArrowRight size={17} aria-hidden/>
    </Button>
  </section>
}

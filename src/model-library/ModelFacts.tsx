import { ChevronRight } from 'lucide-react'
import { formatBytes } from '../client'
import { regional, tr } from '../i18n'
import type { Catalog, Model, ServiceConnection } from '../types'
import { parameterLabel } from './parameterLabel'
import './model-facts.css'

// Only complete, recognizable weight labels. A container or a marketing
// description such as "balanced" says nothing about the weight precision.
const weightTag = /(?:^|[\s.:·()_-])(Q(?:[12458]_0|[45]_1|[2-6]_K(?:_[SML])?)|IQ[1-4]_(?:S|M|XS|XXS|NL)|TQ[12]_0|MXFP4(?:_MOE)?|MXFP8|NVFP4|NF4|F8_E4M3|BF16|FP?(?:8|16|32)|GPTQ|AWQ|INT[48])(?=$|[\s.:·()_-])/gi

function weightFormat(value?: string) {
  if (!value) return
  const tags = new Set(Array.from(value.matchAll(weightTag), match => match[1].toUpperCase()))
  if (tags.size === 1) return tags.values().next().value
}

function known(value: number | null | undefined): value is number {
  return value != null && Number.isSafeInteger(value) && value > 0
}

export type BasaltInfo = { id: string; generation?: string; modelContext?: number; name: string; bytes: number; contextLimit?: number; residentContext?: number }

export function ModelFacts({ model, link, meta, basalt }: {
  model?: Model
  link?: ServiceConnection | null
  meta?: Catalog
  basalt?: BasaltInfo
}) {
  // A connection can coexist with a saved GGUF selection. Never mix them.
  const service = link?.active ? link : undefined
  const local = service ? undefined : model
  const managed = !local && (!service || (service.managed && service.engine === 'Basalt' &&
    !service.cloud && service.model === basalt?.name)) ? basalt : undefined
  if (!local && !service && !managed) return null
  const catalog = local && meta && meta.id === local.id && !meta.external && !meta.component &&
    (!known(meta.bytes) || !known(local.bytes) || meta.bytes === local.bytes) ? meta : undefined
  // Repository owners and directory names are not model labels.
  const name = (service?.model ?? local?.name ?? managed?.name ?? '').split(/[\\/]/).pop() ?? ''
  const size = parameterLabel(name)
  const precision = weightFormat(catalog?.quant) ?? weightFormat(catalog?.format) ??
    weightFormat(name) ?? weightFormat(catalog?.file?.split(/[\\/]/).pop())
  const bytes = local?.bytes ?? managed?.bytes
  const architecture = local?.architecture?.trim()
  const maximum = local && known(local.context) ? local.context : catalog?.context
  const loaded = service?.managed && service.engine === 'Basalt' && !service.cloud ? service.residentContext : managed?.residentContext
  const context = known(loaded) ? loaded : maximum ?? managed?.contextLimit

  return <details className="model-facts">
    <summary>
      <span><ChevronRight size={16} aria-hidden="true"/>{tr('Informazioni sul modello')}</span>
      <strong>{size ? tr('Taglia nominale · {total}', { total: size.total }) : tr('Taglia non indicata')}
        {size?.active && ' · ' + tr('{count} attivi', { count: size.active })}
      </strong>
    </summary>
    <dl>
      {managed && !service && <div className="facts-basalt"><dt>Basalt · {tr('Da collegare')}</dt><dd><bdi>{managed.name}</bdi></dd></div>}
      <div><dt>{tr('Parametri totali')}</dt><dd>{size?.total ?? tr('Non disponibile')}</dd></div>
      {size?.active && <div><dt>{tr('Parametri attivi')}</dt><dd>{size.active}</dd></div>}
      {precision && <div><dt>{tr('Quantizzazione o precisione')}</dt><dd>{precision}</dd></div>}
      {known(bytes) && <div>
        <dt>{tr('Dimensione del file')}</dt>
        <dd>{formatBytes(bytes)}<small>{tr('{count} byte', { count: bytes.toLocaleString(regional()) })}</small></dd>
      </div>}
      {architecture && <div><dt>{tr('Architettura')}</dt><dd><bdi>{architecture}</bdi></dd></div>}
      {known(managed?.modelContext) && <div>
        <dt>{tr('Finestra dell’architettura')}</dt>
        <dd>{tr('{count} token', {count:managed.modelContext.toLocaleString(regional())})}</dd>
      </div>}
      {known(context) && <div>
        <dt>{tr(known(loaded) ? 'Contesto caricato' : 'Contesto massimo')}</dt>
        <dd>{tr('{count} token', { count: context.toLocaleString(regional()) })}</dd>
      </div>}
    </dl>
    <small>{tr('La taglia è ricavata dal nome del modello. Per cambiarla, scegli un altro modello.')}</small>
  </details>
}

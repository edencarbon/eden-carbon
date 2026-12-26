import type {Property,Schema} from './model'

// The same formatter validates both the proposed edit and the reviewed call.
const simple = (field: Property) =>
  field && typeof field.type === 'string' && ['number', 'integer', 'string', 'boolean'].includes(field.type)
export function options(field: Property) {
  if (
    Array.isArray(field.enum) &&
    field.enum.length <= 80 &&
    field.enum.every((v) => ['string', 'number', 'boolean'].includes(typeof v))
  )
    return field.enum
  return field.type === 'boolean' ? [true, false] : undefined
}
function parameter(data: string, field: Property) {
  if (options(field)) return JSON.parse(data)
  if (field.type === 'string') return data
  if (
    !data.trim() ||
    !Number.isFinite(Number(data)) ||
    (field.type === 'integer' && !Number.isSafeInteger(Number(data)))
  )
    throw Error('Controlla i parametri e i tipi richiesti dallo strumento')
  return Number(data)
}

export type Values = Record<string,string>
export function editable(schema: Schema) {
  const fields = Object.entries(schema.properties ?? {})
  return fields.length > 0 && fields.length <= 16 && fields.every(([, field]) => simple(field))
}
export function serializeFields(schema: Schema, values: Values) {
  const rows = Object.entries(schema.properties ?? {})
    .filter(([k]) => Object.hasOwn(values, k) && values[k] !== '')
    .map(([k, f]) => [k, parameter(values[k], f)])
  return JSON.stringify(Object.fromEntries(rows), null, 2)
}

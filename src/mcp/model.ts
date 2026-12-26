export type Property = {
  type?: string | string[]
  description?: string
  enum?: unknown[]
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
}
export type Schema = {
  type: 'object'
  properties?: Record<string, Property>
  required?: string[]
  additionalProperties?: boolean
}
export type Tool = {
  name: string
  description: string
  inputSchema: Schema
  allowed: boolean
  destructive: boolean
  mirrors: string[]
}
export type Server = {
  name: string
  url: string
  id: string
  auth: boolean
  modern: boolean
  active: boolean
  tools: Tool[]
  skipped: number
  version?: string
}
export type Summary = { servers: Server[]; running: string | null }
export type Review = {
  ticket: string
  action: 'connect' | 'call'
  server: string
  url: string
  name: string
  auth: boolean
  local: boolean
  version: string
  methods: string[]
  client: { name: string; version: string }
  tool?: string
  payload?: string
  headers?: [string, string][]
}
export type Output = { tool: string; text: string; error: boolean; skipped: number }
export type Receipt = { server: string; output?: Output }
export const empty: Summary = { servers: [], running: null }
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

// Keep direction controls and non-printing characters visible. All remote
// content is rendered as React text, never HTML or executable Markdown.
export const plain = (s: string) =>
  s.replace(
    /[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  )
export const json = (value: unknown) => plain(JSON.stringify(value, null, 2))
export function parseObject(raw: string): Record<string, unknown> {
  const val = JSON.parse(raw)
  if (!val || typeof val !== 'object' || Array.isArray(val)) throw Error('Inserisci un oggetto JSON valido')
  return val
}

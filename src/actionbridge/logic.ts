import {draftIssue, isAction, type ActionTarget} from '../routines/handoff.ts'
import {bytes} from '../routines/plan.ts'
import {sensitive} from '../routines/saved.ts'
import type {State} from '../types'
import type {ExtensionRow} from '../extensions/types'
import type {Server, Tool} from '../mcp/model'
import {editable, serializeFields, type Values} from '../mcp/payload.ts'

type Page = {view:string; target?:string}
type Session = Pick<State,'project'|'paused'|'stopped'> & {profile:Pick<State['profile'],'offline'>}
export type Offer = Readonly<{project:string; tab:ActionTarget; text:string}>

export function eligible(state:Session|null, project:string, tab:ActionTarget) {
  return !!state && !!project && state.project===project && !state.stopped && !state.paused &&
    isAction(tab) && (tab!=='mcp' || !state.profile.offline)
}

// Page identity, not a string destination, carries one reviewed text fragment.
// Opening a screen, getting a default selection and rendering do not claim it.
export function createOffers() {
  const pending = new WeakMap<Page,Offer>()
  function read(page:Page, state:Session|null) {
    const offer = pending.get(page)
    return offer && page.view==='extensions' && page.target===offer.tab &&
      eligible(state,offer.project,offer.tab) ? offer : null
  }
  return {
    give(page:Page,state:Session|null,project:string,tab:ActionTarget,text:string,reviewed:boolean) {
      if (!reviewed || !eligible(state,project,tab) || page.view!=='extensions' || page.target!==tab ||
          pending.has(page) || draftIssue(tab,text)) return false
      pending.set(page,Object.freeze({project,tab,text}))
      return true
    },
    read,
    discard(page:Page) { pending.delete(page) },
    take(page:Page,state:Session|null,offer:Offer) {
      if (!offer || pending.get(page)!==offer) return false
      const current = read(page,state)
      pending.delete(page)
      return current===offer
    },
  }
}

export function acceptsExtension(row:ExtensionRow, offer:Offer, input:string) {
  const m = row.manifest
  if (input!=='' || !row.id || !Number.isSafeInteger(row.rev) || row.rev<1 || !row.enabled ||
      m.permissions.length!==1 || draftIssue(offer.tab,offer.text)) return false
  if (offer.tab==='skills') return m.kind==='skill' && !m.operation && m.permissions[0]==='chat.draft'
  return offer.tab==='plugins' && m.kind==='plugin' && m.permissions[0]==='text.transform' &&
    ['statistics','deduplicate','checklist','template'].includes(m.operation ?? '')
}

type Connection = Pick<Server,'active'|'id'|'url'>
const protectedName = /^(?:__proto__|constructor|prototype|url|endpoint|path|command|cmd|script|shell|exec)$|authorization|credential|secret|password|token|api[_-]?key/i

// Only an ordinary, explicitly chosen string field can receive a result.
// Remote annotations are hints. Full native validation and approval still apply.
export function textFields(server:Connection, tool:Tool) {
  if (!server.active || !server.id || !server.url || !tool.name || tool.allowed!==true ||
      tool.destructive!==false || !Array.isArray(tool.mirrors) || tool.mirrors.length ||
      tool.inputSchema?.type!=='object' || !editable(tool.inputSchema)) return []
  const fields = Object.entries(tool.inputSchema.properties ?? {})
  const indirect = ['allOf','anyOf','oneOf','not','if','then','else','$ref','dependentSchemas','patternProperties']
  if (indirect.some(key=>Object.hasOwn(tool.inputSchema,key))) return []
  return fields.filter(([name,f])=>name.trim() && !protectedName.test(name) && !sensitive(name) &&
    name.length<=128 && f.type==='string' &&
    ![...indirect,'enum','const','format','writeOnly','readOnly'].some(key=>Object.hasOwn(f,key))).map(([name])=>name)
}

type Insertion = {next:Values; error?:never} | {error:string; next?:never}
export function insertField(server:Connection,tool:Tool,values:Values,field:string,text:string):Insertion {
  if (!textFields(server,tool).includes(field) || (Object.hasOwn(values,field) && values[field]!=='')) {
    return {error:'Scegli un campo di testo vuoto.'} as const
  }
  const problem = draftIssue('mcp',text)
  if (problem) return {error:problem} as const
  const spec = tool.inputSchema.properties![field]
  const count = Array.from(text).length
  if (typeof spec.minLength==='number' && count<spec.minLength ||
      typeof spec.maxLength==='number' && count>spec.maxLength) {
    return {error:'La lunghezza del testo non è compatibile con il campo scelto.'} as const
  }
  const next = {...values,[field]:text}
  try {
    const raw = serializeFields(tool.inputSchema,next)
    if (bytes(raw)>32_768) return {error:'I parametri completi superano 32 KiB.'} as const
    const object = JSON.parse(raw)
    if (!object || !Object.hasOwn(object,field) || object[field]!==text) throw Error()
    return {next} as const
  } catch {
    return {error:'Controlla i parametri e i tipi richiesti dallo strumento'} as const
  }
}

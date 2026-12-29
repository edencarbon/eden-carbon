import type { Note } from '../types'
import {forgetHomeDrafts} from '../launch/homeDraft.ts'
import {forgetChatDrafts} from '../chat-layout/draftBuffer.ts'

export type NoteDraft = {
  title:string
  content:string
  kind:string
  doc:Note|null
}

function parse(raw:string|null):NoteDraft|undefined {
  if (!raw) return
  try {
    const record = JSON.parse(raw)
    if (!record || typeof record.title!=='string' || typeof record.content!=='string' ||
      typeof record.kind!=='string' || !(record.doc===null || (typeof record.doc?.id==='string' &&
        typeof record.doc?.title==='string' && typeof record.doc?.content==='string' &&
        Number.isSafeInteger(record.doc?.rev)))) return
    return record
  } catch { return }
}

// One per note, one unsaved new document per view. A tab closing clears WebView session storage.
// Keep the original revision so a stale draft always goes through the native conflict check.
export function noteDrafts(project:string,reports:boolean) {
  const base='eden.draft.'+project+(reports?'.report':'.note')
  const prefix=base+'.'
  const idOf=(value:NoteDraft)=>value.doc?.id||'new'
  function get(id:string) {
    try {
      const row=parse(sessionStorage.getItem(prefix+id))||parse(sessionStorage.getItem(base))
      return row && idOf(row)===id ? row : undefined
    } catch { return }
  }
  function ids():Set<string> {
    const keys=new Set<string>()
    try {
      const legacy=parse(sessionStorage.getItem(base))
      if(legacy)keys.add(idOf(legacy))
      for(let i=0;i<sessionStorage.length;i++) {
        const name=sessionStorage.key(i)
        if(name?.startsWith(prefix))keys.add(name.slice(prefix.length))
      }
    } catch { /* Storage is optional for read-only access. */ }
    return keys
  }
  function last() {
    try {
      const raw=sessionStorage.getItem(base)
      const row=parse(raw)
      if(row)return idOf(row)
      if(raw&&sessionStorage.getItem(prefix+raw))return raw
      return ids().values().next().value
    } catch { return }
  }
  function put(value:NoteDraft) {
    const current=idOf(value)
    // Migrate the single draft used by 0.4 without overwriting a different unsaved document.
    const legacy=parse(sessionStorage.getItem(base))
    if(legacy&&idOf(legacy)!==current)sessionStorage.setItem(prefix+idOf(legacy),JSON.stringify(legacy))
    sessionStorage.setItem(prefix+current,JSON.stringify(value))
    sessionStorage.setItem(base,current)
  }
  function remove(id:string) {
    try {
      sessionStorage.removeItem(prefix+id)
      const raw=sessionStorage.getItem(base)
      const legacy=parse(raw)
      if(raw===id||(legacy&&idOf(legacy)===id))sessionStorage.removeItem(base)
    } catch { /* No session data in a restricted webview. */ }
  }
  return {get,ids,last,put,remove}
}

// Library includes reports. Reopen an existing report draft from either view
// without migrating it or merging two independently edited, pre-existing drafts.
// A blank new note and a blank new report still have distinct draft slots.
export function editorDrafts(project: string, reports: boolean) {
  const local = noteDrafts(project, reports)
  const other = noteDrafts(project, !reports)
  const shared = other.ids()
  shared.delete('new')
  for (const id of local.ids()) shared.delete(id)
  const owner = (id: string) => shared.has(id) ? other : local
  return {
    last: local.last,
    ids: () => new Set([...local.ids(), ...shared]),
    get: (id: string) => owner(id).get(id),
    put: (draft: Parameters<typeof local.put>[0]) => owner(draft.doc?.id || 'new').put(draft),
    remove(id: string) {
      owner(id).remove(id)
      shared.delete(id)
    },
  }
}

export function forgetProjectDrafts(project:string) {
  forgetHomeDrafts(project)
  forgetChatDrafts(project)
  const prefix='eden.draft.'+project+'.'
  try {
    for(let i=sessionStorage.length-1;i>=0;i--) {
      const key=sessionStorage.key(i)
      if(key?.startsWith(prefix))sessionStorage.removeItem(key)
    }
  } catch { /* Missing session storage has nothing to purge. */ }
}

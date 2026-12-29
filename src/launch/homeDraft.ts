import {destinations, type Destination} from './intent.ts'

type Draft = {text: string; choice?: Destination}
const temporary = new Map<string, Draft>()
const base = (project: string) => 'eden.draft.' + project + '.home'

export function forgetHomeDrafts(project: string) {
  const prefix = base(project) + '.'
  for (const key of temporary.keys()) if (key.startsWith(prefix)) temporary.delete(key)
}

// Home is a window-local scratchpad. Store text and destination together so
// a quota error can never pair a new goal with the previous destination.
export function homeDraft(project: string, profile: string) {
  const legacy = base(project)
  const key = legacy + '.profile.' + profile
  function read() {
    const fallback = temporary.get(key)
    if (fallback) return {...fallback, temporary: !!fallback.text}
    try {
      const raw = sessionStorage.getItem(key)
      // Read the two fields from an older Home until the first edit.
      const saved = raw ? JSON.parse(raw) : {
        text: sessionStorage.getItem(legacy), choice: sessionStorage.getItem(legacy + '.mode'),
      }
      if (typeof saved?.text === 'string' && saved.text) {
        const choice = destinations.find(mode => mode === saved.choice)
        return {text: saved.text as string, choice, temporary: false}
      }
    } catch { /* Session storage may not be available in this window. */ }
    return {text: '', choice: undefined, temporary: false}
  }
  function store(text: string, choice?: Destination) {
    const draft = {text, choice: text ? choice : undefined}
    try {
      if (text) sessionStorage.setItem(key, JSON.stringify(draft))
      else sessionStorage.removeItem(key)
      sessionStorage.removeItem(legacy)
      sessionStorage.removeItem(legacy + '.mode')
      temporary.delete(key)
      return true
    } catch {
      // Quota exceeded or storage disabled. Keep edits through navigation
      // and prevent an older version surfacing on a subsequent reload.
      temporary.set(key, draft)
      try {
        sessionStorage.removeItem(key)
        sessionStorage.removeItem(legacy)
        sessionStorage.removeItem(legacy + '.mode')
      } catch { /* In-memory edits still take precedence. */ }
      return false
    }
  }
  return {read, store}
}

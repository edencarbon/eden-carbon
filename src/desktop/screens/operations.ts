import { applications, type Application } from './view.ts'

export const windowActions = ['focus', 'maximize', 'restore', 'left', 'right'] as const
const outcomes = ['applied', 'cancelled', 'expired', 'revoked', 'unconfirmed'] as const
export type WindowAction = typeof windowActions[number]
export type Outcome = typeof outcomes[number]
export type ActionResult = { action: WindowAction; status: Outcome }
export type Activity = ActionResult & { at: number }
export type ActionList = {
  session: string
  organize: true
  windows: Array<Application & { actions: WindowAction[] }>
}

const expired = 'Torna in EDEN e aggiorna le finestre disponibili.'
const unknown = 'Esito non confermato. Controlla la finestra prima di riprovare.'
const invalidAudit = 'Impossibile leggere le azioni recenti.'
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const only = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k))
const action = (v: unknown): v is WindowAction => windowActions.some(key => v === key)
const outcome = (v: unknown): v is Outcome => outcomes.some(key => v === key)

// Keep the simple app switcher compatible with previous hosts. A richer list
// must explicitly grant every action. Unknown verbs never reach the bridge.
export function actionList(raw: unknown): ActionList {
  const valid = applications(raw)
  if (!object(raw) || !only(raw, ['session', 'windows'])) throw Error(expired)
  const windows: ActionList['windows'] = []
  const encoder = new TextEncoder()
  for (const app of valid.windows) {
    if (!object(app) || !('actions' in app) || !only(app, ['key', 'name', 'actions']) ||
        encoder.encode(app.name).length > 80) throw Error(expired)
    const allowed = app.actions
    if (!Array.isArray(allowed) || allowed.length > windowActions.length ||
        !allowed.every(action) || new Set(allowed).size !== allowed.length) throw Error(expired)
    if (allowed.length) windows.push({key: app.key, name: app.name, actions: [...allowed]})
  }
  return {session: valid.session, organize: true, windows}
}

export function actionResult(raw: unknown, expected: WindowAction): ActionResult {
  if (!object(raw) || !only(raw, ['action', 'status']) ||
      raw.action !== expected || !outcome(raw.status)) throw Error(unknown)
  return {action: expected, status: raw.status}
}

export function activityList(raw: unknown): Activity[] {
  if (!Array.isArray(raw) || raw.length > 16) throw Error(invalidAudit)
  const rows: Activity[] = []
  let previous = 8_640_000_000_000_000
  for (const entry of raw) {
    if (!object(entry) || !only(entry, ['at', 'action', 'status']) ||
        !action(entry.action) || !outcome(entry.status) ||
        typeof entry.at !== 'number' || !Number.isSafeInteger(entry.at) ||
        entry.at < 0 || entry.at > previous) throw Error(invalidAudit)
    previous = entry.at
    rows.push({at: entry.at, action: entry.action, status: entry.status})
  }
  return rows
}

import {agentPage, managedSession} from '../agents-guide/routing.ts'
import {bytes, type Plan, type Step} from '../routines/plan.ts'
import {draftIssue} from '../routines/handoff.ts'
import {parseProposal} from '../routines/planner/logic.ts'
import type {State, View} from '../types'

type Page = {view: View; target?: string}
type MediaDraft = {kind: 'image'|'video'; goal:string}
export type Request = MediaDraft | {kind: 'plan'; goal: string; steps: Step[]} | {kind: 'team'; goal: string}
type Draft = MediaDraft | {kind: 'plan'; plan: Plan} | {kind: 'team'; goal: string}

// Scope by the selected library as well as the project. Restored copies can
// have identical project, chat and profile IDs. Ignore changing telemetry.
function scope(s: State) {
  const c = s.connection
  return JSON.stringify([
    s.profile.id, !!s.personalProfile, !!s.portable, !!s.restored, s.project, s.chat, s.settings.model,
    c && [c.id, c.engine, c.model, c.active, c.pending, !!c.managed, !!c.cloud],
  ])
}

function activeProject(s: State) {
  return !!s.profile.id && !!s.project && !!s.chat &&
    s.projects.some(project => project.id === s.project && !project.archived) &&
    s.chats.some(chat => chat.id === s.chat)
}

function usable(s: State, kind: Request['kind']) {
  if (kind==='image' || kind==='video') return true
  return !s.stopped && !s.paused &&
    (kind !== 'team' || !!managedSession(s)?.id)
}

function planSteps(steps: Step[]) {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 8) return
  // Only the two editable fields from a coordinator proposal can cross.
  // Run the same validation used by the existing proposal editor.
  const safe: Step[] = []
  for (const step of steps) {
    if (!step || typeof step !== 'object' || Array.isArray(step) ||
        Object.keys(step).length !== 2 || !Object.hasOwn(step, 'task') || !Object.hasOwn(step, 'agent') ||
        typeof step.task !== 'string' || typeof step.agent !== 'string' ||
        step.task.length > 4000 || step.agent.length !== 3) return
    safe.push({agent: step.agent, task: step.task})
  }
  try { return parseProposal(JSON.stringify(safe)) }
  catch { return }
}

// Keep a synchronous barrier separate from the ordinary "discard changes?"
// dialog. A rejected coordinator action must never navigate at a later time.
const editing = new WeakSet<Page>()
export function protectPlan(page: Page) {
  editing.add(page)
  return () => { editing.delete(page) }
}

export function canLeaveForCoordination(from: Page, source: State, now: State | null): boolean {
  if (!now || editing.has(from)) return false
  // Neither team editor can transfer an in-progress form to Automations.
  if (from.view === 'agents') {
    const tab = agentPage(from.target, source.managedInstalled)
    if (tab === 'Squadra' || tab === 'Squadra parallela') return false
  }
  return activeProject(source) && activeProject(now) && scope(source) === scope(now)
}

export function prepareCoordination(from: Page, source: State, now: State | null, request: Request) {
  const {kind, goal} = request
  const media = kind === 'image' || kind === 'video'
  if (kind !== 'plan' && kind !== 'team' && !media) return
  const page: Page = media ? {view:'studio',target:'generate-'+kind}
    : kind === 'plan' ? {view: 'automations'} : {view: 'agents', target: 'parallel'}
  if ((kind !== 'team' && from.view === page.view) || !canLeaveForCoordination(from, source, now) || !usable(source, kind)) return
  const owner = scope(source)
  const accepts = (s: State | null) => !!s && activeProject(s) && usable(s, kind) && owner === scope(s)
  if (!accepts(now) || typeof goal !== 'string' || draftIssue(media ? kind : 'automations', goal)) return
  if (kind === 'team' && bytes(goal) > 4000) return
  const steps = request.kind === 'plan' ? planSteps(request.steps) : undefined
  if (kind === 'plan' && !steps) return
  // The target may be lazy-loaded or rendered twice in development. Read
  // the same route-bound draft without sharing mutable editor state.
  function read(target: Page, s: State): Draft | undefined {
    if (target !== page || !accepts(s)) return
    if (steps) return {kind: 'plan', plan: {
      project: s.project, goal, note: null, saveNote: false,
      steps: steps.map(({agent, task}) => ({agent, task})),
    }}
    return media ? {kind, goal} : {kind: 'team', goal}
  }
  return {page, accepts, read}
}

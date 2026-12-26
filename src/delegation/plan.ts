import type { Job } from '../types'

export type Step = {
  id: string
  parent: string
  agent: string
  task: string
  needs: string[]
  priority: 3 | 5 | 8
}
export type Plan = { version: 1; goal: string; steps: Step[] }
export type TeamJob = Job & { spec: Job['spec'] & { step: string; shared: string[] } }

// Reporting lines and prerequisites are separate. A coordinator can wait for
// a member's result without making that member wait for the coordinator.
export function newStep(parent = '', agent = 'A01', task = ''): Step {
  return { id: crypto.randomUUID().replaceAll('-', ''), parent, agent, task, needs: [], priority: 5 }
}

export function newPlan(tr: (text: string) => string): Plan {
  const lead = newStep('', 'A01', tr('Riassumi le conclusioni e indica i prossimi passi.'))
  const writer = newStep(lead.id, 'A02', tr('Analizza il problema e proponi una soluzione.'))
  const reviewer = newStep(lead.id, 'A05', tr('Verifica la proposta e segnala eventuali lacune.'))
  reviewer.needs = [writer.id]
  lead.needs = [writer.id, reviewer.id]
  return { version: 1, goal: '', steps: [lead, writer, reviewer] }
}

// Walking the reverse edges once gives the whole set of choices which would
// create a cycle if made a prerequisite or a new reporting line.
export function blocked(steps: Step[], from: string, field: 'parent' | 'needs') {
  const links = new Map<string, string[]>()
  for (const step of steps) {
    for (const before of field === 'needs' ? step.needs : [step.parent]) {
      if (!links.has(before)) links.set(before, [])
      links.get(before)!.push(step.id)
    }
  }
  const ids = new Set([from])
  for (const id of ids) for (const next of links.get(id) || []) ids.add(next)
  return ids
}

export function outline(steps: Step[]) {
  const children = new Map<string, Step[]>()
  for (const step of steps) {
    if (!children.has(step.parent)) children.set(step.parent, [])
    children.get(step.parent)!.push(step)
  }
  const rows: { step: Step; depth: number }[] = []
  const pending = (children.get('') || []).map(step => ({ step, depth: 0 }))
  const seen = new Set<string>()
  while (pending.length) {
    const row = pending.pop()!
    if (seen.has(row.step.id)) continue
    seen.add(row.step.id)
    rows.push(row)
    const reports = children.get(row.step.id) || []
    for (let i = reports.length - 1; i >= 0; i--) {
      pending.push({ step: reports[i], depth: row.depth + 1 })
    }
  }
  return rows
}

// Requiring a leaf with no dependents avoids silently rewiring the plan.
export function removable(steps: Step[], step: Step) {
  return !!step.parent && !steps.some(x => x.parent === step.id || x.needs.includes(step.id))
}

export function ready(step: Step, jobs: Map<string, TeamJob>) {
  return !jobs.has(step.id) && step.needs.every(id => jobs.get(id)?.status === 'done')
}

export function canShare(job?: TeamJob) {
  return job?.status === 'done' && !!job.result?.text?.trim()
}

export function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]
}

export function enabled(plan: Plan) {
  return !!plan.goal.trim() && plan.steps.length > 0 && plan.steps.every(s => !!s.task.trim() && !!s.agent)
}

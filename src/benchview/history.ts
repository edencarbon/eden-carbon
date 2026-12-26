import type {Benchmark, DeviceList, Job, Metrics, Settings, Trial} from '../types'

// benchmark.rs persists more evidence than the current single-result view needs.
// Keep it optional on input so older histories fail closed.
type Hardware = {
  cpu: string
  logicalCores: number
  ram: number
  adapters: DeviceList['adapters']
  os: string
  app: string
}
type Stored = Benchmark & {hardware?: Hardware, fitMiB?: number}
export type Metric = 'elapsed' | 'ttft' | 'tps'
type Reading = Record<Metric, number> & {id: string}
type Session = {id: string, at: number, rows: Reading[]}
export type Series = {
  model: string
  context: number
  threads: number
  engine: string
  hardware: Hardware
  prompt: string
  input: number
  sessions: Session[]
}
type Failure = 'incomplete' | 'missingHardware' | 'duplicate'
type RecordResult = {key: string, settings: Omit<Series, 'sessions'>, session: Session}
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0
const natural = (n: unknown): n is number => n === 0 || positive(n)
const present = (s: unknown): s is string => typeof s === 'string' && s.length <= 2048 && !!s.trim()
const local = (id: string) => typeof id === 'string' && /^(?:CPU|(?:CUDA|Vulkan)\d{1,2})$/.test(id)

export function adapterKey(adapters: Hardware['adapters'], allowMissingDriver=false) {
  if (!Array.isArray(adapters) || adapters.length > 32) return
  const indices = new Set<number>()
  const identity = []
  for (const card of adapters) {
    if (!card || !present(card.name) || !present(card.vendor) || ((!allowMissingDriver || card.driver != null) && !present(card.driver))
      || !natural(card.index) || indices.has(card.index) || !natural(card.dedicated)
      || !natural(card.shared) || (card.compute != null && !present(card.compute))) return
    indices.add(card.index)
    identity.push([card.index, card.name, card.vendor, card.driver, card.dedicated, card.shared, card.compute])
  }
  // Field order in JSON objects is immaterial. Adapter order and indices must match.
  return JSON.stringify(identity)
}

export function median(values: number[]) {
  const sorted = values.slice().sort((a,b) => a-b)
  const i = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[i] : (sorted[i-1] + sorted[i]) / 2
}

function readTrial(row: Trial, result: Stored, input: number): Reading | undefined {
  if (!row || !local(row.id) || row.error != null || row.input !== input || row.output !== 64
    || !Array.isArray(row.runs) || row.runs.length !== 3) return
  const durations: number[] = [], first: number[] = [], rates: number[] = []
  for (const raw of row.runs) {
    const r = raw as Metrics & {engine?: string}
    if (!r || r.cloud || r.external || r.estimated !== false || r.skipped !== 0
      || r.backend !== row.id || r.model !== result.model || r.engine !== result.engine
      || r.context !== result.context || r.prompt !== input || r.output !== 64 || r.total !== input + 64
      || !positive(r.duration) || !natural(r.ttft) || r.ttft > r.duration
      || typeof r.tps !== 'number' || !Number.isFinite(r.tps) || r.tps <= 0 || r.tps > Number.MAX_SAFE_INTEGER) return
    durations.push(r.duration)
    first.push(r.ttft)
    rates.push(r.tps)
  }
  // Check the saved medians rather than trusting a winner field or averaging rates.
  if (row.elapsed !== median(durations) || row.ttft !== median(first) || row.tps !== median(rates)) return
  return {id: row.id, elapsed: row.elapsed, ttft: row.ttft, tps: row.tps}
}

function inspect(job: Job): RecordResult | Failure {
  const r: Stored | undefined = job.result?.benchmark
  const spec = job.spec as Job['spec'] & {devices?: string[]}
  if (job.status !== 'done' || !present(job.id) || !r || job.result.error != null
    || !positive(r.at) || r.at > 8.64e15 || !present(r.model) || !/^[a-f0-9]{64}$/.test(r.model)
    || !positive(r.context) || !positive(r.threads) || !present(r.engine) || !present(r.prompt)
    || r.maxTokens !== 64 || r.seed !== 42 || r.samples !== 3 || r.fitMiB !== 1024
    || spec?.settings?.model !== r.model || spec.settings.context !== r.context || spec.prompt !== r.prompt
    || !Array.isArray(r.rows) || r.rows.length < 1 || r.rows.length > 12
    || !Array.isArray(spec.devices) || spec.devices.length !== r.rows.length) return 'incomplete'
  const hw = r.hardware
  if (!hw || !present(hw.cpu) || !positive(hw.logicalCores) || !positive(hw.ram)
    || !present(hw.os) || !present(hw.app)) return 'missingHardware'
  const cards = adapterKey(hw.adapters)
  if (!cards || (hw.adapters.length === 0 && spec.devices.some(id => id !== 'CPU'))) return 'missingHardware'
  const input = r.rows[0]?.input
  if (!positive(input) || input + 64 > r.context) return 'incomplete'
  const rows: Reading[] = []
  for (const row of r.rows) {
    const reading = readTrial(row,r,input)
    if (!reading || reading.id !== spec.devices[rows.length] || rows.some(x => x.id === reading.id)) return 'incomplete'
    rows.push(reading)
  }
  const {model, context, threads, engine, prompt} = r
  // Sequential execution makes the order part of the protocol. Never pool a
  // partial device set, a failed trial or standalone service measurements.
  const key = JSON.stringify([model,context,threads,engine,prompt,input,spec.devices,
    hw.cpu,hw.logicalCores,hw.ram,hw.os,hw.app,cards])
  return {
    key, settings:{model,context,threads,engine,prompt,input,hardware:hw},
    session:{id:job.id,at:r.at,rows},
  }
}

export function projectHistory(jobs: readonly Job[]) {
  const excluded: Record<Failure,number> = {incomplete:0, missingHardware:0, duplicate:0}
  const groups = new Map<string,Series>()
  const ids = new Set<string>(), times = new Set<number>()
  let total = 0
  for (const job of jobs) {
    if (job?.kind !== 'benchmark' || !['done','error','cancelled'].includes(job.status)) continue
    total++
    const result = inspect(job)
    if (typeof result === 'string') {
      excluded[result]++
      continue
    }
    const {key,session,settings} = result
    // The local queue serialises benchmark jobs, so an identical completion
    // timestamp under another job ID cannot count as a second observation.
    if (ids.has(session.id) || times.has(session.at)) {
      excluded.duplicate++
      continue
    }
    ids.add(session.id)
    times.add(session.at)
    let group = groups.get(key)
    if (!group) {
      group = {...settings,sessions:[]}
      groups.set(key,group)
    }
    group.sessions.push(session)
  }
  const series = [...groups.values()]
  for (const group of series) group.sessions.sort((a,b) => b.at-a.at)
  series.sort((a,b) => b.sessions[0].at-a.sessions[0].at)
  return {series, total, excluded}
}

// This only checks recorded fields that the existing UI already has. It does
// not probe hardware, change the runtime or replace Automatic's saved advice.
export function matchesSelection(group: Series, settings: Settings, data: DeviceList, threads?: number) {
  return group.model === settings.model && group.context === settings.context
    && (threads == null || group.threads === threads) && group.prompt === data.prompt
    && adapterKey(group.hardware.adapters) === adapterKey(data.adapters)
    && group.sessions[0].rows.every(row => data.items.some(device => device.id === row.id))
}

// Only the backend's device-specific cache may name a current winner. A
// single-device or unsuccessful trial can still show its measurements here.
export function benchmarkPanel(settings: Settings, data: DeviceList, latest?: Benchmark, threads?: number) {
  const relevant = (record: Benchmark) => record.model === settings.model
    && record.context === settings.context && record.prompt === data.prompt
    && (threads == null || record.threads === threads)
  const saved = data.advice
  const winner = saved?.best && relevant(saved) && data.items.some(device => device.id === saved.best)
    ? saved.best : undefined
  const pinned = winner ? saved : undefined
  const showLatest = latest && !latest.best && relevant(latest) && (!pinned || latest.at > pinned.at)
    && latest.rows.every(row => data.items.some(device => device.id === row.id))
  return {winner, result: showLatest ? latest : pinned}
}

export function displayed(metric: Metric, value: number) {
  return metric === 'tps' ? Number(value.toFixed(2)) : value
}

export function compareSeries(group: Series, metric: Metric) {
  const {sessions} = group
  const higher = metric === 'tps'
  const order = higher ? -1 : 1
  // Resolve ties at the displayed precision. Never declare a winner on an
  // invisible fractional difference between decode rates.
  const visible = (value: number) => displayed(metric,value)
  const rows = sessions[0].rows.map(({id},index) => {
    const points = sessions.map(s => s.rows[index][metric])
    return {
      id, value:visible(median(points)), min:visible(Math.min(...points)), max:visible(Math.max(...points)),
    }
  }).sort((a,b) => order*(a.value-b.value))
  const enough = sessions.length > 1 && rows.length > 1
  const leader = enough && rows[0].value !== rows[1].value ? rows[0] : undefined
  const wins = leader ? sessions.filter(session => {
    const first = session.rows.find(row => row.id === leader.id)!
    return session.rows.every(other => other === first || order * (visible(first[metric]) - visible(other[metric])) < 0)
  }).length : 0
  return {rows, leader, wins, higher, enough}
}

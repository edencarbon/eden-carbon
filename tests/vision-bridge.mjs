// Run via page.evaluate only after the isolated desktopBridge has armed
// its fake media, clipboard, picker and application guards.
export async function visionBridge() {
  if (location.hostname !== '127.0.0.1' || window !== window.top ||
      !window.__isolatedReport?.().armed || !window.__desktopCommand || window.__visionFixture)
    throw Error('A new isolated desktop fixture is required')
  const core = window.__TAURI_INTERNALS__
  const invoke = core.invoke.bind(core)
  const { project, chat } = await invoke('call', { method: 'snapshot', args: {} })
  const failures = []
  function check(condition, message) {
    if (condition) return
    failures.push(message)
    throw Error('Invalid synthetic vision request')
  }
  let installed = false, fault = '', hold = '', pending, ticket, starts = 0, analyses = 0, revocations = 0
  const fields = (a, names) => check(
    Object.keys(a).sort().join(',') === ['project', 'chat', ...names].sort().join(',') &&
    a.project === project && a.chat === chat, 'scope or fields',
  )
  const approved = ['width', 'height', 'source', 'engine', 'language', 'prompt', 'sha256', 'consent']
  function deliver(kind, value) {
    if (hold !== kind) return value
    hold = ''
    return new Promise((resolve) => {
      pending = { kind, finish: () => resolve(value) }
    })
  }
  core.invoke = async (op, payload = {}) => {
    const { method, args: a } = payload
    if (op !== 'call' || !method.startsWith('vision.')) return invoke(op, payload)
    switch (method) {
      case 'vision.inventory':
        fields(a, [])
        return { engines: ['qwen', 'omni'].map((id) => ({ id, ready: installed, edge: 160, pixels: 12800 })) }
      case 'vision.begin': {
        fields(a, [...approved, 'reviewed'])
        check(installed && !ticket && a.consent === true && a.reviewed === true && a.language === 'it' &&
          a.width === 160 && a.height === 80 && a.source === 'file' && /^[a-f0-9]{64}$/.test(a.sha256),
          'unreviewed or unbounded image')
        check((a.engine === 'qwen' && ['Prima domanda', 'Seconda domanda'].includes(a.prompt)) ||
          (a.engine === 'omni' && a.prompt === ''), 'unexpected prompt or engine')
        const session = (++starts).toString(16).padStart(32, '0')
        ticket = { session, details: structuredClone(a), used: false }
        const expiresIn = fault === 'expires' ? 1 : 120
        if (fault === 'expires') fault = ''
        return deliver('begin', { session, expiresIn })
      }
      case 'vision.revoke':
        fields(a, ['session'])
        check(ticket && a.session === ticket.session, 'unknown revocation')
        ticket = undefined
        ++revocations
        return null
      case 'vision.analyze': {
        fields(a, [...approved, 'session', 'rgb'])
        check(ticket && !ticket.used && ticket.session === a.session &&
          approved.every((key) => a[key] === ticket.details[key]), 'unexpected second consent')
        ticket.used = true
        const rgb = Uint8Array.from(atob(a.rgb), (c) => c.charCodeAt(0))
        const sample = (x, y, expected) => expected.every((n, k) => Math.abs(rgb[(160 * y + x) * 3 + k] - n) <= 1)
        check(rgb.length === 160 * 80 * 3 && sample(120, 12, [11, 70, 120]) && sample(120, 72, [17, 17, 17]),
          'color order or opaque mask')
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', rgb))
        rgb.fill(0)
        check(Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') === a.sha256, 'different image')
        ++analyses
        const items = a.engine === 'omni' ? [{ x: 8, y: 12, width: 40, height: 15, label: 'Indicatore', confidence: 0.9 }] : []
        const text = hold === 'reply' ? 'Risultato da scartare' : items.length ? '' : '<b>Prova locale</b>'
        const sha256 = fault === 'digest' ? 'x'.repeat(64) : a.sha256
        fault = ''
        return deliver('reply', { engine: a.engine, sha256, items, text, elapsed: 125 })
      }
      default: check(false, 'unexpected command')
    }
  }
  window.__visionFixture = (value) => {
    switch (value) {
      case 'install': installed = true; break
      case 'begin': case 'reply': check(!pending && !hold, 'overlapping hold'); hold = value; break
      case 'expires': case 'digest': fault = value; break
      case 'release': check(pending, 'unexpected release'); pending.finish(); pending = undefined; break
      case undefined: break
      default: check(false, 'unknown fixture command')
    }
    return { starts, analyses, revocations, pending: pending?.kind || '', active: !!ticket, failures }
  }
}

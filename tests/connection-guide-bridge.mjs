// Installed as a page init script in the isolated UI runner. Only synthetic
// status reads are allowed, even when the fixture displays an active service.
export function connectionGuideBridge({origin}) {
  if (location.origin !== origin || window !== window.top) return
  const callbacks = new Map(), events = new Map(), faults = [], reads = []
  const reject = reason => { faults.push(reason); throw Error('Rejected connection guide operation') }
  const check = (ok, reason) => { if (!ok) reject(reason) }
  const id = (n, length = 32) => n.toString(16).padStart(length, '0')
  const project = id(101), chat = id(102), now = 1735689600000
  const local = {id: id(1, 64), name: 'Local sample', source: 'sample/example', bytes: 16777216,
    context: 8192, architecture: 'sample', installed: now, tested: 0}
  const basalt = {id: id(2, 64), name: 'Basalt sample', bytes: 16777216, requiredMiB: 1024, reserveMiB: 512}
  const state = {
    project, chat, managedInstalled: false,
    profile: {id: id(103), name: 'Sample profile', greeting: 'Bentornato', mode: 'simple', locale: 'en',
      timezone: 'UTC', zoom: 100, density: 'normal', start: 'home', offline: false,
      energy: 'balanced', theme: 'graphite', motion: false},
    settings: {model: local.id, mode: 'Diretta', task: 'Chat', context: 4096, limit: 512, budget: 80000,
      preset: 'Bilanciato', temperature: .55, instructions: ''},
    stopped: false, paused: false, intro: true, update: {auto: false, available: false, dismissed: false, version: '0.0.0'},
    spaces: [{id: 's', name: 'Studio e compiti', icon: 'folder', private: 0}],
    projects: [{id: project, name: 'Test project', space: 's', data: {}, modified: now, archived: 0, favorite: 0}],
    chats: [{id: chat, title: 'Synthetic discussion', draft: '', refs: [], created: now, modified: now}],
    usage: 0, catalog: [], models: [local], transfers: [], connection: null,
    objects: [], notes: [], assets: [], messages: [], favorites: [], recent: [], jobs: [],
    downloads: {active: [], waiting: []}, tags: [], portable: false,
  }
  const system = {gpu: null, cpu: 1, threads: 2, cores: 2, total: 8e9, used: 2e9, available: 6e9,
    diskFree: 1e9, diskTotal: 500e9, threadProfiles: {eco: 1, balanced: 2, performance: 2},
    engine: null, engineAvailable: true, adapters: []}
  let counter = 0
  function command(name) {
    if (name === 'dark') state.profile.theme = 'dark'
    else if (name === 'managed') state.managedInstalled = true
    else if (name === 'active') {
      state.connection = {id: id(201), active: true, pending: false, engine: 'Strata', model: 'Active sample',
        authenticated: false, latency: 1, port: 8081, tested: now}
    } else if (name === 'advanced-api') {
      state.profile.mode = 'advanced'
      state.connection = {id: id(202), active: true, pending: false, engine: 'Anthropic', model: 'API sample',
        cloud: true, host: 'https://fixture.invalid', authenticated: true, latency: 1, port: 0, tested: now}
    } else if (name === 'offline') {
      state.connection = null
      state.profile.offline = true
      state.profile.mode = 'simple'
    } else if (name === 'it' || name === 'en') {
      state.profile.locale = name
      state.profile.theme = name === 'it' ? 'light' : 'graphite'
    } else reject('unknown fixture command')
    for (const [handler, event] of events) if (event === 'carbon')
      callbacks.get(handler)?.({event, id: handler, payload: {kind: 'refresh'}})
  }
  function call(method, args) {
    if (method === 'snapshot') return state
    if (method === 'system') return {...system, at: Date.now()}
    if (method === 'remote.signal') return {running: false, expires: null, pending: 0}
    check(args.project === project && args.chat === chat, 'wrong project or chat')
    const fields = Object.keys(args).sort().join(' ')
    if (method === 'connection.saved') {
      check(fields === 'chat engine project' && ['Anthropic', 'OpenAI'].includes(args.engine),
        'unexpected saved-key lookup')
      reads.push(method + '.' + args.engine)
      return {saved: false}
    }
    check(fields === 'chat project', 'unexpected arguments for ' + method)
    if (method === 'managed.status') {
      check(state.managedInstalled, 'status read for missing Basalt')
      reads.push(method)
      return {installed: true, ready: false, state: 'idle', context: 8192, parallel: 1, reasoning: 'none',
        kv: 'INT8', freeMiB: 16384, attached: false, selected: basalt.id, choices: [basalt]}
    }
    if (method === 'mcp.list') {
      reads.push(method)
      return {servers: [], running: null}
    }
    reject('unexpected IPC ' + method)
  }
  addEventListener('securitypolicyviolation', event => faults.push('CSP ' + event.violatedDirective))
  const blockMedia = () => reject('actual media access attempted')
  Object.defineProperty(navigator, 'mediaDevices', {value: {getUserMedia: blockMedia, getDisplayMedia: blockMedia}})
  window.isTauri = true
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {unregisterListener: (_, handler) => callbacks.delete(handler)}
  window.__TAURI_INTERNALS__ = {
    metadata: {currentWindow: {label: 'main'}, currentWebview: {windowLabel: 'main', label: 'main'}},
    callbacks,
    transformCallback(fn, once = false) {
      const handler = ++counter
      callbacks.set(handler, value => {if (once) callbacks.delete(handler); fn?.(value)})
      return handler
    },
    unregisterCallback: handler => callbacks.delete(handler),
    runCallback: (handler, value) => callbacks.get(handler)?.(value),
    async invoke(op, payload = {}) {
      switch (op) {
        case 'plugin:event|listen': events.set(payload.handler, payload.event); return payload.handler
        case 'plugin:event|unlisten': events.delete(payload.eventId); return null
        case 'plugin:webview|set_webview_zoom': return null
        case 'plugin:window|is_maximized':
        case 'plugin:window|is_fullscreen': return false
        case 'plugin:window|inner_size': return {width: innerWidth, height: innerHeight}
        case 'plugin:window|scale_factor': return 1
        case 'call': return structuredClone(call(payload.method, payload.args || {}))
        default: reject('unexpected platform command ' + op)
      }
    },
  }
  Object.defineProperty(window, '__connectionGuideCommand', {value: command})
  Object.defineProperty(window, '__isolatedReport', {value: () => structuredClone({
    faults, reads, offline: state.profile.offline, selected: state.settings.model, service: state.connection?.engine,
  })})
}

// Only fixtures. A request to load a service, start a model, reach a real
// picker, send data to chat, acquire a screen or read a path fails this case.
export function libraryViewBridge({origin}) {
  if (location.origin !== origin || window !== window.top) return
  const faults = [], changes = [], events = new Map(), callbacks = new Map()
  function reject(reason) { faults.push(reason); throw Error('Rejected library fixture operation') }
  function check(condition, message) { if (!condition) reject(message) }
  const exact = (a, extra = []) => Object.keys(a).sort().join(' ') === ['project', 'chat', ...extra].sort().join(' ')
  const id = n => n.toString(16).padStart(32, '0')
  const digest = n => n.toString(16).padStart(64, '0')
  const project = id(101), chat = id(102), now = 1735689600000
  const file = (id, name, container, file, extra = {}) => ({
    id, name, container, file, bytes: 16777216, origin: 'hf', repo: 'sample/example', revision: '4'.repeat(40),
    external: container !== 'GGUF', license: 'Fixture', format: container, blocked: '', context: 8192, ...extra,
  })
  const first = file(digest(1), 'First local model', 'GGUF', 'first-local.gguf')
  const lost = file(digest(2), 'Lost reference', 'GGUF', 'lost-reference.gguf')
  const repaired = file(digest(3), 'Recovered model', 'GGUF', 'recovered-model.gguf')
  const failed = file(digest(15), 'Retry file', 'GGUF', 'retry-file.gguf')
  const alpha = file(digest(4), 'Basalt example A', 'Basalt', 'Example-A.basalt')
  const beta = file(digest(5), 'Glimmer NVFP4', 'Basalt', 'folder/Muse-Glimmer-1.5-30B-Uncensored-gptq-NVFP4.basalt')
  const strata = file(digest(6), 'Strata example', 'Strata', 'fixture.STRATA')
  const component = {external: false, component: 'package', origin: 'vendor',
    source: 'https://fixture.invalid/sample', url: 'https://fixture.invalid/page'}
  const runtime = file(digest(9), 'Voice runtime', 'ZIP', 'runtime.zip', {...component, code: 'whisper', bytes: 4096})
  const voice = file(digest(10), 'Voice sample', 'GGML', 'tiny.bin', {...component, code: 'whisper-tiny'})
  const memory = file(digest(11), 'Memory sample', 'GGUF', 'embedding.gguf', {...component, code: 'recall-e5'})
  const visionParts = ['omnivision', 'python', 'numpy', 'flatbuffers', 'protobuf', 'packaging']
  const visionFiles = visionParts.map((code, index) =>
    file(digest(17 + index), code, 'ZIP', code + '.zip', {...component, code}))
  let visionInstalled = false, visionGaps = false
  const studio = file(digest(12), 'Studio sample', 'Safetensors', 'sample.safetensors', {weightkit: true})
  const unknown = file(digest(13), 'Old entry', 'Basalt', 'old.basalt')
  const second = file(digest(14), 'Second drive model', 'GGUF', 'second.gguf')
  const moved = file(digest(16), 'Moved Strata sample', 'Strata', 'dir/moved.strata')
  // Same name, filename and first eight SHA-256 digits. Neither file is real.
  const twins = ['1111', '2222'].map(part =>
    file('1234abcd' + part + '9'.repeat(52), 'Local model', 'GGUF', 'local-model.gguf'))
  let localRestored = false
  const qwenRepo = 'Qwen/Qwen3-VL-4B-Instruct-GGUF'
  const qwen = file('66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a',
    'Qwen3-VL example', 'GGUF', 'Qwen3VL-4B-Instruct-Q4_K_M.gguf', {repo: qwenRepo})
  const projection = file('256f3a43bd4205ffef48d6b92715e1e70b5b0e9aef06522584967513a9985331',
    'Qwen3-VL projection', 'GGUF', 'mmproj-Qwen3VL-4B-Instruct-F16.gguf', {repo: qwenRepo, external: true})
  const omni = file('cd605c0633d50be46dba060a763840a065b00bcf9d7ab47e8753e91428109357',
    'Icon detection', 'ONNX', 'icon_detect/model.onnx', {repo: 'hjc4869/OmniParser-v2.0-ONNX'})
  const transfer = meta => ({id: meta.id, meta, state: 'done', done: meta.bytes, size: meta.bytes,
    reason: '', historyEntry: null, updated: now})
  const registered = m => ({id: m.id, name: m.name, source: m.repo, bytes: m.bytes,
    context: 8192, architecture: 'sample', installed: now, tested: 0})
  const state = {
    project, chat, managedInstalled: true,
    profile: {id: id(103), name: 'Sample profile', greeting: 'Bentornato', mode: 'simple', locale: 'en',
      timezone: 'UTC', zoom: 100, density: 'normal', start: 'hub', offline: true, energy: 'balanced', theme: 'dark', motion: false},
    settings: {model: first.id, mode: 'Diretta', task: 'Chat', context: 4096, limit: 512, budget: 80000,
      preset: 'Bilanciato', temperature: .55, instructions: ''},
    stopped: false, paused: false, intro: true, update: {auto: false, available: false, dismissed: false, version: '0.0.0'},
    spaces: [{id: 's', name: 'Studio e compiti', icon: 'folder', private: 0}],
    projects: [{id: project, name: 'Test project', space: 's', data: {}, modified: now, archived: 0, favorite: 0}],
    chats: [{id: chat, title: 'Synthetic discussion', draft: '', refs: [], created: now, modified: now}],
    usage: 0, catalog: [first], models: [first, lost, qwen].map(registered),
    transfers: [...[first, lost, qwen, alpha, beta, strata, projection, omni, repaired].map(transfer),
      {...transfer(failed), state: 'error', done: 0}],
    connection: null, objects: [], notes: [], assets: [], messages: [], favorites: null, recent: null, jobs: [],
    downloads: {active: [], waiting: []}, tags: [], portable: false,
  }
  const system = {gpu: null, cpu: 1, threads: 2, cores: 2, total: 8e9, used: 2e9, available: 6e9,
    diskFree: 1e9, diskTotal: 500e9, threadProfiles: {eco: 1, balanced: 2, performance: 2},
    at: now, engine: null, engineAvailable: true, adapters: []}
  const status = {installed: true, ready: false, state: 'idle', context: 8192, parallel: 1, reasoning: 'none',
    kv: 'INT8', freeMiB: 16384, attached: false, selected: alpha.id,
    choices: [alpha, beta].map(({id, name, bytes}) => ({id, name, bytes, requiredMiB: 1024, reserveMiB: 512}))}
  // Hold the first status until the test opens a model, then simulate an invalid reply.
  let releaseStatus
  const firstStatus = new Promise(resolve => { releaseStatus = resolve })
  let counter = 0, permit = '', inventory = false, profileList = false, discovered = false, vision = 0
  let startup = 'active', emptyStandard = false
  const profileCalls = []
  function registrations() {
    const profiles = [{key: 'active', current: true, personal: false}, {key: 'fixture', current: false, personal: true}]
    if (discovered) profiles.push({key: 'old', current: false, personal: true})
    return profiles.map(row => ({...row, startup: row.key === startup, startupInvalid: !startup}))
  }
  function refresh() {
    for (const [handler, event] of events) if (event === 'carbon')
      callbacks.get(handler)?.({event, id: handler, payload: {kind: 'refresh'}})
  }
  function command(name) {
    if (['profiles.open', 'profiles.startup', 'profiles.discover', 'model.recover', 'model.use', 'model.inventory',
      'hub.search', 'hub.files', 'download.start', 'restore-bad', 'restore-local', 'restore-download'].includes(name)) {
      check(!permit, 'unused permission')
      permit = name
      return
    }
    if (['it', 'es', 'fr', 'de', 'en'].includes(name)) {
      state.profile.locale = name
      state.profile.theme = name === 'en' ? 'dark' : 'light'
    } else if (name === 'connect') {
      state.connection = {id: id(201), active: true, pending: false, engine: 'Strata', model: 'Other service',
        authenticated: false, latency: 1, port: 8081, tested: now}
    } else if (name === 'disconnect') state.connection = null
    else if (name === 'advanced') state.profile.mode = 'advanced'
    else if (name === 'simple') state.profile.mode = 'simple'
    else if (name === 'twins') {
      check(!state.models.some(m => m.id === twins[0].id), 'duplicate model fixture already present')
      state.models.push(...twins.map(registered))
      state.transfers.push(...twins.map(transfer))
    }
    else if (name === 'pick-second-twin') {
      check(!permit && state.models.some(m => m.id === twins[1].id), 'unexpected model picker permission')
      permit = name
      return
    }
    else if (name === 'resources') {
      state.models.push(registered(second))
      state.transfers.push(...[runtime, voice, memory, studio, unknown, moved].map(transfer))
    }
    else if (name === 'fail-status') {
      check(!!releaseStatus, 'first Basalt check already completed')
      releaseStatus(null)
      releaseStatus = undefined
      return
    }
    else if (name === 'external-only') state.managedInstalled = false
    else if (name === 'managed-again') state.managedInstalled = true
    // Simulate a separate installation between visits. No download or installer is allowed here.
    else if (name === 'runtime-installed') {
      check(!visionInstalled && !permit, 'unexpected OmniVision fixture change')
      visionInstalled = true
      return
    }
    else if (name === 'vision-gaps' || name === 'vision-receipt-changed' || name === 'vision-restored') {
      check(visionInstalled && !permit && state.profile.offline, 'unexpected vision receipt change')
      const projector = state.transfers.find(t => t.id === projection.id)
      const detector = state.transfers.find(t => t.id === omni.id)
      if (name === 'vision-receipt-changed') {
        check(visionGaps, 'missing initial vision report')
        detector.updated++
      } else {
        visionGaps = name === 'vision-gaps'
        Object.assign(projector, visionGaps ? {state:'removed', done:0} : transfer(projection))
        Object.assign(detector, transfer(omni))
      }
    }
    else if (name === 'simulate-online') state.profile.offline = false // only the simulated IPC below is available
    else if (name === 'simulate-offline') state.profile.offline = true
    else if (name === 'package-change' || name === 'package-restore') {
      state.transfers.find(t => t.id === runtime.id).state = name === 'package-change' ? 'removed' : 'done'
    }
    else if (name === 'restored') state.restored = true
    else if (name === 'empty-standard') {
      check(!emptyStandard && !permit && state.restored, 'unexpected empty profile transition')
      emptyStandard = true
      profileList = discovered = false
      Object.assign(state, {restored: false, personalProfile: false, personalCount: 1, startupFallback: false,
        models: [], catalog: [], transfers: [], managedInstalled: false, connection: null,
        downloads: {active: [], waiting: []}})
      state.settings.model = ''
    }
    else if (name === 'additional-registration') {
      check(emptyStandard && !discovered && !permit, 'unexpected additional registration')
      // Another window registered a profile after the current snapshot was read.
      discovered = true
      return
    }
    else if (name === 'voice-only' || name === 'clear-voice') {
      check(emptyStandard && !discovered && !permit && !state.models.length, 'unexpected standard library')
      state.transfers = name === 'voice-only' ? [transfer(voice)] : []
    }
    else if (name === 'two-personal') {
      check(emptyStandard && discovered && !permit, 'missing second profile')
      state.personalCount = 2
    }
    else if (name === 'invalid-startup') {
      check(emptyStandard && !permit && startup === 'active', 'unexpected startup fallback')
      startup = ''
      state.startupFallback = true
    }
    else reject('unknown fixture command')
    refresh()
  }
  function call(method, a) {
    if (emptyStandard) {
      check(['snapshot','system','remote.signal','profiles.list','profiles.open','profiles.startup'].includes(method),
        'unexpected operation in empty profile ' + method)
      if (method.startsWith('profiles.')) profileCalls.push([method, a.key ?? null])
    }
    if (method === 'snapshot') return state
    if (method === 'system') return {...system, at: Date.now()}
    if (method === 'remote.signal') return {running: false, expires: null, pending: 0}
    check(a.project === project && a.chat === chat, 'wrong project or chat')
    if (method === 'managed.status') {
      check(state.managedInstalled && exact(a), 'unexpected engine status parameters')
      return releaseStatus ? firstStatus : status
    }
    if (method === 'profiles.list') {
      check(exact(a), 'unexpected profile probe')
      profileList = true
      return registrations()
    }
    if (method === 'desktop.inventory') {
      check(exact(a), 'unexpected desktop arguments')
      return {edge: 4096, pixels: 8388608, languages: ['en-US']}
    }
    if (method === 'vision.inventory') {
      check(exact(a), 'unexpected vision arguments')
      vision++
      return {engines: ['qwen', 'omni'].map(id => ({id, ready: !visionGaps && (id !== 'omni' || visionInstalled), edge: 160, pixels: 12800}))}
    }
    if (method === 'component.status') {
      check(exact(a), 'unexpected package probe')
      return {
        items: [runtime, voice, memory, ...visionFiles], stage: '',
        installed: visionInstalled ? {omnivision: {version: '1.32.0', hash: digest(23)}} : {},
        groups: {whisper: ['whisper', 'whisper-tiny'], 'recall-e5': ['recall-e5'], omnivision: visionParts},
        packageIssues: {[voice.id]: {kind: 'missing', updated: now}, [memory.id]: {kind: 'blocked', updated: now}},
      }
    }
    if (method === 'model.restorePackage') {
      const request = permit
      permit = ''
      check(['restore-bad','restore-local','restore-download'].includes(request), 'unapproved model repair')
      const online = request === 'restore-download', target = online ? moved : alpha
      check(exact(a, ['profile','id','updated','source','review','consent']) && a.profile === state.profile.id &&
        a.updated === now && a.id === target.id && a.source === (online ? 'download' : 'local') &&
        a.consent === true && online !== state.profile.offline && !state.stopped, 'unexpected repair scope')
      const keys = ['repo', 'revision', 'file', 'container', 'bytes', 'license']
      check(Object.keys(a.review).length === keys.length && keys.every(k => a.review[k] === target[k]),
        'unexpected file, revision or path in review')
      const current = state.transfers.find(t => t.id === a.id)
      check(current.historyEntry === null && current.state === 'done', 'changed model registration')
      changes.push(request)
      if (request === 'restore-bad') throw Error('Il file non corrisponde al download. La copia è rimasta invariata.')
      if (online) {
        Object.assign(current, {state: 'queued', done: 0, updated: now + 2})
        state.downloads.waiting.push(current.id)
      } else localRestored = true
      return {id: a.id}
    }
    if (method === 'model.use' && permit === 'pick-second-twin') {
      check(exact(a, ['id']) && a.id === twins[1].id, 'picker selected the wrong same-name model')
      permit = ''
      changes.push(method)
      state.settings.model = a.id
      return state.settings
    }
    check(permit === method, 'unexpected IPC ' + method)
    permit = ''
    changes.push(method)
    if (method === 'hub.search') {
      const filters = ['query', 'author', 'format', 'variant', 'language', 'sort', 'consent']
      if (Object.hasOwn(a, 'cursor')) filters.push('cursor')
      check(exact(a, filters) && !state.profile.offline && !a.cursor && a.consent === true, 'unexpected search')
      return {items: [{name: repaired.repo, revision: repaired.revision, downloads: 0, likes: 0, license: 'Fixture',
        tags: [], formats: ['GGUF', 'Strata'], variants: [], quants: [], count: 3}]}
    }
    if (method === 'hub.files') {
      check(exact(a, ['repo', 'revision', 'consent']) && !state.profile.offline && a.repo === repaired.repo &&
        a.revision === repaired.revision && a.consent === true, 'unexpected remote file metadata')
      return [repaired, failed, {...strata, file: 'mirror.strata'}].map(item => ({...item, ticket: 'fixture-only'}))
    }
    if (method === 'download.start') {
      check(!state.profile.offline && exact(a, ['id','consent']) && a.id === voice.id && a.consent === true,
        'retry must request only the reviewed missing weight')
      const current = state.transfers.find(t => t.id === voice.id)
      check(current.state === 'done' && current.historyEntry === null, 'unexpected duplicate or unhidden retry')
      Object.assign(current, {state: 'queued', done: 0, updated: now + 1})
      state.downloads.waiting = [a.id]
      return {id: a.id}
    }
    if (method === 'profiles.startup') {
      check(emptyStandard && profileList && exact(a, ['key','consent']) && a.consent === true &&
        registrations().some(row => row.key === a.key && !row.startup), 'unexpected startup change')
      startup = a.key
      state.startupFallback = false
      return registrations()
    }
    if (method === 'profiles.open') {
      const expected = emptyStandard && state.personalCount === 2 ? 'old' : 'fixture'
      check(profileList && exact(a, ['key','consent']) && a.key === expected && a.consent === true, 'unexpected profile open')
      if (changes.filter(name=>name==='profiles.open').length === 1) return {busy:true}
      if (changes.filter(name=>name==='profiles.open').length === 2) return {busy:true,secondaryOnly:true}
      return null // opening another profile never replaces this window
    }
    if (method === 'profiles.discover') {
      check(profileList && !discovered && exact(a, ['consent']) && a.consent === true, 'unexpected profile discovery')
      discovered = true
      return {added: 1}
    }
    if (method === 'model.inventory') {
      check(exact(a), 'a path or other unexpected inventory arguments were sent')
      inventory = true
      if (visionGaps) return {
        missing: [omni.id], recoverable: [],
        restoreVision: [projection, omni].map(({id, file, repo, revision, bytes, license}) =>
          ({id, file, repo, revision, bytes, license, updated: now,
            ...(id === omni.id ? {kind: 'omni', missing: true} : {kind: 'qwen'})})),
      }
      const toRestore = [alpha, moved].filter(m => (m !== alpha || !localRestored) &&
        state.transfers.some(t => t.id === m.id && t.state === 'done'))
      return {missing: [lost.id, voice.id, memory.id, studio.id, second.id, ...toRestore.map(m => m.id)],
        restorePackages: toRestore.map(m => ({id: m.id, updated: now})), missingSecondary: [second.id], unchecked: [unknown.id],
        recoverable: state.models.some(m => m.id === repaired.id) ? [] : [{id: repaired.id, updated: now}]}
    }
    if (method === 'model.recover') {
      check(inventory && exact(a, ['id','updated','consent']) && a.id === repaired.id &&
        a.updated === now && a.consent === true, 'unexpected model recovery')
      state.models.unshift(registered(repaired))
      return {id: repaired.id}
    }
    if (method === 'model.use') {
      check(exact(a, ['id', 'default']) && a.id === repaired.id && a.default === true &&
        state.models.some(m => m.id === a.id), 'unexpected model selection')
      state.settings.model = a.id
      return state.settings
    }
    reject('unknown request ' + method)
  }
  addEventListener('securitypolicyviolation', event => faults.push('CSP ' + event.violatedDirective))
  const mediaBlocked = () => reject('actual media access attempted')
  Object.defineProperty(navigator, 'mediaDevices', {value: {getUserMedia: mediaBlocked, getDisplayMedia: mediaBlocked}})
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
        case 'call': return structuredClone(await call(payload.method, payload.args || {}))
        default: reject('unexpected platform command ' + op)
      }
    },
  }
  Object.defineProperty(window, '__libraryViewCommand', {value: command})
  Object.defineProperty(window, '__isolatedReport', {value: () => structuredClone({
    faults, changes, permit, vision, selected: state.settings.model, profileList, profileCalls, startup,
  })})
}

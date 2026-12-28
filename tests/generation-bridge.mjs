// Installed by --generation after isolatedBridge. This simulates the native
// contract only. No shell, paths, picker, network, real models or encoder.
export async function generationBridge(prompts) {
  const report = window.__isolatedReport?.()
  if (location.hostname !== '127.0.0.1' || window !== window.top || !report?.api ||
      report.mode !== 'simple' || report.faults.length || window.__generationFixture)
    throw Error('A fresh isolated generation fixture is required')
  const core = window.__TAURI_INTERNALS__
  const invoke = core.invoke.bind(core)
  const { project, chat } = await invoke('call', { method: 'snapshot', args: {} })
  const requests = new Set()
  const inspections = [], runs = [], frames = [], saves = [], closed = [], faults = []
  const portable = []
  const tool = {code:'ffmpeg', name:'FFmpeg fixture', id:'f'.repeat(64), origin:'vendor', component:'package',
    repo:'test/app', file:'ffmpeg.zip', format:'ZIP', bytes:4096, revision:'fixture', license:'Fixture',
    source:'https://example.invalid/ffmpeg', url:'https://example.invalid/license'}
  let downloaded = false, finishTool, installed
  const identity = 'e'.repeat(32)
  let choice, child, statusReads = 0
  let permit, hold, pending, ticket, result
  function check(condition, message) {
    if (condition) return
    faults.push(message)
    throw Error('Invalid synthetic generation operation')
  }
  const keys = (value, fields) => !!value &&
    Object.keys(value).sort().join(',') === [...fields].sort().join(',')
  function authorize(method, args, extra) {
    check(permit === method && args.consent === true, 'missing approval')
    check(keys(args, ['project', 'chat', 'request', 'consent', ...extra]), 'extra IPC field')
    check(/^[0-9a-f]{32}$/.test(args.request) && !requests.has(args.request), 'request reuse')
    requests.add(args.request)
    permit = undefined
  }
  function pixelFrame(output, index) {
    const canvas = document.createElement('canvas')
    canvas.width = output.width
    canvas.height = output.height
    const ctx = canvas.getContext('2d', { alpha: false })
    // The top left pixel identifies the frame independently of the slider.
    ctx.fillStyle = 'rgb(' + (24 + 10 * index) + ', 71, 92)'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(64 + index * 24, canvas.height / 2, 26, 0, 2 * Math.PI)
    ctx.fill()
    ctx.font = '18px Arial'
    ctx.fillText('Prova sintetica · ' + (index + 1) + ' / ' + output.frames, 24, 38)
    const png = canvas.toDataURL('image/png').split(',')[1]
    canvas.width = canvas.height = 0
    return png
  }
  core.invoke = async (op, payload = {}) => {
    const {method, args: a} = payload
    if (op !== 'call') return invoke(op, payload)
    if (method === 'component.status') {
      check(a.project === project && a.chat === chat && keys(a, ['project', 'chat']), 'component scope')
      const inv = await invoke(op, payload)
      inv.items = inv.items.map(pin => pin.code === tool.code ? {...tool} : pin)
      if (installed) inv.installed.ffmpeg = {...installed}
      return inv
    }
    if (method === 'snapshot' && downloaded) {
      const state = await invoke(op, payload)
      state.transfers.push({id:tool.id, size:tool.bytes, done:tool.bytes, updated:1, state:'done', reason:'', meta:{...tool}})
      return state
    }
    if (method === 'download.start') {
      check(permit === 'ffmpeg' && !downloaded && a.id === tool.id && a.consent === true &&
        a.project === project && a.chat === chat && keys(a, ['project', 'chat', 'id', 'consent']), 'unapproved download')
      downloaded = true
      permit = 'install'
      return {id:tool.id}
    }
    if (method === 'component.install') {
      check(permit === 'install' && downloaded && !finishTool && !installed && a.code === tool.code && a.consent === true &&
        a.project === project && a.chat === chat && keys(a, ['project', 'chat', 'code', 'consent']), 'unapproved installation')
      permit = undefined
      return new Promise(resolve => {
        finishTool = () => {
          installed = {hash:'5'.repeat(64), result:'FFmpeg fixture', at:2}
          finishTool = undefined
          resolve({...installed})
        }
      })
    }
    if (!method.startsWith('generation.')) return invoke(op, payload)
    check(a.project === project && a.chat === chat, 'scope')
    if (method === 'generation.catalog') {
      check(keys(a, ['project', 'chat']), 'catalog must not include a prompt')
      return invoke(op, payload)
    }
    if (method === 'generation.portable.status') {
      check(keys(a, ['project','chat']), 'passive status includes only scope')
      if (!child) return {state:'idle'}
      if (++statusReads >= 2) child.state = 'ready'
      return {...child}
    }
    if (method === 'generation.portable.pick') {
      check(permit === 'pick' && !choice && !child && keys(a,['project','chat','cpu','port','consent']) &&
        a.consent && a.port === 8192 && a.cpu === true,'unexpected portable picker')
      portable.push('pick')
      permit = undefined
      choice = {ticket:String(portable.length).padStart(32,'a'),port:a.port,cpu:a.cpu,expiresIn:120,
        folder:'ComfyUI_windows_portable'}
      return {...choice}
    }
    if (method === 'generation.portable.discard') {
      check(keys(a,['project','chat','ticket']) && choice && a.ticket === choice.ticket,'wrong launch discard')
      choice = undefined
      portable.push('discard')
      return null
    }
    if (method === 'generation.portable.start') {
      check(permit === 'start' && !child && choice && keys(a,['project','chat','port','cpu','consent','reviewed','ticket']) &&
        a.port === choice.port && a.cpu === choice.cpu && a.ticket === choice.ticket &&
        a.consent === true && a.reviewed === true,'unexpected portable start')
      choice = permit = undefined
      portable.push('start')
      child = {state:'starting',session:identity,port:a.port,cpu:a.cpu}
      return {...child}
    }
    if (method === 'generation.portable.stop') {
      check(permit === 'stop' && keys(a,['project','chat','session']) && child && a.session===identity,'unexpected stop')
      child = permit = undefined
      portable.push('stop')
      return {state:'idle'}
    }
    if (method === 'generation.inspect') {
      authorize('inspect', a, ['port', 'recipe', ...(child ? ['session'] : [])])
      if (child) check(a.session===identity && child.state==='ready','unbound portable inspection')
      check(!ticket && !result && a.port === 8192 &&
        a.recipe === ['sd15.1', 'wan21.1'][inspections.length], 'unexpected inspection')
      inspections.push(a.recipe)
      ticket = {id: String(inspections.length).padStart(32, '0'), recipe: a.recipe}
      return {ticket: ticket.id, recipe: a.recipe, port: a.port, version: '0.50.0', nodes: 9,
        cpu: true, ram: 8e9, free: null, total: null}
    }
    if (method === 'generation.run') {
      authorize('run', a, ['reviewed', 'ticket', 'options'])
      check(!result && ticket && !ticket.used && ticket.id === a.ticket && a.reviewed === true,
        'missing or consumed ticket')
      const video = ticket.recipe === 'wan21.1'
      const options = a.options
      check(keys(options, ['width', 'height', 'frames', 'steps', 'cfg', 'seed', 'prompt', 'negative']) &&
        options.prompt === prompts[ticket.recipe] && options.negative === '' &&
        options.width === 512 && options.height === (video ? 288 : 512) &&
        options.frames === (video ? 17 : 1) && options.steps === 24 && options.cfg === 7 &&
        Number.isSafeInteger(options.seed) && options.seed >= 0 && options.seed <= 4294967295,
      'unexpected prompt or settings')
      ticket.used = true
      runs.push(ticket.recipe)
      result = {result: String(runs.length + 10).padStart(32, '0'), recipe: ticket.recipe,
        width: options.width, height: options.height, frames: options.frames, fps: video ? 16 : 0}
      return {...result}
    }
    if (method === 'generation.frame') {
      check(keys(a, ['project', 'chat', 'result', 'index']) && result && !pending &&
        a.result === result.result && Number.isInteger(a.index) && a.index >= 0 && a.index < result.frames,
      'unexpected or overlapping frame read')
      frames.push(a.index)
      const png = pixelFrame(result, a.index)
      if (hold !== a.index) return png
      hold = undefined
      return new Promise(resolve => { pending = {index: a.index, release: () => resolve(png)} })
    }
    if (method === 'generation.save') {
      authorize('save', a, ['result', 'format', 'edit'])
      check(result && a.result === result.result && a.edit === false &&
        (result.frames === 1 ? a.format === 'png' : a.format === 'zip' || a.format === 'webm' && installed),
        'unexpected export')
      saves.push(a.format)
      return {saved: true, clip: null}
    }
    if (method === 'generation.close') {
      if (keys(a, ['project', 'chat', 'ticket'])) {
        check(ticket?.used && ticket.id === a.ticket, 'wrong ticket cleanup')
        ticket = undefined
        closed.push('ticket')
      } else {
        check(keys(a, ['project', 'chat', 'result']) && result && result.result === a.result &&
          permit === 'discard', 'wrong result cleanup')
        result = permit = undefined
        closed.push('result')
      }
      return null
    }
    check(false, 'unexpected generation operation')
  }
  window.__generationFixture = action => {
    if (['inspect', 'run', 'save', 'discard', 'pick','start','stop','ffmpeg'].includes(action)) {
      check(!permit, 'unconsumed permission')
      permit = action
    } else if (Number.isInteger(action)) {
      check(result && !pending && hold === undefined && action >= 0 && action < result.frames, 'invalid delay')
      hold = action
    } else if (action === 'release') {
      check(pending, 'no held frame')
      const {release} = pending
      pending = undefined
      release()
    } else if (action === 'finish-tool') {
      check(finishTool && result?.frames === 17, 'finish FFmpeg with a live video preview')
      finishTool()
    } else check(action === undefined, 'unknown fixture command')
    return {inspections, runs, frames, saves, closed, faults, portable, child:!!child, pending: pending?.index ?? -1,
      installing:!!finishTool, active: !!(ticket || result || permit || pending || finishTool || hold !== undefined)}
  }
}

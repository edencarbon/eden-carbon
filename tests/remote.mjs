// In-memory checks only. The client module does not mount without a DOM.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Panel } from '../src/remote/host.ts'
import { acceptsPassword, comparison, current, decision, endpoint, jobs, models } from '../src/remote/protocol.ts'
import { comparison as phoneComparison, onHost, pairData, proposalData, readSession, requestFor } from '../src/remote/mobile/app.js'

const now = 1000000
const id = 'a0b1c2d3e4f5' + '6'.repeat(20)
const request = 'b'.repeat(32)
const code = 'c'.repeat(32)
const token = 'd'.repeat(64)
const device = { id, label: 'Phone 1', ip: '192.168.10.3', scopes: ['status', 'chat', 'queue'], state: 'connected', expires: now + 200 }
const proposal = { id: request, session: id, ip: device.ip, label: device.label, kind: 'chat', state: 'pending', text: 'Question', expires: now + 200 }
const host = { running: true, expires: now + 1000, pairing: null, sessions: [device], proposals: [proposal], audit: [] }
const off = { ...host, running: false, expires: null, sessions: [], proposals: [] }
const local = {
  models: [{ id: 'm'.repeat(64), context: 4096 }, { id: 'small', context: 2048 }],
  jobs: [
    { id: 'queued', kind: 'agent', status: 'queued', spec: {} },
    { id: 'paused', kind: 'agent', status: 'paused', attempt: 2, spec: {} },
    { id: 'max', kind: 'agent', status: 'paused', attempt: 3, spec: {} },
    { id: 'remote', kind: 'agent', status: 'queued', spec: { connection: 'external' } },
    { id: 'generating', kind: 'agent', status: 'running', spec: {} },
    { id: 'chat', kind: 'chat', status: 'queued', spec: {} },
  ],
}

test('Launch uses canonical IPv4 and non-privileged ports', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '172.31.255.1', '192.168.7.20']) {
    assert.deepEqual(endpoint(ip, '8443'), { ip, port: 8443 })
    assert.equal(onHost(new URL('https://' + ip + ':8443/'), true), true)
  }
  for (const ip of ['localhost', '127.0.0.2', '::1', '0.0.0.0', '192.0.2.1', '10.256.1.1', '10.0.01.2',
    '172.15.8.4', '172.32.0.1', '192.169.0.1', '192.168.0.1:8443', ' 10.1.2.3', '10.0.3.8/']) {
    assert.equal(endpoint(ip, '8443'), null)
    assert.equal(onHost({ protocol: 'https:', hostname: ip, port: '8443', pathname: '/' }, true), false)
  }
  for (const port of ['', '08080', '+8443', '443', '1023', '65536', '8443.0', '1e4'])
    assert.equal(endpoint('127.0.0.1', port), null)
  for (const port of ['1024', '65535']) assert.equal(endpoint('127.0.0.1', port).port, Number(port))
})
test('Mobile refuses ambiguous pages, credentials, query strings and fragments', () => {
  const root = 'https://127.0.0.1:8443/'
  assert.equal(onHost(new URL(root), false), false)
  for (const url of [root + '?code=x', root + '#x', root + 'other', 'http://127.0.0.1:8443/',
    'https://name@127.0.0.1:8443/', 'https://localhost:8443/', 'https://192.0.2.1:8443/'])
    assert.equal(onHost(new URL(url), true), false)
})
test('Certificate password constraints use UTF-8 bytes', () => {
  assert.equal(acceptsPassword('é'.repeat(512)), true)
  for (const value of ['', '\0', 'x\0y', 'é'.repeat(513), '\ud800']) assert.equal(acceptsPassword(value), false)
})
test('Public comparison uses the same independent ID on both screens', () => {
  assert.equal(comparison(id), 'A0B1 C2D3 E4F5')
  assert.equal(phoneComparison(id), comparison(id))
  for (const value of [token, '', 'short']) {
    assert.equal(comparison(value), '')
    assert.equal(phoneComparison(value), '')
  }
})
test('Pair payload is minimal and demands a valid nickname, code and scope', () => {
  assert.deepEqual(pairData(' Tél. 1 ', code.toUpperCase().match(/.{4}/g).join(' '), ['chat']),
    { label: 'Tél. 1', code, scopes: ['chat'] })
  for (const name of ['', ' ', 'a'.repeat(41), 'A\nB', '<b>phone</b>', 'text\u202e'])
    assert.equal(pairData(name, code, ['chat']), null)
  for (const scopes of [[], ['status', 'status'], ['other'], ['chat', 'files']])
    assert.equal(pairData('Phone', code, scopes), null)
  assert.equal(pairData('Phone', token, ['status']), null)
})
test('Browser uses a closed POST vocabulary with exact origin and no ambient credentials', () => {
  const pair = requestFor('pair', { code, label: 'Phone', scopes: ['status'], ignored: true })
  assert.equal(pair.path, '/api/pair')
  assert.equal(pair.init.headers.Authorization, undefined)
  assert.deepEqual(JSON.parse(pair.init.body), { code, label: 'Phone', scopes: ['status'] })
  for (const method of ['state', 'disconnect', 'propose']) {
    const { path, init } = requestFor(method, { kind: 'pause', text: '', extra: 'ignored' }, token)
    assert.equal(path, '/api/' + method)
    assert.equal(init.mode, 'same-origin')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.referrerPolicy, 'same-origin')
    assert.equal(init.method, 'POST')
    assert.equal(init.headers['Content-Type'], 'application/json')
    assert.equal(init.headers['X-EDEN-Remote'], '1')
    assert.equal(init.headers.Authorization, 'Bearer ' + token)
    assert.equal(init.body.includes(token), false)
    assert.equal(path.includes(token), false)
    assert.deepEqual(JSON.parse(init.body), method === 'propose' ? { kind: 'pause', text: '' } : {})
  }
  for (const method of ['call', 'file', 'stop', 'remote.start']) assert.throws(() => requestFor(method, {}, token))
  assert.throws(() => requestFor('pair', {}, token))
  assert.throws(() => requestFor('state', {}, id))
  assert.throws(() => requestFor('state', {}))
})
test('One scope does not grant another. Queue requests never contain local targets', () => {
  assert.deepEqual(proposalData('chat', '  hello  ', ['chat']), { kind: 'chat', text: 'hello' })
  assert.deepEqual(proposalData('resume', '', ['queue']), { kind: 'resume', text: '' })
  assert.equal(proposalData('chat', '🚢'.repeat(2000), ['chat']).text.length, 4000)
  for (const message of [' ', 'a'.repeat(2001), 'a\tb', 'a\u2066b', 'a\u200bb', '\ud800'])
    assert.equal(proposalData('chat', message, ['chat']), null)
  assert.equal(proposalData('chat', 'hello', ['queue', 'status']), null)
  assert.equal(proposalData('pause', '', ['chat']), null)
  assert.equal(proposalData('pause', 'queued', ['queue']), null)
  assert.equal(proposalData('stop', '', ['queue']), null)
})
test('Awaiting approval never discloses content or queue state', () => {
  const sent = new Map([[request, { kind: 'chat', text: 'Original' }]])
  const previous = { id, sent, requested: ['status', 'chat'] }
  const raw = { id, expires: now, state: 'pending', scopes: [], summary: { running: 1, queued: 2, paused: false },
    requests: [{ id: request, kind: 'chat', state: 'done', reply: 'Not available' }] }
  assert.deepEqual(readSession(raw, previous), { state: 'pending', scopes: [], expires: now, summary: null, requests: [] })
  assert.equal(readSession({ ...raw, id: code }, previous), null)
  assert.equal(readSession({ ...raw, scopes: ['queue'] }, previous), null)
  assert.equal(readSession({ ...raw, state: 'connected' }, previous), null)
  assert.equal(readSession(raw, { ...previous, state: 'connected', scopes: ['status'] }), null)
})
test('Only locally proposed requests and completed approved answers are displayed', () => {
  const previous = { id, sent: new Map([[request, { kind: 'chat', text: 'Original' }]]), requested: ['chat', 'status'] }
  const row = { id: request, kind: 'chat', state: 'running', text: 'Other', reply: 'Hidden' }
  const raw = { id, state: 'connected', expires: now, scopes: ['chat'], summary: { running: 1, queued: 0, paused: false, private: 'ignored' },
    requests: [row, { ...row, id: code }, { ...row, kind: 'pause' }] }
  assert.deepEqual(readSession(raw, previous).requests, [{ id: request, kind: 'chat', state: 'running', text: 'Original', reply: '' }])
  assert.equal(readSession(raw, previous).summary, null)
  const reply = '<b>Plain text</b>'
  const done = readSession({ ...raw, requests: [{ ...row, state: 'done', reply }] }, previous)
  assert.equal(done.requests[0].reply, reply)
  assert.equal(done.requests[0].text, 'Original')
  const visible = readSession({ ...raw, scopes: ['status'] }, previous)
  assert.deepEqual(visible.summary, { running: 1, queued: 0, paused: false })
  assert.deepEqual(visible.requests, [])
})
test('A matching device still requires a reviewed nonempty subset of its requested scopes', () => {
  const pending = { ...device, state: 'pending', scopes: ['chat', 'status'] }
  const snapshot = { ...host, sessions: [pending], proposals: [] }
  const focus = { type: 'device', device: pending }
  const answer = (scopes, confirmed = true, allow = true) => decision(focus, snapshot, local, allow, confirmed, scopes, '', now)
  assert.equal(answer(['chat'], false), null)
  for (const scopes of [[], ['chat', 'queue'], ['chat', 'chat'], ['unknown']]) assert.equal(answer(scopes), null)
  assert.deepEqual(answer(['chat']), { method: 'pair', args: { session: id, scopes: ['chat'], allow: true, reviewed: true } })
  assert.deepEqual(answer(['chat'], false, false).args.scopes, [])
  assert.equal(current(focus, snapshot, pending.expires), false)
  assert.equal(current(focus, host, now), false)
})
test('Host approval is bound to the exact proposal, session and installed model', () => {
  const focus = { type: 'proposal', proposal }
  const model = local.models[0].id
  assert.deepEqual(models(local), [local.models[0]])
  const answer = (snapshot, choice, confirmed = true) => decision(focus, snapshot, local, true, confirmed, [], choice, now)
  assert.deepEqual(answer(host, model), { method: 'decide', args: { request, kind: 'chat', text: 'Question', allow: true, reviewed: true, model } })
  assert.equal(answer(host, model, false), null)
  assert.equal(answer(host, 'small'), null)
  for (const patch of [{ text: 'Changed' }, { ip: '127.0.0.1' }, { session: code }, { kind: 'pause' }, { id: code }, { state: 'review' }])
    assert.equal(answer({ ...host, proposals: [{ ...proposal, ...patch }] }, model), null)
  for (const snapshot of [off, { ...host, expires: now }, { ...host, sessions: [] },
    { ...host, sessions: [{ ...device, scopes: ['status'] }] }]) assert.equal(answer(snapshot, model), null)
})
test('A second decision shares only the exact reply or withholds it', () => {
  const p = { ...proposal, state: 'review', reply: 'The exact answer.\nLine 2' }
  const focus = { type: 'proposal', proposal: p }
  const snapshot = { ...host, proposals: [p] }
  const answer = (allow, reviewed, state = snapshot) => decision(focus, state, local, allow, reviewed, [], '', now)
  assert.equal(answer(true, false), null)
  assert.deepEqual(answer(true, true), { method: 'reply', args: { request, reply: p.reply, allow: true, reviewed: true } })
  assert.equal(answer(false, false).args.allow, false)
  assert.equal(answer(true, true, { ...snapshot, proposals: [{ ...p, reply: 'Changed' }] }), null)
})
test('Queue approval applies to one eligible local job only', () => {
  assert.deepEqual(jobs(local, 'pause').map(j => j.id), ['queued'])
  assert.deepEqual(jobs(local, 'resume').map(j => j.id), ['paused'])
  for (const kind of ['pause', 'resume']) {
    const p = { ...proposal, kind, text: '' }
    const target = kind === 'pause' ? 'queued' : 'paused'
    const snapshot = { ...host, proposals: [p] }
    const answer = choice => decision({ type: 'proposal', proposal: p }, snapshot, local, true, true, [], choice, now)
    assert.deepEqual(answer(target), { method: 'decide', args: { request, kind, text: '', allow: true, reviewed: true, target } })
    for (const invalid of ['', 'remote', 'generating', 'max', 'chat']) assert.equal(answer(invalid), null)
  }
})

function pendingResult() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}
function presenter(respond) {
  const calls = []
  const panel = new Panel('project', async (method, args) => {
    calls.push({ method, args })
    return respond(method, args)
  }, () => {})
  return { panel, calls, leave: panel.mount() }
}
test('Opening the page only reads local IPC. Cancelling the native picker keeps the host off', async t => {
  const { panel, calls, leave } = presenter(method => method === 'remote.status' ? off : null)
  t.after(leave)
  await panel.read()
  await panel.start('127.0.0.1', '8443', 'fixture', false)
  await panel.start('192.0.2.1', '8443', 'fixture', true)
  await panel.start('127.0.0.1', '8443', '', true)
  assert.ok(calls.every(call => call.method === 'remote.status'))
  await panel.start('127.0.0.1', '8443', 'fixture', true)
  assert.equal(panel.get().host.running, false)
  const starts = calls.filter(call => call.method === 'remote.start')
  assert.equal(starts.length, 1)
  assert.deepEqual(starts[0].args, {
    ip: '127.0.0.1', port: 8443, password: 'fixture', consent: true, keyNotice: true, project: 'project',
  })
  assert.equal(JSON.stringify(panel.get()).includes('fixture'), false)
})
test('Unexpected bridge diagnostics never expose the certificate password or a private path', async t => {
  const { panel, leave } = presenter((method, args) => {
    if (method === 'remote.start') throw Error('private-example.pfx ' + args.password)
    return off
  })
  t.after(leave)
  await panel.read()
  await panel.start('127.0.0.1', '8443', 'fixture-secret', true)
  assert.equal(panel.get().error, 'Richiesta remota non riuscita')
  assert.equal(JSON.stringify(panel.get()).includes('fixture-secret'), false)
  assert.equal(JSON.stringify(panel.get()).includes('private-example'), false)
})
test('If the picker completes after navigation, stop the late host for its original project', async () => {
  const delayed = pendingResult()
  const { panel, calls, leave } = presenter(method => method === 'remote.start' ? delayed.promise : off)
  await panel.read()
  const launching = panel.start('127.0.0.1', '8443', 'fixture', true)
  leave()
  delayed.resolve(host)
  await launching
  assert.deepEqual(calls.at(-1), { method: 'remote.stop', args: { project: 'project' } })
  assert.deepEqual(panel.get(), {})
})
test('Withdraw an unused invitation on navigation without sending the code back to the host', async () => {
  let state = host
  const expires = Date.now() + 60000
  const { panel, calls, leave } = presenter(method => {
    if (method === 'remote.invite') {
      state = { ...host, pairing: { expires } }
      return { code, expires }
    }
    return state
  })
  try {
    await panel.read()
    await panel.invite()
    assert.equal(panel.get().invite.code, code)
    await panel.invite()
    assert.equal(calls.filter(call => call.method === 'remote.invite').length, 1)
  } finally { leave() }
  assert.deepEqual(calls.at(-1), { method: 'remote.cancelInvite', args: { project: 'project' } })
  assert.equal(JSON.stringify(calls).includes(code), false)
  assert.deepEqual(panel.get(), {})
})
test('Loss of host state disables approvals but keeps the stop action available', async t => {
  let reachable = true
  const { panel, calls, leave } = presenter(method => {
    if (method === 'remote.status' && !reachable) throw Error('unreachable')
    return host
  })
  t.after(leave)
  await panel.read()
  reachable = false
  await panel.read()
  assert.equal(panel.get().host, undefined)
  assert.equal(panel.get().stale, true)
  await panel.invite()
  assert.equal(calls.some(c => c.method === 'remote.invite'), false)
  await panel.stop()
  assert.equal(calls.some(c => c.method === 'remote.stop'), true)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { draftIssue, authorized, chatDraftGoal, coordinatorOwner, lengthFor, targets } from '../src/routines/handoff.ts'
import {
  available, canAppend, flowOptions, flowResult, inspect, mcpResult, pluginResult, sameResult, shown,
} from '../src/toolbridge/source.ts'

// Pure data only. No UI, storage, IPC, external service, inference or model.
const project = 'p'
const session = { project, chat: 'c', paused: false, stopped: false, profile: { offline: false } }
const server = { id: 'm', active: true, tools: [{ name: 'read', allowed: true }] }
const output = { tool: 'read', text: 'Example <b>text</b>', error: false, skipped: 1 }
const receipt = { server: 'm', output }
const manifest = { kind: 'plugin', permissions: ['text.transform'], operation: 'deduplicate' }
const row = { enabled: true, id: 'e', rev: 1, manifest }
const job = {
  id: 'j', title: 'Flow', modified: 18, kind: 'flow', status: 'done',
  spec: { destination: 'Bozza Markdown', prompt: 'Hidden prompt', refs: ['hidden reference'] },
  result: { note: 'n', text: 'Saved answer' },
}
const note = { id: 'n', excluded: 0, archived: 0 }
const state = { ...session, jobs: [job], notes: [note], chats: [{ id: 'c' }] }
const source = flowResult(state, 'j')

test('only an active, matching and permitted MCP receipt offers its visible text', () => {
  const got = mcpResult(project, server, receipt, false)
  assert.deepEqual(got, { kind: 'mcp', project, id: 'm', revision: 'read', text: output.text })
  assert.equal(shown(got, inspect(got).parts[0]), output.text)
  assert.equal(mcpResult(project, server, receipt, true), null)
  assert.equal(mcpResult(project, server, { ...receipt, server: 'another' }, false), null)
  assert.equal(mcpResult(project, server, { server: 'm' }, false), null)
  for (const change of [{ active: false }, { tools: [] }, { tools: [{ name: 'read', allowed: false }] }]) {
    assert.equal(mcpResult(project, { ...server, ...change }, receipt, false), null)
  }
  for (const change of [{ tool: 'unlisted' }, { error: true }, { text: '' }, { text: '\n\t ' }]) {
    assert.equal(mcpResult(project, server, { server: 'm', output: { ...output, ...change } }, false), null)
  }
  assert.equal(shown({ ...got, text: 'a\u202eb' }, { start: 0, end: 3 }), 'a\\u202eb')
})

test('only the visible output of the four text operations can be offered', () => {
  const out = { text: 'Visible', statistics: { words: 1 }, request: 'private' }
  for (const operation of ['statistics', 'deduplicate', 'checklist', 'template']) {
    const got = pluginResult(project, { ...row, manifest: { ...manifest, operation } }, out, false)
    assert.deepEqual(got, { kind: 'plugin', project, id: row.id, revision: row.rev, text: out.text })
  }
  assert.equal(pluginResult(project, row, out, true), null)
  assert.equal(pluginResult(project, { ...row, enabled: false }, out, false), null)
  assert.equal(pluginResult(project, row, { text: ' ' }, false), null)
  for (const change of [
    { kind: 'skill' }, { operation: 'unknown' }, { permissions: ['chat.draft'] },
    { permissions: ['text.transform', 'chat.draft'] },
  ]) {
    assert.equal(pluginResult(project, { ...row, manifest: { ...manifest, ...change } }, out, false), null)
  }
})

test('the node selector exports only safe metadata and resolves the original committed response', () => {
  assert.deepEqual(flowOptions(state), [{ id: 'j', title: 'Flow', modified: 18, destination: 'Bozza Markdown' }])
  assert.equal(source.text, job.result.text)
  assert.equal(flowResult(state, 'j', 'Streaming fragment'), null)
  assert.equal(flowResult(state, 'j', 'Hidden prompt'), null)
  assert.equal(flowResult(state, 'missing'), null)
  assert.equal(flowResult({ ...state, jobs: [] }, 'j'), null)
  assert.deepEqual(flowResult(state, 'j', job.result.text), source)
  const chat = { ...job, spec: { destination: 'Risposta chat' }, result: { chat: 'c', text: 'Chat output' } }
  assert.equal(flowResult({ ...state, jobs: [chat] }, 'j').text, 'Chat output')
  assert.equal(flowResult({ ...state, jobs: [chat], chats: [] }, 'j'), null)
  const report = { ...job, spec: { destination: 'Report Markdown' }, title: 'Title\u202e' }
  assert.equal(flowOptions({ ...state, jobs: [report] })[0].title, '')
  assert.equal(flowResult({ ...state, jobs: [report] }, 'j').text, job.result.text)
})

test('the same exclusions apply in the jobs panel and the node selector', () => {
  function absent(modified) {
    assert.equal(flowResult(modified, 'j'), null)
    assert.deepEqual(flowOptions(modified), [])
  }
  for (const status of ['approval', 'writing', 'running', 'cancelled', 'error', 'interrupted', 'queued']) {
    absent({ ...state, jobs: [{ ...job, status }] })
  }
  for (const change of [
    { kind: 'routine' }, { spec: {} }, { spec: { destination: 'Risposta chat' } },
    { result: {} }, { result: { ...job.result, chat: 'c' } }, { result: { ...job.result, error: 'failed' } },
    { result: { ...job.result, note: 'other' } }, { result: { ...job.result, text: '' } },
  ]) absent({ ...state, jobs: [{ ...job, ...change }] })
  absent({ ...state, project: '' })
  absent({ ...state, notes: [] })
  absent({ ...state, notes: [{ ...note, archived: 1 }] })
  absent({ ...state, notes: [{ ...note, excluded: 1 }] })
})

test('a change of project, source, permission or job result invalidates the open review', () => {
  const target = { project, chat: 'c' }
  const mcp = mcpResult(project, server, receipt, false)
  assert.ok(available(session, source))
  assert.ok(canAppend(session, target))
  for (const s of [null, { ...session, project: 'q' }, { ...session, stopped: true }, { ...session, paused: true }]) {
    assert.equal(available(s, source), false)
    assert.equal(canAppend(s, target), false)
  }
  const offline = { ...session, profile: { offline: true } }
  assert.equal(available(offline, mcp), false)
  assert.equal(canAppend(offline, target), false)
  assert.equal(available(offline, source), true)
  assert.equal(canAppend({ ...session, chat: 'other' }, target), false)
  assert.equal(sameResult(source, null), false)
  assert.equal(sameResult(source, { ...source }), true)
  for (const change of [{ id: 'other' }, { revision: 3 }, { text: 'different' }, { project: 'q' }, { kind: 'mcp' }]) {
    assert.equal(sameResult(source, { ...source, ...change }), false)
  }
})

test('a whole-result scan catches a marker split across a block boundary', () => {
  const marker = ['pass', 'word', '=', 'example'].join('')
  const raw = ' '.repeat(16384 - 3) + marker + ' '.repeat(132000)
  for (const text of [raw, 'a\u202eb', 'a\u200bb', 'a\u2063b']) {
    assert.deepEqual(inspect({ ...source, text }), { ok: false, issue: 'sensitive' })
  }
  const tool = mcpResult(project, server, receipt, false)
  assert.equal(inspect({ ...tool, revision: marker }).issue, 'sensitive')
  assert.equal(inspect({ ...source, text: ' \t \n' }).issue, 'invalid')
  assert.equal(inspect({ ...tool, text: 'é'.repeat(65537) }).issue, 'invalid')
  assert.equal(inspect({ ...tool, text: 'é'.repeat(65536) }).parts.length, 1)
  assert.equal(inspect({ ...source, kind: 'plugin', text: 'é'.repeat(125001) }).issue, 'invalid')
})

test('large results are partitioned losslessly with bounded individual previews', () => {
  for (const text of [
    'a'.repeat(16383) + '🪐' + 'b'.repeat(132000),
    'x'.repeat(16383) + '\r\n' + 'y'.repeat(132000),
    ('z'.repeat(14900) + '\n').repeat(10),
    'ç'.repeat(65537),
  ]) {
    const input = { ...source, text }
    const { parts } = inspect(input)
    assert.ok(parts.length > 1)
    assert.equal(parts[0].start, 0)
    assert.equal(parts.at(-1).end, text.length)
    assert.equal(parts.map(part => shown(input, part)).join(''), text)
    for (const part of parts) {
      const block = shown(input, part)
      assert.ok(block.length > 0 && Buffer.byteLength(block) <= 131072)
      assert.doesNotMatch(block, /^[\udc00-\udfff]|[\ud800-\udbff]$/)
      assert.ok(!block.endsWith('\r'))
    }
  }
})

test('all five destinations require separate consent and still validate edited text', () => {
  const choices = ['chat', 'image', 'video', 'automations', 'note']
  for (const to of choices) {
    assert.equal(authorized(project, project, source.text, to, choices, true, false), false)
    assert.equal(authorized(project, 'other', source.text, to, choices, true, true), false)
    assert.equal(authorized(project, project, source.text, to, choices, true, true), true)
    assert.ok(draftIssue(to, 'a\u202eb'))
    assert.ok(draftIssue(to, ''))
  }
  assert.ok(draftIssue('chat', 'a'.repeat(20001)))
  assert.ok(draftIssue('automations', 'ç'.repeat(4001)))
  assert.ok(draftIssue('image', 'a'.repeat(701)))
  assert.ok(draftIssue('video', 'a'.repeat(701)))
})

test('coordinator receives text only through an explicit destination and fresh review', () => {
  const to = 'coordinator'
  const text = 'Plan a short presentation.'
  const allowed = targets(['chat',to])
  assert.deepEqual(allowed,['chat',to])
  for (const choices of [targets(), ['chat'], ['chat','automations','image','video','note'], ['mcp']]) {
    assert.equal(authorized(project,project,text,to,choices,true,true),false)
  }
  assert.equal(authorized(project,project,text,to,allowed,false,false),false)
  assert.equal(authorized(project,project,text,to,allowed,true,false),false)
  assert.equal(authorized(project,'other',text,to,allowed,true,true),false)
  assert.equal(authorized(project,project,text,to,allowed,true,true),true)
  assert.deepEqual(lengthFor(to,'é'.repeat(20000)),{count:20000,max:20000,unit:''})
  assert.equal(draftIssue(to,'é'.repeat(20000)),'')
  for (const value of ['\n', '/stop', '  /chat sample', 'a\u202eb', 'ＰＡＳＳＷＯＲＤ＝sample', 'a'.repeat(20001)]) {
    assert.ok(draftIssue(to,value))
    assert.equal(authorized(project,project,value,to,allowed,true,true),false)
  }
})

test('review owner is specific to the selected library, profile, project and chat', () => {
  const s = {...session, profile:{id:'local'}, projects:[{id:project,archived:0}], chats:[{id:'c'}]}
  const key = coordinatorOwner(s)
  assert.ok(key)
  assert.equal(coordinatorOwner({...s,profile:{...s.profile,locale:'es'}}),key)
  assert.equal(coordinatorOwner(null),undefined)
  for (const patch of [
    {profile:{id:'other'}}, {personalProfile:true}, {portable:true}, {restored:true},
    {chat:'d',chats:[{id:'d'}]}, {project:'q',projects:[{id:'q',archived:0}]},
  ]) {
    const changed = coordinatorOwner({...s,...patch})
    assert.ok(changed)
    assert.notEqual(changed,key)
  }
  for (const patch of [{projects:[]},{chats:[]},{projects:[{id:project,archived:1}]},{profile:{id:''}}]) {
    assert.equal(coordinatorOwner({...s,...patch}),undefined)
  }
})

test('chat tools offer only plain text from the same chat, never commands, provider tokens or references', () => {
  const s = {
    ...session,profile:{id:'local'},projects:[{id:project,archived:0}],
    chats:[{id:'c',draft:'old draft',refs:[{id:'attachment'},{type:'provider',id:'pin'}]}],
  }
  const before = structuredClone(s)
  const owner = coordinatorOwner(s)
  const text = '  Organizza le idee\nA / B · https://example.test/notes  '
  assert.equal(chatDraftGoal(owner,s,text),text)
  assert.equal(chatDraftGoal(owner,s,'è'.repeat(20000)),'è'.repeat(20000))
  for (const input of [
    '', '   ', '/stop', '  /image example', '/unknown:arg', '／ｐｌａｎ test',
    'test\n/video prompt', 'text /agents', ' @PrOvIdEr example', 'text @provider',
    '＠ｐｒｏｖｉｄｅｒ sample', 'token=example', 'ＴＯＫＥＮ＝example',
    'text\u202e', 'x'.repeat(20001),
  ]) assert.equal(chatDraftGoal(owner,s,input),undefined)
  assert.equal(chatDraftGoal(undefined,s,text),undefined)
  assert.equal(chatDraftGoal(owner,null,text),undefined)
  for (const patch of [
    {profile:{id:'other'}}, {personalProfile:true}, {portable:true}, {restored:true},
    {chat:'d',chats:[{id:'d'}]}, {project:'q',projects:[{id:'q',archived:0}]},
  ]) assert.equal(chatDraftGoal(owner,{...s,...patch},text),undefined)
  assert.deepEqual(s,before)
})

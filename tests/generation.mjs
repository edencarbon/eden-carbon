// Pure in-memory contract tests. No Tauri, disk, model, network or codec is used.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draft, forbidden, length, permittedText, portNumber, validate } from '../src/studio/generation/recipe.ts'
import { Session } from '../src/studio/generation/session.ts'

const image = {
  recipe: 'sd15.1', sizes: [[512, 512], [512, 640]], frames: [1], fps: 0,
  defaults: { width: 512, height: 512, frames: 1, prompt: '', negative: '', seed: 0, steps: 24, cfg: 7 },
}
const video = {
  recipe: 'wan21.1', sizes: [[512, 288], [288, 512]], frames: [17, 33], fps: 16,
  defaults: { ...image.defaults, height: 288, frames: 17, steps: 30, cfg: 6 },
}
const form = { ...draft(image, '0'), prompt: 'A lake at sunrise' }
const options = { ...form, seed: 0 }
const checked = { ticket: 'ticket', recipe: image.recipe, port: 8188 }
const output = { result: 'image', recipe: image.recipe, width: 512, height: 512, fps: 0, frames: 1 }

test('Only literal numeric ports can leave the UI', () => {
  for (const n of [1024, 8188, 65535]) assert.equal(portNumber(String(n)), n)
  for (const input of ['0', '1023', '65536', '', ' 8188', '08188', '8188\n', '8188.0', '8e3', '+8188',
                       'http://127.0.0.1:8188', 'localhost', '8188/queue', '8188 --listen', '８１８８'])
    assert.equal(portNumber(input), null, input)
})
test('Preserve exact text. Never send local form extras, paths or workflows', () => {
  const clean = validate(image, { ...form, scratch: true, model: 'not a path', workflow: {} })
  assert.deepEqual(clean, { ok: true, options })
  assert.equal(length('🌊'.repeat(700)), 700)
  const prompt = '🌊'.repeat(700)
  const upper = validate(image, { ...form, prompt, negative: 'x'.repeat(350), steps: 40, cfg: 12, seed: '4294967295' })
  assert.equal(upper.ok, true)
  assert.equal(upper.options.prompt, prompt)
  assert.equal(upper.options.seed, 4294967295)
  for (const patch of [
    { prompt: '' }, { prompt: '\n   ' }, { prompt: prompt + 'x' }, { negative: 'x'.repeat(351) },
    { width: 640 }, { frames: 17 }, { steps: 7 }, { steps: 41 }, { steps: 8.5 }, { cfg: 4.2 },
    { cfg: Infinity }, { cfg: 12.5 }, { cfg: 0.5 }, { seed: '' }, { seed: '-1' },
    { seed: '1e3' }, { seed: '4294967296' }, { seed: '0x1' }, { seed: '1.1' },
  ]) assert.equal(validate(image, { ...form, ...patch }).ok, false, JSON.stringify(patch))
  const movie = { ...draft(video, '1'), prompt: '🗻\n雪', frames: 33 }
  assert.equal(validate(video, movie).ok, true)
  assert.equal(validate(video, { ...movie, frames: 18 }).ok, false)
  assert.equal(validate(video, { ...movie, width: 288 }).ok, false)
})
test('Reject unsafe tokens in both prompts, including control characters and unpaired surrogates', () => {
  assert.equal(permittedText('🌄' + '()'.repeat(12)), true)
  for (const text of ['EmBeDdInG:x', 'embedding(', 'https://x', '\t', '\u0090', '\u202e', '\u2067',
                      '\ud800', '\udfff', ')'.repeat(25), '['.repeat(25), '\\'.repeat(25)]) {
    assert.equal(permittedText(text), false)
    for (const key of ['prompt', 'negative']) assert.equal(validate(image, { ...form, [key]: text }).ok, false)
  }
})
test('Pause, Stop and local-only mode independently block access', () => {
  const valid = { stopped: false, paused: false, profile: { offline: false } }
  assert.equal(forbidden(valid), '')
  for (const patch of [{ paused: true }, { stopped: true }, { profile: { offline: true } }])
    assert.ok(forbidden({ ...valid, ...patch }))
})

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}
function setup(t, overrides = {}) {
  const calls = []
  const handlers = { 'generation.inspect': checked, 'generation.run': output, ...overrides }
  let live = true
  const session = new Session('project-A', async (method, args) => {
    calls.push({ method, args })
    const response = handlers[method] ?? null
    return typeof response === 'function' ? response(args) : response
  }, () => live)
  t.after(() => session.clear())
  const sent = method => calls.filter(c => c.method === method).map(c => c.args)
  return { session, calls, sent, leave: () => { live = false } }
}
test('Only an explicit review submits. Inspection and save never disclose prompts', async t => {
  const { session, calls, sent } = setup(t, { 'generation.frame': 'png' })
  assert.equal(calls.length, 0)
  await session.inspect(image.recipe, 80)
  assert.equal(calls.length, 0)
  await session.inspect(image.recipe, 8188)
  const [inspect] = sent('generation.inspect')
  assert.deepEqual(Object.keys(inspect).sort(), ['consent', 'port', 'project', 'recipe', 'request'])
  assert.equal(inspect.consent, true)
  assert.equal(sent('generation.run').length, 0)
  await session.run({ ...checked }, options)
  assert.equal(sent('generation.run').length, 0)
  const check = session.get().check
  await Promise.all([session.run(check, options), session.run(check, options)])
  const runs = sent('generation.run')
  assert.equal(runs.length, 1)
  assert.equal(runs[0].reviewed, true)
  assert.equal(runs[0].consent, true)
  assert.deepEqual(runs[0].options, options)
  assert.equal(runs[0].ticket, check.ticket)
  assert.equal(session.get().check, undefined)
  const result = session.get().result
  for (const index of [-1, 0.5, 1]) assert.equal(await session.frame(result, index), undefined)
  assert.equal(await session.frame(result, 0), 'png')
  assert.equal(sent('generation.frame').length, 1)
  await session.save(result, 'webm', false, assert.fail)
  await session.save(result, 'png', true, assert.fail)
  assert.equal(sent('generation.save').length, 0)
  await session.save(result, 'png', false, assert.fail)
  const [save] = sent('generation.save')
  assert.deepEqual(Object.keys(save).sort(), ['consent', 'edit', 'format', 'project', 'request', 'result'])
  assert.equal(session.get().result, result, 'dismissing the native picker keeps the preview')
  assert.equal(session.get().notice, undefined)
  const ids = [inspect.request, runs[0].request, save.request]
  for (const id of ids) assert.match(id, /^[\da-f]{32}$/)
  assert.equal(new Set(ids).size, ids.length)
  session.clear()
  assert.equal(await session.frame(result, 0), undefined)
  assert.ok(sent('generation.close').some(c => c.result === output.result))
  assert.ok(calls.every(c => c.args.project === 'project-A'))
})
test('Manual cancellation revokes the exact request and drops a racing ticket', async t => {
  const delayed = deferred()
  const { session, sent } = setup(t, { 'generation.inspect': delayed.promise })
  const pending = session.inspect(image.recipe, 8188)
  session.cancel()
  session.cancel()
  delayed.resolve(checked)
  await pending
  assert.deepEqual(sent('generation.cancel'), [{ project: 'project-A', request: sent('generation.inspect')[0].request }])
  assert.deepEqual(sent('generation.close'), [{ project: 'project-A', ticket: checked.ticket }])
  assert.equal(session.get().check, undefined)
  assert.equal(session.get().job, undefined)
})
test('Changing project during generation releases a late result without showing it', async t => {
  const delayed = deferred()
  const { session, leave, sent } = setup(t, { 'generation.run': delayed.promise })
  await session.inspect(image.recipe, 8188)
  const pending = session.run(session.get().check, options)
  leave()
  session.clear()
  delayed.resolve(output)
  await pending
  await session.inspect(image.recipe, 8188)
  assert.equal(sent('generation.inspect').length, 1)
  assert.deepEqual(session.get(), {})
  assert.ok(sent('generation.close').some(c => c.result === output.result && c.project === 'project-A'))
})
test('A failed submission cannot be retried with the same ticket', async t => {
  const { session, sent } = setup(t, { 'generation.run': () => { throw Error('busy') } })
  await session.inspect(image.recipe, 8188)
  const check = session.get().check
  await session.run(check, options)
  await session.run(check, options)
  assert.equal(sent('generation.run').length, 1)
  assert.equal(session.get().error, 'busy')
  assert.equal(session.get().job, undefined)
  assert.equal(session.get().check, undefined)
  assert.ok(sent('generation.close').some(c => c.ticket === checked.ticket))
})
test('Video handoff only accepts an explicit WebM edit and closes stale media handles', async t => {
  const delayed = deferred()
  const { session, sent, leave } = setup(t, {
    'generation.inspect': { ...checked, recipe: video.recipe },
    'generation.run': { ...output, height: 288, fps: 16, frames: 17, recipe: video.recipe },
    'generation.save': delayed.promise,
  })
  await session.inspect(video.recipe, 8188)
  await session.run(session.get().check, { ...video.defaults, prompt: form.prompt })
  const result = session.get().result
  await session.save(result, 'png', false, assert.fail)
  await session.save(result, 'zip', true, assert.fail)
  assert.equal(sent('generation.save').length, 0)
  let opened = false
  const pending = session.save(result, 'webm', true, () => { opened = true })
  leave()
  session.clear()
  delayed.resolve({ saved: true, clip: { ticket: 'movie' } })
  await pending
  assert.equal(opened, false)
  assert.deepEqual(sent('media.close'), [{ project: 'project-A', ticket: 'movie' }])
})

test('A clip with a different frame rate cannot be previewed, saved or reused', async t => {
  const { session, sent } = setup(t, {
    'generation.inspect': { ...checked, recipe: video.recipe },
    'generation.run': { ...output, height: 288, fps: 24, frames: 17, recipe: video.recipe },
  })
  await session.inspect(video.recipe, 8188)
  await session.run(session.get().check, { ...video.defaults, prompt: form.prompt })
  assert.equal(session.get().error, 'Formato del risultato inatteso.')
  assert.equal(session.get().result, undefined)
  assert.ok(sent('generation.close').some(c => c.result === output.result))
  assert.equal(sent('generation.save').length, 0)
})

test('Only an acknowledged export may report success or open an editor', async t => {
  const replies = [
    { saved: false, clip: { ticket: 'rejected' } },
    { saved: 'true', clip: null },
    { saved: true, clip: { ticket: 'unexpected' } },
    { saved: true, clip: null },
    { saved: true, clip: null },
  ]
  const { session, sent } = setup(t, {
    'generation.inspect': { ...checked, recipe: video.recipe },
    'generation.run': { ...output, height: 288, fps: 16, frames: 17, recipe: video.recipe },
    'generation.save': () => replies.shift(),
  })
  await session.inspect(video.recipe, 8188)
  await session.run(session.get().check, { ...video.defaults, prompt: form.prompt })
  const result = session.get().result
  const opened = []
  const save = edit => session.save(result, edit ? 'webm' : 'zip', edit, clip => opened.push(clip))
  for (const edit of [true, false, false]) {
    await save(edit)
    assert.equal(session.get().notice, undefined)
    assert.equal(session.get().error, 'Formato del risultato inatteso.')
    assert.equal(session.get().result, result)
  }
  assert.deepEqual(sent('media.close').map(x => x.ticket), ['rejected', 'unexpected'])
  await save(true)
  assert.equal(session.get().notice, 'WebM salvato. Apri il file in «Modifica video e audio» per montarlo.')
  await save(false)
  assert.equal(session.get().notice, 'Copia salvata sul PC.')
  assert.deepEqual(opened, [])
  assert.equal(replies.length, 0)
})

test('A cancelled folder picker leaves no permission to send', async t => {
  const { session, sent } = setup(t, { 'generation.inspect': null })
  await session.inspect(image.recipe, 8188)
  await session.run(checked, options)
  assert.equal(session.get().check, undefined)
  assert.equal(sent('generation.run').length, 0)
  assert.equal(sent('generation.close').length, 0)
})
test('A PNG arriving after the preview is discarded cannot reach the editor', async t => {
  const delayed = deferred()
  const { session } = setup(t, { 'generation.frame': delayed.promise })
  await session.inspect(image.recipe, 8188)
  await session.run(session.get().check, options)
  const pending = session.frame(session.get().result, 0)
  session.clear()
  delayed.resolve('late-frame')
  assert.equal(await pending, undefined)
})
test('ZIP export never opens the video editor. Explicit WebM edit transfers a single handle', async t => {
  const clip = { ticket: 'ready' }
  const { session, sent } = setup(t, {
    'generation.inspect': { ...checked, recipe: video.recipe },
    'generation.run': { ...output, height: 288, fps: 16, frames: 17, recipe: video.recipe },
    'generation.save': args => ({ saved: true, clip: args.edit ? clip : null }),
  })
  await session.inspect(video.recipe, 8188)
  await session.run(session.get().check, { ...video.defaults, prompt: form.prompt })
  const result = session.get().result
  const handles = []
  await session.save(result, 'zip', false, value => handles.push(value))
  assert.deepEqual(handles, [])
  await session.save(result, 'webm', true, value => handles.push(value))
  session.clear()
  assert.deepEqual(handles, [clip])
  assert.deepEqual(sent('media.close'), [])
  assert.deepEqual(sent('generation.save').map(c => [c.format, c.edit]), [['zip', false], ['webm', true]])
})

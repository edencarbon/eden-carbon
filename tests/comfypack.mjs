// In-memory only. No package is fetched, opened or launched.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  consent, initialFile, inventory, launchPreview, matches, percent, permit, pins, plan,
} from '../src/studio/comfypack/archive.ts'

const [standard, legacy, amd, intel] = pins.files
const project = 'f'.repeat(32)
const ticket = 'a'.repeat(32)
const request = 'b'.repeat(32)
const start = 1000000
const review = {ticket, expiresIn: 600}

function snapshot(...transfers) {
  return {project, transfers, profile: {offline: false}, paused: false, stopped: false, downloads: {active: [], waiting: []}}
}

function ready(file = standard) {
  const {name, bytes, variant, id} = file
  return {
    id, size: bytes, done: bytes, updated: 500, state: 'done',
    meta: {
      id, bytes, variant, name, file: name, origin: 'vendor', component: 'comfypack', container: '7z', format: '7z',
      repo: 'Comfy-Org/ComfyUI', revision: 'v0.50.0', external: false,
    },
  }
}

test('Windows x64 release includes exactly the four fixed archives and upstream pages', () => {
  assert.equal(matches(pins), true)
  assert.equal(pins.version, '0.50.0')
  assert.deepEqual(pins.files.map(f => [f.variant, f.bytes]), [
    ['nvidia', 1970315900], ['cu126', 1861634192], ['amd', 1587621825], ['intel', 1403003776],
  ])
  assert.equal(new Set(pins.files.map(f => f.id)).size, 4)
  for (const file of pins.files) assert.match(file.id, /^[0-9a-f]{64}$/)
  assert.equal(matches({...pins, files: [...pins.files].reverse()}), true)
  assert.equal(matches({...pins, version: 'latest'}), false)
  assert.equal(matches({...pins, files: [standard, legacy, intel, intel]}), false)
  assert.equal(matches({...pins, files: [standard, legacy, amd, ,]}), false)
  assert.equal(matches({...pins, files: [...pins.files, null]}), false)
  assert.equal(matches(null), false)
  for (const page of ['release', 'license', 'dependencies', 'taesd']) {
    assert.equal(matches({...pins, [page]: pins[page] + '/other'}), false)
  }
  for (const bad of [{id: legacy.id}, {name: '../archive.7z'}, {bytes: standard.bytes + 1},
    {python: '3.12'}, {cuda: ''}, {variant: 'arm64'}]) {
    const changed = {...standard, ...bad}
    assert.equal(matches({...pins, files: [changed, legacy, amd, intel]}), false)
    assert.equal(plan(snapshot(), project, changed).key, '')
  }
})

test('only the exact completed vendor transfer can be exported', () => {
  for (const file of pins.files) {
    const t = ready(file)
    assert.equal(plan(snapshot(t), project, file).action, 'export')
    assert.equal(initialFile([t]), file)
    assert.equal(inventory(file, [t, t]).conflict, true)
    for (const bad of [{done: 0}, {size: 1}, {meta: null}, {meta: {...t.meta, origin: 'hf'}},
      {meta: {...t.meta, component: 'package'}}, {meta: {...t.meta, external: true}},
      {meta: {...t.meta, variant: 'other'}}, {meta: {...t.meta, revision: 'main'}},
      {meta: {...t.meta, file: '../other.7z'}}, {meta: {...t.meta, id: 'a'.repeat(64)}}]) {
      const badState = snapshot({...t, ...bad})
      assert.equal(plan(badState, project, file).key, '')
      assert.equal(plan(badState, project, file, true).key, '')
    }
  }
  assert.equal(initialFile([]), standard)
  assert.equal(initialFile([{...ready(legacy), state: 'paused'}]), legacy)
})

test('prevents duplicates, respects global controls and keeps export local', () => {
  const t = ready()
  for (const state of ['queued', 'running', 'checking', 'paused', 'unknown']) {
    assert.equal(plan(snapshot({...t, state}), project, standard).key, '')
  }
  for (const state of ['removed', 'cancelled', 'error']) {
    assert.equal(plan(snapshot({...t, state}), project, standard).action, 'queue')
  }
  for (const s of [snapshot(), snapshot(t)]) {
    assert.equal(plan(s, 'other', standard).key, '')
    for (const block of [{stopped: true}, {paused: true}, {downloads: {active: [t.id], waiting: []}},
      {downloads: {waiting: [t.id], active: []}}]) {
      assert.equal(plan({...s, ...block}, project, standard).key, '')
    }
  }
  const offline = {profile: {offline: true}}
  assert.equal(plan({...snapshot(), ...offline}, project, standard).key, '')
  assert.ok(plan({...snapshot(t), ...offline}, project, standard).key)
  assert.equal(plan(snapshot(t), project, standard, true).action, 'queue')
  assert.equal(plan({...snapshot(t), ...offline}, project, standard, true).key, '')
})

test('approval is bound to the displayed action, project, transfer and lifetime', () => {
  const s = snapshot()
  const pending = plan(s, project, standard)
  const pass = permit(pending, review, start)
  assert.deepEqual(consent(pending, pass, request, true, start + 599999), {
    project, request, ticket, variant: 'nvidia', id: standard.id, bytes: 1970315900, version: '0.50.0',
    reviewed: true, included: true, consent: true,
  })
  for (const now of [start - 1, start + 600000, NaN]) assert.equal(consent(pending, pass, request, true, now), null)
  for (const bad of [null, {}, {ticket, expiresIn: 6000}, {...review, ticket: 'bad'}]) {
    assert.equal(permit(pending, bad, start), null)
  }
  assert.equal(consent(pending, pass, request, false, start), null)
  assert.equal(consent(pending, pass, 'bad', true, start), null)
  const elsewhere = 'c'.repeat(32)
  for (const other of [plan(s, project, legacy), plan({...s, project: elsewhere}, elsewhere, standard),
    plan(snapshot(ready()), project, standard), plan(snapshot(ready()), project, standard, true),
    plan({...s, paused: true}, project, standard)]) {
    assert.equal(consent(other, pass, request, true, start), null)
  }
  const copy = plan(snapshot(ready()), project, standard)
  const copyTicket = permit(copy, review, start)
  assert.ok(consent(copy, copyTicket, request, true, start))
  const changed = plan(snapshot({...ready(), updated: 501}), project, standard)
  assert.equal(consent(changed, copyTicket, request, true, start), null)
})

test('read-only startup preview uses a validated port, loopback and fixed options', () => {
  const normal = launchPreview('8188', false)
  assert.equal(normal, '.\\python_embeded\\python.exe -s .\\ComfyUI\\main.py --listen 127.0.0.1 --port 8188'
    + ' --disable-all-custom-nodes --offline --disable-metadata --disable-assets --disable-auto-launch')
  assert.equal(launchPreview('8188', true), normal + ' --cpu')
  for (const port of ['1024', '65535']) assert.ok(launchPreview(port, false))
  for (const bad of ['', '1023', '65536', '08188', '8188 --listen', '8188\n0000', '8188.0']) {
    assert.equal(launchPreview(bad, false), null)
  }
  assert.equal(percent(3, 5), 60)
  assert.equal(percent(5, 5), 100)
  for (const bad of [[6, 5], [0, 0], [1, Infinity], [NaN, 1], [-1, 5]]) assert.equal(percent(...bad), undefined)
})

test('download shortcut selects its own archive among several and ignores unknown IDs', () => {
  const transfers = [ready(standard),ready(intel)]
  assert.equal(initialFile(transfers, intel.id).id, intel.id)
  assert.equal(initialFile(transfers, amd.id).id, standard.id)
  assert.equal(initialFile(transfers, '../').id, standard.id)
  assert.equal(initialFile([{...ready(legacy), meta: {...ready(legacy).meta, component:'package'}},...transfers], legacy.id).id, standard.id)
})

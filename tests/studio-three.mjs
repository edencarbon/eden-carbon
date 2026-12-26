import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { example, pack, encoded, poseOf, freshId } from '../src/studio/three/model.ts'
import { prepare, releaseBank, resources, addSource, summary } from '../src/studio/three/assets.ts'
import { exportScene } from '../src/studio/three/objects.ts'
import { safeGLB, imageInfo } from '../src/studio/three/gltf.ts'
import { sequence } from '../src/studio/three/sequence.ts'

function verifyZip(bytes, count, unique) {
  const end = bytes.length - 22
  assert.equal(bytes.readUInt32LE(end), 0x06054b50)
  assert.equal(bytes.readUInt16LE(end + 8), count)
  const offset = bytes.readUInt32LE(end + 16)
  let central = offset
  const hashes = new Set()
  for (let i = 1; i <= count; i++) {
    const name = 'frame-' + String(i).padStart(4, '0') + '.png'
    assert.equal(bytes.readUInt32LE(central), 0x02014b50)
    const local = bytes.readUInt32LE(central + 42)
    assert.equal(bytes.readUInt32LE(local), 0x04034b50)
    assert.equal(bytes.readUInt16LE(local + 8), 0)
    assert.equal(bytes.slice(local + 30, local + 44).toString(), name)
    assert.equal(bytes.slice(central + 46, central + 60).toString(), name)
    const length = bytes.readUInt32LE(central + 20),
      data = local + 44 + bytes.readUInt16LE(local + 28)
    const png = bytes.slice(data, data + length)
    const info = imageInfo(png)
    assert.equal(info.type, 'png')
    if (unique) assert.deepEqual([info.width, info.height], [1280, 720])
    const crc = crc32(png)
    assert.equal(bytes.readUInt32LE(central + 16), crc)
    hashes.add(crc)
    central +=
      46 +
      bytes.readUInt16LE(central + 28) +
      bytes.readUInt16LE(central + 30) +
      bytes.readUInt16LE(central + 32)
  }
  assert.equal(central, end)
  if (unique) assert.ok(hashes.size > 1)
}
async function core() {
  // Node needs the FileReader surface used for glTF binary serialization.
  globalThis.self ??= globalThis
  globalThis.FileReader ??= class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer()
      this.onloadend?.()
    }
  }
  const data = pack(example((k) => k)),
    bank = await prepare(data)
  const stats = summary(data, bank)
  data.items[1].end = { ...poseOf(data.items[1]), position: [0, 2, 0] }
  assert.throws(() => pack({ ...data, items: [data.items[1], data.items[1]] }))
  assert.throws(() => pack({ ...data, items: [{ ...data.items[0], scale: [0, 1, 1] }] }))
  assert.throws(() => pack({ ...data, camera: { ...data.camera, zoom: Infinity } }))
  const encode = (s) => new TextEncoder().encode(s)
  assert.throws(
    () =>
      safeGLB(
        encode(
          JSON.stringify({
            asset: { version: '2.0' },
            buffers: [{ uri: 'https://invalid.invalid/mesh.bin' }],
          }),
        ),
        false,
      ),
    /incorporate/,
  )
  const raw = Buffer.alloc(36)
  raw.writeFloatLE(1, 12)
  raw.writeFloatLE(1, 28)
  const gltf = {
    asset: { version: '2.0' },
    buffers: [{ uri: 'data:application/octet-stream;base64,' + raw.toString('base64'), byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [
      { componentType: 5126, type: 'VEC3', bufferView: 0, count: 3, min: [0, 0, 0], max: [1, 1, 0] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
  }
  assert.equal(safeGLB(encode(JSON.stringify(gltf)), false).triangles, 1)
  for (const patch of [
    { nodes: [{ mesh: 0, children: [0] }] },
    { extensionsUsed: ['EXT_unknown'] },
    { images: [{ uri: 'file:///blocked' }] },
    { accessors: [{ ...gltf.accessors[0], count: 999999 }] },
  ]) {
    assert.throws(() => safeGLB(encode(JSON.stringify({ ...gltf, ...patch })), false))
  }
  for (const kind of ['glb', 'obj', 'stl']) {
    const bytes = await exportScene(data, bank, kind),
      next = resources(),
      key = freshId()
    await addSource(next, key, { format: kind, data: encoded(bytes) })
    const loaded = next.models.get(key)
    assert.equal(loaded.stats.triangles, stats.triangles)
    if (kind === 'glb') assert.equal(loaded.clips.length, 1)
    console.log(kind, bytes.length, 'bytes,', stats.triangles, 'triangles')
    releaseBank(next)
  }
  const obj = resources()
  await addSource(obj, 'test', {
    format: 'obj',
    data: encoded(encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl clay\nf 1 2 3')),
    mtl: encoded(encode('newmtl clay\nKd 1 0 0\nmap_Kd ignored.png')),
  })
  assert.equal(obj.models.get('test').stats.missing, 0)
  releaseBank(obj)
  releaseBank(bank)
  const tiny = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    'base64',
  )
  const abort = new AbortController(),
    frame = async () => new Blob([tiny])
  const zip = await sequence(3, frame, () => {}, abort.signal)
  verifyZip(Buffer.from(zip), 3, false)
  await assert.rejects(
    sequence(4, frame, () => abort.abort(), abort.signal),
    /interrotto/,
  )
  await assert.rejects(sequence(601, frame, () => {}, new AbortController().signal))
  await assert.rejects(
    sequence(
      4,
      async () => ({ size: 64 * 1024 * 1024 }),
      () => {},
      new AbortController().signal,
    ),
    /64 MB/,
  )
  console.log('3D model validation, animations, conversions and PNG sequence passed')
}
async function windows() {
  assert.ok(process.argv.includes('--fresh'), 'Use an isolated, fresh QA profile.')
  const { exercise, qa } = await import('./app.mjs')
  const folder = join(qa, 'exports')
  mkdirSync(folder, { recursive: true })
  const title = '3D ' + randomUUID().slice(0, 8)
  const enter = async ({ page, size, tab, click, btn }) => {
    await size(1600, 1000)
    if (await btn('Salta per ora').isVisible()) await click('Salta per ora')
    await tab('studio')
    await click('3D', page.locator('.studio-views'))
    const root = page.locator('[data-three-editor]')
    await root.locator('.td-work:not([inert])').waitFor()
    return root
  }
  let original
  await exercise(async (app) => {
    const { page, click, fileDialog, shot, size } = app
    const root = await enter(app)
    const action = (key) => root.locator('[data-three-action="' + key + '"]').click()
    const items = () => root.locator('.td-entry').count()
    original = await items()
    assert.ok(original >= 3)
    await shot('studio-three')
    await action('add-gem')
    assert.equal(await items(), original + 1)
    await action('undo')
    assert.equal(await items(), original)
    await action('redo')
    assert.equal(await items(), original + 1)
    await click('Movimento', root)
    await click('Registra posa finale', root)
    await click('Oggetto', root)
    const number = root.getByLabel('Posizione X', { exact: true })
    if (!(await number.isVisible())) await root.locator('.td-transform summary').click()
    await number.fill('1.8')
    await number.press('Enter')
    await action('play')
    await page.waitForTimeout(330)
    await action('play')
    await action('save')
    const dialog = root.locator('dialog[open]')
    await dialog.locator('input[data-focus]').fill(title)
    await click('Salva versione', dialog)
    await dialog.waitFor({ state: 'hidden' })
    async function save(format) {
      const path = join(folder, 'three-' + randomUUID() + '.' + format)
      await action('export')
      await click(format === 'zip' ? 'PNG · ZIP' : format === 'webm' ? 'WebM' : format.toUpperCase(), dialog)
      const output = dialog.locator('[data-output="' + format + '"]')
      if (format === 'webm' && (await output.isDisabled())) {
        await click('Annulla', dialog)
        return
      }
      await output.click()
      if (format === 'zip' || format === 'webm')
        await dialog
          .locator('progress')
          .waitFor({ state: 'attached', timeout: 3000 })
          .catch(() => {})
      if (format === 'zip')
        await page.waitForFunction(() => document.querySelector('dialog progress')?.value >= 90, null, {
          timeout: 60000,
        })
      fileDialog('document', path)
      await dialog.waitFor({ state: 'hidden', timeout: 15000 })
      const bytes = readFileSync(path)
      console.log(format, bytes.length, 'bytes')
      return bytes
    }
    const glb = await save('glb')
    assert.equal(glb.slice(0, 4).toString(), 'glTF')
    const doc = JSON.parse(glb.slice(20, 20 + glb.readUInt32LE(12)).toString())
    assert.equal(doc.animations.length, 1)
    if (!(await root.locator('.td-fallback').isVisible())) {
      const png = await save('png')
      assert.deepEqual(imageInfo(png), { type: 'png', width: 1280, height: 720 })
      if (process.argv.includes('--full')) {
        verifyZip(await save('zip'), 24, true)
        const webm = await save('webm')
        if (webm) assert.equal(webm.readUInt32BE(0), 0x1a45dfa3)
      }
    } else console.log('WebGL unavailable, checked wireframe controls and mesh export.')
    await root
      .locator('[data-three-model]')
      .setInputFiles({ name: 'roundtrip.glb', mimeType: 'model/gltf-binary', buffer: glb })
    await root
      .locator('.td-entry')
      .nth(original + 1)
      .waitFor()
    await root
      .locator('.td-indicator')
      .getByText('Bozza salvata', { exact: true })
      .or(root.locator('.td-indicator').filter({ hasText: 'Bozza salvata' }))
      .first()
      .waitFor()
    await size(880, 700)
    assert.ok(await root.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await shot('studio-three-narrow')
  })
  await exercise(async (app) => {
    const { page, tab, click } = app
    await tab('studio')
    await click('3D', page.locator('.studio-views'))
    const root = page.locator('[data-three-editor]')
    await click('Recupera bozza', root)
    await root.locator('.td-work:not([inert])').waitFor()
    assert.equal(await root.locator('.td-entry').count(), original + 2)
    assert.equal(await root.locator('.td-title b').textContent(), title)
    await click('Salva', root)
    await click('Salva versione', root.locator('dialog'))
    await root.locator('dialog').waitFor({ state: 'hidden' })
    await click('Versioni della scena', root)
    await root.locator('dialog button').filter({ hasText: 'Ripristina' }).first().click()
    await root.locator('dialog').waitFor({ state: 'hidden' })
    assert.equal(await root.locator('.td-entry').count(), original + 1)
  })
}
if (process.argv.includes('--core')) await core()
else await windows()

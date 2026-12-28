import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { exercise, qa } from './app.mjs'

assert.ok(process.argv.includes('--fresh'), 'Use an isolated, fresh QA profile.')
const folder = join(qa, 'exports')
mkdirSync(folder, { recursive: true })
const title = 'Studio ' + randomUUID().slice(0, 8)

async function enter({ page, size, tab, click, btn }) {
  await size(1600, 1000)
  if (await btn('Salta per ora').isVisible()) await click('Salta per ora')
  await tab('studio')
  await click('Modifica immagini', page.locator('.studio-views'))
  return page.getByTestId('image-studio')
}
async function checkExport({ page, click, fileDialog }, root, format) {
  const path = join(folder, 'studio-' + randomUUID() + '.' + format)
  const dialog = page.locator('dialog[open]').last()
  await click('Esporta', root)
  await dialog.getByLabel('Formato file', { exact: true }).selectOption(format)
  await click('Salva file', dialog)
  fileDialog('document', path)
  await dialog.waitFor({ state: 'hidden', timeout: 15000 })
  const file = readFileSync(path)
  const mime = format === 'jpg' ? 'image/jpeg' : 'image/' + format
  const checked = await page.evaluate(
    async (url) => {
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d', { willReadFrequently: true })
      context.drawImage(image, 0, 0)
      return [
        canvas.width,
        canvas.height,
        ...context.getImageData(10, 10, 1, 1).data,
        ...context.getImageData(215, 20, 1, 1).data,
      ]
    },
    'data:' + mime + ';base64,' + file.toString('base64'),
  )
  assert.deepEqual(checked.slice(0, 2), [240, 160])
  assert.equal(checked[5], 255)
  if (format === 'png') {
    assert.deepEqual(checked.slice(2), [190, 38, 109, 255, 0, 0, 0, 0])
    assert.deepEqual([...file.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  } else if (format === 'jpg') {
    assert.deepEqual([...file.subarray(0, 3)], [255, 216, 255])
    assert.ok(
      checked.slice(-4).every((v) => v >= 250),
      'JPEG must flatten transparency to white',
    )
  } else {
    assert.equal(file.toString('ascii', 8, 12), 'WEBP')
    assert.equal(checked.at(-1), 0)
  }
  console.log('studio image', format, file.length, 'bytes', checked)
}

await exercise(async (app) => {
  const { page, click, btn, shot, size } = app
  const root = await enter(app)
  await root.waitFor()
  const source = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 160
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#be266d'
    ctx.fillRect(0, 0, 120, 160)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const input = root.getByTestId('image-input')
  const layers = root.locator('.im-layer')
  await input.setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('<svg></svg>') })
  await page.getByText('Usa un file PNG, JPEG o WebP statico valido.', { exact: true }).first().waitFor()
  assert.equal(await layers.count(), 0)
  await input.setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(source, 'base64') })
  await root.locator('.im-layer[data-layer=photo]').waitFor()
  await root.getByLabel('Nome composizione', { exact: true }).fill(title)
  await click('Duplica livello', root)
  assert.equal(await layers.count(), 2)
  await click('Nascondi livello', layers.first())
  assert.ok(await btn('Mostra livello', layers.first()).isVisible())
  await click('Rimuovi livello', root)
  assert.equal(await layers.count(), 1)
  await click('Annulla modifica', root)
  assert.equal(await layers.count(), 2)
  await click('Ripeti modifica', root)
  assert.equal(await layers.count(), 1)
  const exposure = root.getByLabel('Esposizione', { exact: true })
  await exposure.press('ArrowRight')
  assert.equal(await exposure.inputValue(), '1')
  await click('Azzera regolazioni', root)
  assert.equal(await exposure.inputValue(), '0')
  await click('Confronta originale', root)
  await root.locator('.im-split').waitFor()
  await click('Confronta originale', root)
  await click('Mostra griglia', root)
  await root.locator('.im-grid').waitFor()
  await click('Salva versione', root)
  await page.locator('[data-testid=image-studio][data-rev="1"][aria-busy="false"]').waitFor()
  for (const f of ['png', 'jpg', 'webp']) await checkExport(app, root, f)
  await click('Aggiungi rettangolo', root)
  await click('Ruota di 90°', root)
  await click('Aggiungi ellisse', root)
  await click('Aggiungi testo', root)
  await root.locator('.im-props textarea').fill('EDEN')
  assert.equal(await layers.count(), 4)
  for (const width of [390, 760, 1024, 1440, 2560, 1600]) {
    await size(width, 1000)
    const bounds = await root.evaluate((r) => {
      const el = document.documentElement
      const frame = r.querySelector('.im-viewport')
      return [el.clientWidth, el.scrollWidth, frame.clientWidth, frame.clientHeight]
    })
    assert.ok(bounds[1] <= bounds[0] + 1 && bounds[2] > 150 && bounds[3] > 160, JSON.stringify(bounds))
  }
  await shot('studio-images')
  await page.locator('[data-testid=image-studio][data-draft="true"]').waitFor()
})
await exercise(async (app) => {
  const { page, click } = app
  const root = await enter(app)
  const prompt = page.getByTestId('image-recovery')
  await click('Ripristina bozza', prompt)
  await root.waitFor()
  assert.equal(await root.getByLabel('Nome composizione', { exact: true }).inputValue(), title)
  assert.equal(await root.locator('.im-props textarea').inputValue(), 'EDEN')
  assert.equal(await root.locator('.im-layer').count(), 4)
  await click('Salva versione', root)
  await page.locator('[data-testid=image-studio][data-rev="2"][aria-busy="false"]').waitFor()
  await click('Versioni immagine', root)
  await page.locator('dialog[open] .im-open').first().click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  assert.equal(await root.locator('.im-layer').count(), 1)
  await click('Annulla modifica', root)
  assert.equal(await root.locator('.im-layer').count(), 4)
  await click('Salva versione', root)
  await page.locator('[data-testid=image-studio][data-rev="3"][aria-busy="false"]').waitFor()
})
await exercise(async (app) => {
  const root = await enter(app)
  await root.waitFor()
  assert.equal(await root.getAttribute('data-rev'), '3')
  assert.equal(await root.locator('.im-layer').count(), 4)
  assert.equal(await root.getByLabel('Nome composizione', { exact: true }).inputValue(), title)
  console.log('Image import, layers, editing, exports, layout, draft recovery and versions passed.')
})

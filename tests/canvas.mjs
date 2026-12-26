import { exercise, qa } from './app.mjs'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
assert.ok(process.argv.includes('--fresh'))
const title = 'Città · ricerca'
const note = 'Esperimento di fisica'
const content = 'Piano di ricerca su due città'
const widths = [2560, 1580, 1300, 1060, 995, 825, 705, 600, 490, 390, 360]
const fit = async (page, size, width) => {
  await size(width, width > 1000 ? 1000 : 820)
  const info = await page.evaluate(() => [
    innerWidth,
    document.documentElement.scrollWidth,
    [...document.querySelectorAll('.cv .pagehead button,.cv .cv-palette button,.cv-tools button')]
      .filter((el) => el.offsetWidth && el.scrollWidth > el.clientWidth + 3)
      .map((el) => el.textContent),
  ])
  assert.ok(info[1] <= info[0] + 1, 'Canvas overflow ' + JSON.stringify(info))
  assert.deepEqual(info[2], [], 'Canvas toolbar clipped at ' + width)
}
const written = async (page) =>
  page.locator('.cv .pagehead').getByRole('button', { name: 'Salvato', exact: true }).waitFor()
const drawer = (page) => page.locator('.cv-inspector')
const pick = (page) => page.locator('.cv input[type=file]')
await exercise(async ({ page, tab, size, shot, btn, click, fileDialog }) => {
  await click('Salta per ora')
  await tab('library')
  await page.getByLabel('Titolo nota').fill(note)
  await page.locator('.cm-content').fill('Collegamento interno al progetto')
  await click('Salva', page.locator('.notehead'))
  await btn('Cronologia versioni').waitFor()
  await click('Canvas', page.locator('.pagehead'))
  await btn('Prima scheda').waitFor()
  await shot('canvas-empty')
  await click('Mappa del progetto')
  await page.getByLabel('Nome del Canvas').fill(title)
  const edit = drawer(page).locator('textarea')
  await edit.fill(content)
  await written(page)
  assert.equal(await page.locator('.cv-card').count(), 3)
  assert.equal(await page.locator('.cv-surface .react-flow__edge').count(), 2)
  await click('Nota', page.locator('.cv-palette'))
  await click(note, page.locator('dialog[open]'))
  await btn('Apri nota').waitFor()
  await drawer(page).getByLabel('Collega a…').selectOption({ index: 1 })
  await drawer(page).getByLabel('Etichetta').fill('Riferimento')
  await written(page)
  assert.equal(await page.locator('.cv-surface .react-flow__edge').count(), 3)
  await click('Mostra indice')
  await click('Gruppo', page.locator('.cv-palette'))
  await edit.fill('Progetto')
  await written(page)
  await click('Mostra indice')
  const box = page.locator('.cv-text').first()
  const cards = await page
    .locator('.cv-card:not(.cv-group)')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))
  for (let i = 0; i < cards.length; i++)
    for (let j = i + 1; j < cards.length; j++) {
      const a = cards[i],
        b = cards[j]
      assert.ok(
        a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top,
        'New card overlaps an existing card',
      )
    }
  const group = page.locator('.cv-group header')
  const rec = await group.boundingBox(),
    nested = await page.locator('.cv-file').boundingBox()
  await page.mouse.move(rec.x + 25, rec.y + 13)
  await page.mouse.down()
  await page.mouse.move(rec.x + 58, rec.y + 15, { steps: 10 })
  await page.mouse.up()
  assert.ok(
    (await page.locator('.cv-file').boundingBox()).x > nested.x + 20,
    'Moving a group must also move its contents',
  )
  await click('Annulla modifica')
  assert.ok(Math.abs((await page.locator('.cv-file').boundingBox()).x - nested.x) < 1)
  await box.click()
  await shot('canvas')
  await click('Duplica', drawer(page))
  assert.equal(await page.locator('.cv-card').count(), 6)
  await click('Annulla modifica')
  assert.equal(await page.locator('.cv-card').count(), 5)
  await click('Ripeti modifica')
  assert.equal(await page.locator('.cv-card').count(), 6)
  await click('Rimuovi', drawer(page))
  await written(page)
  assert.equal(await page.locator('.cv-card').count(), 5)
  const start = await box.boundingBox()
  await page.mouse.move(start.x + 20, start.y + 22)
  await page.mouse.down()
  await page.mouse.move(start.x + 33, start.y + 45, { steps: 9 })
  await page.mouse.up()
  assert.ok((await box.boundingBox()).y > start.y + 8)
  await written(page)
  for (const w of widths) await fit(page, size, w)
  await shot('canvas-small')
  await size(1600, 1000)
  await click('Adatta Canvas')
  await click('Esporta')
  const folder = join(qa, 'exports')
  mkdirSync(folder, { recursive: true })
  const base = join(folder, randomUUID())
  for (const [name, ext] of [
    ['JSON Canvas (.canvas)', 'canvas'],
    ['Markdown (.md)', 'md'],
  ]) {
    const path = base + '.' + ext
    await click(name, page.locator('dialog[open]'))
    fileDialog('document', path)
    for (let i = 0; i < 80 && !existsSync(path); i++) await delay(60)
    const raw = readFileSync(path, 'utf8')
    assert.ok(raw.includes(content))
    assert.ok(!raw.includes('Collegamento interno al progetto'))
    if (ext === 'canvas') {
      const data = JSON.parse(raw)
      assert.equal(data.nodes.length, 5)
      assert.equal(data.edges.length, 3)
      assert.match(data.nodes.find((n) => n.type === 'file').file, /^Memoria\/[a-f0-9]{32}\.md$/)
    } else assert.ok(raw.includes('Riferimento'))
  }
  await click('Chiudi', page.locator('dialog[open]'))
  await pick(page).setInputFiles(base + '.canvas')
  await page.waitForFunction((old) => document.querySelector('.cv-name').value !== old, title)
  await written(page)
  assert.equal(await page.locator('.cv-card').count(), 5)
  await click('Elimina Canvas')
  await click('Elimina', page.locator('dialog[open]'))
  await page.waitForFunction((old) => document.querySelector('.cv-name').value === old, title)
  await click('Versioni')
  await page.locator('dialog[open] .listrow').last().click()
  await written(page)
  await click('Annulla modifica')
  await written(page)
  await pick(page).setInputFiles({
    name: 'invalid.canvas',
    mimeType: 'application/json',
    buffer: Buffer.from('{"nodes":[null]}'),
  })
  await page.getByText('File Canvas non valido o troppo grande.', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Nome del Canvas').inputValue(), title)
  await page.locator('.cv-file').first().click()
  await click('Apri nota')
  await page.locator('.notehead input').waitFor()
  assert.equal(await page.getByLabel('Titolo nota').inputValue(), note)
  console.log('Canvas layout, linking, group, drag, revisions, file dialogs, import and note preservation verified')
})
await exercise(async ({ page, tab, click }) => {
  await tab('canvas')
  await written(page)
  assert.equal(await page.getByLabel('Nome del Canvas').inputValue(), title)
  assert.equal(await page.locator('.cv-card').count(), 5)
  await pick(page).setInputFiles({
    name: 'Caffè.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# Caffè\nTesto'),
  })
  await page
    .getByText(/# Caffè/)
    .first()
    .waitFor()
  await written(page)
  assert.equal(await page.getByLabel('Nome del Canvas').inputValue(), 'Caffè')
  await tab('spaces')
  await click('Nuovo progetto', page.locator('.pagehead'))
  const modal = page.locator('dialog[open]')
  await modal.getByLabel('Nome', { exact: true }).fill('Separato')
  await click('Crea', modal)
  await modal.waitFor({ state: 'hidden' })
  await tab('canvas')
  await page.locator('.cv-empty').waitFor()
  assert.equal(await page.locator('.cv-card').count(), 0)
  assert.equal(await page.locator('.cv-choose option').count(), 1)
  console.log('Canvas restart, Markdown import and project isolation verified')
})

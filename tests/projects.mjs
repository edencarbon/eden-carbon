import { exercise } from './app.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
assert.ok(process.argv.includes('--fresh'))
const title = 'Appunti · città e università'
const make = async (page, click, name) => {
  await click('Nuovo progetto', page.locator('.pagehead'))
  const box = page.locator('dialog[open]')
  await box.getByLabel('Nome', { exact: true }).fill(name)
  await click('Crea', box)
  await box.waitFor({ state: 'hidden' })
  await page.locator('.project-item.is-current').getByText(name, { exact: true }).waitFor()
}
async function fit(page, size, name) {
  for (const w of [2560, 1600, 1344, 1160, 990, 820, 650, 540, 470, 410, 390, 360]) {
    await size(w, w > 900 ? 960 : 710)
    const { bad, wide } = await page.evaluate(() => {
      const bad = [
        ...document.querySelectorAll(
          '.topbar button,.project-browser button,.project-layout input,.pagehead button',
        ),
      ]
        .filter((el) => {
          const b = el.getBoundingClientRect()
          return b.width && b.height && (b.right > innerWidth + 2 || b.left < -1)
        })
        .map((el) => el.title || el.innerText)
      return { bad, wide: document.documentElement.scrollWidth > innerWidth + 1 }
    })
    if (bad.length || wide) console.log(w, name, bad, wide)
    assert.deepEqual(bad, [])
    assert.ok(!wide)
  }
}
await exercise(async ({ page, btn, click, tab, size, shot }) => {
  await click('Salta per ora')
  await page.locator('.shell[data-mode=easy]').waitFor()
  await tab('spaces')
  await make(page, click, title)
  await click('Dettagli progetto')
  const box = page.locator('dialog[open]')
  await box.getByLabel('Obiettivo', { exact: true }).fill('Preparare la prova scritta')
  await click('Salva dettagli', box)
  await page.locator('.project-preview').getByText('Preparare la prova scritta').waitFor()
  await click('Progetto preferito')
  await page.locator('.project-actions [aria-pressed=true]').waitFor()
  await shot('progetti')
  const current = page.locator('.project-item.is-current')
  await click('Archivia progetto', current)
  await click('Archivia', box)
  await page.locator('.project-item.is-current').getByText('Generale', { exact: true }).waitFor()
  await click('Archivio', page.locator('.project-tabs'))
  await click('Ripristina', page.locator('.project-list'))
  await current.getByText(title, { exact: true }).waitFor()
  await click('Rimuovi progetto', current)
  await click('Annulla', box)
  await current.getByText(title, { exact: true }).waitFor()
  await click('Rimuovi progetto', current)
  await click('Sposta nel cestino', box)
  await current.getByText('Generale', { exact: true }).waitFor()
  await click('Cestino', page.locator('.project-tabs'))
  await page.locator('.project-list').getByText(title, { exact: true }).waitFor()
  await shot('cestino')
  await fit(page, size, 'easy')
  await shot('progetti-small')
  await size(1440, 940)
  await click('Avanzata', page.locator('.topbar'))
  await page.locator('.shell[data-mode=hard]').waitFor()
  await page.locator('.config').waitFor()
  await shot('progetti-hard')
  await fit(page, size, 'hard')
  console.log('Create, details, favorite, archive, cancel, bin and two modes across 12 widths passed')
})
await exercise(async ({ page, click, btn, tab, shot }) => {
  await page.locator('.shell[data-mode=hard]').waitFor()
  await tab('spaces')
  await click('Cestino', page.locator('.project-tabs'))
  const list = page.locator('.project-list')
  await list.getByText(title, { exact: true }).waitFor()
  await click('Ripristina', list)
  await page.locator('.project-preview').getByText('Preparare la prova scritta').waitFor()
  await click('Rimuovi progetto', page.locator('.project-item.is-current'))
  const box = page.locator('dialog[open]')
  await click('Sposta nel cestino', box)
  await click('Cestino', page.locator('.project-tabs'))
  await click('Elimina definitivamente', list)
  const input = box.locator('input')
  await input.fill('altro')
  assert.ok(await btn('Elimina definitivamente', box).isDisabled())
  await input.fill(title)
  await shot('cestino-conferma')
  await click('Elimina definitivamente', box)
  await list.getByText('Cestino vuoto', { exact: true }).waitFor()
  await click('Progetti', page.locator('.project-tabs'))
  await make(page, click, title)
  await click('Essenziale', page.locator('.topbar'))
  await page.locator('.shell[data-mode=easy]').waitFor()
  await delay(150)
  assert.equal(await page.locator('.config').count(), 0)
  console.log('Mode and bin persisted. Restore, name guard, permanent deletion and name reuse passed')
})

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { exercise } from './app.mjs'

assert.ok(process.argv.includes('--fresh'), 'Use a new QA profile.')
const live = process.argv.includes('--live')
const publicQuery = 'lunar eclipse'
const title = 'Synthetic sources ' + randomUUID().slice(0, 8)

await exercise(async ({ page, size, shot, tab, click, btn }) => {
  await size(1600, 1000)
  await click('Salta per ora')
  await tab('research')
  const root = page.getByTestId('research')
  const form = root.locator('form.rs-input')
  const terms = form.getByLabel('Termini di ricerca pubblici', { exact: true })
  const preview = page.getByTestId('research-preview')
  const modal = page.locator('dialog[open]').last()
  const search = () => click('Anteprima invio', form)
  assert.ok(await btn('Anteprima invio', form).isDisabled())
  await terms.fill('@fixture')
  await search()
  await root.getByText(/^Usa da 2 a 180 caratteri/).waitFor()
  assert.equal(await preview.count(), 0)
  await terms.fill(publicQuery)
  await form.getByLabel('Lingua Wikipedia', { exact: true }).selectOption('en')
  await click('Crossref', form)
  await search()
  await preview.waitFor()
  assert.equal(await preview.locator('.rs-origin').count(), 2)
  assert.equal(await preview.locator('.rs-query-text').innerText(), publicQuery)
  assert.match(await preview.innerText(), /en\.wikipedia\.org\/w\/api\.php/)
  assert.match(await preview.innerText(), /api\.crossref\.org\/works/)
  assert.equal(await preview.locator('img,iframe,a[href]').count(), 0)
  await shot('research-consent')
  await click('Annulla', modal)
  await preview.waitFor({ state: 'hidden' })
  assert.equal(await page.getByTestId('research-results').count(), 0)
  for (const w of [360, 410, 580, 1050, 1600, 2650]) {
    await size(w, w >= 1000 ? 960 : 710)
    const bounds = await root.evaluate((el) => [
      el.clientWidth,
      el.scrollWidth,
      document.documentElement.clientWidth,
      document.documentElement.scrollWidth,
    ])
    assert.ok(bounds[1] <= bounds[0] + 1 && bounds[3] <= bounds[2] + 1, JSON.stringify(bounds))
  }
  await size(1600, 1000)
  if (live) {
    await search()
    await click('Invia e cerca', modal)
    const out = page.getByTestId('research-results')
    await out.waitFor({ timeout: 47000 })
    const cards = out.locator('.rs-result')
    for (const name of ['wikipedia', 'crossref']) {
      const status = out.locator('[data-provider="' + name + '"]')
      assert.equal(await status.locator('[role=alert]').count(), 0, await status.innerText())
    }
    assert.ok((await cards.count()) > 1)
    assert.equal(await out.locator('iframe,img,a[href]').count(), 0)
    const picked = []
    for (const host of ['en.wikipedia.org', 'doi.org']) {
      const card = cards.filter({ hasText: host }).first()
      picked.push(await card.locator('footer span').innerText())
      await click('Aggiungi fonte', card)
    }
    const basket = root.locator('.rs-basket')
    assert.equal(await basket.locator('li').count(), 2)
    const local = out.getByLabel('Filtra i risultati sul PC', { exact: true })
    await local.fill('zzzz-unmatched-synthetic-phrase')
    assert.equal(await cards.count(), 0)
    assert.equal(await basket.locator('li').count(), 2)
    await local.fill('')
    await shot('research-results')
    await click('Rivedi nota', basket)
    const review = page.getByTestId('research-review')
    const body = await review.locator('textarea').inputValue()
    for (const url of picked) assert.ok(body.includes(url))
    assert.ok(!body.includes('<span') && !body.includes('searchmatch'))
    assert.match(body, /testi integrali non sono stati consultati/)
    await review.locator('input').fill(title)
    await click('Salva nella biblioteca', modal)
    await click('Apri nota salvata', basket)
    await page.locator('.notelist').getByText(title, { exact: true }).waitFor()
  }
  await tab('settings')
  await click('Dati e privacy')
  await page.getByRole('checkbox', { name: 'Solo locale', exact: true }).check()
  await page.locator('.topbar .local').filter({ hasText: 'Solo locale' }).waitFor()
  await tab('research')
  await terms.fill(publicQuery)
  assert.ok(await btn('Anteprima invio', form).isDisabled())
  await root.getByText(/^Ricerca disattivata/).waitFor()
  await click('Cerca nel progetto', root)
  await page.locator('.view-search').waitFor()
  console.log(
    'Search preview, invalid input, cancel, layout and offline checks passed. Live retrieval and source note:',
    live,
  )
})
if (live)
  await exercise(async ({ page, tab, size }) => {
    await size(1440,940)
    await tab('library')
    await page.locator('.notelist').getByText(title, { exact: true }).waitFor()
    await page.locator('.topbar .local').filter({ hasText: 'Solo locale' }).waitFor()
    console.log('Reviewed source note is available after restart offline.')
  })

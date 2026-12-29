import assert from 'node:assert/strict'
import { reviewDraft } from './draft-review.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { exercise, qa } from './app.mjs'

assert.ok(process.argv.includes('--fresh'), 'Use an isolated QA profile.')
const skillName = 'Synthetic summary ' + randomUUID().slice(0, 8)
const draft = 'Collect three observations. Example text.'
const fixture = (version) => {
  const payload = {
    schema: 1,
    kind: 'plugin',
    id: 'testing.local-lines',
    name: 'Synthetic lines',
    version,
    minVersion: '0.3.1',
    description: 'Remove repeated rows in this test.',
    license: 'MIT',
    origin: 'Local QA fixture',
    permissions: ['text.transform'],
    dependencies: [],
    operation: 'deduplicate',
  }
  return JSON.stringify({ ...payload, sha256: createHash('sha256').update(JSON.stringify(payload)).digest('hex') })
}

function driver({ page, click, tab }) {
  const panel = page.getByTestId('extensions-panel')
  const detail = panel.locator('.ex-detail')
  const modal = page.locator('dialog[open]').last()
  const runner = panel.getByTestId('extension-run')
  const confirm = async (name) => {
    await click(name, modal)
    await modal.waitFor({ state: 'hidden' })
  }
  const choose = async (kind) => {
    if (!(await page.locator('.view-extensions').isVisible())) await tab('extensions')
    const target = page.locator('.view-extensions')
    const chip = target.locator('[data-ext-tab="' + (kind === 'skill' ? 'skills' : 'plugins') + '"]')
    await chip.click()
    await page.locator('[data-testid=extensions-panel][data-kind=' + kind + ']').waitFor()
  }
  const activate = async () => {
    await click('Attiva estensione', detail)
    await confirm('Autorizza e attiva')
    await runner.waitFor()
  }
  const install = async (name = 'Installa disattivata') => {
    await page.getByTestId('extension-preview').waitFor()
    await confirm(name)
    await panel.locator('[data-enabled=false]').waitFor()
  }
  const upload = (text, name = 'manifest.json') =>
    panel.getByTestId('extension-file').setInputFiles({
      name,
      mimeType: name.endsWith('json') ? 'application/json' : 'text/markdown',
      buffer: Buffer.from(text, 'utf8'),
    })
  return { panel, detail, modal, runner, confirm, choose, activate, install, upload }
}

await exercise(async (app) => {
  const { page, click, size, shot, fileDialog } = app
  await size(1600, 1000)
  await click('Salta per ora')
  await click('Avanzata', page.locator('.topbar .mode-switch'))
  const { panel, detail, modal, runner, confirm, choose, activate, install, upload } = driver(app)
  const search = panel.getByRole('textbox', { name: 'Filtra estensioni', exact: true })
  const state = panel.getByRole('combobox', { name: 'Stato estensione', exact: true })
  const entries = panel.locator('[data-extension]')
  const summary = panel.locator('.ex-shelf header').getByRole('status')
  const recover = async (message, action, nextState) => {
    const empty = panel.locator('.ex-empty')
    await empty.getByText(message, { exact: true }).waitFor()
    assert.equal(await entries.count(), 0)
    assert.equal(await detail.count(), 0)
    assert.equal(await runner.count(), 0)
    await click(action, empty)
    await detail.waitFor()
    assert.equal(await empty.count(), 0)
    assert.equal(await state.inputValue(), nextState)
    assert.equal(await search.inputValue(), '')
    assert.equal(await search.evaluate(field => field === document.activeElement), true)
    const selected = panel.locator('[data-extension][aria-pressed=true]')
    assert.equal(await selected.getAttribute('data-extension'), await detail.getAttribute('data-selected'))
    assert.equal(await detail.getAttribute('data-enabled'), 'false')
    assert.equal(await runner.count(), 0)
  }
  const browseCatalog = async () => {
    await detail.waitFor()
    const total = await entries.count()
    assert.ok(total > 0)
    assert.equal(await summary.innerText(), 'Da installare · ' + total)
    await state.selectOption('installed')
    await recover('Nessuna estensione installata in questo progetto.', 'Mostra il catalogo', 'catalog')
    assert.equal(await entries.count(), total)
    assert.equal(await summary.innerText(), 'Risultati · ' + total)
    await entries.last().click()
    const chosen = await entries.last().getAttribute('data-extension')
    await search.fill('missing-' + randomUUID())
    await recover('Nessuna estensione corrispondente.', 'Azzera filtri', 'all')
    assert.equal(await entries.count(), total)
    assert.equal(await detail.getAttribute('data-selected'), chosen)
    await detail.getByRole('button', { name: 'Esamina e installa', exact: true }).waitFor()
  }
  const findInactive = async () => {
    await state.selectOption('enabled')
    await recover('Nessuna estensione autorizzata per questo progetto.', 'Mostra le installate', 'installed')
    assert.equal(await entries.count(), 1)
    await detail.getByRole('button', { name: 'Attiva estensione', exact: true }).waitFor()
  }
  await choose('plugin')
  await browseCatalog()
  await panel.locator('[data-extension="eden.text-statistics"]').click()
  await click('Esamina e installa', detail)
  await page.getByTestId('extension-preview').waitFor()
  assert.equal(await modal.locator('img,iframe,a[href],script').count(), 0)
  await confirm('Annulla')
  assert.equal(await runner.count(), 0)
  await click('Esamina e installa', detail)
  await install()
  assert.equal(await runner.count(), 0)
  await findInactive()
  await activate()
  await runner.locator('textarea').fill('Uno due\ntre')
  await click('Elabora testo', runner)
  await runner.locator('.ex-out pre').waitFor()
  assert.match(await runner.locator('.ex-out pre').innerText(), /Parole · 3/)
  await shot('extensions-statistics')
  await reviewDraft(page, 'plugin', /Parole · 3/)
  assert.match(await runner.locator('.ex-out pre').innerText(), /Parole · 3/)
  await click('Revoca permesso', detail)
  await runner.waitFor({ state: 'hidden' })
  await upload(fixture('1.0.0').replace('Synthetic lines', 'Tampered'))
  await page.getByText('Controllo SHA-256 fallito. Verifica il file originale.', { exact: true }).first().waitFor()
  assert.equal(await page.getByTestId('extension-preview').count(), 0)
  await upload(fixture('1.0.0'))
  await install()
  await panel.locator('[data-selected="testing.local-lines"]').waitFor()
  await activate()
  await runner.locator('textarea').fill('a\nb\na')
  await click('Elabora testo', runner)
  assert.equal(await runner.locator('.ex-out pre').innerText(), 'a\nb')
  await upload(fixture('1.0.1'))
  await install('Aggiorna e disattiva')
  await detail.locator('summary').filter({ hasText: 'Versioni precedenti' }).click()
  await detail.locator('.ex-history button').first().click()
  await install('Ripristina e disattiva')
  await detail.locator('header small').filter({ hasText: 'v1.0.0' }).waitFor()
  const folder = join(qa, 'exports')
  mkdirSync(folder, { recursive: true })
  const out = join(folder, 'extension-' + randomUUID() + '.json')
  await click('Esporta manifest', detail)
  fileDialog('document', out)
  await page.waitForFunction(() => !document.querySelector('.ex-detail [aria-busy=true]'))
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), JSON.parse(fixture('1.0.0')))
  await click('Disinstalla', detail)
  await confirm('Conferma disinstallazione')
  await panel.locator('[data-extension="testing.local-lines"]').waitFor({ state: 'hidden' })

  await choose('skill')
  await browseCatalog()
  await upload('---\nname: qa-summary\ndescription: Review the sample text.\n---\nSummarize {{input}}', 'SKILL.md')
  await install()
  await detail.locator('h2').filter({ hasText: 'qa-summary' }).waitFor()
  await findInactive()
  await click('Nuova skill', panel)
  const editor = page.getByTestId('skill-editor')
  await editor.getByLabel('Nome della skill', { exact: true }).fill(skillName)
  await editor.getByLabel('Descrizione breve', { exact: true }).fill('Only the fixture text.')
  await editor.locator('textarea').fill('Collect three observations. {{input}}')
  await click('Rivedi skill', modal)
  await install()
  await detail.locator('h2').filter({ hasText: skillName }).waitFor()
  await activate()
  await runner.locator('textarea').fill('Example text.')
  await click('Prepara bozza', runner)
  assert.equal(await runner.locator('.ex-out pre').innerText(), draft)
  assert.equal(await runner.locator('[data-toolbridge=plugin]').count(), 0)
  for (const width of [360, 410, 590, 810, 1170, 1600, 2560]) {
    await size(width, width > 900 ? 960 : 690)
    const bounds = await panel.evaluate((e) => [
      e.clientWidth,
      e.scrollWidth,
      document.documentElement.clientWidth,
      document.documentElement.scrollWidth,
    ])
    assert.ok(bounds[1] <= bounds[0] + 1 && bounds[3] <= bounds[2] + 1, JSON.stringify(bounds))
  }
  await size(1600, 1000)
  await shot('extensions-skill')
  await click('Apri bozza in chat', runner)
  await page.locator('.view-chat').waitFor()
  assert.equal(await page.getByLabel('Messaggio', { exact: true }).inputValue(), draft)
  assert.equal(await page.locator('.bubble.user,.bubble.assistant,.stream').count(), 0)
  const message = page.getByLabel('Messaggio', { exact: true })
  await message.fill('Example text.')
  await page.locator('[data-chat-tool=open]').click()
  const tools = page.getByRole('dialog', { name: 'Strumenti della chat', exact: true })
  await click('Altri strumenti', tools)
  assert.equal(await tools.getByRole('button', { name: 'Altri strumenti', exact: true }).getAttribute('aria-pressed'), 'true')
  await tools.locator('[data-chat-skill]').filter({ hasText: skillName }).click()
  assert.equal(await modal.locator('.skill-review').innerText(), draft)
  assert.equal(await message.inputValue(), 'Example text.')
  await modal.locator('[data-chat-tool=insert]').click()
  await modal.waitFor({ state: 'hidden' })
  assert.equal(await message.inputValue(), draft)
  assert.equal(await page.locator('.bubble.user,.bubble.assistant,.stream').count(), 0)
  console.log('Plugin and skill filter recovery, install/deny, transformations, updates, rollback, export and editable skill draft verified')
})

await exercise(async (app) => {
  const { page, click } = app
  const { panel, detail, modal, runner, confirm, choose, install } = driver(app)
  await choose('skill')
  await panel.locator('.ex-item').filter({ hasText: skillName }).click()
  await runner.waitFor()
  await click('Modifica skill', detail)
  await page.getByTestId('skill-editor').locator('textarea').fill('Changed instructions.')
  await click('Rivedi skill', modal)
  await install('Aggiorna e disattiva')
  await detail.locator('.ex-instructions pre').filter({ hasText: 'Changed instructions.' }).waitFor()
  assert.equal(await runner.count(), 0)
  await click('Disinstalla', detail)
  await confirm('Conferma disinstallazione')
  await panel.locator('.ex-item').filter({ hasText: skillName }).waitFor({ state: 'hidden' })
  console.log('Skill revisions, revoked state and removal verified after restart')
})

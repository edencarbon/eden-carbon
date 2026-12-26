// The native test only edits synthetic drafts in a fresh QA profile. It does
// not start a model. tests/flow.mjs exercises actual local inference separately.
import assert from 'node:assert/strict'
export async function nodeEditorScenario({ size, shot, page, btn, click }) {
  const bar = page.locator('.nodebar'),
    foot = page.locator('.flowfoot')
  const dialog = page.locator('dialog[open]').last()
  const library = page.locator('.nodeLib'),
    tools = page.locator('.flowtools')
  const files = async () => {
    await click('Flussi', foot)
    await dialog.getByText('I miei flussi', { exact: true }).waitFor()
  }
  const close = async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  const verify = async () => {
    await click('Verifica', bar)
    await foot.getByText('Collegamenti validi', { exact: true }).waitFor()
  }
  await size(1600, 1000)
  await page.locator('.block').first().waitFor()
  for (const full of [false, true]) {
    if (full) await click('Schermo intero', tools)
    for (const width of [2560, 1600, 1280, 1120, 900, 620, 450, 360, 320]) {
      await size(width, width > 900 ? 960 : 690)
      const findings = await bar.evaluate((el) => {
        const problems = []
        const buttons = [...el.querySelectorAll('button')].filter((b) => b.offsetWidth > 0)
        if (el.querySelectorAll('.win-caption button').length !== 3) problems.push('controls')
        for (const a of buttons) {
          const r = a.getBoundingClientRect()
          if (
            r.left < -1 ||
            r.right > innerWidth + 1 ||
            r.top < -1 ||
            !a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          )
            problems.push(a.title + ' covered')
          for (const b of buttons) {
            if (a === b) continue
            const s = b.getBoundingClientRect()
            if (r.left < s.right - 1 && r.right > s.left + 1 && r.top < s.bottom - 1 && r.bottom > s.top + 1)
              problems.push(a.title + ' overlaps ' + b.title)
          }
        }
        if (
          !Array.from({ length: Math.floor(innerWidth / 8) }, (_, i) =>
            document.elementFromPoint(i * 8, 6),
          ).some((e) => e?.hasAttribute('data-tauri-drag-region'))
        )
          problems.push('drag area')
        return problems
      })
      assert.deepEqual(findings, [], width + 'px expanded=' + full)
      if (full && width === 360) await shot('nodes-compact')
    }
    await size(1600, 1000)
  }
  await click('Schermo intero', tools)
  await files()
  await click('Tela vuota', dialog)
  await page.locator('.block').first().waitFor({ state: 'hidden' })
  for (const key of ['Richiesta', 'Diretta', 'Destinazione']) await click(key, library)
  await click('Elenco e cavi', tools)
  const connect = async (from, to) => {
    await dialog.getByLabel('Uscita', { exact: true }).selectOption(from)
    await click('Collega a ' + to + ' · testo', dialog)
  }
  await connect('01', '02')
  await connect('02', '03')
  await close()
  await verify()
  await click('Elenco e cavi', tools)
  await dialog.getByText('Inserisci sul cavo', { exact: true }).click()
  await click('Verifica', dialog)
  await page.locator('.block').nth(3).waitFor()
  await click('Annulla', bar)
  await page.locator('.block').nth(3).waitFor({ state: 'hidden' })
  await click('Ripeti', bar)
  await page.locator('.block').nth(3).waitFor()
  await verify()
  await click('Simula flusso', bar)
  await click('Passaggio successivo', dialog)
  await dialog.getByText('Prova la regola su un esempio', { exact: true }).click()
  await click('Prova la regola', dialog)
  await dialog.getByText('Il testo di prova è vuoto', { exact: true }).waitFor()
  await dialog.getByRole('textbox').fill('Esempio sintetico')
  await click('Prova la regola', dialog)
  await dialog.getByText('Esempio valido', { exact: true }).waitFor()
  await shot('nodes-sample')
  await close()
  await files()
  const title = 'Controllo QA · città'
  await dialog.getByLabel('Nome del flusso').fill(title)
  await click('Salva', dialog)
  await files()
  await dialog.getByText('Copia in un progetto', { exact: true }).click()
  await dialog.getByLabel('Progetto di destinazione', { exact: true }).selectOption({ index: 2 })
  await dialog.getByLabel('Nome della copia').fill('Copia QA')
  await click('Salva una copia', dialog)
  await page.waitForFunction(
    () => document.querySelector('.nodesFiles input[maxlength="100"]:not([data-focus])')?.value === '',
  )
  await close()
  await click('Rimuovi nodo')
  await click('Salva', foot)
  await files()
  await dialog.getByText('Versioni', { exact: true }).click()
  await click('Ripristina questa versione', dialog)
  await page.locator('.block').nth(3).waitFor()
  await verify()
  await files()
  await dialog.getByText('Importa o esporta JSON', { exact: true }).click()
  await dialog.locator('textarea').fill('{')
  await click('Verifica e importa', dialog)
  await dialog.getByText('JSON non valido', { exact: true }).waitFor()
  const g = {
    schemaVersion: 1,
    context: 4096,
    nodes: [
      ['input', 'Messaggio'],
      ['direct', 'Modello del progetto'],
      ['dest', 'Risposta chat'],
    ].map(([kind, value], i) => ({ id: String(i), position: { x: i * 300, y: 0 }, data: { kind, value } })),
    edges: [0, 1].map((i) => ({
      source: String(i),
      target: String(i + 1),
      sourceHandle: 'text',
      targetHandle: 'text',
    })),
  }
  await dialog.locator('textarea').fill(JSON.stringify(g))
  await click('Verifica e importa', dialog)
  await btn('Apri come bozza', dialog).waitFor()
  assert.equal(await page.locator('.block').count(), 4, 'preview must not replace the current flow')
  await click('Apri come bozza', dialog)
  await page.locator('.block').nth(3).waitFor({ state: 'hidden' })
  await verify()
  await files()
  await dialog.getByText(title, { exact: true }).first().click()
  await page.locator('.block').nth(3).waitFor()
  await verify()
  await click('Test visivo', bar)
  await click('Simula flusso', bar)
  assert.equal(await btn('Prepara avvio', dialog).isDisabled(), true)
  await close()
  await files()
  await click('Generazione diretta', dialog)
  await click('Avvia', foot)
  await btn('Scegli modello', dialog).waitFor()
  assert.equal(await btn('Conferma e avvia', dialog).count(), 0)
  await close()
  await shot('nodes-direct')
}
if (process.argv.includes('--fresh')) {
  const { exercise } = await import('./app.mjs')
  await exercise(async (app) => {
    if (await app.btn('Salta per ora').isVisible()) await app.click('Salta per ora')
    await app.tab('nodes')
    await nodeEditorScenario(app)
    console.log(
      'Node editor frames, new graph, wiring, undo, sample test, copy, versions, import, unsupported route and missing model passed',
    )
  })
}

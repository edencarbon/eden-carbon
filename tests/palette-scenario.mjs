import {strict as assert} from 'node:assert'
import {layoutFixture} from './chat-layout-bridge.mjs'

// Keep the newest, less specific result ahead of the exact one in the snapshot.
// Normalizing a search should never rewrite the titles displayed by EDEN.
const exact = 'Città'
const long = 'Scaletta ' + 'UnTitoloMoltoLungo'.repeat(7) + ' — caffè 12'
export function paletteFixture() {
  const layout = layoutFixture()
  layout.names = ['Recap della città', 'Città e caffè', 'Citta\u0300 di Porto Vecchio',
    exact, 'Il tè dell’esposizione', long, 'Cambia sfondo', 'C++ e grafica', 'C e grafica',
    'Confronto con Café-4B-Instruct-Q4_K_M', 'Appunti su BranchDesk Chat /api 02']
  layout.model = 'Café-4B-Instruct-Q4_K_M'
  return layout
}

export async function paletteScenario(page, expect, problems, capture) {
  const panel = page.locator('dialog[open][data-front] .palette')
  const input = panel.getByRole('combobox')
  const selected = panel.locator('[aria-selected=true]')
  const picks = panel.locator('[data-palette-pick]')
  const chats = panel.locator('[data-palette-kind=chat] [data-palette-pick] > span')
  const report = () => page.evaluate(() => window.__isolatedReport())
  await expect(page.locator('.view-chat .pagehead')).toBeVisible()

  // The sidebar and History show the same title matches as Ctrl+K, but
  // retain chronological order. Opening History copies the raw query.
  const shelf = page.locator('#chat-shelf')
  const filter = shelf.getByRole('textbox',{name:'Filtra le chat'})
  const names = shelf.locator('.shelf-name bdi')
  const byDate = ['Recap della città', 'Città e caffè', 'Citta\u0300 di Porto Vecchio', exact]
  await filter.fill('  CITTA  ')
  await expect(names).toHaveText(byDate)
  const terms = '  caffe\u00a0  CITTA  '
  await filter.fill(terms)
  await expect(names).toHaveText(['Città e caffè'])
  await shelf.getByRole('button',{name:'Tutte le chat'}).click()
  const history = page.getByRole('dialog',{name:'Cronologia'})
  const titles = history.locator('.history-chats bdi')
  const query = history.getByPlaceholder('Cerca per titolo')
  await expect(query).toBeFocused()
  await expect(query).toHaveValue(terms)
  await expect(titles).toHaveText(['Città e caffè'])
  await query.fill('CITTA')
  await expect(titles).toHaveText(byDate)
  await query.fill("dell'esposizione  te")
  await expect(titles).toHaveText(['Il tè dell’esposizione'])
  await query.fill('C++')
  await expect(titles).toHaveText(['C++ e grafica'])
  await query.fill('inesistente-209')
  await expect(history.getByRole('status')).toHaveText('Nessun titolo corrispondente.')
  await expect(history.getByRole('button',{name:'Cerca anche nei messaggi'})).toBeEnabled()
  await query.press('Escape')
  await expect(history).toHaveCount(0)
  await expect(filter).toHaveValue(terms)
  await filter.press('Escape')
  await expect(filter).toHaveValue('')
  await expect(names).toHaveCount(paletteFixture().names.length)

  await page.keyboard.press('Control+k')
  await expect(input).toBeFocused()
  await page.evaluate(() => document.fonts.ready)
  const top = () => input.evaluate(el => el.getBoundingClientRect().top)
  const opened = await top()
  await input.fill('inesistente-209')
  await expect(panel.getByRole('row')).toHaveCount(0)
  const empty = await top()
  assert.ok(Math.abs(opened - empty) <= 1, 'Search moved from ' + opened + ' to ' + empty)

  await input.fill('  CITTA ')
  await expect(chats).toHaveText([exact, 'Città e caffè', 'Citta\u0300 di Porto Vecchio', 'Recap della città'])
  await expect(selected).toContainText(exact)
  await expect(selected.locator('small')).toContainText(/\d{2}:\d{2}/)
  await input.press('ArrowDown')
  await expect(selected).toContainText('Città e caffè')
  await expect(panel.getByText('2 di 4', {exact:true})).toBeVisible()
  await capture(page, 'palette-ranked')
  await input.fill('  CaffE\u0301\u00a0  città  ')
  await expect(chats).toHaveText(['Città e caffè'])
  await input.fill("dell'esposizione  te")
  await expect(chats).toHaveText(['Il tè dell’esposizione'])
  await input.fill('C++')
  await expect(chats).toHaveText(['C++ e grafica'])

  await input.fill('EXHIBITION   branchdesk    24')
  await expect(panel.locator('[data-palette-kind=project]')).toHaveCount(1)
  await expect(selected).toContainText('schedule — 24')
  await expect(selected.locator('small')).toHaveText('Ricerca e AI')
  await input.fill('item branchdesk')
  await expect(panel.getByRole('row')).toHaveCount(0) // private and archived
  await input.fill('q4 K   cafe')
  await expect(panel.locator('[data-palette-kind=model]')).toContainText('Café-4B-Instruct-Q4_K_M')
  // An exact model or project name beats a chat that mentions it in passing.
  await input.fill('cafe-4b-instruct-q4_k_m')
  await expect(chats).toHaveText(['Confronto con Café-4B-Instruct-Q4_K_M'])
  await expect(selected).toHaveAttribute('data-palette-kind','model')
  await input.fill('branchdesk chat /api 02')
  await expect(selected).toHaveAttribute('data-palette-kind','project')
  await input.fill('rispósta   LIMITE')
  await expect(selected.locator('small')).toHaveText('/token')
  await input.fill('Cambia sfondo')
  await expect(selected.locator('small')).toHaveText('Sfondo EDEN')
  await expect(chats).toHaveText(['Cambia sfondo'])
  await input.fill('/api argomento-non-valido')
  await input.press('Enter')
  await expect(panel.getByRole('row')).toHaveCount(0)
  await expect(panel.getByRole('status')).toContainText('campo dedicato')
  await expect(panel).not.toContainText('argomento-non-valido')

  // The caret stays under native control. Inside a result the left/right
  // arrows reach its actions and Ctrl+K selects the query without running it.
  await input.fill('generA immagine')
  await input.press('Home')
  await input.press('ArrowRight')
  assert.equal(await input.evaluate(el => el.selectionStart), 1)
  const up = selected.getByRole('button',{name:/^Sposta su/})
  const down = selected.getByRole('button',{name:/^Sposta giù/})
  await expect(up).toBeDisabled()
  await picks.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(down).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(picks.first()).toBeFocused()
  await down.press('Enter')
  await expect.poll(async() => (await report()).favorites).toEqual(['automations','genera-immagine','connessioni'])
  await expect(down).toBeFocused()
  await down.press('Enter')
  await expect.poll(async() => (await report()).favorites).toEqual(['automations','connessioni','genera-immagine'])
  await expect(down).toBeDisabled()
  await expect(picks.first()).toBeFocused()
  await page.keyboard.press('Control+k')
  await expect(input).toBeFocused()
  assert.ok(await input.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length))
  await page.keyboard.insertText('inesistente-209')
  await expect(input).toHaveValue('inesistente-209')
  await expect(input).toHaveAccessibleDescription(/meno parole/)
  await input.press('Enter')
  await expect(input).toBeFocused()
  await capture(page, 'palette-empty')
  await panel.getByRole('button',{name:'Pulisci ricerca'}).click()
  await expect(input).toHaveValue('')
  await expect(input).toBeFocused()
  // With the full list present the command itself changes position.
  await input.press('ArrowDown')
  await input.press('ArrowDown')
  await expect(selected).toContainText('/genera-immagine')
  await up.press('Enter')
  await expect(picks.nth(1)).toContainText('/genera-immagine')
  await expect(up).toBeFocused()
  await up.press('Enter')
  await expect(picks.first()).toContainText('/genera-immagine')
  await expect(up).toBeDisabled()
  await expect(picks.first()).toBeFocused()
  await page.keyboard.press('Control+k')
  await expect(input).toBeFocused()
  assert.deepEqual((await report()).navigation, [])

  await page.setViewportSize({width:360,height:720})
  for (const [variant, language] of [['base','it'],['light','en'],['de','de'],['fr','fr'],['es','es']]) {
    await page.evaluate(id => window.__layoutVariant(id), variant)
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    await input.fill('12 caffe scaletta')
    await expect(chats).toHaveText([long])
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await panel.evaluate(el => [el, el.closest('dialog'), el.querySelector('[role=grid]'),
      el.querySelector('[data-palette-pick]')].every(node => node.scrollWidth <= node.clientWidth + 1)))
    if (language === 'en') await capture(page, 'palette-narrow')
  }
  await input.fill('CITTA')
  await input.press('Enter')
  await expect(panel).toHaveCount(0)
  await expect(page.locator('.view-chat .pagehead h1')).toContainText(exact)

  // Message search receives the original input, not a title comparison key.
  // An oversized query exercises the handoff without invoking the backend.
  await page.setViewportSize({width:1440,height:900})
  await page.evaluate(() => window.__layoutVariant('base'))
  await expect(page.locator('html')).toHaveAttribute('lang', 'it')
  const raw = '  Caffè  dell’esposizione CITTA  '.repeat(9)
  await filter.fill(raw)
  await shelf.getByRole('button',{name:'Tutte le chat'}).click()
  await expect(query).toHaveValue(raw)
  await history.getByRole('button',{name:'Cerca anche nei messaggi'}).click()
  const messages = page.locator('.library-search')
  await expect(messages.getByRole('textbox')).toHaveValue(raw)
  await expect(messages.getByRole('alert')).toContainText('Ricerca troppo lunga')
  const {faults,calls} = await report()
  assert.deepEqual([...faults, ...problems], [])
  assert.ok(!calls.includes('search'))
  assert.equal(calls.filter(method => method === 'chat.select').length, 1)
  assert.deepEqual(calls.filter(method => /^(hub|model|managed|connection)\./.test(method)), [])
  console.log('PASS shelf and history title matching, palette ranking, multiword commands, keyboard editing and five narrow locales')
}

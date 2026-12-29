import { exercise } from './app.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
assert.ok(process.argv.includes('--fresh'))
async function changeMode(page, name) {
  const drawer = (await page.locator('.hud-shell').getAttribute('data-hud-layout')) === 'drawer'
  if (drawer) await page.locator('[data-hud-toggle]').click()
  const scope = page.locator(drawer ? 'dialog[open] .hud-rail .mode-switch' : '.hud-titlebar .mode-switch')
  await scope.getByRole('button', { name, exact: true }).click()
  await page.locator('.shell[data-mode=' + (name === 'Essenziale' ? 'easy' : 'hard') + ']').waitFor()
  assert.equal(await scope.locator('[aria-pressed=true]').innerText(), name)
  if (drawer) {
    await page.keyboard.press('Escape')
    await scope.waitFor({ state: 'hidden' })
    await page.locator('[data-hud-toggle]:focus').waitFor()
  }
}
async function sizes(page, size, key) {
  for (const w of [2560, 1600, 1440, 1360, 1280, 1170, 1110, 1109, 1080, 941, 820, 819, 745, 655, 546, 460, 390, 360]) {
    await size(w, w > 900 ? 960 : 692)
    await page.locator('.hud-titlebar .hud-search').waitFor()
    const metrics = await page.evaluate(() => {
      const shifts = [
        ...document.querySelectorAll('.hud-titlebar button,.hud-rail button,.easy-home button,.pagehead button,.composer button'),
      ]
        .filter((el) => {
          const b = el.getBoundingClientRect()
          return b.width && b.height && (b.right > innerWidth + 2 || b.left < -1)
        })
        .map((el) => el.title || el.innerText)
      // The order of Search and the mode switch changed. Check all visible
      // title-bar buttons, including the window controls, in either order.
      const buttons = [...document.querySelectorAll('.hud-titlebar button')]
        .map(el => el.getBoundingClientRect()).filter(b => b.width && b.height)
      const overlap = buttons.some((a, i) => buttons.slice(i + 1).some(b =>
        Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 &&
        Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1))
      const persistent = innerWidth >= 820
      const rail = document.querySelector('.hud-shell > .hud-rail')
      const mode = document.querySelector('.hud-titlebar .mode-switch')
      return {
        shifts,
        overlap,
        layout: document.querySelector('.hud-shell').dataset.hudLayout,
        navigation: Boolean(rail?.getClientRects().length) === persistent &&
          Boolean(mode.getClientRects().length) === persistent &&
          (persistent ? rail.dataset.compact === String(innerWidth < 1110) : !rail),
        wide: document.documentElement.scrollWidth > innerWidth + 1,
      }
    })
    const layout = w < 820 ? 'drawer' : w < 1110 ? 'icons' : 'expanded'
    assert.deepEqual(metrics, { shifts: [], overlap: false, layout, navigation: true, wide: false }, key + ' at ' + w)
  }
}
const draft = 'Spiegami la fotosintesi con un esempio.'
await exercise(async ({ page, btn, click, tab, shot, size, pick }) => {
  await click('Salta per ora')
  await size(1440, 900)
  const goal = page.locator('.easy-home .goal')
  await goal.waitFor()
  assert.equal(await goal.locator('.goal-modes button').count(), 4)
  assert.equal(await btn('Chat', goal).getAttribute('aria-pressed'), 'true')
  await click('Automatizza', goal)
  assert.equal(await btn('Automatizza', goal).getAttribute('aria-pressed'), 'true')
  await click('Chat', goal)
  await shot('home-easy')
  await sizes(page, size, 'easy')
  await shot('home-easy-small')
  // The final sample is 360 px wide, so this switch uses the drawer.
  await changeMode(page, 'Avanzata')
  await size(1440, 900)
  await page.locator('.goal-compact .goal-field textarea').waitFor()
  await shot('home-hard')
  await sizes(page, size, 'hard')
  await shot('home-hard-small')
  await size(1440, 900)
  // Advanced Home now exposes the metrics and the full settings via System.
  await click('Sistema', page.locator('.easy-home .start-controls'))
  await page.locator('.view-system .gauges').waitFor()
  const config = page.locator('.view-system .hud-config')
  await click('Parametri', config)
  await config.locator('.hud-config-fields').waitFor()
  assert.equal(await config.getByRole('combobox').count(), 4)
  await tab('home')
  await changeMode(page, 'Essenziale')
  await click('Importa GGUF', page.locator('.easy-home'))
  pick()
  await click('Importa e usa')
  const box = page.getByLabel('Messaggio', { exact: true })
  await box.waitFor({ timeout: 20000 })
  await tab('home')
  await goal.getByRole('textbox', { name: 'Obiettivo o richiesta' }).fill(draft)
  assert.equal(await btn('Chat', goal).getAttribute('aria-pressed'), 'true')
  await shot('home-draft')
  await click('Nuova chat', goal)
  await box.waitFor()
  assert.equal(await box.inputValue(), draft)
  assert.equal(await page.locator('.bubble').count(), 0)
  assert.equal(await page.locator('.chat-options .hud-config-toggle').getAttribute('aria-expanded'), 'false')
  assert.equal(await page.locator('.hud-config-fields,.resizebar').count(), 0)
  await changeMode(page, 'Avanzata')
  assert.equal(await page.locator('.resizebar').count(), 0)
  await click('Mostra dettagli')
  await page.locator('.resizebar').waitFor()
  assert.equal(await box.inputValue(), draft)
  await changeMode(page, 'Essenziale')
  assert.equal(await box.inputValue(), draft)
  await click('Invia')
  await btn('Salva nota').first().waitFor({ timeout: 30000 })
  const answer = await page.locator('.bubble.assistant .markdown').first().innerText()
  assert.ok(answer.trim())
  await shot('chat-easy')
  await changeMode(page, 'Avanzata')
  assert.equal(await page.locator('.bubble.assistant .markdown').first().innerText(), answer)
  await btn('Delega').first().waitFor()
  await shot('chat-hard')
  await sizes(page, size, 'hard-chat')
  await size(1440, 900)
  await changeMode(page, 'Essenziale')
  await sizes(page, size, 'easy-chat')
  await shot('chat-easy-small')
  await size(1440, 900)
  await box.fill('Una seconda domanda da conservare')
  await page.locator('[data-hud-toggle]').press('Enter')
  await page.locator('.hud-shell.view-chat[data-hud-layout=icons]').waitFor()
  await changeMode(page, 'Avanzata')
  await page.locator('.hud-shell.view-chat[data-hud-layout=icons]').waitFor()
  await delay(350)
  console.log(
    'Essential and Advanced, responsive headers at 18 widths, composition and same real chat passed',
  )
})
await exercise(async ({ page, tab, shot, size }) => {
  await size(1440, 900)
  await page.locator('.hud-shell[data-mode=hard][data-hud-layout=icons]').waitFor()
  await tab('chat')
  await page.locator('.hud-shell.view-chat[data-hud-layout=icons]').waitFor()
  const input = page.getByLabel('Messaggio', { exact: true })
  await input.waitFor()
  assert.equal(await input.inputValue(), 'Una seconda domanda da conservare')
  await changeMode(page, 'Essenziale')
  await tab('home')
  await page.locator('.hud-shell.view-home[data-hud-layout=icons]').waitFor()
  await page.locator('[data-hud-toggle]').press('Enter')
  await page.locator('.hud-shell.view-home[data-hud-layout=expanded]').waitFor()
  await page.locator('.easy-recents .recent-work').first().waitFor()
  await shot('home-recent')
  console.log('Mode, sidebar, draft, history and recent activity restored')
})

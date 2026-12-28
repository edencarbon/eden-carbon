import { exercise } from './app.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
assert.ok(process.argv.includes('--fresh'))
async function changeMode(page, name) {
  const scope = page.locator('.topbar .mode-switch')
  await scope.getByRole('button', { name, exact: true }).click()
  await page.locator('.shell[data-mode=' + (name === 'Essenziale' ? 'easy' : 'hard') + ']').waitFor()
  assert.equal(await scope.locator('[aria-pressed=true]').innerText(), name)
}
async function sizes(page, size, key) {
  for (const w of [2560, 1600, 1440, 1360, 1280, 1170, 1080, 941, 820, 745, 655, 546, 460, 390, 360]) {
    await size(w, w > 900 ? 960 : 692)
    const metrics = await page.evaluate(() => {
      const shifts = [
        ...document.querySelectorAll('.topbar button, .easy-home button,.goal-compact button,.pagehead button,.composer button'),
      ]
        .filter((el) => {
          const b = el.getBoundingClientRect()
          return b.width && b.height && (b.right > innerWidth + 2 || b.left < -1)
        })
        .map((el) => el.title || el.innerText)
      const left = document.querySelector('.mode-switch').getBoundingClientRect()
      const right = document.querySelector('.topbar .palettebar').getBoundingClientRect()
      return {
        shifts,
        overlap: left.right > right.left && left.bottom > right.top && right.bottom > left.top,
        wide: document.documentElement.scrollWidth > innerWidth + 1,
      }
    })
    if (metrics.shifts.length || metrics.wide || metrics.overlap) console.log(key, w, metrics)
    assert.deepEqual(metrics, { shifts: [], overlap: false, wide: false })
  }
}
const draft = 'Spiegami la fotosintesi con un esempio.'
await exercise(async ({ page, btn, click, tab, shot, size, pick }) => {
  await click('Salta per ora')
  await size(1440, 900)
  const goal = page.locator('.easy-home .goal')
  await goal.waitFor()
  assert.equal(await btn('Automatizza', goal).getAttribute('aria-pressed'), 'true')
  assert.equal(await goal.locator('.goal-modes button').count(), 4)
  await shot('home-easy')
  await sizes(page, size, 'easy')
  await shot('home-easy-small')
  await size(1440, 900)
  await changeMode(page, 'Avanzata')
  await page.locator('.gauges').waitFor()
  await page.locator('.goal-compact .goal-field textarea').waitFor()
  await page.locator('.config').waitFor()
  await shot('home-hard')
  await sizes(page, size, 'hard')
  await shot('home-hard-small')
  await size(1440, 900)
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
  await click('Continua in chat', goal)
  await box.waitFor()
  assert.equal(await box.inputValue(), draft)
  assert.equal(await page.locator('.bubble').count(), 0)
  assert.equal(await page.locator('.config,.resizebar').count(), 0)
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
  await changeMode(page, 'Avanzata')
  await delay(350)
  console.log(
    'Essential and Advanced, responsive headers at 15 widths, composition and same real chat passed',
  )
})
await exercise(async ({ page, tab, shot }) => {
  await page.locator('.shell[data-mode=hard]').waitFor()
  await tab('chat')
  const input = page.getByLabel('Messaggio', { exact: true })
  await input.waitFor()
  assert.equal(await input.inputValue(), 'Una seconda domanda da conservare')
  await changeMode(page, 'Essenziale')
  await tab('home')
  await page.locator('.easy-recents>.button').first().waitFor()
  await shot('home-recent')
  console.log('Mode, draft, history and recent activity restored')
})

// Real opt-in test. One GGUF already available, one explicitly approved download.
// --approved-smollm-download permits only the revision and hash below.
import { exercise, data } from './app.mjs'
import { join, resolve } from 'node:path'
import { constants, copyFileSync, createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const [qwen, smol] = JSON.parse(readFileSync('src-tauri/catalog.json', 'utf8'))
assert.equal(smol.id, '48ab3034d0dd401fbc721eb1df3217902fee7dab9078992d66431f09b7750201')
assert.equal(smol.file, 'smollm2-360m-instruct-q8_0.gguf')
assert.equal(smol.revision, '593b5a2e04c8f3e4ee880263f93e0bd2901ad47f')
const source = join(data, 'Modelli', smol.id + '.gguf'),
  part = join(data, 'Modelli', smol.id + '.part')
const copy = resolve('.local/test-models', smol.file)
const digest = async (path) => {
  const hash = createHash('sha256')
  for await (const buf of createReadStream(path)) hash.update(buf)
  return hash.digest('hex')
}
const live = process.argv.includes('--approved-smollm-download')
if (!live && !existsSync(source))
  assert.ok(existsSync(copy), 'Supply an approved local GGUF or opt into the download')
const send = async (page, which) => {
  const prompt = page.getByLabel('Messaggio', { exact: true })
  await prompt.waitFor({ timeout: 20000 })
  const count = await page.locator('.bubble.assistant').count()
  await prompt.fill('Complete with a single word in English. The sky is')
  await prompt.press('Enter')
  await page
    .locator('.bubble.assistant')
    .nth(count)
    .getByRole('button', { name: 'Salva nota' })
    .waitFor({ timeout: 60000 })
  const result = await page.locator('.bubble.assistant').nth(count).locator('.markdown').innerText()
  assert.ok(result.trim().length > 0)
  console.log('Local reply', which, result.length, 'characters')
}
const choose = async (page, click, tab, name) => {
  await tab('hub')
  await click('Installati')
  await page.locator('.modelitem button.grow').filter({ hasText: name }).click()
  await page
    .locator('.detail')
    .getByRole('button', { name: /Usa nella chat|Apri chat/ })
    .click()
  await page.locator('.view-chat').waitFor()
}
if (!existsSync(source) && !existsSync(part)) {
  await exercise(async ({ page, btn, click, tab, pick, size, shot }) => {
    await size(1520, 970)
    if (await btn('Importa GGUF').isVisible()) {
      await click('Importa GGUF')
      pick()
      await click('Importa e usa')
      await send(page, 'Qwen')
    }
    await tab('hub')
    if (!live) {
      assert.equal(await digest(copy), smol.id)
      process.env.EDEN_TEST_MODEL = copy
      await click('Importa GGUF')
      pick()
      await click('Importa e usa')
      await page.locator('.view-chat').waitFor({ timeout: 30000 })
      return
    }
    await click('Consigliati')
    await page.locator('.modelitem button.grow').filter({ hasText: smol.name }).click()
    await click('Scarica modello')
    const box = page.locator('dialog[open]').last()
    for (const field of [smol.id, smol.file, smol.revision, smol.repo, smol.license])
      assert.ok((await box.innerText()).includes(field))
    await click('Annulla', box)
    assert.ok(!existsSync(source) && !existsSync(part))
    await click('Scarica modello')
    await box.getByRole('button', { name: /^Scarica / }).click()
    await page.locator('.transfer').waitFor()
    for (let i = 0; i < 800 && !existsSync(source); i++) {
      if (existsSync(part) && statSync(part).size > 2 ** 20) break
      if (await btn('Riprova').isVisible()) throw Error('Transfer failed')
      await delay(50)
    }
    if (!existsSync(source) && (await btn('Pausa').isVisible())) {
      await click('Pausa')
      await btn('Riprendi').waitFor()
      await shot('smol-paused')
      assert.ok(statSync(part).size > 0)
      console.log('Paused, preserved bytes', statSync(part).size)
    }
  })
}
if (existsSync(part)) {
  assert.ok(live)
  const offset = statSync(part).size
  await exercise(async ({ tab, btn, click, page, shot }) => {
    await tab('downloads')
    await btn('Riprendi').waitFor()
    assert.equal(statSync(part).size, offset)
    await click('Riprendi')
    await btn('Usa nella chat').or(btn('Riprova')).waitFor({ timeout: 240000 })
    assert.ok(existsSync(source) && !existsSync(part))
    await shot('smol-finished')
    console.log('Resume after restart completed', statSync(source).size)
  })
}
assert.equal(statSync(source).size, smol.bytes)
assert.equal(await digest(source), smol.id)
if (!existsSync(copy)) copyFileSync(source, copy, constants.COPYFILE_EXCL)
assert.equal(await digest(copy), smol.id)
console.log('Pinned SmolLM2 SHA-256 verified')
await exercise(async ({ page, tab, click, btn, size, shot }) => {
  await size(1600, 1000)
  await choose(page, click, tab, smol.name)
  await send(page, 'SmolLM2')
  await choose(page, click, tab, qwen.name)
  await send(page, 'Qwen again')
  await choose(page, click, tab, smol.name)
  await send(page, 'SmolLM2 again')
  await tab('hub')
  await click('Verifica file')
  await btn('Verificato').waitFor({ timeout: 30000 })
  await shot('smol-hub')
  await tab('arena')
  await page.getByLabel('Richiesta comune').fill('Write a short sentence describing a red bicycle.')
  await page.getByLabel('Modello A', { exact: true }).selectOption('gguf:' + qwen.id)
  await page.getByLabel('Modello B', { exact: true }).selectOption('gguf:' + smol.id)
  const temperatures = page.locator('.arena-choice input[type=range]')
  assert.equal(await temperatures.first().inputValue(), await temperatures.last().inputValue())
  await page.getByLabel('Confronto cieco').check()
  await page.getByLabel('Token per risposta').fill('64')
  await click('Rivedi confronto')
  await click('Avvia confronto')
  await btn('Rivela modelli').waitFor({ timeout: 80000 })
  assert.equal(await page.locator('.arena-answer .markdown').count(), 2)
  await click('Rivela modelli')
  const metrics = page.locator('.arena-metrics')
  await metrics.nth(1).waitFor()
  const cards = await page.locator('.arena-answer').allInnerTexts()
  assert.ok(cards.some((v) => /qwen/i.test(v) && /Q4_K_M/.test(v)))
  assert.ok(cards.some((v) => /smollm/i.test(v) && /Q8_0/.test(v)))
  console.log('Distinct weights verified', await metrics.allInnerTexts())
  await shot('arena-pair')
})
await exercise(async ({ page, tab, click }) => {
  await tab('hub')
  await click('Installati')
  assert.equal(await page.locator('.modelitem').count(), 2)
  await choose(page, click, tab, qwen.name)
  await send(page, 'Qwen restored')
  console.log('Restart and re-selection passed')
})

if (process.argv.includes('--fresh')) {
  const script = [
    'import json,sqlite3,sys,pathlib',
    'c=sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+"?mode=ro",uri=True)',
    'print(json.dumps([json.loads(m[0])["model"] for m in c.execute("SELECT meta FROM messages WHERE role=? ORDER BY seq", ("assistant",))]))',
  ].join('\n')
  const ids = JSON.parse(
    execFileSync('py.exe', ['-3.13', '-B', '-c', script, join(data, 'carbon.sqlite')], {
      encoding: 'utf8',
      windowsHide: true,
    }),
  )
  assert.deepEqual(ids, [qwen.id, smol.id, qwen.id, smol.id, qwen.id])
  console.log('Persisted response metadata identifies all five model switches')
}

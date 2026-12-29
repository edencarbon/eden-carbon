import { strict as assert } from 'node:assert'
import { generationBridge } from './generation-bridge.mjs'
import { generationTabs } from './generation-tabs.mjs'
import { prepareWeightKit, weightKitCached } from './weightkit-cached.mjs'

// --generation exercises the real Studio controls with the isolated in-page
// service. The PNGs are drawn in memory. Even the save response is simulated.
export async function generationScenario(page, expect, problems, capture) {
  const prompts = {'sd15.1': 'Una sfera su un tavolo.', 'wan21.1': 'Una sfera attraversa lo schermo.'}
  const button = (root, name) => root.getByRole('button', {name, exact: true})
  const dialog = name => page.getByRole('dialog', {name, exact: true})
  const fixture = action => page.evaluate(action => window.__generationFixture(action), action)
  const held = index => page.waitForFunction(index => window.__generationFixture().pending === index, index)
  const goal = page.locator('.easy-home .goal')
  const editor = page.locator('.gen-editor')
  const prompt = editor.locator('.gen-prompt textarea').first()
  const output = page.locator('.gen-preview[aria-label="Risultato"]')
  const image = output.locator('.gen-matte img')
  const slider = output.getByRole('slider', {name: 'Fotogramma'})
  const count = output.locator('.gen-play > span')
  const play = button(output, 'Riproduci')

  async function expectDraft(recipe) {
    const video = recipe === 'wan21.1'
    const label = video
      ? 'Descrivi la scena e il movimento del soggetto o della camera.'
      : 'Descrivi il soggetto, la luce e lo stile dell’immagine.'
    const title = editor.locator('.gen-prompt .gen-title')
    await expect(button(editor.locator('.gen-switch'), video ? 'Video' : 'Immagine')).toHaveAttribute('aria-pressed', 'true')
    await expect(title).toBeVisible()
    await expect(title).toContainText(label)
    await expect(prompt).toHaveAccessibleName(label)
    await expect(prompt).toHaveValue(prompts[recipe])
    await expect(prompt).toHaveAccessibleDescription(Array.from(prompts[recipe]).length + ' / 700')
  }

  async function generate(recipe) {
    const video = recipe === 'wan21.1'
    const setup = dialog('Verifica ComfyUI')
    const review = dialog('Controlla prima di generare')
    const inspect = button(setup, video ? 'Verifica modello' : 'Scegli models e verifica')
    const run = button(review, 'Invia e genera')
    const reviewed = video ? ['sd15.1'] : []
    await expectDraft(recipe)
    if (video) {
      await button(editor, 'Avvia da EDEN').click()
      const start = dialog('Avvia ComfyUI')
      await expect(start.locator('.gen-port input')).toHaveValue('8192')
      await expect(start).not.toContainText(prompts[recipe])
      await start.locator('.gen-port input').fill('512')
      await expect(button(start,'Scegli cartella')).toBeDisabled()
      await start.locator('.gen-port input').fill('8192')
      await button(start, 'CPU').click()
      await start.locator('summary').click()
      await expect(start.locator('.gen-command')).toContainText('--cpu')
      await fixture('pick')
      await button(start,'Scegli cartella').click()
      await expect(button(start,'Avvia ComfyUI')).toBeDisabled()
      await button(start,'Cambia cartella').click()
      await expect.poll(async()=> (await fixture()).portable).toEqual(['pick','discard'])
      await fixture('pick')
      await button(start,'Scegli cartella').click()
      await expect(button(start,'Avvia ComfyUI')).toBeDisabled()
      await page.setViewportSize({width:390,height:820})
      await expect(start).toBeVisible()
      await expect.poll(()=>start.evaluate(el=>Math.max(el.scrollWidth-el.clientWidth,
        document.documentElement.scrollWidth-document.documentElement.clientWidth))).toBeLessThanOrEqual(1)
      await start.getByRole('checkbox').check()
      await button(start,'Avvia ComfyUI').click({trial:true})
      await capture(page, 'generation-portable-narrow')
      assert.equal((await fixture()).child,false)
      await page.setViewportSize({width:1440,height:900})
      await fixture('start')
      await button(start,'Avvia ComfyUI').click()
      await expect(editor).toContainText('Avvio di ComfyUI in corso')
      await expect(button(editor,'Verifica modello')).toBeVisible()
      await expect(button(editor,'Pesi per ComfyUI')).toBeEnabled()
      await button(editor,'Immagine').click()
      await expect(button(editor,'Pesi per ComfyUI')).toBeEnabled()
      await expectDraft('sd15.1')
      await button(editor,'Video').click()
      await expect(button(editor,'Pesi per ComfyUI')).toBeEnabled()
      assert.deepEqual((await fixture()).inspections, reviewed)
      await expectDraft(recipe)
      await capture(page, 'generation-portable-ready')
      await button(editor,'Verifica modello').click()
      await expect(setup.locator('.gen-port input')).toHaveCount(0)
      await expect(setup).toContainText('ComfyUI/models')
      await expect(setup).toContainText('127.0.0.1:8192')
    } else {
      await button(editor, 'Prima volta').click()
      await editor.locator('.gen-startup summary').click()
      await editor.locator('.gen-port input').fill('8192')
      await button(editor, 'Verifica ComfyUI').click()
      await expect(setup.locator('.gen-port input')).toHaveValue('8192')
    }
    await expect(inspect).toBeDisabled()
    await expect(setup).not.toContainText(prompts[recipe])
    await setup.getByRole('checkbox').check()
    assert.deepEqual((await fixture()).inspections, reviewed)
    await fixture('inspect')
    await inspect.click()
    await button(editor, 'Controlla e genera').click()
    await expect(review).toContainText('127.0.0.1:8192')
    await expect(review.locator('.gen-text')).toHaveText(prompts[recipe])
    await expect(review).toContainText(video ? '16 fps' : 'PNG')
    await expect(run).toBeDisabled()
    await review.getByRole('checkbox').check()
    assert.deepEqual((await fixture()).runs, reviewed)
    await fixture('run')
    await run.click()
    await expect(output).toBeVisible()
    await expect(image).toHaveAttribute('alt', video ? 'Fotogramma generato' : 'Immagine generata')
    await frame(0, video)
    assert.deepEqual((await fixture()).runs, [...reviewed, recipe])
  }

  async function pointer(index) {
    const label = (index + 1) + ' / 17'
    await expect(slider).toHaveValue(String(index))
    await expect(slider).toHaveAttribute('aria-valuetext', label)
    await expect(count).toHaveText(label)
  }

  async function frame(index, video = true) {
    if (video) await pointer(index)
    await expect(image).toBeVisible()
    const pixels = await image.evaluate(async img => {
      await img.decode()
      const sample = document.createElement('canvas')
      sample.width = sample.height = 1
      const ctx = sample.getContext('2d')
      ctx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1)
      return [img.naturalWidth, img.naturalHeight, ...ctx.getImageData(0, 0, 1, 1).data]
    })
    assert.deepEqual(pixels, [512, video ? 288 : 512, 24 + index * 10, 71, 92, 255])
  }

  async function narrowPreview(video, save) {
    try {
      await page.setViewportSize({width: 520, height: 740})
      await output.evaluate(async panel => {
        await document.fonts.ready
        panel.scrollIntoView({block: 'center', behavior: 'instant'})
      })
      await frame(video ? 16 : 0, video)
      await expect(save).toBeEnabled()
      await save.focus()
      await expect(save).toBeFocused()
      // Check real pointer hit-testing without submitting a second export.
      await save.click({trial: true})
      await expect(save).toBeInViewport({ratio: 0.99})
      await expect.poll(() => output.evaluate(panel => Math.max(...[
        document.documentElement, panel.closest('.gen-workspace'), panel,
        ...panel.querySelectorAll('.gen-bar, .gen-matte, .gen-play, .gen-saves, .gen-help, button'),
      ].map(node => node.scrollWidth - node.clientWidth)))).toBeLessThanOrEqual(1)
      await capture(page, video ? 'generation-video-narrow' : 'generation-image-narrow')
    } finally {
      await page.setViewportSize({width: 1440, height: 900})
    }
  }

  async function saveAndDiscard(video) {
    const save = button(output, video ? 'Fotogrammi ZIP' : 'Salva PNG')
    await narrowPreview(video, save)
    await fixture('save')
    await save.click()
    await expect(editor).toContainText('Copia salvata sul PC.')
    await button(output, 'Scarta anteprima').click()
    const discard = dialog('Scarta anteprima')
    await expect(discard).toBeVisible()
    await fixture('discard')
    await button(discard, 'Scarta anteprima').click()
    await expect(output).toHaveCount(0)
    assert.equal((await fixture()).active, false)
  }

  await expect(goal).toBeVisible()
  await page.evaluate(generationBridge, prompts)
  await prepareWeightKit(page, expect)
  await button(goal.locator('.goal-modes'), 'Immagine').click()
  await goal.getByLabel('Obiettivo o richiesta', {exact: true}).fill(prompts['sd15.1'])
  await button(goal, 'Prepara immagine').click()
  await expectDraft('sd15.1')
  const draft = await fixture()
  assert.deepEqual(draft.inspections, [])
  assert.deepEqual(draft.runs, [])
  await generationTabs(page, expect, 'draft')
  await generate('sd15.1')
  await generationTabs(page, expect, 'preview')
  await expect(slider).toHaveCount(0)
  await expect(button(output, 'Aggiungi come livello')).toBeEnabled()
  await capture(page, 'generation-image-fixture')
  await saveAndDiscard(false)

  await button(editor.locator('.gen-switch'), 'Video').click()
  await prompt.fill(prompts['wan21.1'])
  await expectDraft('wan21.1')
  await weightKitCached(page, expect, capture)
  // Return with the real setup coordinator still waiting for its synthetic
  // installer. The previous Components view will not get its callback.
  const install = button(editor, 'Installa FFmpeg')
  const progress = page.locator('[data-setup-progress="ffmpeg"]')
  await install.click()
  await fixture('ffmpeg')
  await page.locator('[data-setup-action="ffmpeg"]').click()
  await expect.poll(async () => (await fixture()).installing).toBe(true)
  await button(page, 'Torna al video').click()
  await expect(prompt).toHaveValue(prompts['wan21.1'])
  await expect(progress).toBeVisible()
  await expect(install).toHaveCount(0)
  await generate('wan21.1')
  const webm = button(output, 'Salva WebM')
  await expect(webm).toBeDisabled()
  await expect(button(output, 'Salva e monta')).toHaveCount(0)
  await expect(button(output, 'Fotogrammi ZIP')).toBeEnabled()

  // A slow manual seek may move the slider but must not label frame 1 as 17.
  await fixture(16)
  await slider.press('End')
  await held(16)
  await pointer(16)
  await expect(image).toHaveCount(0)
  await expect(output.getByRole('status')).toHaveText('Preparazione anteprima')
  await expect(play).toBeDisabled()
  await fixture('release')
  await frame(16)

  // Activation must affect this preview in place, even at frame 17.
  const catalogReads = () => page.evaluate(() => window.__isolatedReport().calls
    .filter(call => call.method === 'generation.catalog').length)
  const catalogs = await catalogReads()
  await fixture('finish-tool')
  await expect(progress).toHaveCount(0)
  await expect(webm).toBeEnabled()
  await expect(button(output, 'Salva e monta')).toBeEnabled()
  await expect(button(output, 'Fotogrammi ZIP')).toBeEnabled()
  await expect(prompt).toHaveValue(prompts['wan21.1'])
  await frame(16)
  assert.equal(await catalogReads(), catalogs)
  await fixture('save')
  await webm.click()
  await expect(editor).toContainText('Copia salvata sul PC.')
  await frame(16)

  // Restart, then pause before the requested frame arrives. The stale reply
  // cannot replace what the user actually saw when they clicked Pause.
  await fixture(0)
  await play.click()
  await held(0)
  await frame(16)
  await button(output, 'Pausa').click()
  await expect(play).toBeEnabled()
  await fixture('release')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await frame(16)

  // During playback the last decoded image and its counter stay together.
  // Hold the final transition to check the end-of-playback boundary too.
  await fixture(16)
  await play.click()
  await held(16)
  await frame(15)
  await expect(button(output, 'Pausa')).toBeEnabled()
  await fixture('release')
  await frame(16)
  await expect(play).toBeEnabled()
  await capture(page, 'generation-video-fixture')
  await saveAndDiscard(true)

  await button(editor,'Ferma ComfyUI').click()
  await button(dialog('Ferma ComfyUI'),'Annulla').click()
  assert.equal((await fixture()).child,true)
  await button(editor,'Ferma ComfyUI').click()
  await fixture('stop')
  await button(dialog('Ferma ComfyUI'),'Ferma ComfyUI').click()
  await expect(button(editor,'Avvia da EDEN')).toBeVisible()
  await expect(prompt).toHaveValue(prompts['wan21.1'])

  await generationTabs(page, expect, 'exit')
  const final = await fixture()
  assert.deepEqual(final.portable,['pick','discard','pick','start','stop'])
  assert.equal(final.child,false)
  const report = await page.evaluate(() => window.__isolatedReport())
  assert.deepEqual(final.inspections, ['sd15.1', 'wan21.1'])
  assert.deepEqual(final.runs, final.inspections)
  assert.deepEqual(final.saves, ['png', 'webm', 'zip'])
  assert.deepEqual(final.closed, ['ticket', 'result', 'ticket', 'result'])
  assert.deepEqual(final.frames, [0, 0, 16, 0, ...Array.from({length: 17}, (_, i) => i)])
  assert.equal(report.api, true)
  assert.ok(!report.calls.some(c => /^(chat|draft|download|weightkit|connection|comfypack|media)\b/.test(c.method)))
  assert.deepEqual([...final.faults, ...report.faults, ...problems], [])
  console.log('PASS isolated image and video generation, FFmpeg return, delayed seeks, pause, replay, PNG, WebM and ZIP save contracts')
}

import {strict as assert} from 'node:assert'

// Use the existing isolated origin and the same page. Reloading discards every
// in-memory service choice. Only the bridge sees the one-shot fixture flag.
export async function managedServiceChoice(page, expect, problems, capture) {
  const command = name => page.evaluate(name => window.__managedCommand(name), name)
  const report = () => page.evaluate(() => window.__isolatedReport())
  const notice = page.locator('[data-chat-destination]')
  const composer = page.locator('.composer textarea')
  const dialog = page.locator('dialog[open]')
  const button = (name, root = page) => root.getByRole('button', {name, exact:true})
  const qwen = '7'.repeat(64), other = '8'.repeat(64), glimmer = 'a'.repeat(64)
  let changes
  async function check(pending = true, selected = qwen) {
    if (!pending) await expect.poll(async () => (await report()).choicePending).toBe(false)
    const state = await report()
    assert.deepEqual([...state.faults,...problems], [])
    assert.deepEqual(state.changes, changes)
    assert.equal(state.approval, '')
    assert.equal(state.choicePending, pending)
    assert.equal(state.selectedLocal, selected)
    assert.equal(state.active || state.ggufLoaded, false)
    assert.equal(state.state, 'idle')
    assert.equal(state.offline, true)
  }
  async function reopen() {
    changes = []
    await page.evaluate(() => history.replaceState({edenChoiceFixture:true}, ''))
    await page.reload({waitUntil:'domcontentloaded'})
    await expect(page.locator('.easy-home')).toBeVisible()
    await check()
    await page.locator('nav [data-view="hub"]').click()
    const detail = page.locator('.model-library .detail')
    await expect(detail).toHaveAttribute('data-model-id', qwen)
    await button('Open chat', detail).click()
    await expect(composer).toHaveValue('')
    await expect(notice).toContainText('Basalt')
    await expect(notice).toContainText('Qwen3-VL')
    await check() // Opening the current chat must not perform model.use.
  }

  await reopen()
  // After a release, a known package needs one recovery path. If that
  // particular file goes away, retain the link to the current inventory.
  const setup=page.locator('[data-model-setup="thread"]')
  await command('released-only')
  await expect(notice).toContainText('Choose a model')
  await expect(notice.locator('[data-reopen-managed]')).toBeVisible()
  await expect(setup).toHaveCount(0)
  await check(true,'')
  await command('released-missing')
  await expect(button('My models',setup)).toBeVisible()
  await check(true,'')
  await command('released-with-gguf')
  await expect(notice).toContainText('Qwen3-VL')
  await expect(setup).toHaveCount(0)
  await check()
  await page.locator('[data-reopen-managed]').click()
  await expect(page.getByRole('combobox',{name:'Basalt model',exact:true})).toHaveValue(glimmer)
  await expect(page.locator('[data-managed="start"]')).toBeEnabled()
  await check() // The default is Sample B. Never launch either automatically.
  await page.locator('nav [data-view="chat"]').click()
  await expect(notice).toBeVisible()

  // Even with working input and output options and no draft, the call needs
  // the user to confirm which model receives future transcripts.
  await command('allow-voice.inventory')
  changes.push('voice.inventory')
  await page.locator('.composer [data-voice="call"]').click()
  await expect(dialog.locator('.cv-options')).toBeVisible()
  await expect(dialog.locator('[data-voice-confirm-model]')).toBeVisible()
  await expect(dialog.locator('[data-voice-start]')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await check()

  for (const regenerate of [false,true]) {
    if (regenerate) await reopen()
    const prompt = regenerate ? '' : 'Show available EDEN tools.'
    if (!regenerate) await composer.fill(prompt)
    const ask = () => regenerate ? button('Regenerate response').click() : composer.press('Enter')
    const review = page.getByRole('dialog',{name:regenerate?'Regenerate with Qwen3-VL?':'Send to Qwen3-VL?',exact:true})
    const submit = button(regenerate?'Regenerate response':'Confirm send',review)
    await ask()
    await expect(review).toContainText('Basalt')
    await expect(submit).not.toBeFocused()
    await page.keyboard.press('Escape')
    await expect(review).toHaveCount(0)
    await expect(composer).toHaveValue(prompt)
    await expect(notice).toBeVisible()
    await check()
    await ask()
    await expect(submit).toBeEnabled()
    await command('allow-chat.send')
    changes.push('chat.send')
    await submit.click()
    await expect(dialog).toHaveCount(0)
    await expect(notice).toHaveCount(0)
    await expect(composer).toHaveValue('')
    await check(false)
  }

  // Selecting a different GGUF explicitly acknowledges the ticket only
  // after model.use has committed that exact model to the project.
  await reopen()
  const chooser = page.locator('.easy-bar button').last()
  await chooser.click()
  const choice = dialog.locator('.model-picker-list button').filter({hasText:'Second GGUF'})
  await expect(choice).toBeVisible()
  await command('allow-model.use')
  changes.push('model.use','chat.acceptLocal')
  await choice.click()
  await expect(dialog).toHaveCount(0)
  await expect(chooser).toContainText('Second GGUF')
  await expect(notice).toHaveCount(0)
  await check(false, other)
  // A local choice is not proof that the managed runtime has stopped. If it
  // is busy, preserve the draft and show the memory controls instead of queuing.
  await command('managed-occupied')
  const busy = page.locator('[data-chat-busy-basalt]')
  await expect(busy).toContainText('Second GGUF')
  await composer.fill('Show available EDEN tools.')
  await composer.press('Enter')
  await expect(dialog.locator('[data-memory-dialog]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(composer).toHaveValue('Show available EDEN tools.')
  await command('managed-freed')
  await expect(busy).toHaveCount(0)
  await check(false, other)

  // Approving the current GGUF for a call must not itself open any device.
  await reopen()
  await command('allow-voice.inventory')
  changes.push('voice.inventory')
  await page.locator('.composer [data-voice="call"]').click()
  const confirm = dialog.locator('[data-voice-confirm-model]')
  const start = dialog.locator('[data-voice-start]')
  await expect(confirm).toBeVisible()
  await expect(start).toBeDisabled()
  const viewport = page.viewportSize()
  for (const width of [390, 1280]) {
    await page.setViewportSize({width, height:width < 400 ? 720 : 840})
    await expect(confirm).toBeVisible()
    await expect(confirm).toContainText('Qwen3-VL')
    await expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await capture(page, 'managed-voice-choice-' + width)
  }
  await page.setViewportSize(viewport)
  await command('allow-chat.acceptLocal')
  changes.push('chat.acceptLocal')
  await confirm.press('Enter')
  await expect(confirm).toHaveCount(0)
  await expect(start).toBeEnabled()
  await expect(start).not.toBeFocused()
  await check(false)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(notice).toHaveCount(0)
  await check(false)
  console.log('PASS reopened Basalt decision, targeted return, call choices, confirmed chat and explicit local choice')
}

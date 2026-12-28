import { strict as assert } from 'node:assert'

// Use the existing managed fixture's exact IPC allow-list and change log.
export async function switchFromGguf({page, expect, ui, home, command, approve, fit, check}) {
  const prompt = page.locator('[data-engine-switch="gguf"]')
  const release = page.locator('[data-model-release="gguf"]')
  async function checkPrompt() {
    await expect(prompt).toContainText('Available local sample', {timeout: 7500})
    await expect(prompt).not.toContainText('Selected spare GGUF')
    await expect(release).toHaveCount(1)
    await expect(prompt.locator('[data-model-release="gguf"]')).toHaveText('Free RAM')
    await expect(ui('start')).toBeDisabled()
    await expect(ui('start')).toHaveAccessibleDescription(/Available local sample/)
    await fit(520)
    assert.equal((await check()).ggufLoaded, true)
  }
  await command('gguf-already-live')
  await checkPrompt()
  await ui('manage').click()
  await expect(ui('panel')).toBeVisible()
  await checkPrompt()
  const before = await check()
  await approve(release, 'engine.unload')
  await expect(release).toHaveCount(0)
  await expect(ui('start')).toBeEnabled()
  await expect(prompt).toHaveCount(0)
  const after = await check()
  assert.deepEqual(after.changes.slice(before.changes.length), ['engine.unload'])
  assert.equal(after.ggufLoaded, false)
  assert.equal(after.managed, false)
  assert.equal(after.state, 'idle', 'The release must never start Basalt')
  assert.equal(after.modelCount, before.modelCount)
  assert.equal(after.hasDraft, before.hasDraft)
  await command('clear-local')
  await home.click()
  await expect(ui('start')).toBeEnabled()
  await check()
}

export async function switchFromBasalt({page, expect, fit, check}, attached) {
  if (!attached) {
    const nav = page.locator('nav.nav')
    const destination = nav.locator('[data-view="system"]')
    if (!await destination.isVisible()) await nav.locator('.more > button').click()
    await destination.click()
  }
  const processes = page.locator('.view-system .processes')
  const notice = processes.locator('[data-engine-switch="basalt"]')
  await expect(notice).toContainText('Unload Basalt from memory before loading a GGUF.')
  await expect(page.locator('.view-system [data-model-release="basalt"]')).toHaveCount(1)
  await expect(page.locator('.view-system [data-model-release="basalt"]')).toHaveText('Free VRAM')
  await expect(notice.locator('[data-model-release="basalt"]')).toHaveCount(attached ? 0 : 1)
  await expect(processes.locator('[data-gguf-action="load"]')).toHaveCount(0)
  await expect(processes.getByRole('button',{name:/^Load (GGUF|model)$/i})).toHaveCount(0)
  if (!attached) await expect(notice).toContainText('Sample B')
  await fit(520)
  const state = await check()
  assert.equal(state.managed, attached)
  assert.equal(state.state, 'ready')
  assert.equal(state.ggufLoaded, false)
}

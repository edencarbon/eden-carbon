import {strict as assert} from 'node:assert'

// For connectionGuideBridge only. No button that starts a service, sends a
// request, changes a credential or disconnects a running service is pressed.
export async function connectionGuideScenario(page, expect, problems, capture) {
  const command = name => page.evaluate(name => window.__connectionGuideCommand(name), name)
  const report = () => page.evaluate(() => window.__isolatedReport())
  const button = (root, name) => root.getByRole('button', {name, exact: true})
  const home = page.locator('button[data-view="home"]')
  const chat = page.locator('nav [data-view="chat"]')
  const enter = button(page.locator('.easy-links'), 'Connections')
  const guide = page.locator('[data-connection-guide]')
  const question = guide.getByRole('heading')
  const choice = id => guide.locator('[data-connection-choice="' + id + '"]')
  const install = guide.locator('[data-connection-install="basalt"]')
  const pickerButton = page.locator('.view-chat .chat-options .hud-picker')
  const picker = page.getByRole('dialog', {name: 'Choose a model', exact: true})
  const cloud = page.locator('.cloudsetup')
  const apiKey = cloud.locator('input[type="password"]')
  const managed = page.locator('[data-managed="panel"]')
  const server = page.locator('.engine-adapters')
  const strata = server.locator('[data-adapter="Strata"]')
  const library = page.locator('.model-library')
  const mcp = page.locator('[data-mcp]')
  const test = button(server, 'Test connection')
  async function check() {
    const data = await report()
    assert.deepEqual([...data.faults, ...problems], [])
    assert.equal(data.selected, '1'.padStart(64, '0'))
    return data
  }
  async function back() {
    await page.locator('[data-connection-back]').click()
    await expect(guide).toBeVisible()
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
  }
  async function fit(width) {
    await page.setViewportSize({width, height: 900})
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    })
    const overflow = await guide.evaluate(root => Math.max(
      ...[document.documentElement, root, ...root.querySelectorAll('.connection-option,.connection-extras,.connection-offline')]
        .map(el => el.scrollWidth - el.clientWidth),
    ))
    assert.ok(overflow <= 1, 'Connection guide overflow at ' + width + 'px by ' + overflow)
  }
  async function keyboard(theme) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await expect(guide.locator('[aria-pressed],[aria-selected],[role="switch"]')).toHaveCount(0)
    await question.focus()
    for (const id of ['managed', 'local', 'api', 'models', 'mcp']) {
      await page.keyboard.press('Tab')
      await expect(choice(id)).toBeFocused()
      await expect(choice(id)).toHaveCSS('outline-style', 'solid')
      await expect(choice(id)).toHaveCSS('outline-width', '2px')
      await expect(choice(id)).toHaveCSS('box-shadow', 'none')
    }
    await page.keyboard.press('Shift+Tab')
    await expect(choice('models')).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(choice('api')).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(choice('local')).toBeFocused()
    await expect(choice('local')).toHaveCSS('border-radius', '0px')
    const contrast = await guide.evaluate(root => {
      function luminance(rgb) {
        const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number)
          .map(c => c / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
        return .2126 * r + .7152 * g + .0722 * b
      }
      function ratio(foreground, background) {
        const fg = luminance(foreground), bg = luminance(background)
        return (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05)
      }
      const panel = getComputedStyle(root.querySelector('.connection-paths')).backgroundColor
      const text = []
      let ring = 0
      for (const row of root.querySelectorAll('.connection-option')) {
        const style = getComputedStyle(row)
        const bg = style.backgroundColor === 'rgba(0, 0, 0, 0)' ? panel : style.backgroundColor
        for (const el of row.querySelectorAll('strong,small,.connection-state')) {
          text.push(ratio(getComputedStyle(el).color, bg))
        }
        if (row.matches(':focus-visible')) ring = ratio(style.outlineColor, bg)
      }
      return {text: Math.min(...text), ring}
    })
    assert.ok(contrast.text >= 4.5, 'Insufficient text contrast in ' + theme)
    assert.ok(contrast.ring >= 3, 'Insufficient keyboard focus contrast in ' + theme)
  }

  await enter.focus()
  await page.keyboard.press('Enter')
  await expect(question).toHaveText('What would you like to connect?')
  await expect(question).toBeFocused()
  await expect(guide.getByRole('list').getByRole('listitem')).toHaveCount(3)
  await expect(guide.locator('.connection-extras button')).toHaveCount(2)
  await expect(install).toHaveAccessibleName('Install Basalt')
  await expect(install).toHaveAccessibleDescription('Use EDEN-managed Basalt for chat, agents and NOCA. Requires NVIDIA Blackwell.')
  await expect(guide.locator('[aria-pressed]')).toHaveCount(0)
  await expect(choice('managed')).toHaveCount(0)
  await expect(page.locator('.engine-adapters,.cloudsetup,[data-managed="panel"],input[type="password"]')).toHaveCount(0)
  await expect(page.locator('[data-cloud-tab="activity"]')).toBeVisible()
  await expect(page.locator('[data-cloud-tab="activity"][aria-pressed]')).toHaveCount(0)
  for (const [id, label, hint] of [
    ['models', 'My models', /GGUF and Basalt/],
    ['api', 'Cloud API', /Claude, OpenAI, Gemini/],
    ['local', 'Manual server', /Strata, Ollama or LM Studio/],
    ['mcp', 'MCP tools', /MCP server/],
  ]) {
    await expect(button(guide, label)).toHaveAttribute('data-connection-choice', id)
    await expect(choice(id)).toHaveAccessibleDescription(hint)
  }
  assert.deepEqual((await check()).reads, [])
  for (const target of [install, choice('local'), choice('api'), choice('models')]) {
    await page.keyboard.press('Tab')
    await expect(target).toBeFocused()
  }
  await page.keyboard.press('Enter')
  await expect(button(page, 'Installed')).toHaveAttribute('aria-pressed', 'true')
  await expect(library.locator('.modelitem button.grow')).toContainText('Local sample')
  // The Essential picker must offer a server path even without a Basalt runtime.
  await chat.click()
  await pickerButton.click()
  await expect(picker).toBeVisible()
  await expect(picker.locator('[data-managed="picker"]')).toHaveCount(0)
  await button(picker, 'Manual server').click()
  await expect(picker).toHaveCount(0)
  await expect(server).toBeVisible()
  await expect(strata).toBeEnabled()
  await expect(cloud).toHaveCount(0)
  assert.deepEqual((await check()).reads, [])
  await home.click()
  await enter.click()
  await command('managed')
  await expect(install).toHaveCount(0)
  await expect(choice('managed')).toHaveAccessibleName('Basalt on this PC')
  await expect(choice('managed')).toHaveAccessibleDescription('Basalt is installed. Start a model for chat and NOCA.')
  await expect(guide.locator('[data-connection-state]')).toHaveCount(0)
  await fit(1360)
  await keyboard('graphite')
  await command('dark')
  await keyboard('dark')
  await capture(page, 'connection-guide')
  await command('it')
  await expect(guide.getByRole('heading')).toHaveText('Che cosa vuoi collegare?')
  await fit(480)
  await keyboard('light')
  await capture(page, 'connection-guide-narrow')
  await command('en')
  await expect(guide.getByRole('heading')).toHaveText('What would you like to connect?')
  await fit(1360)
  await choice('managed').click()
  await expect(managed.locator('.managed-model select')).toHaveValue('2'.padStart(64, '0'))
  await expect(managed.locator('[data-managed="start"]')).toBeEnabled()
  await back()
  assert.deepEqual([...new Set((await check()).reads)], ['managed.status'])

  // Switching providers and leaving the form must both discard draft keys.
  await choice('api').click()
  await expect(cloud.locator('[data-cloud-provider="Anthropic"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(cloud, 'Load models')).toBeDisabled()
  await apiKey.fill('example-only')
  await cloud.locator('[data-cloud-provider="OpenAI"]').click()
  await expect(apiKey).toHaveValue('')
  await apiKey.fill('another-example')
  await back()
  await choice('api').click()
  await expect(apiKey).toHaveValue('')
  await back()
  await choice('local').click()
  await strata.click()
  await expect(strata).toHaveAttribute('aria-pressed', 'true')
  await server.locator('.connection-help summary').click()
  await expect(server.locator('[data-engine-guide="Strata"]')).toBeVisible()
  await expect(server.getByLabel('Port', {exact: true})).toHaveValue('8080')
  await expect(test).toBeDisabled()
  await server.getByLabel('Model ID', {exact: true}).fill('sample-server')
  await expect(test).toBeEnabled()
  await back()
  await choice('mcp').click()
  await expect(page.locator('[data-ext-tab="mcp"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(mcp.locator('[data-mcp-url]')).toBeEnabled()
  assert.ok((await check()).reads.includes('mcp.list'))

  // A session established elsewhere takes precedence on the next visit.
  await command('active')
  await home.click()
  await enter.click()
  await expect(server).toContainText('Active sample')
  await expect(button(server, 'Disconnect service')).toBeVisible()
  await expect(guide).toHaveCount(0)
  await back()
  await expect(guide.locator('[data-connection-state]')).toHaveCount(1)
  await expect(choice('local')).toHaveAttribute('data-connection-state', 'active')
  await expect(choice('local').locator('.connection-state svg')).toBeVisible()
  await expect(choice('local')).toHaveAccessibleName('Manual server')
  await expect(choice('local')).toHaveAccessibleDescription('Active service · Strata · Active sample')
  await keyboard('graphite')
  await choice('managed').click()
  await expect(managed.locator('[data-managed="existing"]')).toBeVisible()
  await expect(managed.locator('[data-managed="start"]')).toHaveCount(0)
  await back()
  assert.equal((await check()).service, 'Strata')

  // An active API must not hijack the server chooser or lose its binding.
  const keyReads = async () => (await check()).reads.filter(name => name.startsWith('connection.saved.'))
  const before = await keyReads()
  await command('advanced-api')
  await expect(choice('api')).toHaveAttribute('data-connection-state', 'active')
  await expect(choice('api')).toHaveAccessibleDescription('Chat connected · Anthropic · API sample')
  await chat.click()
  await expect(pickerButton).toHaveAccessibleName('Choose a model · Anthropic · API sample · Cloud API')
  await pickerButton.click()
  await expect(picker.locator('.hud-current-service h3')).toHaveText('Anthropic · API sample')
  await expect(picker.locator('.model-picker-list button[aria-pressed=true]')).toHaveCount(0)
  await button(picker, 'Manual server').click()
  await expect(picker).toHaveCount(0)
  await expect(page.getByText('Disconnect the current service before continuing', {exact: true})).toBeVisible()
  await back()
  await expect(guide).toBeVisible()
  await expect(cloud).toHaveCount(0)
  await expect(choice('api')).toHaveAccessibleDescription('Chat connected · Anthropic · API sample')
  await choice('local').click()
  await expect(page.getByText('Disconnect the current service before continuing', {exact: true})).toBeVisible()
  await back()
  assert.deepEqual(await keyReads(), before)
  assert.equal((await check()).service, 'Anthropic')

  // Local only leaves managed Basalt and the model library available.
  await command('offline')
  await expect(guide.locator('.connection-offline')).toContainText('Local only blocks API providers')
  await expect(button(guide, 'Open profile')).toBeVisible()
  await expect(guide.locator('[data-connection-state]')).toHaveCount(0)
  for (const id of ['api', 'local', 'mcp']) {
    await expect(choice(id)).toHaveAccessibleDescription(/Local only blocks API providers/)
  }
  await expect(choice('managed')).not.toHaveAccessibleDescription(/Local only blocks API providers/)
  await expect(choice('models')).not.toHaveAccessibleDescription(/Local only blocks API providers/)
  await fit(480)
  await fit(1360)
  await choice('api').click()
  await expect(cloud).toContainText('Connections are paused.')
  await expect(apiKey).toHaveCount(0)
  await back()
  await choice('local').click()
  await strata.click()
  await server.getByLabel('Model ID', {exact: true}).fill('sample-server')
  await expect(test).toBeDisabled()
  await back()
  await choice('mcp').click()
  await expect(mcp.locator('.mcp-warning')).toBeVisible()
  await expect(mcp.locator('[data-mcp-url]')).toBeDisabled()
  await home.click()
  await enter.click()
  await choice('managed').click()
  await expect(managed.locator('[data-managed="start"]')).toBeEnabled()
  await back()
  await choice('models').click()
  await expect(library.locator('.modelitem button.grow')).toContainText('Local sample')
  assert.equal((await check()).offline, true)
  console.log('PASS connection guide, local models, managed Basalt, API, Strata, MCP, active session and local-only mode')
}

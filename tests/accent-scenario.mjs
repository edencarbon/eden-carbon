import assert from 'node:assert/strict'

// Starts in the same intercepted settings session as the Graphite test.
// Exercise real keyboard behavior and the resulting cascade, not just data attributes.
export async function accentScenario(page, expect, preferences, readable, capture) {
  const html = page.locator('html')
  const picker = preferences.locator('.accent-picker')
  const radio = id => picker.locator('input[type="radio"][value="' + id + '"]')
  const chip = id => picker.locator('[data-swatch="' + id + '"] .accent-chip')
  const theme = id => preferences.locator('[data-theme-choice="' + id + '"]')
  const currentTheme = preferences.locator('.themegrid [aria-pressed="true"]')
  const report = () => page.evaluate(() => window.__isolatedReport())
  const writes = async () => (await report()).calls.filter(call => call.method === 'profile').length
  async function applied(id) {
    await expect(picker).not.toHaveAttribute('aria-busy','true')
    await expect(picker.locator('input:checked')).toHaveCount(1)
    await expect(radio(id)).toBeChecked()
    await expect(chip(id).locator('svg')).toHaveCount(1)
    if (id === 'default') {
      assert.equal(await html.getAttribute('data-accent'), null)
      return
    }
    await expect(html).toHaveAttribute('data-accent', id)
    const dot = await chip(id).locator('.accent-dot').evaluate(el => getComputedStyle(el).backgroundColor)
    await expect(chip(id)).toHaveCSS('color',dot)
    await expect(currentTheme).toHaveCSS('color',dot)
    await readable(currentTheme,expect)
    await readable(chip(id),expect)
    await readable(chip(id).locator('.accent-dot'),expect)
  }
  async function fit(width) {
    await page.setViewportSize({width,height:width < 700 ? 720 : 960})
    const failed = await picker.evaluate(async el => {
      await document.fonts.ready
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const doc = document.documentElement
      const failed = []
      for (const n of [el,...el.querySelectorAll('.accent-strip,.accent-chip')]) {
        const bounds = n.getBoundingClientRect()
        if (bounds.left < -1 || bounds.right > doc.clientWidth + 1 || n.scrollWidth > n.clientWidth + 1 ||
            n.scrollHeight > n.clientHeight + 1) failed.push(n.className)
      }
      return failed
    })
    assert.deepEqual(failed,[], 'Accent picker overflow at '+width)
  }

  await expect(picker.locator('input[type=radio]')).toHaveCount(6)
  await applied('default')
  await fit(520)
  const before = await writes()
  await radio('default').click()
  assert.equal(await writes(), before)
  await radio('default').focus()
  await page.keyboard.press('ArrowRight')
  await applied('amethyst')
  await expect(radio('amethyst')).toBeFocused()
  await expect(chip('amethyst')).toHaveCSS('outline-style','solid')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await applied('amber')
  await page.emulateMedia({forcedColors:'active'})
  await expect(chip('amber')).toHaveCSS('text-decoration-line','underline')
  await page.emulateMedia({forcedColors:'none',colorScheme:'dark'})
  await fit(1440)

  for (const id of ['dark','graphite','light']) {
    await theme(id).click()
    await expect(html).toHaveAttribute('data-theme',id)
    for (const choice of ['amethyst','ocean','leaf','rose','amber']) {
      await radio(choice).check()
      await applied(choice)
    }
  }
  await theme('system').click()
  await expect(html).toHaveAttribute('data-theme','dark')
  await applied('amber')
  const prior = await writes()
  await page.emulateMedia({colorScheme:'light'})
  await expect(html).toHaveAttribute('data-theme','light')
  await applied('amber')
  assert.equal(await writes(),prior,'Windows mode changes must not rewrite this profile')
  await radio('ocean').check()
  await applied('ocean')
  await picker.scrollIntoViewIfNeeded()
  await capture(page,'accent-light-ocean')

  const labels = { it:'Ametista', fr:'Améthyste', de:'Amethyst', es:'Amatista', en:'Amethyst' }
  for (const [locale,name] of Object.entries(labels)) {
    await preferences.locator('.languagegrid [lang='+locale+']').click()
    await expect(html).toHaveAttribute('lang',locale)
    await expect(radio('amethyst')).toHaveAccessibleName(name)
    await applied('ocean')
    await fit(520)
  }
  await theme('graphite').click()
  await expect(html).toHaveAttribute('data-theme','graphite')
  await radio('default').check()
  await applied('default')
  await expect(currentTheme).toHaveCSS('color','rgb(126, 234, 245)')
  await radio('rose').check()
  await applied('rose')
  await preferences.getByRole('button',{name:'Reset appearance',exact:true}).click()
  await expect(html).toHaveAttribute('data-theme','dark')
  await applied('default')
  console.log('PASS accent selection, arrow keys, five languages, system contrast, Graphite and reset')
}

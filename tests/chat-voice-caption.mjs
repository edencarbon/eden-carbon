// Called only by the isolated Chat voice scenario, during synthetic playback.
export async function chatVoiceCaptionScenario(page, expect, composer, spoken) {
  const region = composer.getByRole('region', {name:'Subtitles', exact:true})
  const line = region.locator('[data-voice-caption]')
  const mute = composer.locator('[data-voice-mute]')
  await expect(region).toHaveAttribute('aria-live','off')
  await expect(region).toHaveAccessibleDescription(spoken)

  // The bridge deliberately accepts a short, fixed phrase. Wrap that same
  // phrase over many lines without changing the model reply or audio fixture.
  const previous = await line.evaluate(node => {
    const width = node.style.maxWidth
    node.style.maxWidth = '5ch'
    return width
  })
  try {
    await expect.poll(() => region.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
    await expect(region).toHaveAttribute('tabindex','0')
    await mute.focus()
    await page.keyboard.press('Shift+Tab')
    await expect(region).toBeFocused()
    await page.keyboard.press('End')
    await expect.poll(() => region.evaluate(node =>
      node.scrollTop > 0 && node.scrollHeight - node.clientHeight - node.scrollTop <= 1)).toBe(true)
    await page.keyboard.press('Tab')
    await expect(mute).toBeFocused()
  } finally {
    await line.evaluate((node, width) => { node.style.maxWidth = width }, previous)
  }
  await expect.poll(() => region.evaluate(node =>
    node.tabIndex === (node.scrollHeight > node.clientHeight ? 0 : -1))).toBe(true)
  await expect(composer.locator('[data-voice-end]')).toBeInViewport()
}

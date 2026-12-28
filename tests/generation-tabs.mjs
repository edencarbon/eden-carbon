// Imported into the isolated generation scenario. No file picker, media
// import, model, component installation or live service is used here.
export async function generationTabs(page, expect, stage) {
  const tabs = page.locator('.studio-views')
  const button = (root,name) => root.getByRole('button',{name,exact:true})
  const generate = button(tabs,'Genera')
  const editVideo = button(tabs,'Modifica video e audio')
  const editImage = button(tabs,'Modifica immagini')
  const dialog = page.getByRole('dialog',{name:'Uscire da Genera?',exact:true})
  const prompt = page.locator('.gen-editor .gen-prompt textarea').first()
  await expect(generate).toHaveAttribute('aria-pressed','true')
  await expect(prompt).not.toHaveValue('')
  const draft = await prompt.inputValue()
  if (stage === 'draft') {
    await expect(editVideo).toBeVisible()
    await expect(editImage).toBeVisible()
    await generate.click()
    await expect(dialog).toHaveCount(0)
    const size = page.viewportSize()
    try {
      for (const width of [360,680,720,1030]) {
        await page.setViewportSize({width,height:740})
        await expect.poll(() => tabs.evaluate(el => Math.max(
          el.getBoundingClientRect().right - document.documentElement.clientWidth,
          -el.getBoundingClientRect().left,
          ...[el,...el.querySelectorAll('button,span')].map(n => n.scrollWidth-n.clientWidth),
        ))).toBeLessThanOrEqual(1)
      }
      await editVideo.focus()
      await editVideo.press('Enter')
      await expect(dialog).toContainText('le bozze di immagini e video')
      await expect(dialog).not.toContainText(draft)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(generate).toHaveAttribute('aria-pressed','true')
      await expect(prompt).toHaveValue(draft)
    } finally {
      if (size) await page.setViewportSize(size)
    }
    return
  }
  if (stage === 'preview') {
    await editImage.click()
    await expect(dialog).toContainText('le bozze e l’anteprima')
    await button(dialog,'Indietro').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.gen-preview .gen-matte img')).toBeVisible()
    await expect(prompt).toHaveValue(draft)
    return
  }
  if (stage !== 'exit') throw Error('Unknown generation tab fixture')
  await editVideo.click()
  await expect(dialog).toContainText('le bozze di immagini e video')
  await button(dialog,'Scarta ed esci').click()
  const editor = page.locator('.media-studio .av-home')
  await expect(editor).toBeVisible()
  await generate.click()
  await expect(prompt).toHaveValue('')
  // Selecting another output format alone never creates a dirty draft.
  await button(page.locator('.gen-switch'),'Video').click()
  await editVideo.click()
  await expect(editor).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await generate.click()
  await expect(prompt).toHaveValue('')
}

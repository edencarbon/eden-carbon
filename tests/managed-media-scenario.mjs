import assert from 'node:assert/strict'
import {navigateTo} from './hud-navigation.mjs'

// Driven only by isolated-ui with managedMediaBridge. The synthetic browser
// bridge verifies both the exact IPC shape and the order of explicit actions.
export async function managedMediaScenario(page,expect,problems,capture){
  const media=key=>page.locator('[data-media="'+key+'"]')
  const stage=name=>page.locator('[data-media-stage="'+name+'"]')
  const command=value=>page.evaluate(value=>window.__managedMediaCommand(value),value)
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const composer=page.locator('.view-chat .composer textarea')
  const panel=page.locator('.mm-body')
  const changes=[]
  const prompt='Describe the background.'
  const preserved='Keep this existing draft.'
  async function check(issued=false){
    await expect.poll(async()=>(await report()).changes).toEqual(changes)
    const data=await report()
    assert.deepEqual([...data.faults,...problems],[])
    assert.equal(data.issued,issued)
    assert.equal(data.next,'')
    assert.equal(data.offline,true)
    assert.equal(data.preserved,true)
    assert.equal(data.messages,0)
    assert.equal(data.assets,0)
    return data
  }
  async function click(action,mode=''){
    const button=media(action)
    await expect(button).toBeEnabled()
    await command('allow-'+action+(mode?'-'+mode:''))
    changes.push(action)
    await button.click()
  }
  async function open(){
    await media('open').click()
    await expect(stage('choose')).toBeVisible()
    await check()
  }
  async function review(mode='image'){
    await click('pick',mode)
    await expect(stage('review')).toBeVisible()
    await expect(media('ask')).toBeDisabled()
    await expect(media('consent')).not.toBeChecked()
    await media('question').fill('  '+prompt+'  ')
    await media('consent').check()
    await expect(media('ask')).toBeEnabled()
    await check(true)
  }
  async function fit(width){
    await page.setViewportSize({width,height:720})
    const overflow=await page.evaluate(async()=>{
      await document.fonts.ready
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      return Math.max(...[document.documentElement,...document.querySelectorAll(
        '.view-chat .composer,.composer .attachbuttons,dialog[open],.mm-body,.mm-file,.mm-pick,.mm-answer,.mm-check,.rt-share',
      )].map(el=>el.scrollWidth-el.clientWidth))
    })
    assert.ok(overflow<=1,'Media UI overflow at '+width+'px')
  }
  async function noDialog(){
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await expect(media('answer')).toHaveCount(0)
  }

  await expect(composer).toHaveValue(preserved)
  await expect(media('open')).toHaveCount(0)
  for(const mode of ['manual','cloud']){
    await command(mode)
    await expect(page.locator('.connection-tag')).toHaveCount(1)
    await expect(media('open')).toHaveCount(0)
  }
  await command('managed')
  await expect(media('open')).toBeEnabled()
  await check()
  await fit(520)
  const labels={it:'Foto o video',fr:'Photo ou vidéo',de:'Foto oder Video',es:'Foto o vídeo',en:'Photo or video'}
  for(const [lang,label] of Object.entries(labels)){
    await command(lang)
    await expect(page.locator('html')).toHaveAttribute('lang',lang)
    await expect(media('open')).toHaveText(label)
    await expect(media('open')).toHaveAccessibleName(label)
    await open()
    await expect(media('pick')).toBeFocused()
    await fit(520)
    await page.keyboard.press('Escape')
    await noDialog()
  }
  await open()
  await click('pick','abort')
  await expect(stage('choose')).toBeVisible()
  await check()
  await click('pick','tools')
  await expect(panel.getByRole('alert')).toContainText('FFmpeg')
  await check()
  await click('pick','invalid')
  changes.push('cancel')
  await expect(stage('choose')).toBeVisible()
  await check()
  await click('pick','short')
  changes.push('cancel')
  await expect(panel.getByRole('alert')).toContainText('expired')
  await check()

  await review()
  await expect(media('file')).toContainText('Sample photo.png')
  await expect(panel).toContainText('complete original file')
  await expect(panel).toContainText('without audio')
  await media('question').fill('ø'.repeat(2001))
  await expect(media('consent')).not.toBeChecked()
  await expect(media('ask')).toBeDisabled()
  await expect(panel.getByRole('alert')).toContainText('4,000')
  await media('question').fill(prompt)
  await expect(media('ask')).toBeDisabled()
  await fit(520)
  await media('remove').click()
  changes.push('cancel')
  await expect(media('question')).toHaveValue(prompt)
  await check()
  await review()
  await click('ask','budget')
  changes.push('cancel')
  await expect(panel.getByRole('alert')).toContainText('budget')
  await check()
  await review()
  await click('ask','invalid')
  changes.push('cancel')
  await expect(panel.getByRole('alert')).toContainText('No valid answer')
  await expect(panel).not.toContainText('Other response')
  await check()

  // A native picker that returns after a switch must revoke against its
  // original conversation and cannot open a panel for the replacement.
  await click('pick','defer')
  await expect(stage('picking')).toBeVisible()
  await command('chat')
  await noDialog()
  await command('release')
  changes.push('cancel')
  await check()
  await expect(composer).toHaveValue(preserved)

  for(const exit of ['close','pause','stop','managed','project','leave']){
    await open()
    await review()
    await click('ask','defer')
    await expect(stage('running')).toBeVisible()
    if(exit==='close')await media('close').click()
    else if(exit==='leave'){
      // Global shortcuts cannot replace a component-owned dialog. Dismiss
      // explicitly, then leave while the original answer is still in flight.
      await page.keyboard.press('Control+,')
      await page.keyboard.press('Control+k')
      await expect(stage('running')).toBeVisible()
      await expect(page.locator('dialog[open]')).toHaveCount(1)
      await check(true)
      await page.keyboard.press('Escape')
      await noDialog()
      await page.keyboard.press('Control+,')
    }else await command(exit)
    changes.push('cancel')
    await noDialog()
    await check()
    await command('release')
    if(exit==='pause'||exit==='stop'){
      await expect(media('open')).toBeDisabled()
      await command('resume')
    }
    if(exit==='leave'){
      await expect(page.locator('.view-settings')).toBeVisible()
      await navigateTo(page,'chat')
    }
    await expect(media('open')).toBeEnabled()
    await expect(composer).toHaveValue(preserved)
    await noDialog()
    assert.equal((await check()).pending,undefined)
  }

  await open()
  await review('video')
  await expect(media('file')).toContainText('Sample clip.mp4')
  await expect(media('file')).toContainText('9.97 s')
  await fit(520)
  await capture(page,'managed-media-review')
  await click('ask')
  await expect(media('answer')).toBeFocused()
  await expect(media('partial')).toContainText('Partial answer')
  await expect(media('answer')).toHaveText('Two glass panels. <button>Not an action</button>')
  await expect(media('answer').locator('button,a,img')).toHaveCount(0)
  await expect(composer).toHaveValue(preserved)
  await fit(1440)
  assert.equal((await check()).copied,0)
  await click('copy')
  assert.equal((await check()).copied,1)
  await media('draft').click()
  const draft=page.locator('dialog[open]:has(.rt-share)')
  const accept=draft.locator('button[type=submit]')
  await expect(accept).toBeDisabled()
  await expect(draft.locator('.rt-destinations [aria-pressed]')).toHaveCount(1)
  await check()
  await draft.getByRole('button',{name:'Cancel',exact:true}).click()
  await expect(media('answer')).toBeVisible()
  await media('draft').click()
  await draft.getByRole('checkbox').check()
  await draft.locator('textarea').fill('Review the glass panels.')
  await expect(accept).toBeDisabled()
  await draft.getByRole('checkbox').check()
  await fit(520)
  await command('allow-draft')
  changes.push('draft')
  await accept.click()
  await noDialog()
  await expect(composer).toHaveValue('Review the glass panels.')
  assert.equal((await check()).draft,true)
  console.log('PASS isolated Basalt media review, limits, expiry, cancellation and scoped text-only draft')
}

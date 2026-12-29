import {strict as assert} from 'node:assert'
import {navigateTo} from './hud-navigation.mjs'

// Keep the editor under the user's hand as the rail or prompt hint changes.
// The default fixture has an empty chat. Create only a draft in memory.
export async function homeCompositionScenario(page,expect,problems,capture){
  const home=page.locator('.view-home .start-desk')
  const rail=page.locator('.view-home [data-hud-toggle]')
  const input=home.locator('.goal-field textarea')
  const issues=[]
  const read=()=>home.evaluate(async root=>{
    await document.fonts.ready
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    const box=el=>{
      const {x,y,width,height}=el.getBoundingClientRect()
      return {x,y,width,height}
    }
    const get=selector=>root.querySelector(selector)
    const areas=[root,...root.querySelectorAll('.start-work,.goal-field,.goal-top,.easy-links,.start-context,.easy-recents,.recent-actions')]
    const parts={
      mark:box(get('.home-wave svg path')??get('h1 svg')),welcome:box(get('h1 span')),
      modes:box(get('.goal-modes')),editor:box(get('.goal-field')),submit:box(get('.goal-next'))
    }
    const narrow=[...root.querySelectorAll('.start-context button,.goal-top button,.hud-picker,.goal-next,.easy-links button,.easy-recents button')]
      .filter(el=>el.offsetWidth&&Math.min(el.offsetWidth,el.offsetHeight)<44)
      .map(el=>el.textContent||el.className)
    const overflow=areas.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)
    if(document.documentElement.scrollWidth>document.documentElement.clientWidth+1)overflow.push('page')
    const links=box(get('.easy-links'))
    return {parts,narrow,overflow,bottom:parts.submit.y+parts.submit.height,linksBottom:links.y+links.height}
  })
  const compare=(initial,next,label)=>{
    for (const [part,box] of Object.entries(initial.parts)) {
      for (const [key,value] of Object.entries(box)) {
        const other=next.parts[part][key]
        if(Math.abs(value-other)>1)issues.push(label+' '+part+'.'+key+' '+value+' → '+other)
      }
    }
  }
  await expect(home).toBeVisible()
  await expect(home.locator('.easy-recents')).toHaveCount(0)
  // Use native editing in the isolated renderer, without a clipboard. A
  // maxLength attribute silently discards the suffix and accepts the prefix.
  const submit=home.locator('.goal-next')
  const measure=home.locator('[data-goal-count]')
  await input.fill('Versione iniziale.')
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem
    Storage.prototype.setItem=function(key,value){
      if(this===sessionStorage&&key.includes('.home')&&value.includes('Fine della bozza')){
        throw new DOMException('Synthetic quota','QuotaExceededError')
      }
      return write.call(this,key,value)
    }
  })
  await input.focus()
  await input.press('Control+a')
  await page.keyboard.insertText('Riga da rivedere.\n'.repeat(1111)+'Fine della bozza')
  const intact=await input.inputValue()
  assert.ok(intact.length>20000&&intact.endsWith('Fine della bozza'),'Long text must stay editable in full')
  await expect(input).toHaveAttribute('aria-invalid','true')
  await expect(submit).toBeDisabled()
  await expect(measure).toBeVisible()
  await expect(home.locator('.goal-info')).toContainText('Bozza troppo lunga')
  await input.press('Enter')
  await expect(home).toBeVisible()
  await expect(input).toHaveValue(intact)
  await navigateTo(page,'settings')
  await navigateTo(page,'home')
  await expect(input).toBeVisible()
  assert.equal((await input.inputValue()).length,intact.length,'A failed session write must not restore a stale draft')
  await expect(input).toHaveValue(intact)
  await expect(home.locator('[data-goal-temporary]')).toBeVisible()
  await capture(page,'home-long-draft')
  await input.fill('a'.repeat(20000))
  await expect(home.locator('[data-goal-temporary]')).toHaveCount(0)
  await expect(input).toHaveAttribute('aria-invalid','false')
  await expect(submit).toBeEnabled()
  await expect(measure).toBeVisible()
  await input.fill('/image '+'📷'.repeat(700))
  await expect(submit).toBeEnabled()
  await expect(measure).toHaveText(/700\s*\/\s*700/)
  await input.fill('/image '+'📷'.repeat(701))
  await expect(submit).toBeDisabled()
  await input.fill('/automate '+'è'.repeat(4001))
  await expect(submit).toBeDisabled()
  await expect(measure).toContainText('B')
  await input.fill('Scrivi la scaletta')
  await expect(measure).toHaveCount(0)
  await input.clear()
  for(const [width,height] of [[1440,900],[1110,800],[2560,1392]]){
    await page.setViewportSize({width,height})
    await expect(rail).toHaveAttribute('aria-expanded','true')
    const before=await read()
    assert.deepEqual(before.overflow,[])
    const editor=before.parts.editor
    if(Math.abs(editor.x+editor.width/2-width/2)>1)issues.push(width+' editor off center')
    await capture(page,'home-'+width)
    await rail.click()
    await expect(rail).toHaveAttribute('aria-expanded','false')
    compare(before,await read(),width+' rail')
    await rail.click()
    await expect(rail).toHaveAttribute('aria-expanded','true')
    await input.fill('Una bozza di chat locale senza invio.')
    await expect(home.locator('.goal-info')).toBeVisible()
    compare(before,await read(),width+' typing')
    await input.clear()
  }
  await page.setViewportSize({width:1440,height:900})
  await input.fill('Una bozza di chat locale senza invio.')
  await input.press('Enter')
  await expect(page.locator('.view-chat textarea[aria-label="Messaggio"]')).toHaveValue('Una bozza di chat locale senza invio.')
  await navigateTo(page,'home')
  await expect(home.locator('.recent-work')).toHaveCount(1)
  await expect(home.locator('.recent-work')).not.toContainText('Una bozza di chat locale senza invio.')
  await capture(page,'home-recent')
  await page.locator('.topbar .mode-switch').getByRole('button',{name:'Avanzata'}).click()
  await expect(home.locator('.easy-links button')).toHaveCount(5)
  for(const [width,height] of [[1110,800],[820,720],[600,700],[520,680],[390,810],[360,620]]){
    await page.setViewportSize({width,height})
    const state=await read()
    assert.deepEqual(state.overflow,[],width+'px horizontal overflow')
    if(width<=520&&state.narrow.length)issues.push(width+' small controls '+state.narrow.join(', '))
    if(state.bottom>height)issues.push(width+' primary action below the fold at '+state.bottom)
    if(width>=520&&state.linksBottom>height)issues.push(width+' quick links below the fold at '+state.linksBottom)
    await capture(page,'home-advanced-'+width)
  }
  await input.focus()
  await page.keyboard.press('Tab')
  await expect(home.locator('.hud-picker')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(home.locator('.goal-next')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(home.locator('.easy-links button').first()).toBeFocused()
  await home.locator('.recent-work').focus()
  await page.keyboard.press('Tab')
  await expect(home.locator('.delete-chat-action')).toBeFocused()
  await expect(home.locator('.recent-work small')).toBeVisible()
  await capture(page,'home-recent-360')
  await page.setViewportSize({width:1440,height:900})
  await expect(page.locator('.shell.hud-shell')).toHaveAttribute('data-hud-layout','expanded')
  await navigateTo(page,'settings')
  const preferences=page.locator('.view-settings .prefsbody')
  await preferences.locator('[data-theme-choice=light]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
  const off=preferences.locator('[data-backdrop-choice=off]')
  await off.click()
  await expect(off).toHaveAttribute('aria-pressed','true')
  await navigateTo(page,'home')
  await expect(home.locator('.home-wave')).toHaveCount(0)
  await expect(home.locator('h1 svg')).toBeVisible()
  const light=await read()
  assert.deepEqual(light.overflow,[])
  await capture(page,'home-light')
  await rail.click()
  await expect(rail).toHaveAttribute('aria-expanded','false')
  compare(light,await read(),'light rail')
  await page.setViewportSize({width:390,height:810})
  const small=await read()
  assert.deepEqual(small.overflow,[])
  await capture(page,'home-light-390')
  // Long translations compete with the model name, recent date and toolbar.
  for(const locale of ['de','es','fr','en']){
    await page.setViewportSize({width:1110,height:800})
    await expect(page.locator('.shell.hud-shell')).toHaveAttribute('data-hud-layout','icons')
    await navigateTo(page,'settings')
    await preferences.locator('.languagegrid [lang='+locale+']').click()
    await expect(page.locator('html')).toHaveAttribute('lang',locale)
    await navigateTo(page,'home')
    await expect(input).toBeVisible()
    assert.deepEqual((await read()).overflow,[],locale+' desktop overflow')
    await page.setViewportSize({width:360,height:620})
    const narrow=await read()
    assert.deepEqual(narrow.overflow,[],locale+' narrow overflow')
    if(narrow.bottom>620)issues.push(locale+' narrow action below the fold at '+narrow.bottom)
    if(locale==='de')await capture(page,'home-light-de-360')
  }
  const report=await page.evaluate(()=>window.__isolatedReport())
  assert.deepEqual([...report.faults,...problems],[])
  assert.equal(report.calls.filter(c=>c.method==='chat.new').length,1)
  assert.ok(!report.calls.some(c=>['chat.send','job.create'].includes(c.method)))
  assert.deepEqual(issues,[])
  console.log('PASS Stable Home editor, responsive actions and private draft captions')
}

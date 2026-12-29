// Opt-in only. Uses the existing intercepted first-run fixture.
import assert from 'node:assert/strict'
import { accentScenario, themeIds } from './accent-scenario.mjs'
import { navigateTo } from './hud-navigation.mjs'
import { checkWaveCanvas } from './rail-alignment-scenario.mjs'

async function fit(page,expect,zone,width,height){
  await page.setViewportSize({width,height})
  const choices=zone.locator('.themegrid > button')
  await expect(choices).toHaveCount(themeIds.length)
  assert.deepEqual(await choices.evaluateAll(buttons=>buttons.map(b=>b.dataset.themeChoice)),themeIds)
  const previews=choices.locator('.theme-window[aria-hidden=true]')
  assert.deepEqual(await previews.evaluateAll(items=>items.map(item=>item.dataset.look)),themeIds)
  const issues=await zone.locator('.themegrid').evaluate(async grid=>{
    await document.fonts.ready
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    const doc=document.documentElement
    const problems=[]
    if(doc.scrollWidth>doc.clientWidth+1)problems.push('page')
    // The check mark straddles the preview edge, inside its parent button.
    for(const element of [grid,...grid.children,...grid.querySelectorAll('button > span:not(.theme-window)')]){
      const box=element.getBoundingClientRect()
      if(box.left< -1||box.right>doc.clientWidth+1||element.scrollWidth>element.clientWidth+1||
          element.scrollHeight>element.clientHeight+1)problems.push(element.dataset.themeChoice||'grid')
    }
    for(const preview of grid.querySelectorAll('.theme-glimpse,.theme-check')){
      const box=preview.getBoundingClientRect(),button=preview.closest('button').getBoundingClientRect()
      if(!box.width||!box.height||box.left<button.left-1||box.right>button.right+1||
         box.top<button.top-1||box.bottom>button.bottom+1)problems.push('preview '+preview.closest('button').dataset.themeChoice)
    }
    return problems
  })
  assert.deepEqual(issues,[],'Picker at '+width+'px has overflow in '+issues.join(', '))
}

async function findPreferences(page,expect,preferences,report){
  const writes=async()=>(await report()).calls.filter(call=>call.method==='profile').length
  const before=await writes()
  for(const [query,selector] of [
    ['Language','.languagegrid button[aria-pressed=true]'],
    ['Accent color','.accent-picker input:checked'],
    ['Animations','[data-motion-choice][aria-pressed=true]'],
    ['Pause wave','[data-wave-toggle]'],
    ['Start page','[data-setting=start] select'],
    ['Interface zoom','.prefs-zoom input[type=range]'],
    ['Change background','[data-backdrop-choice=interactive]'],
  ]){
    await page.locator('#hud-desktop-nav [data-hud-tools]').click()
    const field=page.locator('dialog[open] .hud-directory input')
    await field.fill(query)
    await field.press('Enter')
    const control=preferences.locator(selector)
    await expect(control).toBeFocused()
    await expect(control).toBeInViewport()
  }
  assert.equal(await writes(),before)
}

async function motionChoices(page,expect,preferences,profileWrites,capture){
  const section=preferences.locator('.motion-choice')
  const group=section.getByRole('group',{name:'Animations'})
  const status=section.locator('[data-motion-status]')
  const choice=id=>group.locator('[data-motion-choice="'+id+'"]')
  const html=page.locator('html')
  const wave=page.locator('.view-home .home-wave')
  const pause=preferences.locator('[data-wave-toggle]')
  const preview=preferences.locator('.backdrop-sample')
  const logo=preview.locator('path[stroke-width="3.2"]').first()
  const checkChoice=async(id,applied)=>{
    await expect(choice(id)).toHaveAttribute('aria-pressed','true')
    await expect(group.locator('[aria-pressed=true]')).toHaveCount(1)
    await expect(group).not.toHaveAttribute('aria-busy','true')
    await expect(html).toHaveAttribute('data-motion',applied)
    assert.ok(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches))
  }
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(choice('system')).toHaveAccessibleName('Use Windows setting')
  await expect(choice('on')).toHaveAccessibleName('Enabled')
  await expect(choice('off')).toHaveAccessibleName('Disabled')
  await checkChoice('system','off')
  await expect(status).toContainText('Animations are off in Windows.')
  await expect(pause).toHaveAccessibleName('Pause wave')
  await expect(pause).toBeDisabled()
  const rest=await logo.getAttribute('d')
  const before=await profileWrites()
  await pause.press('Space')
  await pause.press('F1')
  const help=page.locator('dialog[open][data-front]')
  await expect(help.getByRole('heading',{name:'Home wave',exact:true})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(pause).toBeFocused()
  assert.equal(await profileWrites(),before,'Finding the wave or using help must not change its state')
  await choice('on').click()
  await checkChoice('on','on')
  await expect(status).toHaveText('Animations are on in EDEN. They remain off in Windows.')
  await expect(pause).toBeEnabled()
  await choice('on').click()
  await navigateTo(page,'home')
  await expect(wave.getByRole('button')).toHaveCount(0)
  await checkWaveCanvas(wave.locator('canvas'),expect,true)
  await navigateTo(page,'settings')
  await checkChoice('on','on')
  assert.equal(await profileWrites(),before+1)
  await pause.scrollIntoViewIfNeeded()
  await checkWaveCanvas(preview.locator('canvas'),expect,true)
  await expect(logo).toHaveAttribute('d',rest)
  await capture(page,'graphite-wave')
  await pause.click()
  await expect(pause).toHaveAccessibleName('Resume wave')
  await checkChoice('on','on')
  await preview.hover()
  await checkWaveCanvas(preview.locator('canvas'),expect,false)
  await page.emulateMedia({forcedColors:'active'})
  await expect(pause).toBeDisabled()
  await expect(preview.locator('canvas')).toHaveCount(0)
  await page.emulateMedia({forcedColors:'none'})
  await expect(pause).toBeEnabled()
  await expect(pause).toHaveAccessibleName('Resume wave')
  await page.setViewportSize({width:390,height:780})
  await pause.scrollIntoViewIfNeeded()
  await expect(pause).toBeInViewport({ratio:1})
  await capture(page,'graphite-wave-390')
  await page.setViewportSize({width:1440,height:900})
  await choice('system').click()
  await checkChoice('system','off')
  await expect(status).toContainText('Animations are off in Windows.')
  await expect(pause).toBeDisabled()
  await navigateTo(page,'home')
  await expect(wave.getByRole('button')).toHaveCount(0)
  await checkWaveCanvas(wave.locator('canvas'),expect,false)
  await navigateTo(page,'settings')
  await checkChoice('system','off')
  await choice('on').click()
  await checkChoice('on','on')
  await expect(pause).toHaveAccessibleName('Resume wave')
  await navigateTo(page,'home')
  await checkWaveCanvas(wave.locator('canvas'),expect,false)
  await navigateTo(page,'settings')
  await page.evaluate(()=>window.__introSave.hold())
  await pause.press('Enter')
  await page.waitForFunction(()=>window.__isolatedReport().pendingProfile)
  await expect(pause).toBeDisabled()
  await expect(pause).toBeFocused()
  await page.keyboard.press('Space')
  await page.evaluate(()=>window.__introSave.release())
  await expect(pause).toHaveAccessibleName('Pause wave')
  await expect(pause).toBeFocused()
  await choice('system').click()
  await checkChoice('system','off')
  assert.equal(await profileWrites(),before+6)
}

async function backgroundChoices(page,expect,preferences,report){
  const section=preferences.locator('.backdrop-choice')
  const choice=id=>section.locator('[data-backdrop-choice="'+id+'"]')
  const sample=section.locator('.backdrop-sample')
  const status=section.getByRole('status')
  const saved=async id=>{
    await expect(choice(id)).toHaveAttribute('aria-pressed','true')
    await expect(section.locator('[aria-pressed=true]')).toHaveCount(1)
    await expect(sample.locator('.eden-field')).toHaveCount(id==='off'?0:1)
    assert.equal((await report()).backdrop,id)
  }
  await expect(section.locator('[data-backdrop-choice]')).toHaveCount(3)
  await expect(section.getByRole('group')).toHaveAccessibleName('EDEN background')
  for(const [id,label] of [['interactive','Interactive'],['still','Still'],['off','Off']]){
    await expect(choice(id)).toHaveAccessibleName(label)
  }
  await saved('interactive')
  await expect(sample).toHaveAttribute('aria-hidden','true')
  await expect(sample.locator('.eden-field')).toHaveCSS('pointer-events','none')
  await page.emulateMedia({reducedMotion:'reduce'})
  const reduced='The dots stay still while animations are off.'
  await expect(status).toHaveText(reduced)
  const writes=async()=>(await report()).calls.filter(call=>call.method==='profile').length
  const before=await writes()
  const logo=sample.locator('path[stroke-width="3.2"]').first()
  await expect(logo).toHaveAttribute('d',/^M/)
  const rest=await logo.getAttribute('d')
  await choice('interactive').click()
  await page.emulateMedia({reducedMotion:'no-preference'})
  await expect(status).toHaveText('Move your pointer over the dots to scatter them.')
  await sample.scrollIntoViewIfNeeded()
  await expect(logo).toHaveAttribute('d',rest)
  await sample.hover()
  await expect(logo).not.toHaveAttribute('d',rest)
  await choice('interactive').hover()
  await expect(logo).toHaveAttribute('d',rest)
  await sample.hover()
  await expect(logo).not.toHaveAttribute('d',rest)
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(logo).toHaveAttribute('d',rest)
  await expect(status).toHaveText(reduced)
  await saved('interactive')
  assert.equal(await writes(),before,'Motion preferences and reselecting a backdrop must not write the profile')
  const pause=preferences.locator('[data-wave-toggle]')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await pause.click()
  await expect(pause).toHaveAccessibleName('Resume wave')
  await choice('still').click()
  await saved('still')
  await expect(pause).toBeDisabled()
  await expect(status).toHaveText('The logo and dots stay still.')
  await expect(sample.locator('.eden-field svg')).toBeVisible()
  await choice('off').click()
  await saved('off')
  await expect(pause).toBeDisabled()
  await expect(pause).toHaveAccessibleName('Resume wave')
  await expect(status).toHaveText('Use the theme background only.')
}

async function readable(locator,expect){
  await expect(locator).toBeVisible()
  await expect.poll(()=>locator.evaluate(element=>{
    function channels(value){return (value.match(/[\d.]+/g)||[]).map(Number)}
    function luminance(rgb){
      const [r,g,b]=rgb.slice(0,3).map(n=>n/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
      return .2126*r+.7152*g+.0722*b
    }
    const fg=luminance(channels(getComputedStyle(element).color))
    for(let node=element;node;node=node.parentElement){
      const style=getComputedStyle(node)
      if(Number(style.opacity)<1)return 0
      const rgba=channels(style.backgroundColor)
      if(rgba.length===4&&rgba[3]===0)continue
      if(rgba.length===4&&rgba[3]!==1)return 0
      const bg=luminance(rgba)
      return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)
    }
    return 0
  })).toBeGreaterThanOrEqual(4.5)
}

export async function graphiteScenario(page,expect,problems,capture){
  const html=page.locator('html')
  const intro=page.locator('.intro-shell dialog[open]')
  const theme=(zone,id)=>zone.locator('[data-theme-choice="'+id+'"]')
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const profileWrites=async()=>(await report()).calls.filter(call=>call.method==='profile').length
  const saved=async(zone,id,applied=id)=>{
    await expect(theme(zone,id)).toHaveAttribute('aria-pressed','true')
    await expect(theme(zone,id).locator('.theme-check')).toBeVisible()
    await expect(zone.locator('.themegrid [aria-pressed=true]')).toHaveCount(1)
    await expect(zone.locator('.themegrid')).not.toHaveAttribute('aria-busy','true')
    await expect(html).toHaveAttribute('data-theme',applied)
    assert.equal((await report()).theme,id)
  }
  await expect(intro).toBeVisible()
  await expect(html).toHaveAttribute('lang','en')
  await saved(intro,'dark')
  await fit(page,expect,intro,520,680)
  const graphite=theme(intro,'graphite')
  const initial=await profileWrites()
  await theme(intro,'dark').focus()
  await page.keyboard.press('End')
  await expect(theme(intro,'slate')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(theme(intro,'dark')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(theme(intro,'slate')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(theme(intro,'dark')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(theme(intro,'dark')).not.toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(theme(intro,'dark')).toBeFocused()
  await saved(intro,'dark')
  assert.equal(await profileWrites(),initial,'Moving focus between previews must not select a theme')
  await theme(intro,'system').focus()
  await page.keyboard.press('Tab')
  await expect(graphite).toBeFocused()
  await page.keyboard.press('Enter')
  await saved(intro,'graphite')
  await expect(graphite).toBeFocused()
  await expect(graphite).toHaveCSS('outline-style','solid')
  await expect(graphite).toHaveCSS('outline-color','rgb(126, 234, 245)')
  await expect(graphite).toHaveAccessibleName('Graphite')
  await readable(graphite,expect)
  await readable(theme(intro,'system'),expect)
  await readable(intro.locator('.button.primary'),expect)
  const before=await profileWrites()
  await graphite.click()
  assert.equal(await profileWrites(),before,'Choosing the active theme must be a no-op')
  await page.emulateMedia({colorScheme:'light'})
  await saved(intro,'graphite')
  const tips={it:['Fondi scuri','Mezzanotte'],fr:['Fonds sombres','Minuit'],de:['Dunkle Flächen','Mitternacht'],
    es:['Fondos oscuros','Medianoche'],en:['Dark surfaces','Midnight']}
  for(const [lang,[prefix,midnight]] of Object.entries(tips)){
    const option=intro.locator('.languagegrid [lang='+lang+']')
    await option.click()
    await expect(html).toHaveAttribute('lang',lang)
    await expect(option).toBeEnabled()
    await saved(intro,'graphite')
    await expect(intro.locator('.theme-options > small')).toContainText(prefix)
    await expect(theme(intro,'midnight')).toHaveAccessibleName(midnight)
    await fit(page,expect,intro,520,680)
  }
  await page.emulateMedia({forcedColors:'active'})
  await expect(graphite).toHaveCSS('text-decoration-line','underline')
  await page.emulateMedia({forcedColors:'none',colorScheme:'light'})
  await saved(intro,'graphite')
  await graphite.scrollIntoViewIfNeeded()
  await capture(page,'graphite-intro-520')
  await intro.getByRole('button',{name:'Continue',exact:true}).click()
  await expect(intro.locator('.onboarding-goal')).toBeVisible()
  await expect(intro.locator('.onboarding-shortcuts > button')).toHaveCount(4)
  await intro.getByRole('button',{name:'Skip for now',exact:true}).click()
  await expect(page.locator('.easy-home .goal')).toBeVisible()
  await expect(html).toHaveAttribute('data-theme','graphite')
  await page.setViewportSize({width:1440,height:900})
  await readable(page.locator('.hud-titlebar .mode-switch [aria-pressed=true]'),expect)
  await readable(page.locator('.goal-modes [aria-pressed=true]'),expect)
  await capture(page,'graphite-home')
  await navigateTo(page,'settings')
  const preferences=page.locator('.view-settings .prefsbody')
  await saved(preferences,'graphite')
  await fit(page,expect,preferences,1440,900)
  await readable(preferences.locator('.theme-options > small'),expect)
  await capture(page,'graphite-settings')
  await findPreferences(page,expect,preferences,report)
  await motionChoices(page,expect,preferences,profileWrites,capture)
  await backgroundChoices(page,expect,preferences,report)
  await fit(page,expect,preferences,520,680)
  await theme(preferences,'system').click()
  await saved(preferences,'system','light')
  await page.emulateMedia({colorScheme:'dark'})
  await saved(preferences,'system','dark')
  await theme(preferences,'light').click()
  await saved(preferences,'light')
  await theme(preferences,'graphite').click()
  await saved(preferences,'graphite')
  await expect(preferences.locator('[data-backdrop-choice=off]')).toHaveAttribute('aria-pressed','true')
  await preferences.getByRole('button',{name:'Reset appearance',exact:true}).click()
  await saved(preferences,'dark')
  await expect(preferences.locator('[data-backdrop-choice=interactive]')).toHaveAttribute('aria-pressed','true')
  await expect(preferences.locator('[data-wave-toggle]')).toHaveAccessibleName('Pause wave')
  await expect(preferences.locator('[data-wave-toggle]')).toBeEnabled()
  await page.emulateMedia({reducedMotion:'reduce'})
  assert.equal((await report()).backdrop,'interactive')
  await expect(preferences.locator('.theme-options > small')).toHaveCount(0)
  await accentScenario(page,expect,preferences,readable,capture)
  const summary=await report()
  assert.deepEqual([...summary.faults,...problems],[])
  assert.equal(summary.api,false)
  assert.equal(summary.calls.filter(c=>c.method==='preferences').length,1)
  assert.deepEqual(summary.calls.filter(c=>!['profile','preferences','snapshot','system','remote.signal'].includes(c.method)),[])
  console.log('PASS theme previews, Graphite setup, keyboard, contrast, five languages, backgrounds, motion and reset')
}

// Opt-in only. Uses the existing intercepted first-run fixture.
import assert from 'node:assert/strict'
import { accentScenario } from './accent-scenario.mjs'

async function fit(page,expect,zone,width,height){
  await page.setViewportSize({width,height})
  await expect(zone.locator('.themegrid > button')).toHaveCount(4)
  const issues=await zone.locator('.themegrid').evaluate(async grid=>{
    await document.fonts.ready
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    const doc=document.documentElement
    const problems=[]
    if(doc.scrollWidth>doc.clientWidth+1)problems.push('page')
    for(const element of [grid,...grid.children]){
      const box=element.getBoundingClientRect()
      if(box.left< -1||box.right>doc.clientWidth+1||element.scrollWidth>element.clientWidth+1||
          element.scrollHeight>element.clientHeight+1)problems.push(element.dataset.themeChoice||'grid')
    }
    return problems
  })
  assert.deepEqual(issues,[],'Picker at '+width+'px has overflow in '+issues.join(', '))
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
  const saved=async(zone,id,applied=id)=>{
    await expect(theme(zone,id)).toHaveAttribute('aria-pressed','true')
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
  const profileWrites=async()=>(await report()).calls.filter(call=>call.method==='profile').length
  const before=await profileWrites()
  await graphite.click()
  assert.equal(await profileWrites(),before,'Choosing the active theme must be a no-op')
  await page.emulateMedia({colorScheme:'light'})
  await saved(intro,'graphite')
  const tips={it:'Fondi scuri',fr:'Fonds sombres',de:'Dunkle Flächen',es:'Fondos oscuros',en:'Dark surfaces'}
  for(const [lang,prefix] of Object.entries(tips)){
    const option=intro.locator('.languagegrid [lang='+lang+']')
    await option.click()
    await expect(html).toHaveAttribute('lang',lang)
    await expect(option).toBeEnabled()
    await saved(intro,'graphite')
    await expect(intro.locator('.theme-options > small')).toContainText(prefix)
    await fit(page,expect,intro,520,680)
  }
  await page.emulateMedia({forcedColors:'active'})
  await expect(graphite).toHaveCSS('text-decoration-line','underline')
  await page.emulateMedia({forcedColors:'none',colorScheme:'light'})
  await saved(intro,'graphite')
  await graphite.scrollIntoViewIfNeeded()
  await capture(page,'graphite-intro-520')
  await intro.getByRole('button',{name:'Continue',exact:true}).click()
  await expect(intro.locator('.startchoice')).toHaveCount(3)
  await intro.getByRole('button',{name:'Skip for now',exact:true}).click()
  await expect(page.locator('.easy-home .goal')).toBeVisible()
  await expect(html).toHaveAttribute('data-theme','graphite')
  await page.setViewportSize({width:1440,height:900})
  await readable(page.locator('.topbar .mode-switch [aria-pressed=true]'),expect)
  await readable(page.locator('.goal-modes [aria-pressed=true]'),expect)
  await capture(page,'graphite-home')
  await page.locator('.topbar [data-view=settings]').click()
  const preferences=page.locator('.view-settings .prefsbody')
  await saved(preferences,'graphite')
  await fit(page,expect,preferences,1440,900)
  await readable(preferences.locator('.theme-options > small'),expect)
  await capture(page,'graphite-settings')
  await fit(page,expect,preferences,520,680)
  await theme(preferences,'system').click()
  await saved(preferences,'system','light')
  await page.emulateMedia({colorScheme:'dark'})
  await saved(preferences,'system','dark')
  await theme(preferences,'light').click()
  await saved(preferences,'light')
  await theme(preferences,'graphite').click()
  await saved(preferences,'graphite')
  await preferences.getByRole('button',{name:'Reset appearance',exact:true}).click()
  await saved(preferences,'dark')
  await expect(preferences.locator('.theme-options > small')).toHaveCount(0)
  await accentScenario(page,expect,preferences,readable,capture)
  const summary=await report()
  assert.deepEqual([...summary.faults,...problems],[])
  assert.equal(summary.api,false)
  assert.equal(summary.calls.filter(c=>c.method==='preferences').length,1)
  assert.deepEqual(summary.calls.filter(c=>!['profile','preferences','snapshot','system','remote.signal'].includes(c.method)),[])
  console.log('PASS Graphite first launch, settings, keyboard, contrast, five languages, system changes and reset')
}

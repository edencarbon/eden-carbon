import {strict as assert} from 'node:assert'
import {navigateTo} from './hud-navigation.mjs'

// Sample both sides of the actual wave. Keep pixels in the renderer and
// return only counts. A brightness change alone does not count as travel.
export async function checkWaveCanvas(canvas,expect,moving){
  await expect(canvas).toBeInViewport()
  const sample=()=>canvas.evaluate(async el=>{
    const ctx=el.getContext('2d')
    const {width,height}=el
    const read=()=>[.12,.66].map(x=>ctx.getImageData(Math.floor(x*width),0,Math.floor(.22*width),height).data)
    let previous=read()
    const travel=[0,0]
    let changed=0
    for(let i=0;i<4;i++){
      const until=performance.now()+90
      do{await new Promise(resolve=>requestAnimationFrame(resolve))}while(performance.now()<until)
      const current=read()
      current.forEach((pixels,side)=>{
        let lit=0,appeared=0,cleared=0
        for(let j=3;j<pixels.length;j+=4){
          const a=previous[side][j],b=pixels[j]
          if(b)lit++
          if(!a&&b)appeared++
          if(a&&!b)cleared++
          if(a!==b)changed++
        }
        if(lit<10)throw Error('Empty wave on side '+side)
        if(appeared>3&&cleared>3)travel[side]++
      })
      previous=current
    }
    return {travel:Math.min(...travel),changed}
  })
  if(moving)await expect.poll(async()=>(await sample()).travel).toBeGreaterThanOrEqual(3)
  else assert.equal((await sample()).changed,0,'Wave must remain still')
}

// A stationary pointer can leave a visible dent in the secondary ribbon.
// Count redraws as well as pixels. Repainting an identical frame wastes work.
async function idleRibbon(page,expect){
  const canvas=page.locator('.view-settings > .eden-ribbon > canvas')
  await expect(canvas).toBeInViewport()
  const result=await canvas.evaluate(async el=>{
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
    await frame()
    await frame()
    const ctx=el.getContext('2d'),clear=ctx.clearRect
    const box=el.getBoundingClientRect()
    const sample=()=>ctx.getImageData(Math.floor(.1*el.width),0,Math.floor(.2*el.width),el.height).data
    const baseline=sample()
    const changed=()=>sample().some((byte,i)=>baseline[i]!==byte)
    let paints=0
    ctx.clearRect=function(...args){paints++;clear.apply(this,args)}
    async function move(x,y){
      const start=paints,until=performance.now()+2400
      document.documentElement.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:x,clientY:y,pointerType:'mouse'}))
      let quiet=0
      do{
        const before=paints
        await frame()
        quiet=paints>start&&paints===before?quiet+1:0
      }while(quiet<6&&performance.now()<until)
      return {responded:paints>start,settled:quiet===6,changed:changed()}
    }
    try{
      const held=await move(box.left+.2*box.width,box.top+.5*box.height)
      const away=await move(0,0)
      return {held,away}
    }finally{delete ctx.clearRect}
  })
  assert.deepEqual(result.held,{responded:true,settled:true,changed:true},'A still pointer must not keep repainting the ribbon')
  assert.deepEqual(result.away,{responded:true,settled:true,changed:false},'Leaving the ribbon restores the resting dots and stops painting')
}

async function homeWave(page,expect,shell){
  const wave=shell.locator('.home-wave')
  const canvas=wave.locator('canvas')
  const control=page.locator('.view-settings .prefsbody [data-wave-toggle]')
  const logo=wave.locator('svg path[stroke-width="3.2"]').first()
  const bounds=()=>logo.evaluate(path=>{
    const {x,y,width,height}=path.getBBox()
    return {left:x,top:y,right:x+width,bottom:y+height}
  })
  await expect(wave.getByRole('button')).toHaveCount(0)
  const rest=await bounds()
  await page.emulateMedia({reducedMotion:'no-preference'})
  await expect(page.locator('html')).toHaveAttribute('data-motion','on')
  await expect(wave.getByRole('button')).toHaveCount(0)
  // Wait for entry scatter to settle before looking for movement at rest.
  await expect.poll(bounds).toEqual(rest)
  await checkWaveCanvas(canvas,expect,true)
  await wave.hover()
  await expect.poll(async()=>{
    const box=await bounds()
    return Math.min(rest.left-box.left,rest.top-box.top,box.right-rest.right,box.bottom-rest.bottom)
  }).toBeGreaterThan(3)
  await shell.locator('[data-hud-toggle]').hover()
  await expect.poll(bounds).toEqual(rest)
  await navigateTo(page,'settings')
  await expect(control).toHaveAccessibleName('Metti in pausa l’onda')
  if(page.viewportSize().width===1440)await idleRibbon(page,expect)
  await control.press('Space')
  await expect(control).toHaveAccessibleName('Riprendi l’onda')
  await expect(page.locator('html')).toHaveAttribute('data-motion','on')
  await navigateTo(page,'home')
  await wave.hover()
  await expect(wave.getByRole('button')).toHaveCount(0)
  await checkWaveCanvas(canvas,expect,false)
  assert.deepEqual(await bounds(),rest,'Paused logo must ignore the pointer')
  await navigateTo(page,'settings')
  await expect(control).toHaveAccessibleName('Riprendi l’onda')
  await control.click()
  await expect(control).toHaveAccessibleName('Metti in pausa l’onda')
  await navigateTo(page,'home')
  await checkWaveCanvas(canvas,expect,true)
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(page.locator('html')).toHaveAttribute('data-motion','off')
  await checkWaveCanvas(canvas,expect,false)
}

// Freeze the real transition rather than hoping that a timeout samples a
// particular frame. The arrow turns inside a stationary, full-size panel.
async function navigationMotion(page,expect,shell){
  await page.emulateMedia({reducedMotion:'no-preference'})
  await expect(page.locator('html')).toHaveAttribute('data-motion','on')
  const steps=await shell.evaluate(async root=>{
    const rail=root.querySelector('#hud-desktop-nav')
    const button=root.querySelector('[data-hud-toggle]')
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
    function read(){
      const box=el=>el.getBoundingClientRect()
      const panel=button.querySelector('svg')
      return {
        rail:box(rail).width,
        overflow:Math.max(rail.scrollWidth-rail.clientWidth,root.scrollWidth-root.clientWidth),
        fixed:[panel,rail.querySelector('[data-view=home] svg'),rail.querySelector('.avatar'),
          root.querySelector('.hud-brand'),root.querySelector('.goal-box')].map(el=>{
            const {x,y,width,height}=box(el)
            return [x,y,width,height]
          }).flat(),
        opacity:Number(getComputedStyle(panel).opacity),
        angle:parseFloat(getComputedStyle(panel.querySelector('path:last-child')).rotate),
      }
    }
    const steps=[]
    for(let i=0;i<2;i++){
      const before=read()
      button.click()
      await frame()
      const transition=root.getAnimations().find(a=>a.transitionProperty==='--hud-unfold')
      if(!transition)break
      transition.pause()
      transition.currentTime=transition.effect.getTiming().duration*.25
      const during=read()
      transition.finish()
      await frame()
      steps.push({before,during,after:read()})
    }
    return steps
  })
  assert.equal(steps.length,2,'Opening and closing the rail must both have intermediate frames')
  for(const {before,during,after} of steps){
    for(const key of ['rail','angle'])
      assert.ok(during[key]>Math.min(before[key],after[key])&&during[key]<Math.max(before[key],after[key]),
        key+' must interpolate '+[before[key],during[key],after[key]])
    assert.ok(during.overflow<=1,'Horizontal overflow during the rail transition')
    assert.equal(during.opacity,1,'The toggle frame disappeared')
    for(const sample of [during,after])sample.fixed.forEach((value,i)=>{
      assert.ok(Math.abs(value-before.fixed[i])<=.5,'Control '+i+' moved by '+(value-before.fixed[i]))
    })
  }
  const toggle=shell.locator('[data-hud-toggle]')
  await toggle.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded','false')
  await page.keyboard.press('Control+Shift+b')
  await expect(toggle).toHaveAttribute('aria-expanded','true')
  await expect.poll(()=>shell.locator('#hud-desktop-nav').evaluate(el=>el.getBoundingClientRect().width))
    .toBe(steps[0].before.rail)
  await navigateTo(page,'settings')
  const current=page.locator('#hud-desktop-nav [data-view=settings]')
  await expect(page.locator('.view-settings>main')).toHaveCSS('animation-name','eden-view')
  assert.ok(await current.evaluate(el=>parseFloat(getComputedStyle(el).getPropertyValue('--hud-marker-y'))<0),
    'The marker should approach from the previous link')
  await navigateTo(page,'home')
  await expect(shell.locator('main')).toHaveCSS('animation-name','eden-view')
  const home=shell.locator('#hud-desktop-nav [data-view=home]')
  assert.ok(await home.evaluate(el=>parseFloat(getComputedStyle(el).getPropertyValue('--hud-marker-y'))>0))
  await page.setViewportSize({width:790,height:800})
  await expect(shell).toHaveAttribute('data-hud-layout','drawer')
  await toggle.press('Enter')
  await expect(page.locator('dialog[open] #hud-drawer-nav')).toHaveCSS('animation-name','eden-drawer')
  await page.keyboard.press('Escape')
  await expect(toggle).toBeFocused()
  await page.setViewportSize({width:1440,height:1000})
  await expect(shell).toHaveAttribute('data-hud-layout','expanded')
  assert.equal(await shell.evaluate(el=>el.getAnimations().some(a=>a.transitionProperty==='--hud-unfold')),false,
    'Returning from the drawer is not a request to animate the desktop preference')
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(page.locator('html')).toHaveAttribute('data-motion','off')
  await expect(shell.locator('main')).toHaveCSS('animation-name','none')
}

// Normal synthetic Home. Compare the same controls before and after the
// desktop rail changes width, independently at each viewport size.
export async function railAlignmentScenario(page,expect,problems,capture){
  const shell=page.locator('.hud-shell.view-home')
  const rail=shell.locator('#hud-desktop-nav')
  const toggle=shell.locator('[data-hud-toggle]')
  async function measure(layout,width){
    await expect(shell).toHaveAttribute('data-hud-layout',layout)
    await expect(toggle).toHaveAttribute('aria-expanded',String(layout==='expanded'))
    await expect(rail).toHaveAttribute('data-compact',String(layout==='icons'))
    await expect(rail.locator('[data-view=home]')).toHaveAttribute('aria-current','page')
    await expect(rail.locator('.hud-link')).toHaveCount(12)
    await expect(shell.locator('.goal-box')).toBeVisible()
    const data=await shell.evaluate(async root=>{
      await document.fonts.ready
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const nav=root.querySelector('#hud-desktop-nav')
      const rect=node=>{
        const {x,y,width,height}=node.getBoundingClientRect()
        return {x,y,width,height}
      }
      const fixed={
        toggle:rect(root.querySelector('[data-hud-toggle] > svg')),
        brand:rect(root.querySelector('.hud-brand')),
        logo:rect(root.querySelector('.hud-brand > svg')),
        wordmark:rect(root.querySelector('.hud-brand > span')),
        profile:rect(nav.querySelector('.hud-profile > .avatar')),
      }
      for(const button of nav.querySelectorAll('.hud-link')){
        fixed[button.dataset.view||'tools']=rect(button.querySelector('svg:not(.hud-more)'))
      }
      const areas=[document.documentElement,root,nav,...root.querySelectorAll(
        '.hud-titlebar,.hud-rail-set,.hud-link,.hud-profile,.content,.easy-home,.start-work,.goal-box,.easy-links')]
      const overflow=areas.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.tagName)
      const center=selector=>{
        const box=rect(root.querySelector(selector))
        return box.x+box.width/2-document.documentElement.clientWidth/2
      }
      const search=root.querySelector('.hud-search')
      const label=search.querySelector('span')
      const actions=[...root.querySelectorAll('.hud-actions button')].find(button=>button.getClientRects().length)
      const freeLeft=search.getBoundingClientRect().left-root.querySelector('.hud-brand').getBoundingClientRect().right
      const freeRight=actions.getBoundingClientRect().left-search.getBoundingClientRect().right
      return {fixed,overflow,rail:nav.clientWidth,vertical:nav.scrollHeight-nav.clientHeight,
        clipped:label.scrollWidth-label.clientWidth,freeLeft,freeRight,
        greeting:center('.start-welcome > span'),editor:center('.goal-box'),wave:center('.home-wave canvas')}
    })
    const where=width+'px '+layout
    assert.deepEqual(data.overflow,[],where+' horizontal overflow')
    assert.ok(data.clipped<=1,where+' search label clipped by '+data.clipped+'px')
    assert.ok(data.freeLeft>=8&&data.freeRight>=8,where+' search touches the title or commands')
    assert.ok(data.vertical<=1,where+' rail overflow')
    assert.equal(Object.keys(data.fixed).length,17,where+' distinct elements')
    for(const [name,box] of Object.entries(data.fixed)){
      assert.ok(box.width>0&&box.height>0,where+' missing '+name)
    }
    if(width>=1440)for(const part of ['greeting','editor','wave']){
      assert.ok(Math.abs(data[part])<=1,where+' '+part+' off center by '+data[part]+'px')
    }
    return data
  }
  // First width that reserves matching caption space at both edges.
  await page.setViewportSize({width:1180,height:800})
  await measure('expanded',1180)
  for(const [width,height] of [[1440,1000],[1110,800],[2560,1392]]){
    await page.setViewportSize({width,height})
    if(width===1440)await navigationMotion(page,expect,shell)
    const baseline=await measure('expanded',width)
    if(width===1440)await capture(page,'rail-expanded')
    for(const layout of ['icons','expanded']){
      await toggle.click()
      const next=await measure(layout,width)
      if(layout==='icons')assert.ok(next.rail<baseline.rail)
      else assert.equal(next.rail,baseline.rail)
      if(width===1440&&layout==='icons')await capture(page,'rail-icons')
      for(const [name,box] of Object.entries(baseline.fixed)){
        for(const [axis,value] of Object.entries(box)){
          const actual=next.fixed[name][axis]
          assert.ok(Math.abs(actual-value)<=.5,width+'px '+layout+' '+name+'.'+axis+' '+value+' → '+actual)
        }
      }
    }
    await homeWave(page,expect,shell)
  }
  const {faults}=await page.evaluate(()=>window.__isolatedReport())
  assert.deepEqual([...faults,...problems],[])
  console.log('PASS Home rail alignment, wave travel, logo repulsion and return, pause and resume at 1110, 1440 and 2560px')
}

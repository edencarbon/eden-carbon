import {strict as assert} from 'node:assert'
import {layoutFixture} from './chat-layout-bridge.mjs'

export function chatReadingFixture(){
  const layout=layoutFixture()
  layout.reading=true
  for(const [i,row] of layout.messages.entries())row.seq=i+77
  layout.messages[2].text='Prepara la scaletta per tutte le puntate.'
  Object.assign(layout.messages[3],{text:'',status:'streaming'})
  return layout
}

export async function chatReadingScenario(page,expect,problems,capture){
  const log=page.locator('.chat-log .messages')
  const reply=log.locator('.stream')
  const latest=page.locator('.jump-latest')
  const ready=()=>page.evaluate(async()=>{
    await document.fonts.ready
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  })
  const gap=()=>log.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight)
  const overlaps=[]
  async function checkControl(name){
    await expect(latest).toHaveAccessibleName(name)
    await expect(latest).toBeInViewport({ratio:1})
    const result=await latest.evaluate(e=>{
      const rect=e.getBoundingClientRect()
      const transcript=e.parentElement.querySelector('.messages').getBoundingClientRect()
      return {width:innerWidth,label:e.textContent,covered:Math.round(transcript.bottom-rect.top),
        overflow:e.scrollWidth-e.clientWidth,lines:e.querySelector('span')?.getClientRects().length}
    })
    if(result.covered>0||result.overflow>1)overlaps.push(result)
  }
  const bottom=async()=>{
    await expect.poll(async()=>Math.abs(await gap())).toBeLessThan(2)
    await expect(latest).toHaveCount(0)
  }
  const more=async(start,end)=>{
    const text=Array.from({length:end-start},(_,i)=>
      (start+i===28?'**Puntata 28**':'Puntata '+(start+i))+' · Prova il microfono e regola i livelli di registrazione.\n\n').join('')
    await page.evaluate(chunk=>window.__readingChunk(chunk),text)
    await expect(reply).toContainText('Puntata '+(end-1)+' ·')
    await ready()
  }
  const mark=async(find=false)=>reply.evaluate((node,move)=>{
    const box=node.closest('.messages'),text=node.firstChild
    const i=text.data.indexOf('Puntata 28')
    if(i<0)throw Error('Missing fixture line')
    const range=document.createRange()
    range.setStart(text,i)
    range.setEnd(text,i+1)
    const y=()=>range.getBoundingClientRect().top-box.getBoundingClientRect().top
    if(move)box.scrollTop+=y()-5
    return y()
  },find)
  await page.setViewportSize({width:1440,height:900})
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(reply).toBeVisible()
  await more(1,63)
  await bottom()
  await log.focus()
  await mark(true)
  await expect(latest).toBeVisible()
  await ready()
  const was=await mark()
  await more(63,135)
  assert.ok(Math.abs(await mark()-was)<2,'Appending to a long reply moved the reader')
  // An unrelated snapshot must not re-anchor to the old percentage of a
  // growing bubble. Preserve the same text at the top after a reflow too.
  await page.evaluate(()=>window.__layoutVariant('leaf'))
  await expect(page.locator('.hud-titlebar .mode-switch [aria-pressed=true]')).toHaveText('Essenziale')
  await ready()
  const at=await mark()
  assert.ok(Math.abs(at-was)<3,'Snapshot moved the reading line by '+Math.round(at-was)+'px')
  await expect(latest).toHaveText('Segui risposta')
  await checkControl('Segui risposta')
  await capture(page,'reading-stream')
  await more(135,148)
  await page.setViewportSize({width:390,height:770})
  await ready()
  assert.ok(Math.abs(await mark()-was)<3,'Narrow layout lost the chosen line')
  await checkControl('Segui risposta')
  await capture(page,'reading-narrow')
  for(const [variant,lang,label] of [
    ['light','en','Follow reply'],['de','de','Antwort folgen'],['es','es','Seguir respuesta'],
    ['fr','fr','Suivre la réponse'],['base','it','Segui risposta'],
  ]){
    await page.evaluate(v=>window.__layoutVariant(v),variant)
    await expect(page.locator('html')).toHaveAttribute('lang',lang)
    await ready()
    await checkControl(label)
    if(variant==='light')await capture(page,'reading-light')
  }
  // The return action is adjacent to the transcript in the tab order, even
  // with many keyboard-operable controls inside earlier answers.
  await log.focus()
  await page.keyboard.press('Shift+Tab')
  await expect(latest).toBeFocused()
  await page.keyboard.press('Enter')
  await bottom()
  await expect(log).toBeFocused()
  await more(148,151)
  await bottom()
  const line=()=>reply.evaluate(el=>el.getBoundingClientRect().top)
  const tail=await line()
  await log.hover()
  await page.mouse.wheel(0,-32)
  await expect(latest).toBeVisible()
  await ready()
  assert.ok(Math.abs((await line())-tail-32)<2,'Revealing the return control moved the text')
  // The added control must not introduce extra scroll distance. A single
  // wheel tick back down reaches exactly the same line and resumes following.
  await page.mouse.wheel(0,32)
  await bottom()
  await ready()
  assert.ok(Math.abs((await line())-tail)<2,'Wheel could not reach the last line')
  await log.press('Home')
  await expect.poll(()=>log.evaluate(e=>e.scrollTop)).toBeLessThan(2)
  await expect(latest).toBeVisible()
  const first=log.locator('[data-chat-seq="77"]')
  const y=()=>first.evaluate(el=>el.getBoundingClientRect().top)
  const before=await y()
  await page.keyboard.press('Tab')
  await expect(log.locator('[data-earlier]')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(log.locator('[data-earlier-message]')).toHaveCount(4)
  await expect(log).toBeFocused()
  await ready()
  assert.ok(Math.abs(await y()-before)<2,'Loading older turns changed the visible position')
  const editor=page.locator('.composer textarea')
  await editor.press('End')
  assert.ok(await gap()>500,'A key in the editor moved the conversation')
  await log.press('End')
  await bottom()
  await ready()
  await log.press('Home')
  await expect(latest).toBeVisible()
  await ready()
  // Reproduce a fast second scroll in the frame that removes the control,
  // before the browser delivers layout observer callbacks.
  await log.evaluate(el=>{
    const frame=el.parentElement
    const afterEnd=new MutationObserver(()=>{
      if(frame.querySelector('.jump-latest'))return
      afterEnd.disconnect()
      el.scrollTop=0
    })
    afterEnd.observe(frame,{childList:true})
  })
  await log.press('End')
  await ready()
  assert.ok(await log.evaluate(el=>el.scrollTop<2),'A late resize after End overrode the next scroll')
  await expect(latest).toBeVisible()
  await mark(true)
  await expect(latest).toBeVisible()
  await ready()
  const last=await mark()
  await more(151,192)
  await page.evaluate(()=>window.__readingFinish())
  await expect(reply).toHaveCount(0)
  await ready()
  const final=await log.locator('.markdown strong').filter({hasText:'Puntata 28'}).evaluate(el=>{
    const range=document.createRange()
    range.setStart(el.firstChild,0)
    range.setEnd(el.firstChild,1)
    return range.getBoundingClientRect().top-el.closest('.messages').getBoundingClientRect().top
  })
  assert.ok(Math.abs(final-last)<3,'Rendering the completed answer moved the reading line by '+Math.round(final-last)+'px')
  await checkControl('Vai all’ultimo messaggio')
  await latest.click()
  await bottom()
  await expect(log).toBeFocused()
  await page.setViewportSize({width:1440,height:900})
  await ready()
  await bottom()
  await log.press('Home')
  await expect(latest).toBeVisible()
  const threads=page.locator('#chat-shelf .shelf-chat')
  await threads.nth(1).click()
  await expect(log.locator('.bubble')).toHaveCount(0)
  await expect(latest).toHaveCount(0)
  await threads.first().click()
  await expect(log.locator('.bubble')).toHaveCount(4)
  await bottom()
  assert.deepEqual(overlaps,[],'The return control must not cover any part of the transcript')
  assert.deepEqual(await page.evaluate(()=>window.__isolatedReport().faults),[])
  assert.deepEqual(problems,[])
  console.log('PASS Chat reading position across a streaming snapshot, reflow, keyboard navigation and Markdown')
}

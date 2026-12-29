import {strict as assert} from 'node:assert'
import {navigateTo} from './hud-navigation.mjs'

export const fixture={
  title:'Rassegna sintetica',
  other:'Seconda conversazione',
  prior:'Appunti già presenti nella chat originale.',
  original:'<b>Prova</b> [testo](#riferimento) '+'🌳'.repeat(465)+'\nFine del primo originale.',
  last:'Risposta locale completata.',
  edited:'  Bozza rivista.\nConserva anche gli spazi finali.  ',
}

// Import this together with contextBridge into a separate opt-in branch of the isolated runner.
export async function contextScenario(page,expect,problems) {
  const button=(root,name)=>root.getByRole('button',{name,exact:true})
  const toggle=page.locator('[data-context-toggle]')
  const panel=page.getByRole('dialog',{name:'Riepilogo locale',exact:true})
  const review=page.getByRole('dialog',{name:'Apri come bozza',exact:true})
  const source=panel.locator('[data-context-source="1"]')
  const composer=page.locator('.composer textarea')
  const field=review.locator('.rt-share textarea')
  const checked=review.getByRole('checkbox')
  const create=button(review,'Apri bozza')
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  async function simulate(name) {
    await page.evaluate(action=>window.__contextCommand(action),name)
    await frames()
  }
  async function navigation(view) {
    const {width}=page.viewportSize()
    await expect(page.locator('.hud-shell')).toHaveAttribute('data-hud-layout',width<820?'drawer':width<1110?'icons':'expanded')
    await navigateTo(page,view)
    await expect(page.locator('dialog[open] .hud-rail')).toHaveCount(0)
    await expect(view==='home' ? page.locator('.easy-home') : composer).toBeVisible()
  }
  async function calls(name) {
    const data=await report()
    assert.deepEqual([...problems,...data.faults],[])
    return data.calls.filter(call=>call.method===name).map(call=>call.revision)
  }
  async function fit(width,height,dialog) {
    await page.setViewportSize({width,height})
    await page.evaluate(async()=>{ await document.fonts.ready })
    await frames()
    const box=await page.evaluate(()=>{
      const root=document.documentElement
      const dialog=[...document.querySelectorAll('dialog[open]')].at(-1)
      const active=dialog?.querySelector('.dialogbody') || document.querySelector('.ctx-local')
      const target=dialog || document.querySelector('[data-context-toggle]')
      const rect=target.getBoundingClientRect()
      const footer=dialog?.querySelector('footer')
      return {page:root.scrollWidth-root.clientWidth,body:active.scrollWidth-active.clientWidth,
        left:rect.x,right:rect.right,footer:footer ? footer.scrollWidth-footer.clientWidth : 0}
    })
    assert.ok(box.left>=-1 && box.right<=width+1 && box.body<=1 && box.footer<=1 && box.page<=1,
      JSON.stringify({width,height,dialog,box}))
  }
  async function openPanel() {
    await toggle.focus()
    await page.keyboard.press('Enter')
    await expect(panel).toBeVisible()
    await expect(panel.locator('.ctx-list li')).toHaveCount(8)
    await expect(panel.locator('progress')).toHaveAttribute('value','3072')
    await expect(panel.locator('progress')).toHaveAttribute('max','4096')
  }
  async function openReview() {
    await button(panel,'Apri come bozza').click()
    await expect(review).toBeVisible()
    await expect(field).toBeFocused()
    await expect(checked).not.toBeChecked()
    await expect(create).toBeDisabled()
    await expect(review.getByRole('button',{name:'Chat',exact:true})).toHaveAttribute('aria-pressed','true')
    await expect(review.locator('.rt-destinations button[aria-pressed]')).toHaveCount(1)
    const value=await field.inputValue()
    assert.ok(value.includes('Utente ['+'1'.padStart(32,'0')+']'))
    assert.ok(value.includes(fixture.last) && !value.includes('Fine del primo originale.'))
  }

  await expect(page.locator('.shell.view-chat')).toBeVisible()
  await expect(composer).toHaveValue(fixture.prior)
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
  await expect(page.locator('.messages .bubble')).toHaveCount(200)
  await expect(page.locator('.messages')).not.toContainText('Fine del primo originale.')
  await expect(toggle).toHaveCount(0)
  assert.deepEqual(await calls('context.read'),[])

  await simulate('threshold')
  await expect(toggle).toContainText(/75\s*%/)
  await expect(toggle).toContainText(fixture.last)
  await simulate('refresh')
  assert.deepEqual(await calls('context.read'),[0])

  // Use the full 200-message history. A height change alone sends no new
  // message and must not pull a reader back to the latest reply.
  const historyPane=page.locator('.messages')
  const jump=button(page.locator('.chat-log'),'Vai all’ultimo messaggio')
  const position=()=>historyPane.evaluate(el=>({
    top:el.scrollTop, width:el.clientWidth, height:el.clientHeight, total:el.scrollHeight,
    line:el.querySelector('[data-chat-seq="204"]').getBoundingClientRect().top-el.getBoundingClientRect().top,
    gap:el.scrollHeight-el.clientHeight-el.scrollTop, narrow:!!el.closest('.chat-narrow'),
  }))
  await fit(520,940,false)
  await historyPane.evaluate(el=>{el.scrollTop=el.scrollHeight})
  await frames()
  const tall=await position()
  assert.ok(tall.top>1000 && Math.abs(tall.gap)<=2,JSON.stringify({tall}))
  await fit(520,740,false)
  const short=await position()
  assert.ok(short.height<tall.height-100 && Math.abs(short.gap)<=2,
    'Keep the latest reply in view after shrinking '+JSON.stringify({tall,short}))
  await historyPane.evaluate(el=>{el.scrollTop-=44})
  await expect(jump).toBeInViewport({ratio:1})
  await expect(jump).toBeEnabled()
  await frames()
  const reading=await position()
  // The return action reserves a row when visible. The physical gap now
  // includes that space, so measure the actual displacement of a visible line.
  assert.ok(Math.abs(short.top-reading.top-44)<=2 && Math.abs(reading.line-short.line-44)<=2,
    'The return action must not move the text '+JSON.stringify({short,reading}))
  const transcript=await historyPane.boundingBox(),control=await jump.boundingBox()
  assert.ok(control.y>=transcript.y+transcript.height-1,'The return action overlaps the last visible line')
  await fit(520,680,false)
  const reduced=await position()
  assert.ok(reduced.height<reading.height && Math.abs(reduced.top-reading.top)<=2 && Math.abs(reduced.line-reading.line)<=2,
    'Respect a small intentional scroll up '+JSON.stringify({reading,reduced}))
  await historyPane.focus()
  await page.keyboard.press('Shift+Tab')
  await expect(jump).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(historyPane).toBeFocused()
  await historyPane.evaluate(el=>{el.scrollTop=Math.floor(el.scrollHeight/2)})
  await frames()
  const middle=await position()
  await fit(520,940,false)
  const grown=await position()
  assert.ok(Math.abs(grown.top-middle.top)<=2,
    'Keep the reading position when growing the window '+JSON.stringify({middle,grown}))
  await historyPane.evaluate(el=>{el.scrollTop=el.scrollHeight})
  await frames()
  const pinned=await position()
  await expect(jump).toHaveCount(0)
  assert.ok(pinned.narrow && Math.abs(pinned.gap)<=2,JSON.stringify({grown,pinned}))
  await fit(1440,900,false)
  const wide=await position()
  assert.ok(!wide.narrow && Math.abs(wide.gap)<=2,
    'Resume following the latest reply across the narrow breakpoint '+JSON.stringify({pinned,wide}))
  await openPanel()
  await fit(1440,900,true)
  const first=panel.locator('.ctx-list > li').first()
  assert.equal(await first.locator('.ctx-text').textContent(),Array.from(fixture.original).slice(0,480).join(''))
  await expect(first.locator('.ctx-text b,.ctx-text a')).toHaveCount(0)
  assert.deepEqual(await calls('context.source'),[])
  await source.focus()
  await page.keyboard.press('Space')
  const original=panel.getByRole('region',{name:'Messaggio originale'})
  await expect(original).toBeVisible()
  assert.equal(await original.textContent(),fixture.original)
  await expect(original.locator('a,b')).toHaveCount(0)
  await expect(source).toHaveAttribute('aria-expanded','true')
  await source.click()
  await expect(original).toHaveCount(0)
  console.log('PASS threshold and literal reference outside the latest 200 messages')

  await simulate('light')
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
  await fit(520,680,true)
  await openReview()
  await fit(520,680,true)
  await field.fill('secret=synthetic')
  await checked.check()
  await expect(create).toBeDisabled()
  await field.fill(fixture.edited)
  await expect(checked).not.toBeChecked()
  await checked.check()
  await expect(create).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(review).toHaveCount(0)
  await expect(panel).toBeVisible()
  assert.deepEqual(await calls('chat.new'),[])

  // Revoke while an old source is still being delivered.
  await simulate('holdSource')
  await source.click()
  await page.waitForFunction(()=>window.__isolatedReport().pending==='context.source')
  await button(panel,'Disattiva per questa chat').click()
  await expect(panel).toHaveCount(0)
  await expect(toggle).toContainText('Riattiva il riepilogo locale')
  await expect(toggle).toBeFocused()
  await simulate('release')
  await expect(page.locator('.ctx-full,.ctx-list')).toHaveCount(0)
  await fit(520,680,false)
  await navigation('home')
  await navigation('chat')
  await expect(toggle).toContainText('Riattiva il riepilogo locale')
  assert.equal((await report()).revoked,true)
  assert.deepEqual(await calls('context.read'),[0])
  assert.deepEqual(await calls('context.source'),[0,0])
  await toggle.click()
  await expect(toggle).toContainText(fixture.last)
  await expect(toggle).toBeFocused()
  assert.deepEqual(await calls('context.revoke'),[0])
  assert.deepEqual(await calls('context.enable'),[1])
  assert.deepEqual(await calls('context.read'),[0,2])
  await fit(520,680,false)
  console.log('PASS narrow layout, review cancellation, in-flight revoke, navigation and re-enable')

  // A stale local read completes only after a linked service becomes active.
  await page.setViewportSize({width:1440,height:900})
  await navigation('home')
  await simulate('holdRead')
  await navigation('chat')
  await page.waitForFunction(()=>window.__isolatedReport().pending==='context.read')
  await simulate('cloud')
  await expect(page.locator('.connection-tag')).toBeVisible()
  await expect(toggle).toHaveCount(0)
  await simulate('release')
  await expect(toggle).toHaveCount(0)
  assert.deepEqual(await calls('context.read'),[0,2,2])
  await simulate('local')
  await expect(toggle).toContainText(fixture.last)
  await openPanel()
  await openReview()
  await field.fill(fixture.edited)
  await checked.check()
  await expect(create).toBeEnabled()
  await simulate('other')
  await expect(page.locator('.pagehead h1')).toHaveText(fixture.other)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(composer).toHaveValue('')
  assert.deepEqual(await calls('chat.new'),[])

  // On desktop the visible chat shelf opens the full history.
  await button(page.locator('#chat-shelf'),'Tutte le chat').click()
  const history=page.getByRole('dialog',{name:'Cronologia',exact:true})
  await history.locator('button.listrow').filter({hasText:fixture.title}).click()
  await expect(history).toHaveCount(0)
  await expect(page.locator('.pagehead h1')).toHaveText(fixture.title)
  assert.deepEqual(await calls('chat.select'),[2])
  await expect(composer).toHaveValue(fixture.prior)
  await expect(toggle).toContainText(fixture.last)
  await openPanel()
  await openReview()
  await field.fill(fixture.edited)
  await expect(create).toBeDisabled()
  await checked.check()
  await expect(create).toBeEnabled()
  await create.click()
  await expect(composer).toHaveValue(fixture.edited)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(toggle).toHaveCount(0)
  await expect(page.locator('.messages .bubble')).toHaveCount(0)
  const outcome=await report()
  assert.equal(outcome.created,1)
  assert.equal(outcome.active,'target')
  assert.equal(outcome.prior,fixture.prior)
  assert.equal(outcome.saved,fixture.edited)
  assert.equal(outcome.archive,206)
  assert.equal(outcome.visible,0)
  assert.equal(outcome.pending,'')
  assert.equal(outcome.revision,3)
  assert.deepEqual(await calls('context.read'),[0,2,2,2,2])
  assert.deepEqual(await calls('chat.new'),[2])
  assert.deepEqual(await calls('chat.send'),[])
  assert.deepEqual(await calls('draft'),[])
  console.log('PASS stale API reply dropped, historical chat preserved, one explicit draft and no send')
}

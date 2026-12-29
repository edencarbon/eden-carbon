import {strict as assert} from 'node:assert'
import {navigateTo} from './hud-navigation.mjs'
import {assistantToolsFixture as fixture} from './assistant-tools-bridge.mjs'
import {windowsChatScenario} from './windows-chat-scenario.mjs'

// Only called by the offline WebView harness with the matching synthetic bridge.
export async function assistantToolsScenario(page,expect,problems,capture) {
  const box=page.locator('.composer textarea')
  const local=page.locator('[data-eden-local]')
  const controls=page.locator('[data-eden-proposal], [data-eden-yes], [data-eden-no], [data-noca-command]')
  const proposals=page.locator('[data-eden-proposal]')
  const settings=page.locator('.view-settings .prefsbody')
  const installed=page.locator('.view-hub .model-library')
  const replies=page.locator('.messages .bubble.assistant')
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const settle=()=>page.evaluate(async()=>{
    await document.fonts.ready
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  })
  const seen=[]
  async function check(count) {
    await settle()
    const result=await report()
    assert.deepEqual(problems,[])
    assert.deepEqual(result.faults,[])
    assert.deepEqual(result.sent,fixture.turns.slice(0,count).map(row=>row.text))
    assert.equal(result.calls.filter(method=>method==='chat.send').length,count)
    assert.equal(result.served,count)
    assert.equal(result.armed,false)
    assert.equal(result.pending,false)
    assert.deepEqual(result.shown,seen,'brief or stale proposal appeared')
    return result
  }
  async function refresh(command='refresh') {
    const before=(await report()).snapshots
    await page.evaluate(command=>window.__assistantToolsFixture(command),command)
    await page.waitForFunction(count=>window.__isolatedReport().snapshots>count,before)
    await settle()
  }
  async function visitChat() {
    await page.setViewportSize({width:1440,height:900})
    await expect(page.locator('.hud-shell')).toHaveAttribute('data-hud-layout','expanded')
    await navigateTo(page,'chat')
    await expect(box).toBeVisible()
    await expect(box).toHaveValue('')
    await expect(controls).toHaveCount(0)
  }
  async function send(index,delayed=false) {
    const turn=fixture.turns[index]
    await expect(box).toBeEnabled()
    await box.fill(turn.text)
    await expect(local).toHaveCount(0)
    await box.press('Enter')
    await expect(box).toHaveValue('')
    if(delayed){
      await expect.poll(async()=>(await report()).pending).toBe(true)
      await expect(controls).toHaveCount(0)
      await box.fill(fixture.draft)
      await expect.poll(async()=>(await report()).draft).toBe(fixture.draft)
      await expect(box).toBeFocused()
      await refresh('reply')
    }
    await expect(page.locator('.messages .bubble.user').last()).toContainText(turn.text)
    await expect(replies).toHaveCount(index+3)
    await expect(page.locator('.view-chat')).toBeVisible()
  }
  async function offer(index,id) {
    await send(index)
    const panel=page.locator('[data-eden-proposal="'+id+'"]')
    await expect(panel).toBeVisible()
    await expect(proposals).toHaveCount(1)
    await expect(replies.last().locator('[data-eden-proposal]')).toHaveCount(1)
    const yes=panel.locator('[data-eden-yes]')
    const no=panel.locator('[data-eden-no]')
    for(const choice of [no,yes]){
      await expect(choice).toBeVisible()
      await expect(choice).toBeEnabled()
      await expect(choice).toHaveAccessibleName(choice===no?'No':/^Yes\b/)
      // Playwright's trial click can reach the bridge's capture-phase
      // listener. Inspect the target without generating a consent event.
      await choice.scrollIntoViewIfNeeded()
      await expect.poll(()=>choice.evaluate(button=>{
        const r=button.getBoundingClientRect()
        return button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
      })).toBe(true)
    }
    await settle()
    assert.ok(await panel.evaluate(el=>{
      const visible=node=>{
        const bounds=node.getBoundingClientRect()
        return bounds.width>0&&bounds.height>0&&bounds.left>=-1&&bounds.right<=innerWidth+1
      }
      return visible(el)&&el.scrollWidth<=el.clientWidth+1&&
        [...el.querySelectorAll('button')].every(visible)
    }),'proposal or a decision button clips at the current width')
    seen.push((index+1)+'/'+id)
    await check(index+1)
    return {yes,no}
  }

  // At boot the last historic row is a real-looking tool suggestion. A
  // second older row is ordinary Markdown. Neither may reconstruct a grant.
  await expect(box).toBeVisible()
  await expect(replies).toHaveCount(2)
  await expect(replies.first()).toContainText('EDEN:noca_start')
  await expect(controls).toHaveCount(0)
  assert.equal((await check(0)).model,false)

  await windowsChatScenario(page,expect,fixture.windows,refresh,()=>check(0),capture)

  // With no selection or even a registered model, the default Hub tab
  // would be Recommended. Only an explicit installed-model route qualifies.
  await box.fill(fixture.natural)
  await expect(local).toBeVisible()
  await box.press('Enter')
  await expect(installed).toBeVisible()
  await expect(installed.locator('.modelitem')).toHaveCount(0)
  assert.equal((await check(0)).model,false)
  await refresh('select')
  await expect(installed).toContainText(fixture.model)
  await visitChat()
  assert.equal((await check(0)).model,true)

  // The mock model supplies unsupported ids and one Markdown-only marker.
  // Wait for each new answer, not just for the absence of a control.
  for(const index of [0,1,2]){
    await send(index)
    const {tool,markdown}=fixture.turns[index]
    await expect(replies.last()).toContainText(markdown??('Suggested tool · '+tool))
    await expect(controls).toHaveCount(0)
    await check(index+1)
  }

  await page.setViewportSize({width:390,height:900})
  await settle()
  const declined=await offer(3,'settings')
  await declined.no.click()
  await expect(controls).toHaveCount(0)
  await expect(box).toBeVisible()
  await refresh()
  await expect(controls).toHaveCount(0)
  await expect(settings).toHaveCount(0)
  await check(4)

  // A new invitation for the same action is independent of the refusal.
  const accepted=await offer(4,'settings')
  await accepted.yes.click()
  await expect(settings).toBeVisible()
  await check(5)
  await visitChat()
  await refresh()
  await expect(controls).toHaveCount(0)
  await check(5)

  // The model's spontaneous suggestion requires the same consent panel,
  // unlike the explicit navigation request at the start of this scenario.
  const models=await offer(5,'models')
  await expect(proposals).toContainText('Registered GGUF models · 1')
  await expect(installed).toHaveCount(0)
  await capture(page,'chat-eden-tools-models')
  await models.yes.click()
  await expect(installed).toBeVisible()
  await expect(installed).toContainText(fixture.model)
  await visitChat()
  await refresh()
  await expect(controls).toHaveCount(0)
  await check(6)

  // Deliver an asynchronous suggestion while typing. The stop control is a
  // preview only. Refusing must keep the new draft, focus and original chat.
  // Deliver the previous scroll event between rendering the new controls
  // and ResizeObserver, even when this headless browser paints very early.
  await page.evaluate(()=>{
    const log=document.querySelector('.chat-log .messages')
    const onExpand=new MutationObserver(()=>{
      if(!log.querySelector('[data-noca-confirm="stop"]'))return
      onExpand.disconnect()
      log.dispatchEvent(new Event('scroll'))
    })
    onExpand.observe(log,{childList:true,subtree:true})
  })
  await send(6,true)
  const stop=proposals.locator('[data-noca-command="stop"]')
  const group=stop.locator('[data-noca-confirm="stop"]')
  const decline=group.locator('[data-noca-decline="stop"]')
  await expect(proposals).toHaveCount(1)
  await expect(proposals).toHaveAttribute('data-eden-proposal','noca_stop')
  await expect(group).toHaveAccessibleName('Stop NOCA')
  await expect(group.getByRole('button',{name:'Yes, stop',exact:true})).toBeEnabled()
  await expect(decline).toHaveAccessibleName('No')
  await expect(decline).toBeEnabled()
  await expect(box).toBeFocused()
  await expect(box).toHaveValue(fixture.draft)
  seen.push('7/noca_stop')
  await check(7)
  await settle()
  const log=page.locator('.chat-log .messages')
  const latest=page.locator('.chat-log .jump-latest')
  await expect(latest).toHaveCount(0)
  assert.ok(Math.abs(await log.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight))<2,
    'Expanding a delayed confirmation detached the conversation from its last row')
  await expect(group).toBeInViewport({ratio:0.98})
  assert.equal(await group.evaluate(el=>{
    const yes=el.querySelector('[data-noca-command-stop]').getBoundingClientRect()
    const no=el.querySelector('[data-noca-decline]').getBoundingClientRect()
    return Math.abs(yes.top-no.top)<2&&no.right<=yes.left
  }),true,'Both choices must remain on the same row, with No first')
  await capture(page,'chat-eden-tools-noca-consent')
  // A real upward scroll and a second reflow in the same frame must keep
  // the reader in place. The editor must retain its draft and focus.
  const reading=await group.evaluate(el=>{
    const log=el.closest('.messages')
    log.scrollTop-=44
    el.style.paddingBlockStart='3rem'
    return log.scrollTop
  })
  await expect(latest).toBeVisible()
  await settle()
  assert.ok(Math.abs(await log.evaluate(el=>el.scrollTop)-reading)<2,'Proposal reflow moved a reader')
  await expect(box).toBeFocused()
  await expect(box).toHaveValue(fixture.draft)
  await group.evaluate(el=>{
    el.style.removeProperty('padding-block-start')
    const log=el.closest('.messages')
    log.scrollTop=log.scrollHeight
  })
  await expect(latest).toHaveCount(0)
  await expect(group).toBeInViewport({ratio:0.98})
  await decline.click()
  await expect(controls).toHaveCount(0)
  await expect(box).toBeFocused()
  await expect(box).toHaveValue(fixture.draft)
  await refresh()
  await expect(controls).toHaveCount(0)
  await expect(box).toBeFocused()
  await expect(box).toHaveValue(fixture.draft)
  const result=await check(fixture.turns.length)
  assert.equal(result.draft,fixture.draft)
  assert.ok(result.calls.includes('noca.status'))
  assert.deepEqual(result.calls.filter(method=>method.startsWith('noca.')&&method!=='noca.status'),[])
  assert.deepEqual(result.recent,['installati','impostazioni','installati'])
  console.log('PASS seven synthetic replies, direct models, No/Yes at 390px, delayed NOCA with draft and focus, no repeated sends')
}

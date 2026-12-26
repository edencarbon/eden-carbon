// Optional synthetic scenario for the isolated UI runner.
import {strict as assert} from 'node:assert'

export async function recoveryScenario(page,expect,problems,capture){
  const edit=page.locator('[data-chat-recover]')
  const dlg=page.getByRole('dialog',{name:'Modifica richiesta',exact:true})
  const review=dlg.locator('[data-chat-recover-review]')
  const confirm=dlg.locator('[data-chat-recover-confirm]')
  const field=page.locator('.composer textarea')
  const request='Rivedi <em>il testo</em> in tre punti.\nDistingui i fatti dalle ipotesi e cita @verbale'
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  async function simulate(action){
    await page.evaluate(value=>window.__recoveryCommand(value),action)
    await frames()
  }
  async function fit(width,height){
    await page.setViewportSize({width,height})
    await page.evaluate(()=>document.fonts.ready)
    await frames()
    const result=await dlg.evaluate(root=>{
      const rect=root.getBoundingClientRect()
      const doc=document.documentElement
      const regions=[...root.querySelectorAll('.dialogbody,.recover-review,.recover-text,footer,footer fieldset')]
      return {page:doc.scrollWidth-doc.clientWidth,local:Math.max(...regions.map(r=>r.scrollWidth-r.clientWidth)),
        left:rect.x,right:rect.right}
    })
    assert.ok(result.page<=1 && result.local<=1 && result.left>=-1 && result.right<=width+1,JSON.stringify(result))
  }
  async function open(blocked=false){
    await expect(edit).toHaveCount(1)
    await edit.focus()
    await page.keyboard.press('Enter')
    await expect(review).toBeVisible()
    await expect(review.locator('.recover-text')).toBeFocused()
    assert.equal(await review.locator('.recover-text').textContent(),request)
    await expect(review.locator('a,em,b,img')).toHaveCount(0)
    if(blocked){
      await expect(review.getByRole('alert')).toContainText('Questa chat ha già una bozza')
      await expect(confirm).toBeDisabled()
    }else{
      await expect(confirm).toBeEnabled()
    }
  }
  async function cancel(){
    await page.keyboard.press('Escape')
    await expect(dlg).toHaveCount(0)
  }
  async function write(text,n){
    await field.fill(text)
    await page.waitForFunction(count=>window.__isolatedReport().regular===count,n)
  }
  async function check(tries,restored,regular){
    const data=await report()
    assert.deepEqual([data.tries,data.restored,data.regular],[tries,restored,regular])
    assert.equal(data.intact,true)
    assert.deepEqual(data.calls.filter(name=>!['snapshot','system','remote.signal','draft'].includes(name)),[])
    assert.deepEqual([...data.faults,...problems],[])
  }

  await expect(page.locator('.messages .bubble')).toHaveCount(5)
  await expect(page.locator('.bubble.user').first().locator('[data-chat-recover]')).toHaveCount(0)
  await expect(page.locator('.bubble.user').last().locator('[data-chat-recover]')).toHaveCount(1)
  await expect(field).toHaveValue('')
  await open()
  await expect(review.locator('li')).toHaveCount(3)
  await expect(review.locator('li').first()).toContainText('<b>Bilancio</b>�.md')
  await expect(review.locator('li').last()).toContainText('Confronto [interno](#prova)')
  await expect(review).toContainText('selezionali di nuovo')
  await fit(1440,900)
  await capture(page,'recovery')
  await fit(520,700)
  await capture(page,'recovery-compact')
  await cancel()
  await check(0,0,0)

  // Existing local edits and attachments both block replacement.
  await field.fill('Appunto nuovo.')
  await open(true)
  await cancel()
  await expect(field).toHaveValue('Appunto nuovo.')
  await page.waitForFunction(()=>window.__isolatedReport().regular===1)
  await write('',2)
  await simulate('references')
  await expect(page.locator('.composearea .chips')).toContainText('Verbale')
  await open(true)
  await cancel()
  await simulate('main')
  await expect(page.locator('.composearea .chips')).toHaveCount(0)

  // Revoke an open review when the provider, current turn or queue changes.
  for(const [off,on] of [['api','local'],['api-job','local-job'],['done','cancelled'],
    ['pause','resume'],['stop','resume'],['missing-source','main']]){
    await open()
    await simulate(off)
    await expect(dlg).toHaveCount(0)
    await expect(edit).toHaveCount(0)
    await simulate(on)
    await expect(edit).toHaveCount(1)
  }
  await check(0,0,2)

  // The host rejects a stale draft atomically. No retry or unconditional fallback.
  await simulate('interrupted')
  await open()
  await simulate('conflict')
  await confirm.click()
  await expect(review.getByRole('alert')).toContainText('La chat o la bozza è cambiata')
  await expect(confirm).toBeDisabled()
  await check(1,0,2)
  assert.equal((await report()).conflict,true)
  await simulate('refresh')
  await expect(dlg).toHaveCount(0)
  await simulate('references')
  await simulate('main')
  await expect(field).toHaveValue('Bozza arrivata durante la revisione.')
  await write('',3)

  await simulate('light')
  await simulate('error')
  await open()
  await fit(520,700)
  await confirm.click()
  await expect(dlg).toHaveCount(0)
  await expect(field).toHaveValue(request)
  await expect(field).toBeFocused()
  await expect(field).toHaveAttribute('aria-expanded','false')
  await expect(page.locator('.composearea .chips,.composearea .suggest')).toHaveCount(0)
  await expect(page.locator('.messages .bubble')).toHaveCount(5)
  const caret=await field.evaluate(el=>[el.selectionStart,el.selectionEnd])
  assert.deepEqual(caret,[request.length,request.length])
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')))
  await frames()
  await check(2,1,3)
  assert.equal((await report()).original,true)
  await capture(page,'recovery-restored')
  await open(true)
  await cancel()

  // Commit in the old chat but deliver the acknowledgment after a project switch.
  await write('',4)
  await simulate('no-refs')
  await simulate('cancelled')
  await open()
  await expect(review.locator('li')).toHaveCount(0)
  await simulate('hold')
  await confirm.click()
  await page.waitForFunction(()=>window.__isolatedReport().pending)
  await simulate('project')
  await expect(dlg).toHaveCount(0)
  await expect(field).toHaveValue('Bozza del secondo progetto.')
  await simulate('release')
  await expect(field).toHaveValue('Bozza del secondo progetto.')
  await expect(edit).toHaveCount(0)
  await check(3,2,4)
  assert.equal((await report()).pending,false)
}

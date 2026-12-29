// Optional isolated scenario. The two strings below work only in vault-bridge.mjs.
// The mock tracks integer versions and never returns either string to the app.
import {strict as assert} from 'node:assert'

export const vaultFixture={
  resource:'studio-fixture-01',
  alternate:'studio-fixture-02',
  deployment:'Workshop-Notes_v2.0',
  first:'MOCK-ONLY-NOT-A-CREDENTIAL-ONE',
  second:'MOCK-ONLY-NOT-A-CREDENTIAL-TWO',
}

export async function vaultScenario(page,expect,problems,capture){
  const f=vaultFixture
  const actions=[]
  const button=(root,name)=>root.getByRole('button',{name,exact:true})
  const setup=page.locator('.cloudsetup')
  const azure=setup.locator('[data-cloud-provider="Azure OpenAI"]')
  const resource=setup.locator('input[data-azure="resource"]')
  const deployment=setup.locator('input[data-azure="deployment"]')
  const key=setup.locator('input[type=password]')
  const authorization=setup.getByRole('checkbox',{name:/Sono autorizzato/})
  const verify=button(setup,'Verifica accesso')
  const disconnect=button(setup,'Scollega servizio')
  const action=name=>setup.locator('[data-vault="'+name+'"]')
  const reuse=action('reuse')
  const dialog=page.getByRole('dialog').filter({has:page.locator('[data-vault="confirm"]')})
  const confirm=dialog.locator('[data-vault="confirm"]')
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  const command=name=>page.evaluate(value=>window.__vaultCommand(value),name)
  async function check(session,saved,pending=false){
    await frames()
    const result=await report()
    assert.deepEqual([...result.faults,...problems],[])
    assert.deepEqual(result.actions,actions)
    assert.deepEqual([result.session,result.saved,result.pending],[session,saved,pending])
    assert.equal(result.clean,true,'Mock token outside its input')
    assert.deepEqual(result.calls.filter(method=>!['snapshot','system','remote.signal','connection.saved',
      'connection.models','connection.remember','connection.forget','connection.disable'].includes(method)),[])
  }
  async function fit(root,width,height){
    await page.setViewportSize({width,height})
    await page.evaluate(()=>document.fonts.ready)
    await frames()
    const box=await root.evaluate(el=>{
      const rect=el.getBoundingClientRect()
      const doc=document.documentElement
      const children=[el,...el.querySelectorAll('.dialogbody,footer fieldset,.devicechoice')]
      return {page:doc.scrollWidth-doc.clientWidth,local:Math.max(...children.map(n=>n.scrollWidth-n.clientWidth)),
        left:rect.left,right:rect.right}
    })
    assert.ok(box.page<=1 && box.local<=1 && box.left>=-1 && box.right<=width+1,JSON.stringify(box))
  }
  // Wait for the specific host lookup instead of depending on its debounce duration.
  async function setResource(name){
    const previous=(await report()).lookups[name]
    await resource.fill(name)
    await expect(resource).toHaveValue(name)
    await page.waitForFunction(({name,previous})=>window.__isolatedReport().lookups[name]>previous,{name,previous})
    await frames()
  }
  async function empty(saved){
    await expect(key).toBeVisible()
    await expect(key).toHaveAttribute('autocomplete','off')
    await expect(key).toHaveValue('')
    await expect(authorization).not.toBeChecked()
    await expect(verify).toBeDisabled()
    if(saved){
      await expect(reuse).toBeVisible()
      await expect(reuse).not.toBeChecked()
    }else{
      await expect(reuse).toBeHidden()
      await expect(action('forget')).toBeHidden()
    }
  }
  async function connect(version,saved,again=false){
    await empty(saved)
    await expect(resource).toHaveValue(f.resource)
    await expect(deployment).toHaveValue(f.deployment)
    if(again){
      await reuse.check()
      await expect(key).toBeHidden()
    }else await key.fill(version===1?f.first:f.second)
    await expect(verify).toBeDisabled()
    await authorization.check()
    await expect(verify).toBeEnabled()
    await check(0,saved)
    await verify.click()
    actions.push(again?'reuse':'verify')
    await expect(disconnect).toBeVisible()
    await expect(key).toBeHidden()
    await expect(azure).toBeDisabled()
    await expect(setup.locator('aside')).toContainText(f.resource+'.openai.azure.com')
    await expect(setup.getByRole('combobox',{name:'Modello API',exact:true})).toHaveValue(f.deployment)
    if(again)await expect(action('replace')).toBeHidden()
    await check(version,saved)
  }
  async function disconnectSession(saved){
    await disconnect.click()
    actions.push('disconnect')
    await expect(resource).toHaveValue(f.resource)
    await expect(deployment).toHaveValue(f.deployment)
    await empty(saved)
    await check(0,saved)
  }
  async function review(name,session,before,after){
    const trigger=action(name)
    await expect(trigger).toBeEnabled()
    await trigger.click()
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(f.resource+'.openai.azure.com')
    await expect(confirm).toHaveText('Conferma')
    await check(session,before)
    if(name==='save'){
      await fit(dialog,1440,900)
      await capture(page,'vault-save')
    }
    await button(dialog,'Annulla').click()
    await expect(dialog).toHaveCount(0)
    await check(session,before)
    await trigger.click()
    await expect(confirm).toBeEnabled()
    await check(session,before)
    if(name==='replace'){
      await fit(dialog,520,700)
      await capture(page,'vault-replace-compact')
    }
    await confirm.click()
    actions.push(name)
    await expect(dialog).toHaveCount(0)
    await expect(disconnect).toBeVisible()
    await expect(action(after?'forget':'save')).toBeVisible()
    await check(session,after)
  }

  await expect(page.locator('.composer textarea')).toHaveValue('Bozza locale di prova.')
  await button(page.locator('.chat-heading'),'Opzioni della chat').click()
  const choice=page.getByRole('dialog',{name:'Opzioni della chat',exact:true}).locator('.api-choice')
  await expect(choice).toHaveText('Collega API')
  await choice.click()
  await azure.click()
  await expect(azure).toHaveAttribute('aria-pressed','true')
  // Only an Azure resource label and a deployment ID are allowed.
  await resource.fill('studio-fixture-01.openai.azure.com')
  await expect(resource).toHaveAttribute('aria-invalid','true')
  await deployment.fill(f.deployment)
  await authorization.check()
  await expect(verify).toBeDisabled()
  await setResource(f.resource)
  await deployment.fill('workshop/notes')
  await expect(deployment).toHaveAttribute('aria-invalid','true')
  await authorization.check()
  await expect(verify).toBeDisabled()
  await deployment.fill(f.deployment)
  await empty(false)
  await key.fill(f.first)
  await authorization.check()
  await expect(verify).toBeEnabled()
  await setResource(f.alternate)
  await empty(false)
  await check(0,0)
  await setResource(f.resource)
  await deployment.fill(f.deployment)
  await connect(1,0)
  await review('save',1,0,1)
  await disconnectSession(1)

  // A reused key must never follow the user to a different Azure resource.
  await reuse.check()
  await expect(key).toBeHidden()
  await authorization.check()
  await setResource(f.alternate)
  await empty(false)
  await check(0,1)

  // A late "saved" response for the first host must not enable the second one.
  await command('defer')
  await setResource(f.resource)
  await check(0,1,true)
  await setResource(f.alternate)
  await check(0,1,true)
  await command('release')
  await frames()
  await empty(false)
  await check(0,1)
  await setResource(f.resource)
  await deployment.fill(f.deployment)
  await empty(true)
  await fit(setup,520,700)
  await capture(page,'vault-reuse-compact')
  await connect(1,1,true)
  await disconnectSession(1)

  // A new session never overwrites the original key automatically. Test cancel
  // and explicit replacement, then prove a subsequent reuse picks version two.
  await command('light')
  await connect(2,1)
  await review('replace',2,1,2)
  await disconnectSession(2)
  await connect(2,2,true)

  // Forget only the saved version. The user disconnects the session separately.
  await review('forget',2,2,0)
  await disconnectSession(0)
  await setResource(f.alternate)
  await empty(false)
  await setResource(f.resource)
  await empty(false)
  await check(0,0)
}

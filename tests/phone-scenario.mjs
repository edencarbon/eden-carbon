// The page is the production mobile module and HTML. No Tauri bridge or inline
// app replacement is used. phoneBridge supplies only offline HTTPS-shaped routes.
import assert from 'node:assert/strict'
import { phoneHost, phoneOrigin } from './phone-bridge.mjs'

export async function phoneScenario(page,expect,problems,capture){
  const host=phoneHost(page)
  const el=id=>page.locator('#'+id)
  const key=name=>page.keyboard.press(name)
  const visible=id=>expect(el(id)).toBeVisible()
  const hidden=id=>expect(el(id)).toBeHidden()
  const next=()=>page.clock.fastForward(4100)
  async function fit(){
    const bad=await page.evaluate(()=>{
      const nodes=[document.documentElement,...document.querySelectorAll(
        '.wrap,.panel,.row,.split,.code-field,.choice,#expires,#fingerprint,#permissions,#messages article,dl,button')]
      return nodes.filter(node=>{
        if(!node.getClientRects().length)return false
        const rect=node.getBoundingClientRect()
        return rect.left< -1||rect.right>innerWidth+1||node.scrollWidth>node.clientWidth+1
      }).map(node=>node.id||node.tagName)
    })
    assert.deepEqual(bad,[])
    assert.deepEqual(problems,[])
    assert.equal(page.url(),phoneOrigin+'/')
  }
  async function blank(){
    await visible('pairing')
    await hidden('session')
    for(const id of ['label','code','prompt'])await expect(el(id)).toHaveValue('')
    for(const id of ['fingerprint','messages','remaining','queued','running'])await expect(el(id)).toHaveText('')
    for(const id of ['chat','status','queue'])await expect(el(id)).not.toBeChecked()
    await expect(el('code')).toHaveAttribute('type','password')
    const leaks=await page.evaluate(()=>({
      stored:!!(localStorage.length||sessionStorage.length||document.cookie),
      token:/[a-f0-9]{64}/.test(document.documentElement.outerHTML),
    }))
    assert.deepEqual(leaks,{stored:false,token:false})
    await fit()
  }
  async function pair(scopes){
    const value=await host.invite(scopes)
    await el('label').fill('Pocket 7')
    await el('code').fill(value)
    for(const scope of scopes)await el(scope).check()
    await el('pair').click()
    await visible('match')
    await expect(el('code')).toHaveValue('')
  }
  async function approve(scopes,seconds){
    await host.approve(scopes,seconds)
    await next()
    await visible('access')
    await expect(el('state')).toHaveText('Connected')
    await expect(el('permission-title')).toHaveText('Allowed by the PC')
    await expect(el('fingerprint')).toHaveText('')
  }
  async function background(hidden){
    await page.evaluate(hidden=>{
      Object.defineProperty(document,'hidden',{value:hidden,configurable:true})
      document.dispatchEvent(new Event('visibilitychange'))
    },hidden)
  }

  assert.ok(host)
  assert.ok(await page.evaluate(()=>isSecureContext))
  await blank()
  assert.deepEqual(host.calls,[])
  await expect(el('host')).toHaveText(new URL(phoneOrigin).host)
  for(const [locale,button] of [['it','Richiedi accesso'],['es','Solicitar acceso'],['fr','Demander l’accès'],
    ['de','Zugriff anfragen'],['en','Request access']]){
    await el('lang').selectOption(locale)
    await expect(page.locator('html')).toHaveAttribute('lang',locale)
    await expect(el('pair')).toHaveText(button)
    await fit()
  }

  // Enter advances text fields only. An invalid input focuses the exact problem.
  await el('pair').click()
  await expect(el('label')).toBeFocused()
  await visible('label-error')
  await el('label').fill('Pocket 7')
  await key('Enter')
  await expect(el('code')).toBeFocused()
  await el('code').fill('FFFF XYZ')
  await key('Enter')
  await expect(el('code')).toHaveAttribute('aria-invalid','true')
  await visible('code-error')
  const code=await host.invite(['status','chat','queue'])
  await el('code').fill(code)
  await expect(el('code-count')).toHaveText('32 / 32')
  await hidden('code-error')
  await el('reveal').click()
  await expect(el('code')).toHaveAttribute('type','text')
  await page.clock.fastForward(12100)
  await expect(el('code')).toHaveAttribute('type','password')
  await el('code').press('Enter')
  await expect(el('status')).toBeFocused()
  await el('pair').click()
  await visible('scopes-error')
  await expect(el('status')).toBeFocused()
  for(const name of ['status','chat','queue']){
    await expect(el(name)).toBeFocused()
    await key('Space')
    await expect(el(name)).toBeChecked()
    await key('Tab')
  }
  await expect(el('pair')).toBeFocused()
  assert.deepEqual(host.calls,[])
  await key('Enter')
  await visible('match')
  await expect(el('fingerprint')).toHaveText('A0B1 C2D3 E4F5')
  await expect(el('verify-host')).toHaveText(new URL(phoneOrigin).host)
  await expect(el('session-title')).toBeFocused()
  await expect(el('permission-title')).toHaveText('Requested access')
  await expect(el('code')).toHaveValue('')
  await expect(el('remaining')).toHaveText(/^0[0-3]:[0-5]\d$/)
  await expect(el('deadline')).toContainText('Approve by')
  await visible('right-queue')
  await hidden('access')
  await fit()

  // The host approves a subset. No queue button or target becomes usable.
  await approve(['status','chat'])
  await visible('right-chat')
  await hidden('right-queue')
  await hidden('actions')
  await expect(el('pause')).toBeDisabled()
  await expect(el('running')).toHaveText('2')
  await expect(el('queued')).toHaveText('7')
  await expect(el('deadline')).toContainText('Expires at')
  await expect(el('remaining')).toHaveText(/^(?:29|30):[0-5]\d$/)
  await fit()
  await capture(page,'phone-granted')

  // A short viewport approximates an on-screen keyboard without OS interaction.
  await page.setViewportSize({width:320,height:330})
  await el('prompt').fill('   ')
  await el('send').click()
  await visible('prompt-error')
  await expect(el('prompt')).toBeFocused()
  await el('prompt').fill('Summarize the plan.')
  await key('Enter')
  await page.keyboard.insertText('Give two checks.')
  const prompt='Summarize the plan.\nGive two checks.'
  await expect(el('prompt')).toHaveValue(prompt)
  await hidden('prompt-error')
  await key('Tab')
  await expect(el('send')).toBeFocused()
  assert.ok(await el('send').evaluate(button=>{
    const rect=button.getBoundingClientRect()
    return button.matches(':focus-visible')&&rect.top>=0&&rect.bottom<=innerHeight+1
  }))
  assert.ok(!host.calls.includes('propose'))
  host.expect('chat',prompt)
  await key('Enter')
  await expect(el('history-title')).toBeFocused()
  await visible('single')
  await expect(el('send')).toBeDisabled()
  await expect(el('prompt')).toHaveValue('')
  await expect(el('messages')).toContainText('Awaiting PC approval')
  await fit()

  host.phase('running')
  await next()
  await expect(el('messages')).toContainText('Waiting for a reviewed reply')
  await expect(el('messages').locator('p')).toHaveCount(0)
  await expect(el('send')).toBeDisabled()
  const reply='Check the timings.\n<a href="https://outside.invalid/">Plain text only</a>'
  host.phase('done',reply)
  await next()
  await expect(el('messages').locator('p')).toHaveText(reply)
  await expect(el('messages').locator('a,img,script')).toHaveCount(0)
  await expect(el('send')).toBeEnabled()
  await page.setViewportSize({width:390,height:780})
  await page.emulateMedia({colorScheme:'light'})
  await fit()
  await capture(page,'phone-reply')

  // The old answer must remain concealed as the page resumes, until the
  // new host response arrives. That response revokes this device.
  await el('prompt').fill('Unsent fixture draft')
  await background(true)
  await hidden('access')
  host.next('revoked')
  host.suspendNextCheck()
  await background(false)
  await expect.poll(()=>host.pending).toBe(true)
  await visible('session')
  await hidden('access')
  await expect(el('messages')).toHaveText('')
  await expect(el('state')).toHaveText('Checking access…')
  host.resumeCheck()
  await expect(el('warning')).toContainText('access revoked')
  await blank()
  assert.ok(host.clean())

  // Queue-only authorization sends no target. Only a separate PC decision
  // can change the outcome. An explicit disconnect waits for an acknowledgement.
  await pair(['queue'])
  await approve(['queue'])
  await hidden('compose')
  await hidden('overview')
  await expect(el('send')).toBeDisabled()
  host.expect('pause')
  await el('pause').click()
  await expect(el('resume')).toBeDisabled()
  await expect(el('messages')).toContainText('Awaiting PC approval')
  host.phase('rejected')
  await next()
  await expect(el('messages')).toContainText('Declined on the PC')
  await el('disconnect').click()
  await expect(el('notice')).toContainText('PC confirmed')
  await blank()
  assert.ok(host.clean())
  const calls=host.calls.length
  await page.clock.fastForward(9000)
  assert.equal(host.calls.length,calls)

  // A redirect response must not be followed. Lost connectivity does not
  // extend a grant. Local expiry also erases an unsent draft while suspended.
  await pair(['chat'])
  await approve(['chat'],45)
  await expect(el('remaining')).toHaveClass(/urgent/)
  await el('prompt').fill('Temporary text')
  host.next('redirect')
  await next()
  await visible('retry')
  await hidden('access')
  await expect(el('warning')).toContainText('unreachable')
  await page.clock.fastForward(46000)
  await expect(el('warning')).toContainText('Time’s up')
  await blank()
  await expect.poll(()=>host.clean()).toBe(true)

  // A failed acknowledgement must never be reported as a completed host revoke.
  await pair(['status'])
  host.next('unconfirmed')
  await el('disconnect').click()
  await expect(el('notice')).toContainText('did not confirm')
  await expect(el('notice')).toContainText('Revoke this device')
  await blank()
  assert.ok(host.clean())
  assert.deepEqual(host.calls.filter(name=>name!=='state'),[
    'pair','propose','pair','propose','disconnect','pair','disconnect','pair','disconnect',
  ])
}

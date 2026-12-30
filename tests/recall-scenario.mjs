import {strict as assert} from 'node:assert'

// Runs only via isolated-ui.mjs with recallBridge and synthetic notes.
export async function recallScenario(page,expect,problems,capture) {
  const command = msg=>page.evaluate(msg=>window.__recallCommand(msg),msg)
  const report = ()=>page.evaluate(()=>window.__isolatedReport())
  const button = (area,name)=>area.getByRole('button',{name,exact:true})
  const control = key=>page.locator('[data-recall="'+key+'"]')
  const launch = control('open')
  const modal = page.locator('dialog[open]').last()
  const chat = page.locator('.composer textarea')
  const query = control('query')
  const index = control('settings')
  const search = control('search')
  const semantic = control('semantic')
  const hit = control('hit')
  const copy = control('copy')
  const team = page.locator('[data-parallel=dashboard]')
  const editor = team.locator('.parallel-editor')
  const roles = editor.locator('.parallel-roles li')
  const quote = 'Project excerpt. Use the quoted text only as reference material.\n'+
    JSON.stringify({title:'Pollinator notes',revision:3,quote:'/api <button>Not an action</button>\nFlowers, bees and butterflies.'})
  const initial='wildflowers', draft=initial+'\n\n'+quote
  const actions=[]
  let expectedDraft=initial
  const pending=kind=>expect.poll(async()=>(await report()).pending).toBe(kind)
  async function check() {
    await expect.poll(async()=>(await report()).actions).toEqual(actions)
    const s=await report()
    assert.deepEqual([...s.faults,...problems],[])
    assert.equal(s.waiting,null)
    assert.equal(s.foreignDraft,'unrelated question')
    assert.equal(s.draft,expectedDraft)
    assert.equal(s.messages,0)
    assert.equal(s.jobs,0)
    assert.equal(s.stored,3)
    assert.equal(s.offline,true)
    return s
  }
  async function act(kind,target,options={}) {
    await expect(target).toBeEnabled()
    await command({kind,...options})
    actions.push(kind)
    await target.click()
  }
  async function open(text=initial) {
    await launch.click()
    await expect(index).toBeVisible()
    await expect(modal.locator('.recall-scope')).toContainText('Garden project')
    await expect(query).toHaveValue(text.replace(/[\r\n]/g,''))
    await expect(search).toBeEnabled()
  }
  async function close() {
    await modal.locator('header > button').click()
    await expect(modal).toHaveCount(0)
  }
  async function find(text=initial,meaning=true,late=false) {
    await act('find',search,{query:text,semantic:meaning,mode:late?'late':'now'})
    if(late) return pending('find')
    await expect(hit).toHaveCount(1)
    await expect(hit).toContainText('Pollinator notes')
    await expect(hit).toContainText(meaning?'Similar meaning':'Keyword match')
    await expect(hit.locator('blockquote')).toContainText('/api <button>Not an action</button>')
    await expect(hit.locator('blockquote button')).toHaveCount(0)
    await expect(modal).not.toContainText(/EXCLUDED-MARKER|ARCHIVED-MARKER|OTHER-MARKER/)
    assert.deepEqual((await check()).last,{query:text,semantic:meaning})
  }
  async function fit(width) {
    await page.setViewportSize({width,height:820})
    const errors=await modal.evaluate(async root=>{
      await document.fonts.ready
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      return [root,...root.querySelectorAll('.recall-body,.recall-hit,.recall-query,.recall-settings,.recall-line')]
        .filter(el=>el.clientWidth>0 && el.scrollWidth>el.clientWidth+1).map(el=>el.className || el.tagName)
    })
    assert.deepEqual(errors,[],'Recall overflow at '+width+'px')
  }
  const contexts=()=>roles.evaluateAll(rows=>rows.map(li=>li.querySelector('textarea').value))

  // Without E5, keyword search still works. Nothing is downloaded or run.
  await expect(chat).toHaveValue(initial)
  await open()
  await expect(semantic).toHaveCount(0)
  await index.locator('summary').first().click()
  await expect(control('download')).toBeDisabled()
  await expect(control('import')).toBeEnabled()
  await query.fill('é'.repeat(221))
  await expect(search).toBeDisabled()
  await expect(query).toHaveAttribute('aria-invalid','true')
  await query.fill(initial)
  await find(initial,false)
  await expect(chat).toHaveValue(initial)
  await expect(copy).toBeEnabled()

  // Simulate an existing local package. Stop during the second batch,
  // then resume exactly from the first committed range.
  await command('install')
  await button(modal,'Refresh').click()
  await expect(hit).toHaveCount(0)
  await expect(control('download')).toHaveCount(0)
  const days=index.getByRole('combobox',{name:'Keep new entries for'})
  await days.selectOption('7')
  await act('index',control('index'),{mode:'interrupt'})
  await pending('index')
  await expect(search).toBeDisabled()
  actions.push('cancel-index')
  await control('stop').click()
  await expect(modal).toContainText('Local search stopped.')
  await expect(control('index')).toBeEnabled()
  assert.equal((await check()).entryCount,1)
  await act('index',control('index'),{mode:'resume'})
  await expect(semantic).toBeChecked()
  await expect(index).toContainText('Index up to date')
  assert.equal((await check()).entryCount,2)
  await index.locator('summary').first().click()

  // An operation that returns after Stop must not resurrect its results.
  await find(initial,true,true)
  actions.push('cancel-find')
  await control('stop').click()
  await pending(null)
  await expect(search).toBeEnabled()
  await expect(hit).toHaveCount(0)
  await find()
  await semantic.uncheck()
  await expect(hit).toHaveCount(0)
  await find(initial,false)
  await semantic.check()
  await find()
  await fit(430)
  await capture(page,'recall-compact')
  await fit(1440)
  await capture(page,'recall-chat')

  // The host re-reads the source. A changed or excluded note cannot be
  // copied, even though its passage had been visible before the click.
  await act('take',copy,{mode:'changed'})
  await expect(control('error')).toContainText('note or project changed')
  await expect(chat).toHaveValue(initial)
  await query.fill('meadow')
  await find('meadow')
  await act('take',copy,{mode:'exclude'})
  await expect(control('error')).toContainText('note or project changed')
  await expect(hit).toHaveCount(0)
  await expect(query).toHaveCount(0)
  await expect(modal).toContainText('no active notes')
  await expect(chat).toHaveValue(initial)
  assert.equal((await check()).excluded,true)
  await close()
  await command('restore-note')
  await open()

  // A project switch cancels the exact old operation, even when the host
  // races the cancellation and returns the previous project's results.
  await find(initial,true,true)
  actions.push('cancel-find')
  await command('other')
  await expect(modal).toHaveCount(0)
  await expect(chat).toHaveValue('unrelated question')
  await expect(hit).toHaveCount(0)
  await pending(null)
  await check()
  await command('original')
  await expect(chat).toHaveValue(initial)

  // A late passage is not inserted after a service change. Neither a cloud
  // provider nor an unmanaged loopback endpoint can open project memory.
  await open()
  await find()
  await act('take',copy,{mode:'late'})
  await pending('take')
  await command('cloud')
  await expect(modal).toHaveCount(0)
  await expect(launch).toHaveCount(0)
  await command('release')
  await expect(chat).toHaveValue(initial)
  await command('manual')
  await expect(page.locator('.connection-tag')).toContainText('This message and attachments only')
  await expect(launch).toHaveCount(0)
  await command('managed')
  await open()
  await find()
  await act('take',copy,{mode:'chat'})
  actions.push('draft')
  expectedDraft=draft
  await expect(modal).toHaveCount(0)
  await expect(chat).toHaveValue(draft)
  await check()
  // The note was copied to a managed chat. If a manual endpoint takes its
  // place during preparation, never forward the quote or consume the draft.
  await act('preview',button(page.locator('.composer'),'Send'))
  await pending('preview')
  await command('manual')
  await expect(page.locator('.connection-tag')).toContainText('This message and attachments only')
  await command('release')
  await expect(chat).toHaveJSProperty('readOnly',false)
  await expect(modal).toHaveCount(0)
  await expect(chat).toHaveValue(draft)
  await check()
  await command('managed')

  // Only confirming the second step can clear an index. Prior user copies
  // stay in the draft and the same project can still be searched by keyword.
  await open(draft)
  await index.locator('summary').first().click()
  await control('clear').click()
  await button(index,'Cancel').click()
  assert.equal((await check()).entryCount,2)
  await control('clear').click()
  await act('clear',control('confirm-clear'))
  await expect(semantic).toHaveCount(0)
  await expect(index.locator('[data-recall=clear]')).toHaveCount(0)
  assert.equal((await check()).entryCount,0)
  await query.fill(initial)
  await find(initial,false)
  await close()
  await expect(chat).toHaveValue(draft)

  // An installed E5 model is shared across features. The user must choose
  // a recipient before even a local passage can change a role's context.
  await command('restore-note')
  await page.locator('button[data-view=agents]').click()
  await button(page.locator('.view-agents .tabs'),'Parallel team').click()
  await expect(roles).toHaveCount(6)
  const goal='Compare two wildflower gardens'
  await editor.getByRole('textbox',{name:'Shared goal'}).fill(goal)
  const recipient=modal.getByRole('combobox',{name:'Quote recipient'})
  const before=await contexts()
  await open(goal)
  await find(goal)
  await expect(copy).toBeDisabled()
  await recipient.selectOption('1')
  await capture(page,'recall-team')
  await act('take',copy,{mode:'role'})
  await expect(modal).toHaveCount(0)
  const append=text=>text ? text+'\n\n'+quote : quote
  const one=before.map((text,i)=>i===1?append(text):text)
  assert.deepEqual(await contexts(),one)

  // A full role must reject an everyone-copy atomically, not just truncate
  // that member after changing all earlier roles.
  const finalRole=roles.last().locator('textarea')
  await finalRole.fill('x'.repeat(7990))
  const full=await contexts()
  await open(goal)
  await find(goal)
  await recipient.selectOption('all')
  await act('take',copy,{mode:'role'})
  await expect(control('error')).toContainText('quote won’t fit')
  assert.deepEqual(await contexts(),full)
  await close()
  await finalRole.fill(one.at(-1))
  await open(goal)
  await find(goal)
  await recipient.selectOption('all')
  await act('take',copy,{mode:'role'})
  await expect(modal).toHaveCount(0)
  const all=one.map(append)
  assert.deepEqual(await contexts(),all)

  // Verify the visible local plan, then revoke the review by switching to
  // an online provider. No parallel.start or chat.send request is permitted.
  const agents=await roles.evaluateAll(rows=>rows.map(li=>({
    role:li.querySelector('input').value,context:li.querySelector('textarea').value,
  })))
  await act('review',team.locator('[data-parallel=review]'),{goal,agents})
  const review=team.locator('.parallel-review')
  await expect(review).toContainText('Local preview')
  await expect(review.locator('pre')).toHaveCount(6)
  const prompts=await review.locator('pre').allTextContents()
  assert.deepEqual(prompts,agents.map(a=>a.role+'\n'+goal+'\n'+a.context))
  await expect(review.locator('[data-parallel=start]')).toBeEnabled()
  assert.equal((await check()).review,true)
  actions.push('discard')
  await command('cloud')
  await expect(review).toHaveCount(0)
  await expect(launch).toHaveCount(0)
  await expect(team.locator('[data-parallel=start]')).toHaveCount(0)
  assert.equal((await check()).review,false)

  // A pending copy cannot cross an emergency pause. This is intentionally
  // a late success from the mock service, not an already-rejected request.
  await command('managed')
  await expect(roles).toHaveCount(6)
  assert.deepEqual(await contexts(),all)
  await open(goal)
  await find(goal)
  await recipient.selectOption('0')
  await act('take',copy,{mode:'late'})
  await pending('take')
  await command('pause')
  await expect(modal).toHaveCount(0)
  await expect(editor).toHaveCount(0)
  await command('release')
  await command('resume')
  await expect(roles).toHaveCount(6)
  assert.deepEqual(await contexts(),all)
  assert.equal((await check()).pending,null)
}

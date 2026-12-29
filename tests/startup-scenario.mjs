import {strict as assert} from 'node:assert'
import {navigateTo} from './hud-navigation.mjs'

// Hold the actual route module while the app shell remains interactive.
// Only the synthetic bridge receives the job and the shortcut commands.
async function delayedViews(page,expect) {
  await page.reload({waitUntil:'domcontentloaded'})
  await expect(page.locator('.easy-home .goal')).toBeVisible()
  await page.evaluate(()=>{
    if(typeof window.__isolatedReport!=='function')throw Error('Missing isolated bridge')
    const bridge=window.__TAURI_INTERNALS__,invoke=bridge.invoke
    const calls=[],id='synthetic-reply'
    window.__startupCommands=()=>calls.slice()
    bridge.invoke=async function(op,payload){
      if(op==='call'&&payload?.method==='job.action'&&payload.args?.id===id&&payload.args.action==='cancel'){
        calls.push('cancel')
        return null
      }
      if(op==='call'&&payload?.method==='global'&&payload.args?.action==='stop'){
        calls.push('stop')
        return null
      }
      const state=await invoke.call(bridge,op,payload)
      if(op==='call'&&payload?.method==='snapshot'){
        state.chats[0].draft='Bozza da conservare'
        state.messages=[{id,role:'assistant',seq:1,status:'streaming',text:'In corso',meta:{},created:Date.now()}]
        state.jobs.push({id,kind:'chat',status:'running',title:'Risposta',created:Date.now(),modified:Date.now(),
          priority:0,attempt:1,spec:{settings:state.settings,message:id},result:{}})
      }
      return state
    }
  })
  await page.locator('.topbar .mode-switch').getByRole('button',{name:'Avanzata',exact:true}).click()
  await expect(page.locator('.hud-shell')).toHaveAttribute('data-mode','hard')
  const commands=()=>page.evaluate(()=>window.__startupCommands())
  const origin=new URL(page.url()).origin
  const checks=[]
  for(const [view,chunk,ready] of [['chat','Chat','.composer textarea'],['settings','Preferences','.prefsbody']]){
    let release
    const gate=new Promise(resolve=>{release=resolve})
    await page.context().route(url=>url.origin===origin&&url.pathname.startsWith('/assets/'+chunk+'-')&&url.pathname.endsWith('.js'),
      async route=>{await gate;await route.fallback()},{times:1})
    try {
      await navigateTo(page,view)
      const loading=page.locator('main.content > .splash')
      await expect(loading).toBeVisible()
      for(const size of [{width:390,height:720},{width:1440,height:900}]){
        await page.setViewportSize(size)
        await expect(page.locator('.hud-shell')).toHaveAttribute('data-hud-layout',size.width===390?'drawer':'expanded')
        const fit=await loading.evaluate(async el=>{
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
          const doc=document.documentElement
          return {extra:Math.max(doc.scrollHeight-doc.clientHeight,doc.scrollWidth-doc.clientWidth),
            status:el.getAttribute('role')}
        })
        if(view==='chat')await page.keyboard.press('Escape')
        checks.push({view,width:size.width,...fit,commands:await commands()})
      }
      if(view==='settings')await page.keyboard.press('Control+Shift+x')
    } finally {release()}
    console.log('Pending view checks',JSON.stringify(checks.filter(row=>row.view===view)))
    await expect(page.locator(ready)).toBeVisible()
    if(view==='chat'){
      await expect(page.locator(ready)).toHaveValue('Bozza da conservare')
      await expect(page.locator('.conversation .stream')).toBeVisible()
      await page.keyboard.press('Escape')
    }
  }
  for(const check of checks){
    assert.deepEqual(check.commands,check.view==='chat'?[]:['cancel'],'Escape can only cancel from an open chat')
    assert.ok(check.extra<=1,'Loading caused document overflow at '+check.width+'px in '+check.view)
    assert.equal(check.status,'status')
  }
  assert.deepEqual(await commands(),['cancel','stop'])
  console.log('PASS delayed Chat and Settings, preserved draft, visible-chat Escape and global stop')
}

// Read actual local resource requests. This catches an eager import through
// a shared dialog even if the corresponding route still uses React.lazy().
export async function startupScenario(page,expect,problems) {
  const railHome = page.locator('.hud-shell > nav.hud-rail [data-view="home"]')
  const goal = page.locator('.easy-home .goal')
  const scripts = () => page.evaluate(() => performance.getEntriesByType('resource')
    .filter(row=>new URL(row.name).pathname.endsWith('.js'))
    .map(row=>({name:new URL(row.name).pathname,bytes:row.decodedBodySize})))
  await expect(goal).toBeVisible()
  await page.evaluate(()=>document.fonts.ready)
  const before=await railHome.boundingBox()
  const home=await scripts()
  assert.ok(home.length>0)
  console.log('Home JS bytes',home.reduce((sum,res)=>sum+res.bytes,0))
  // Searching should not require the note editor. Agents renders Markdown
  // but should not pull in the complete chat workspace for that reason.
  const routes=[['search','.library-search input'],['agents','.agent-nav'],
    ['chat','.composer'],['spaces','.space-list'],['library','.editorContent .cm-editor']]
  for(const [view,selector] of routes){
    const previous=await scripts()
    await navigateTo(page,view)
    await expect(page.locator('.view-'+view+' '+selector)).toBeVisible()
    const extra=(await scripts()).filter(x=>!previous.some(r=>r.name===x.name))
    assert.ok(extra.length>0,view+' must first load on demand')
    assert.deepEqual(await railHome.boundingBox(),before,'Keep the navigation rail in place')
    console.log(view+' JS bytes on first visit',extra.reduce((sum,res)=>sum+res.bytes,0))
    if(view==='search'){
      const input=page.locator('.library-search input')
      await expect(input).toBeFocused()
      // 252 UTF-8 bytes must be rejected before issuing a search.
      await input.fill('è'.repeat(126))
      await expect(page.locator('.library-search [role=alert]')).toBeVisible()
      await input.clear()
      await expect(page.locator('.library-search [role=alert]')).toHaveCount(0)
    }
  }
  await navigateTo(page,'home')
  await expect(goal).toBeVisible()
  const loaded=await scripts()
  for(const [view,selector] of routes){
    await navigateTo(page,view)
    await expect(page.locator('.view-'+view+' '+selector)).toBeVisible()
  }
  assert.deepEqual(await scripts(),loaded,'Revisiting a screen should reuse its loaded modules')
  assert.deepEqual([...problems,...await page.evaluate(()=>window.__isolatedReport().faults)],[])
  console.log('PASS offline Home, first opening and reuse of Search, Agents, Chat, Spaces and Notes')
  await delayedViews(page,expect)
  assert.deepEqual([...problems,...await page.evaluate(()=>window.__isolatedReport().faults)],[])
}

// Explicit, serial test entry point. No Playwright Test runner, webServer or workers.
// Start only under a supervised, resource-limited Windows job from the repository root.
import { mkdir, realpath, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'
import { isolatedBridge } from './isolated-bridge.mjs'
import { assistantToolsBridge, assistantToolsFixture } from './assistant-tools-bridge.mjs'
import { assistantToolsScenario } from './assistant-tools-scenario.mjs'
import { organizeScenario } from './organize-scenario.mjs'
import {welcomeHelp,profileHelp,drawerHelp} from './help-focus.mjs'
import {navButton} from './hud-navigation.mjs'
import { reviewCoordinatorDraft } from './draft-review.mjs'
import { coordinatorRunScenario } from './coordinator-run.mjs'
import { coordinatorRunBridge } from './coordinator-run-bridge.mjs'
import { coordinatorScenario } from './coordinator-scenario.mjs'
import { lightLaunchScenario } from './light-launch-scenario.mjs'
import { contextBridge } from './context-bridge.mjs'
import { contextScenario, fixture } from './context-scenario.mjs'
import { notesScenario } from './notes-scenario.mjs'
import { secondaryScenario } from './secondary-scenario.mjs'
import { dailyScenario } from './daily-scenario.mjs'
import { desktopBridge } from './desktop-bridge.mjs'
import { desktopScenario } from './desktop-scenario.mjs'
import { graphiteScenario } from './graphite-scenario.mjs'
import { parametersScenario } from './parameters-scenario.mjs'
import { railAlignmentScenario } from './rail-alignment-scenario.mjs'
import { visionScenario } from './vision-scenario.mjs'
import { flowBridge } from './flow-bridge.mjs'
import { flowScenario } from './flow-scenario.mjs'
import { recoveryBridge } from './recovery-bridge.mjs'
import { recoveryScenario } from './recovery-scenario.mjs'
import { parallelteamBridge } from './parallelteam-bridge.mjs'
import { connectionGuideBridge } from './connection-guide-bridge.mjs'
import { connectionGuideScenario } from './connection-guide-scenario.mjs'
import { screensBridge } from './screens-bridge.mjs'
import { screensScenario } from './screens-scenario.mjs'
import { libraryViewBridge } from './library-view-bridge.mjs'
import { libraryViewScenario } from './library-view-scenario.mjs'
import { recallBridge } from './recall-bridge.mjs'
import { recallScenario } from './recall-scenario.mjs'
import { historyViewBridge } from './history-view-bridge.mjs'
import { historyViewScenario } from './history-view-scenario.mjs'
import { parallelteamScenario } from './parallelteam-scenario.mjs'
import { managedMediaBridge } from './managed-media-bridge.mjs'
import { managedMediaScenario } from './managed-media-scenario.mjs'
import { nocachecksBridge } from './nocachecks-bridge.mjs'
import { nocaScreensBridge } from './noca-screens-bridge.mjs'
import { nocaScreensScenario } from './noca-screens-scenario.mjs'
import { nocachecksScenario } from './nocachecks-scenario.mjs'
import { managedBridge } from './managed-bridge.mjs'
import { managedScenario } from './managed-scenario.mjs'
import { teamusageBridge } from './teamusage-bridge.mjs'
import { teamusageScenario } from './teamusage-scenario.mjs'
import { benchguideBridge } from './benchguide-bridge.mjs'
import { benchguideFixture, benchguideScenario } from './benchguide-scenario.mjs'
import { chatLayoutScenario } from './chat-layout-scenario.mjs'
import { chatCodeFixture, chatCodeScenario } from './chat-code-scenario.mjs'
import { paletteFixture, paletteScenario } from './palette-scenario.mjs'
import { layoutFixture } from './chat-layout-bridge.mjs'
import { rowfitBridge } from './rowfit-bridge.mjs'
import { rowfitScenario } from './rowfit-scenario.mjs'
import { shortcutsBridge } from './shortcuts-bridge.mjs'
import { shortcutsScenario } from './shortcuts-scenario.mjs'
import { chatDraftScenario } from './chat-draft-scenario.mjs'
import { engineguideBridge } from './engineguide-bridge.mjs'
import { voiceBridge } from './voice-bridge.mjs'
import { chatVoiceBridge } from './chat-voice-bridge.mjs'
import { chatVoiceScenario } from './chat-voice-scenario.mjs'
import { voiceKitBridge } from './voice-kit-bridge.mjs'
import { voiceKitScenario } from './voice-kit-scenario.mjs'
import { voiceScenario } from './voice-scenario.mjs'
import { phoneBridge, phoneOrigin } from './phone-bridge.mjs'
import { phoneScenario } from './phone-scenario.mjs'
import { mcpguideBridge } from './mcpguide-bridge.mjs'
import { mcpguideScenario } from './mcpguide-scenario.mjs'
import { engineguideFixture, engineguideScenario } from './engineguide-scenario.mjs'
import { basaltProgressScenario } from './basalt-progress-scenario.mjs'
import { basaltReturnScenario } from './basalt-return-scenario.mjs'
import { libraryTagsBridge } from './librarytags-bridge.mjs'
import { libraryTagsScenario } from './librarytags-scenario.mjs'
import { activityBridge } from './activity-bridge.mjs'
import { activityFixture, activityScenario } from './activity-scenario.mjs'
import { vaultBridge } from './vault-bridge.mjs'
import { vaultFixture, vaultScenario } from './vault-scenario.mjs'
import { cloudBridge } from './cloud-bridge.mjs'
import { cloudFixture, cloudScenario } from './cloud-scenario.mjs'
import { pressureBridge } from './pressure-bridge.mjs'
import { pressureScenario } from './pressure-scenario.mjs'
import { systemMetricsScenario } from './system-metrics-scenario.mjs'
import { homeCompositionScenario } from './home-composition-scenario.mjs'
import { startupScenario } from './startup-scenario.mjs'
import { localeAssetsScenario } from './locale-assets-scenario.mjs'
import { chatReadingScenario, chatReadingFixture } from './chat-reading-scenario.mjs'
import { chatResumeScenario, chatResumeFixture } from './chat-resume-scenario.mjs'
import { chatFindScenario, chatFindFixture } from './chat-find-scenario.mjs'
import { chatProjectSearchScenario, projectLookupFixture } from './chat-project-search-scenario.mjs'

const origin = 'http://127.0.0.1:45454'
const ids = Object.fromEntries([
  'project','chat','newChat','alpha','beta','oldRun','oldJob','lastJob','newRun','newJob','agentJob',
].map((key,i) => [key,(i+1).toString(16).padStart(32,'0')]))
const words = {
  api:'Fixture API',chat:'Una bozza di chat locale senza invio.',
  oldTitle:'Verifica precedente',oldGoal:'Archivio precedente',oldOutput:'Evidenza del primo passo precedente',
  newGoal:'Esecuzione recente separata',newOutput:'Evidenza recente',
  agentTitle:'Appunti della squadra',agentOutput:'Due appunti sintetici\nVerificare il titolo.',
}
const mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml',
  '.woff2':'font/woff2','.woff':'font/woff','.png':'image/png','.webp':'image/webp'}
const policy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:", "img-src 'self' data: blob:", "connect-src 'none'",
  "frame-src 'none'", "worker-src 'none'", "form-action 'none'", "base-uri 'none'",
].join('; ')

async function intercept(context,dist,problems) {
  // Synthetic origin only. Never continue, proxy, fetch or listen on a local port.
  await context.route('**/*',async route=>{
    const req = route.request()
    const {origin:host,pathname,search} = new URL(req.url())
    try {
      if (host !== origin || req.method() !== 'GET' || search) throw Error()
      if (pathname === '/favicon.ico') return await route.fulfill({status:204})
      const doc = pathname === '/'
      if (!doc && !/^\/assets\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(js|css|woff2?|svg|png|webp)$/.test(pathname)) throw Error()
      if (doc !== (req.resourceType() === 'document')) throw Error()
      const target = resolve(dist,doc ? 'index.html' : pathname.slice(1))
      const disk = await realpath(target)
      if (disk !== target || !disk.startsWith(dist + sep)) throw Error()
      const entry = await stat(disk)
      if (!entry.isFile() || entry.size > 12*1024*1024) throw Error()
      await route.fulfill({path:disk,contentType:mime[extname(disk)],headers:{
        'Content-Security-Policy':policy,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      }})
    } catch {
      problems.push('Blocked resource ' + req.resourceType())
      await route.abort('blockedbyclient').catch(()=>{})
    }
  })
  await context.routeWebSocket(/.*/,socket=>{
    problems.push('Blocked WebSocket')
    return socket.close()
  })
  await context.setOffline(true)
}

// A named output keeps parallel work on independent synthetic UI builds
// from overwriting the regular release bundle or one another's screenshots.
function outputRoot() {
  const name=process.env.EDEN_TEST_OUTPUT
  if(!name)return resolve('.')
  if(!/^qa-[a-z0-9-]{1,24}\/[a-z][a-z0-9-]{0,29}$/.test(name))throw Error('Invalid UI build name')
  return resolve('.local',name)
}
async function capture(page,name) {
  if(process.env.EDEN_CAPTURE_FIXTURES!=='1')return
  const root=process.env.EDEN_TEST_OUTPUT?resolve(outputRoot(),'images'):resolve('.local','qa','ui-fixtures')
  await mkdir(root,{recursive:true})
  if ((await realpath(root))!==root || !/^[a-z0-9-]+$/.test(name)) throw Error('Expected local fixture storage')
  await page.screenshot({path:resolve(root,name+'.png'),animations:'disabled',timeout:8500})
}
async function checkFit(page,expect,width,height,first) {
  await page.setViewportSize({width,height})
  const layout=width<820?'drawer':width<1110?'icons':'expanded'
  if(!first)await expect(page.locator('.hud-shell')).toHaveAttribute('data-hud-layout',layout)
  await page.evaluate(async()=>{ await document.fonts.ready; await new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f))) })
  const info=await page.evaluate(()=>{
    const shell=document.querySelector('.shell')?.getBoundingClientRect()
    const active=document.querySelector('dialog[open]')
    const root=document.documentElement
    const box=active?.getBoundingClientRect()
    const top=document.querySelector('.topbar')?.getBoundingClientRect()
    const nav=document.querySelector('.hud-shell > nav.hud-rail')
    return {extra:root.scrollWidth-root.clientWidth, gap:root.clientWidth-(shell?.width||0),left:shell?.x,
      dialogLeft:box?.x,dialogRight:box?.right,top:top?.width,client:root.clientWidth,
      navExtra:nav ? nav.scrollWidth-nav.clientWidth : 0}
  })
  const why=width+' px '+JSON.stringify(info)
  assert.ok(info.extra<=1,why)
  if(first)assert.ok(info.dialogLeft>=-1 && info.dialogRight<=width+1,why)
  else {
    assert.ok(Math.abs(info.gap)<=1 && Math.abs(info.left)<=1 && Math.abs(info.top-info.client)<=1 && info.navExtra<=1,why)
    await expect(page.locator('.goal')).toBeVisible()
    const rail=page.locator('.hud-shell > nav.hud-rail')
    if(layout==='drawer'){
      await expect(rail).toHaveCount(0)
      await expect(page.locator('[data-hud-toggle]')).toBeVisible()
    }else{
      await expect(rail).toHaveAttribute('data-compact',String(layout==='icons'))
      await expect(rail.locator('[data-view=home]')).toHaveAttribute('aria-current','page')
      await expect(rail.locator('[data-view=downloads]')).toBeVisible()
    }
  }
  console.log('PASS Fit',why)
}

async function homeNavigation(page,expect,drawerMode) {
  const toggle=page.locator('[data-hud-toggle]')
  const rail=page.getByRole('navigation',{name:'Sezioni',exact:true})
  const direct=['home','chat','spaces','studio','automations','agents','hub','components','noca','downloads','settings']
  if(drawerMode){
    await expect(toggle).toHaveAttribute('aria-expanded','false')
    await toggle.press('Enter')
    await expect(rail).toHaveAttribute('data-drawer','true')
  }
  await expect(toggle).toHaveAttribute('aria-expanded','true')
  const links=rail.locator('button[data-view]:visible')
  await expect(links).toHaveCount(direct.length)
  assert.deepEqual(await links.evaluateAll(items=>items.map(item=>item.dataset.view)),direct)
  await expect(rail.locator('[aria-current=page]')).toHaveAttribute('data-view','home')
  const tools=rail.locator('[data-hud-tools]')
  await expect(tools).toBeVisible()
  await expect(tools).toHaveAccessibleName('Strumenti')
  if(drawerMode){
    await expect(rail.locator('.mode-switch [aria-pressed=true]')).toHaveText(drawerMode)
    const downloads=rail.locator('[data-view=downloads]')
    await downloads.scrollIntoViewIfNeeded()
    await expect(downloads).toBeInViewport()
    if(drawerMode==='Essenziale'){
      await tools.press('Enter')
      await expect(page.getByRole('dialog',{name:'Sezioni',exact:true})).toHaveCount(0)
      const directory=page.getByRole('dialog',{name:'Strumenti',exact:true})
      await expect(directory.getByRole('textbox',{name:'Cerca strumenti'})).toBeFocused()
    }
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await expect(toggle).toHaveAttribute('aria-expanded','false')
    await expect(toggle).toBeFocused()
    const question=page.locator('.easy-home .goal textarea')
    await question.focus()
    await page.keyboard.press('Control+Shift+b')
    await expect(rail).toHaveAttribute('data-drawer','true')
    await page.keyboard.press('Control+Shift+b')
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await expect(question).toBeFocused()
  }
}

async function toolsDirectory(page,expect) {
  const rail=page.locator('.hud-shell > nav.hud-rail')
  const toggle=page.locator('[data-hud-toggle]')
  await toggle.click()
  await expect(rail).toHaveAttribute('data-compact','true')
  await expect(toggle).toHaveAttribute('aria-expanded','false')
  await expect(rail.locator('[data-view=studio] > span')).toBeHidden()
  await expect(rail.locator('[data-view=studio]')).toHaveAccessibleName('Studio creativo')
  await toggle.click()
  await expect(rail.locator('[data-view=studio] > span')).toBeVisible()
  const tools=rail.locator('[data-hud-tools]')
  await tools.click()
  const directory=page.getByRole('dialog',{name:'Strumenti',exact:true})
  await expect(directory.getByRole('textbox',{name:'Cerca strumenti'})).toBeFocused()
  const tabs=directory.locator('.hud-directory-tabs')
  const groups=[
    ['Note e ricerca',['library','search','research','graph','canvas','reports']],
    ['Agenti e strumenti',['noca','desktop','voice','live','nodes','extensions']],
    ['Modelli e servizi',['connections','bench','arena','map']],
    ['Sistema',['system','storage','backup','remote']],
  ]
  await expect(tabs.locator('button:visible')).toHaveCount(groups.length)
  for(const [name,views] of groups){
    const tab=tabs.getByRole('button',{name,exact:true})
    if(name!=='Note e ricerca')await tab.click()
    await expect(tab).toHaveAttribute('aria-pressed','true')
    const results=directory.locator('.hud-directory-results button[data-view]:visible')
    await expect(results).toHaveCount(views.length)
    assert.deepEqual(await results.evaluateAll(items=>items.map(item=>item.dataset.view)),views)
  }
  // Direct destinations are searchable even with the navigation rail reduced.
  // Looking for an action must not run it or duplicate a destination.
  const finder=directory.getByRole('textbox',{name:'Cerca strumenti',exact:true})
  const layout=await page.locator('.hud-shell').getAttribute('data-hud-layout')
  await finder.press('Control+Shift+b')
  await expect(finder).toBeFocused()
  assert.equal(await page.locator('.hud-shell').getAttribute('data-hud-layout'),layout)
  const matches=directory.locator('.hud-directory-results button[data-view]')
  for(const [text,view] of [
    ['Modelli installati','hub'],['Cambia sfondo','settings'],['Elimina chat','chat'],
    ['Nascondi agente','agents'],['Basalt','connections'],['NVIDIA NOCA','noca'],
    ['Studio creativo','studio'],['Download','downloads'],['backup','backup'],
  ]){
    await finder.fill(text)
    await expect(matches.first()).toHaveAttribute('data-view',view)
    await expect(directory.locator('.hud-directory-results [data-view="'+view+'"]')).toHaveCount(1)
    await expect(page.locator('dialog[open]')).toHaveCount(1)
  }
  await finder.fill('—nessuna-corrispondenza—')
  await expect(matches).toHaveCount(0)
  await finder.press('Enter')
  await expect(directory).toBeVisible()
  await finder.fill('')
  await expect(tabs.locator('[aria-pressed=true]')).toHaveText('Sistema')
  await capture(page,'home-tools')
  await page.keyboard.press('Escape')
  await expect(directory).toHaveCount(0)
  await expect(tools).toBeFocused()
}

async function welcome(page,expect,problems) {
  const panel=page.locator('.intro-shell dialog[open]')
  await expect(panel).toBeVisible()
  const choices=panel.locator('.languagegrid button')
  await expect(choices).toHaveCount(5)
  await expect(panel.locator('.languagegrid [lang=en]')).toHaveAttribute('aria-pressed','true')
  await expect(panel.locator('.languagegrid button svg:first-child')).toHaveCount(5)
  await welcomeHelp(page,expect)
  await checkFit(page,expect,1200,820,true)
  await capture(page,'language')
  await panel.locator('.languagegrid [lang=it]').click()
  await expect(panel.locator('.languagegrid [lang=it]')).toHaveAttribute('aria-pressed','true')
  await panel.getByRole('button',{name:'Chiaro',exact:true}).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
  await panel.getByRole('button',{name:'Continua',exact:true}).click()
  const shortcuts=panel.locator('.onboarding-shortcuts')
  await expect(shortcuts.locator('button:visible')).toHaveCount(4)
  for(const name of ['Scegli modello','Importa GGUF','Collega API','Dettatura e lettura']){
    await expect(shortcuts.getByRole('button',{name,exact:true})).toBeVisible()
  }
  await capture(page,'welcome')
  await checkFit(page,expect,520,680,true)
  // Hold a mode change. Finish must wait for the new profile before saving the name.
  const modes=panel.getByRole('group',{name:'Modalità interfaccia',exact:true})
  const advanced=modes.getByRole('button',{name:'Avanzata',exact:true})
  const simple=modes.getByRole('button',{name:'Essenziale',exact:true})
  await advanced.click()
  await expect(advanced).toHaveAttribute('aria-pressed','true')
  await expect(simple).toBeEnabled()
  const writes=()=>page.evaluate(()=>window.__isolatedReport().calls
    .map(c=>c.method).filter(method=>['profile','preferences'].includes(method)))
  const before=await writes()
  await page.evaluate(()=>window.__introSave.hold())
  await simple.click()
  await page.waitForFunction(()=>window.__isolatedReport().pendingProfile)
  await panel.getByRole('button',{name:'Descrivi il tuo obiettivo',exact:true}).click()
  assert.deepEqual(await writes(),before)
  await expect(panel).toBeVisible()
  await page.evaluate(()=>window.__introSave.release())
  await expect(page.locator('.easy-home .goal textarea')).toBeFocused()
  await expect(page.locator('.intro-shell')).toHaveCount(0)
  await expect(page.locator('.shell')).toHaveAttribute('data-mode','easy')
  assert.deepEqual(await writes(),[...before,'profile','profile','preferences'])
  for(const [w,h] of [[360,620],[520,680],[580,700],[750,680],[819,740],[820,740],[950,670],[1109,760],[1110,760],[1440,900],[3200,1720]]){
    await checkFit(page,expect,w,h,false)
    if(w===360)await homeNavigation(page,expect,'Essenziale')
    if([520,950,1440].includes(w))await capture(page,'ready-'+w)
  }
  await page.setViewportSize({width:1440,height:900})
  await homeNavigation(page,expect)
  await toolsDirectory(page,expect)
  await profileHelp(page,expect)
  await page.locator('.topbar .mode-switch').getByRole('button',{name:'Avanzata',exact:true}).click()
  await expect(page.locator('.shell')).toHaveAttribute('data-mode','hard')
  await homeNavigation(page,expect)
  for(const [w,h] of [[3200,1720],[1440,900],[1200,820],[1080,670],[820,670],[720,670],[360,620]]){
    await checkFit(page,expect,w,h,false)
    if(w===820)await page.locator('.hud-shell > nav.hud-rail [data-view=spaces]').focus()
    if(w===720)await expect(page.locator('[data-hud-toggle]')).toBeFocused()
    if(w!==3200)await capture(page,'advanced-'+w)
  }
  await homeNavigation(page,expect,'Avanzata')
  await drawerHelp(page,expect)
  const report=await page.evaluate(()=>window.__isolatedReport())
  assert.deepEqual([...report.faults,...problems],[])
  assert.equal(report.calls.filter(x=>x.method==='preferences').length,1)
  assert.equal(report.api,false)
  console.log('PASS English first launch, flags, Italian, light mode, goal and resize with no model or external calls')
}

async function scenario(page,expect,problems) {
  const button = (root,name) => root.getByRole('button',{name,exact:true})
  const combo = (root,name) => root.getByRole('combobox',{name,exact:true})
  const view = name => page.locator('.shell.view-' + name)
  const report = () => page.evaluate(()=>window.__isolatedReport())
  const goal = page.locator('.goal')
  const history = page.locator('.rt-history')
  const modeSwitch = page.locator('.topbar .mode-switch')
  const api = page.locator('.topbar .hud-source')
  async function check(label) {
    const data = await report()
    assert.deepEqual([...problems,...data.faults],[])
    assert.equal(data.api,true)
    await expect(api).toHaveText(words.api)
    console.log('PASS ' + label)
    return data.calls
  }
  async function nav(name,{discard}={}) {
    const item = await navButton(page,name)
    await expect(item).toBeVisible()
    await item.click()
    if (discard) {
      const [title,action] = discard==='studio'
        ? ['Uscire da Genera?','Scarta ed esci'] : ['Modifiche non salvate','Scarta modifiche']
      const confirm = page.getByRole('dialog',{name:title,exact:true})
      await expect(confirm).toBeVisible()
      await expect(view(discard)).toBeVisible()
      await button(confirm,action).click()
    }
    await expect(view(name)).toBeVisible()
    await expect(page.locator('dialog[open]')).toHaveCount(0)
  }
  async function desktopRail(name,layout) {
    const rail=page.locator('.hud-shell > nav.hud-rail')
    const current=rail.locator('[aria-current=page]')
    await expect(view(name)).toHaveAttribute('data-hud-layout',layout)
    await expect(page.locator('[data-hud-toggle]')).toHaveAttribute('aria-expanded',String(layout==='expanded'))
    await expect(rail).toHaveAttribute('data-compact',String(layout==='icons'))
    await expect(current).toHaveAttribute('data-view',name)
    await expect(current).toBeVisible()
    if(layout==='expanded')await expect(current.locator('span')).toBeVisible()
    else await expect(current.locator('span')).toBeHidden()
  }
  async function mode(label) {
    const choice = button(modeSwitch,label)
    await choice.click()
    await expect(choice).toHaveAttribute('aria-pressed','true')
    await expect(page.locator('.shell')).toHaveAttribute('data-mode',label === 'Avanzata' ? 'hard' : 'easy')
    await expect(modeSwitch).not.toHaveAttribute('aria-busy','true')
    await expect(choice).toBeEnabled()
  }
  async function homeChoice(label,cta,value) {
    await expect(view('home')).toBeVisible()
    const choice = button(goal.locator('.goal-modes'),label)
    await choice.click()
    await goal.getByLabel('Obiettivo o richiesta',{exact:true}).fill(value)
    await expect(choice).toHaveAttribute('aria-pressed','true')
    await button(goal,cta).click()
  }
  async function verifyComfy(nested, port='8188', openGenerator=false) {
    const pack = page.locator('.cpk-overlay dialog[open]')
    await expect(pack).toHaveAccessibleName('Prepara ComfyUI')
    await expect(page.locator('dialog[open]')).toHaveCount(nested ? 2 : 1)
    await expect(page.locator('.win-caption:visible')).toHaveCount(1)
    await expect(pack.locator('.win-caption')).toBeVisible()
    await expect(pack.locator('.cpk-layout')).toBeVisible()
    await expect(pack.locator('.cpk-approve input')).not.toBeChecked()
    await expect(button(pack,'Conferma download')).toBeDisabled()
    await button(pack,'Guida di avvio').click()
    await expect(button(pack,'Guida di avvio')).toHaveAttribute('aria-pressed','true')
    await expect(pack.locator('.cpk-guide')).toContainText('Genera → Prima volta → Pesi per ComfyUI')
    await expect(pack.locator('.cpk-guide')).toContainText('Avvia da EDEN')
    await expect(pack.locator('.cpk-guide')).toContainText('Servizio già avviato')
    await expect(pack.locator('.cpk-guide pre')).toContainText('--listen 127.0.0.1 --port '+port+' ')
    await expect(button(pack,'Copia comando')).toBeVisible()
    const shortcut=button(pack,'Apri Genera')
    if(await view('components').isVisible())await expect(shortcut).toBeEnabled()
    else await expect(shortcut).toHaveCount(0)
    if(openGenerator){
      assert.equal(nested,false)
      await expect.poll(()=>pack.evaluate(el=>Math.max(...[el,...el.querySelectorAll('.cpk-guide,pre,.cpk-footer,.cpk-footer button')]
        .map(row=>row.scrollWidth-row.clientWidth)))).toBeLessThanOrEqual(1)
      await shortcut.click()
      await expect(view('studio')).toBeVisible()
    }else await page.keyboard.press('Escape')
    await expect(pack).toHaveCount(0)
    await expect(page.locator('dialog[open]')).toHaveCount(nested ? 1 : 0)
    await expect(page.locator('.win-caption:visible')).toHaveCount(1)
    if(nested) await expect(page.locator('dialog[open] > .win-caption')).toBeVisible()
  }
  async function jobs(title) {
    await nav('agents')
    await button(view('agents').locator('.tabs'),'Lavori').click()
    await view('agents').locator('button.listrow').filter({hasText:title}).click()
    const detail = view('agents').locator('aside.detail')
    await expect(detail.locator('strong').first()).toHaveText(title)
    return detail
  }

  await expect(view('home')).toHaveAttribute('data-mode','easy')
  await expect(button(modeSwitch,'Essenziale')).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.easy-home .goal')).toBeVisible()
  await expect(button(goal.locator('.goal-modes'),'Chat')).toHaveAttribute('aria-pressed','true')
  await expect(button(goal,'Nuova chat')).toBeVisible()
  await expect(goal.locator('.hud-picker')).toContainText(words.api)
  await expect(button(page.locator('.start-controls'),'Sistema')).toHaveCount(0)
  const resumeChat=button(page.locator('.easy-recents'),'Riprendi chat')
  await expect(resumeChat).toHaveCount(0)
  await capture(page,'essential')
  await desktopRail('home','expanded')
  await nav('chat')
  await desktopRail('chat','expanded')
  await expect(page.locator('textarea[aria-label="Messaggio"]')).toHaveValue('')
  await expect(page.locator('.connection-tag')).toContainText(words.api)
  assert.equal((await report()).currentChat,ids.chat)
  assert.ok(!(await check('The sidebar opens the current empty chat without creating a conversation'))
    .some(c=>c.method==='chat.new'))
  const railToggle=page.locator('[data-hud-toggle]')
  await expect(railToggle).toHaveAttribute('aria-keyshortcuts','Control+Shift+b')
  const workspace={spaces:'.space-list',studio:'.studio-views',chat:'.composer'}
  const savedRail=()=>page.evaluate(()=>localStorage.getItem('eden.hud.rail.v1:test'))
  for(const [layout,path] of [['expanded',['spaces','studio','chat']],['icons',['studio','spaces']]]){
    for(const name of path){
      await nav(name)
      await expect(view(name).locator(workspace[name])).toBeVisible()
      await desktopRail(name,layout)
    }
    assert.equal(await savedRail(),layout==='expanded'?null:'icons')
    const next=layout==='expanded'?'icons':'expanded'
    if(layout==='expanded')await page.keyboard.press('Control+Shift+b')
    else await railToggle.press('Enter')
    await desktopRail(path.at(-1),next)
    assert.equal(await savedRail(),next==='icons'?'icons':null)
  }
  await nav('home')
  await desktopRail('home','expanded')
  const objective = 'Ordina gli appunti della riunione.'
  await homeChoice('Automatizza','Prepara il piano',objective)
  await expect(view('automations')).toBeVisible()
  await expect(page.locator('.rt-fields textarea:not([data-task])')).toHaveValue(objective)
  const local=page.locator('.rt-local')
  const pick=combo(local,'Modello locale')
  await expect(pick).toHaveValue(ids.alpha)
  await expect(button(local,'Parametri del progetto')).toHaveCount(0)
  await expect(history.locator('.rt-goal')).toHaveText(words.newGoal)
  await expect(history.locator('.rt-text')).toHaveText(words.newOutput)
  await check('Home in Essential mode opens an editable, unsent plan')
  await mode('Avanzata')
  await expect(button(local,'Parametri del progetto')).toBeVisible()
  await capture(page,'routine')
  await expect(pick).toHaveValue(ids.alpha)
  await pick.selectOption(ids.beta)
  await expect(pick).toHaveValue(ids.beta)
  await expect(pick).toBeEnabled()
  await expect(page.locator('.rt-fields textarea:not([data-task])')).toHaveValue(objective)
  const changes = (await check('Advanced mode keeps the goal and changes the routine model only'))
    .filter(c=>c.method==='model.use').map(({project,id,scope})=>({project,id,scope}))
  assert.deepEqual(changes,[{project:ids.project,id:ids.beta,scope:'routine'}])

  await nav('home',{discard:'automations'})
  await expect(page.locator('.goal-compact')).toBeVisible()
  await expect(button(page.locator('.start-controls'),'Sistema')).toBeVisible()
  // Home identifies the actual chat destination. The routine model keeps
  // its independent selection and should still be available in the picker.
  const chatMode=button(goal.locator('.goal-modes'),'Chat')
  await chatMode.click()
  await expect(chatMode).toHaveAttribute('aria-pressed','true')
  const homeModel=goal.locator('.hud-picker')
  await expect(homeModel).toContainText(words.api)
  await homeModel.click()
  const picker=page.getByRole('dialog',{name:'Scegli modello',exact:true})
  await expect(picker.locator('.hud-current-service h3')).toContainText(words.api)
  const beta=picker.locator('.model-picker-list button').filter({hasText:'Fixture Beta'})
  await expect(beta).toBeVisible()
  await expect(beta).toHaveAttribute('aria-pressed','false')
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect(homeModel).toBeFocused()
  await goal.getByLabel('Obiettivo o richiesta',{exact:true}).fill(words.chat)
  await button(goal,'Nuova chat').click()
  await expect(view('chat')).toBeVisible()
  await expect(page.locator('.chat-options .hud-picker')).toContainText(words.api)
  await expect(page.locator('.connection-tag')).toContainText(words.api)
  await expect(page.locator('textarea[aria-label="Messaggio"]')).toHaveValue(words.chat)
  await capture(page,'chat')
  await check('Chat still shows the cloud service and a draft with no send')
  await nav('home')
  await expect(resumeChat).toBeVisible()
  await resumeChat.click()
  await expect(view('chat')).toBeVisible()
  await expect(page.locator('textarea[aria-label="Messaggio"]')).toHaveValue(words.chat)
  assert.equal((await report()).currentChat,ids.newChat)
  assert.equal((await check('Home resumes the same draft without creating another chat'))
    .filter(c=>c.method==='chat.new').length,1)

  for (const [command,label,text] of [
    ['/video Una barca al vento','Video','Una barca al vento'],
    ['/image Una lanterna rossa','Immagine','Una lanterna rossa'],
  ]) {
    const field = page.locator('textarea[aria-label="Messaggio"]')
    await field.fill(command)
    if(label==='Video'){
      // An inline /video is plain text. Only a leading token may open a draft.
      await field.fill(text+' /video')
      await expect(page.locator('#suggestions')).toHaveCount(0)
      await expect(field).toHaveValue(text+' /video')
      await field.fill('/video')
      await expect(page.locator('#suggest-0')).toContainText('Genera video')
      await field.fill(command)
    }
    await expect(page.locator('.composer .primary')).toHaveAccessibleName('Prepara '+label.toLowerCase())
    await field.press('Enter')
    await expect(view('studio')).toBeVisible()
    await expect(button(page.locator('.gen-switch'),label)).toHaveAttribute('aria-pressed','true')
    await expect(page.locator('.gen-prompt textarea').first()).toHaveValue(text)
    await check('Chat shortcut towards '+label+' preserves the prompt without using the provider')
    await nav('chat',{discard:'studio'})
  }
  for (const key of ['plugins','mcp']) {
    const field=page.locator('textarea[aria-label="Messaggio"]')
    await field.fill('Testo facoltativo per '+key)
    await page.locator('[data-chat-tool="open"]').click()
    await page.locator('[data-chat-tool="'+key+'"]').click()
    const review=page.getByRole('dialog',{name:'Apri come bozza',exact:true})
    const accept=button(review,'Apri bozza')
    await expect(accept).toBeDisabled()
    await expect(review.locator('textarea')).toHaveValue('Testo facoltativo per '+key)
    await review.getByRole('checkbox').check()
    await accept.click()
    await expect(page.locator('[data-agent-draft]')).toBeVisible()
    await expect(page.locator('[data-ext-tab="'+key+'"]')).toHaveAttribute('aria-pressed','true')
    await check('Chat prepares a draft for '+key+' without calling a tool')
    await nav('chat')
  }

  const detail = await jobs(words.oldTitle)
  await button(detail,'Automazioni').click()
  await expect(view('automations')).toBeVisible()
  await expect(pick).toHaveValue(ids.beta)
  await expect(combo(history,'Esecuzioni recenti')).toHaveValue(ids.oldRun)
  await expect(history.locator('.rt-goal')).toHaveText(words.oldGoal)
  await expect(history.locator('.rt-result')).toHaveCount(2)
  await expect(history.locator('.rt-result').first()).toHaveAttribute('aria-pressed','true')
  await expect(history.locator('.rt-text')).toHaveText(words.oldOutput)
  const requests = await check('A historical job retrieves its own run and first step outside the summary page')
  assert.ok(requests.some(c=>c.method==='routine.list' && c.id===ids.oldRun))
  await combo(history,'Esecuzioni recenti').selectOption(ids.newRun)
  await expect(history.locator('.rt-text')).toHaveText(words.newOutput)

  await nav('components')
  await page.locator('.pkg-shortcuts .cpk-shortcut').click()
  await verifyComfy(false)
  await expect(view('components')).toBeVisible()
  await check('Components opens the offline ComfyUI package and guide')

  await nav('studio')
  await expect(button(page.locator('.studio-views'),'Genera')).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.gen-prompt textarea').first()).toHaveValue('')
  await check('The Studio tab defaults to Genera without copying a previous draft')
  await nav('home')

  for (const [label,cta,text] of [
    ['Immagine','Prepara immagine','Una serra nel bosco.'],
    ['Video','Prepara video','Una barca di carta sul lago.'],
  ]) {
    await homeChoice(label,cta,text)
    await expect(view('studio')).toBeVisible()
    await expect(button(page.locator('.studio-views'),'Genera')).toHaveAttribute('aria-pressed','true')
    await expect(button(page.locator('.gen-switch'),label)).toHaveAttribute('aria-pressed','true')
    await expect(page.locator('.gen-prompt textarea').first()).toHaveValue(text)
    const resources = page.locator('.gen-resources')
    const first = button(resources,'Prima volta')
    const running = button(resources,'Servizio già avviato')
    const setup = page.getByRole('dialog',{name:'Verifica ComfyUI',exact:true})
    const trust = setup.locator('.gen-consent input')
    await expect(first).toHaveAttribute('aria-expanded','false')
    await expect(running).toBeVisible()
    await expect(resources.locator('.gen-steps')).toHaveCount(0)
    if(label==='Video')await capture(page,'generate')
    await first.click()
    await expect(first).toHaveAttribute('aria-expanded','true')
    await expect(resources.locator('.gen-steps > li')).toHaveCount(3)
    await expect(button(resources,'Pesi per ComfyUI')).toBeVisible()
    await expect(resources.locator('.gen-steps')).toContainText(await page.locator('.gen-editor .gen-bar h3').innerText())
    await resources.locator('.gen-startup summary').click()
    const command = resources.locator('.gen-command')
    const port = resources.locator('.gen-port input')
    await expect(command).toContainText('python_embeded\\python.exe -s .\\ComfyUI\\main.py')
    await expect(command).toContainText('--listen 127.0.0.1 --port 8188 ')
    await port.fill('80')
    await expect(port).toHaveAttribute('aria-invalid','true')
    await expect(command).toHaveCount(0)
    await expect(resources.locator('[data-launch-copy]')).toHaveCount(0)
    await port.fill('8192')
    await expect(command).toContainText('--listen 127.0.0.1 --port 8192 ')
    // Replace the browser clipboard for this isolated page. Never read or
    // change the user's clipboard, even while testing the fallback.
    await page.evaluate(() => {
      window.__launchLines = []
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
        async writeText(value) {
          if (window.__launchLines.length)throw Error('Synthetic clipboard denial')
          window.__launchLines.push(value)
        },
      }})
    })
    const copyLine=button(resources,'Copia comando')
    await copyLine.click()
    await expect(resources.locator('.gen-startup [role="status"]')).toHaveText('Copiato')
    assert.deepEqual(await page.evaluate(()=>window.__launchLines),[await command.textContent()])
    await copyLine.click()
    await expect(resources.locator('.gen-startup [role="status"]')).toContainText('Ctrl+C')
    await port.fill('8191')
    await expect(resources.locator('.gen-startup [role="status"]')).toBeEmpty()
    await port.fill('8192')
    if (label === 'Immagine') {
      const previous = page.viewportSize()
      await page.setViewportSize({width:520,height:780})
      await resources.evaluate(el => el.scrollIntoView({block:'start'}))
      await expect.poll(()=>resources.evaluate(el=>Math.max(...[el,...el.querySelectorAll('button,code,.gen-port')]
        .map(row=>row.scrollWidth-row.clientWidth)))).toBeLessThanOrEqual(1)
      await capture(page,'generate-setup-narrow')
      if(previous)await page.setViewportSize(previous)
      await button(resources,'Verifica ComfyUI').click()
      await expect(setup.locator('.gen-port input')).toHaveValue('8192')
      await expect(setup).not.toContainText('python main.py')
      await expect(trust).not.toBeChecked()
      await trust.check()
      await expect(button(setup,'Scegli models e verifica')).toBeEnabled()
      await setup.locator('.gen-port input').fill('8193')
      await expect(trust).not.toBeChecked()
      await trust.check()
      await button(setup,'Prepara ComfyUI').click()
      await verifyComfy(true,'8193')
      await expect(setup).toBeVisible()
      await expect(trust).not.toBeChecked()
      await expect(button(setup,'Scegli models e verifica')).toBeDisabled()
      await button(setup,'Annulla').click()
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      await expect(command).toContainText('--listen 127.0.0.1 --port 8193 ')
      await button(resources,'Prepara ComfyUI').click()
      await verifyComfy(false,'8193')
      await nav('components')
      await page.locator('.pkg-shortcuts .cpk-shortcut').click()
      await verifyComfy(false,'8193')
      await button(page.locator('[data-setup-return="image"]'),'Torna all’immagine').click()
      await expect(view('studio')).toBeVisible()
      await running.click()
      await expect(setup.locator('.gen-port input')).toHaveValue('8193')
      await expect(trust).not.toBeChecked()
      await button(setup,'Annulla').click()
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      await expect(page.locator('.gen-prompt textarea').first()).toHaveValue(text)
    } else {
      await first.click()
      await expect(first).toHaveAttribute('aria-expanded','false')
      await running.click()
      await expect(setup.locator('.gen-port input')).toHaveValue('8192')
      await expect(trust).not.toBeChecked()
      await expect(button(setup,'Scegli models e verifica')).toBeDisabled()
      await button(setup,'Annulla').click()
      await expect(page.locator('.gen-prompt textarea').first()).toHaveValue(text)
      // Use the package guide's own shortcut with a non-default draft and port.
      // The image branch above still covers Escape and the separate return bar.
      assert.equal((await report()).calls.filter(c=>c.method==='comfypack.info').length,4)
      await nav('components')
      await expect(page.locator('[data-setup-return="video"]')).toBeVisible()
      const previous=page.viewportSize()
      try{
        await page.setViewportSize({width:410,height:800})
        await page.locator('.pkg-shortcuts .cpk-shortcut').click()
        await verifyComfy(false,'8192',true)
        await expect(button(page.locator('.studio-views'),'Genera')).toHaveAttribute('aria-pressed','true')
        await expect(button(page.locator('.gen-editor .gen-switch'),'Video')).toHaveAttribute('aria-pressed','true')
        await expect(page.locator('.gen-prompt textarea').first()).toHaveValue(text)
        await expect(page.locator('.gen-owned,.gen-check,.gen-pending,[data-setup-return]')).toHaveCount(0)
        await running.click()
        await expect(setup.locator('.gen-port input')).toHaveValue('8192')
        await expect(trust).not.toBeChecked()
        await expect(button(setup,'Scegli models e verifica')).toBeDisabled()
        await button(setup,'Annulla').click()
      }finally{
        if(previous)await page.setViewportSize(previous)
      }
      await check('Components guide restores video, prompt and port at 410px without starting or approving a service')
    }
    await check('Home to Genera / ' + label + (label==='Immagine' ? ' with nested Escape and cleared consent' : ''))
    await nav('home',{discard:'studio'})
  }

  const titles = {skills:'Skill',plugins:'Plugin',mcp:'MCP'}
  for (const [tab,title] of Object.entries(titles)) {
    const panel = await jobs(words.agentTitle)
    if(tab==='skills')await reviewCoordinatorDraft(page,panel.locator('[data-toolbridge="agent"]'))
    await panel.locator('[data-toolbridge="agent"]').click()
    const review = page.getByRole('dialog',{name:'Apri come bozza',exact:true})
    await button(review,title).click()
    const forward = button(review,'Apri bozza')
    const approve = review.getByRole('checkbox')
    const draft = review.locator('.rt-share textarea')
    await expect(draft).toHaveValue(words.agentOutput)
    await expect(forward).toBeDisabled()
    await approve.check()
    await expect(forward).toBeEnabled()
    const revised = words.agentOutput + '\n' + title
    await draft.fill(revised)
    await expect(approve).not.toBeChecked()
    await expect(forward).toBeDisabled()
    await approve.check()
    await forward.click()
    await expect(view('extensions')).toBeVisible()
    await expect(page.locator('[data-ext-tab="' + tab + '"]')).toHaveAttribute('aria-pressed','true')
    const offer = page.locator('[data-agent-draft]')
    await expect(offer).toBeVisible()
    const insert = page.locator('[data-agent-insert]')
    const recipient = tab==='mcp' ? page.locator('.mcp-fields [aria-label="message"]') : page.locator('.ex-run textarea')
    await expect(recipient).toHaveValue('')
    if (tab==='mcp') {
      await expect(insert).toBeDisabled()
      const picker = page.locator('.ab-field select')
      await expect(picker.locator('option')).toHaveCount(2)
      await picker.selectOption('message')
      await page.locator('.mcp-fields [aria-label="count"]').fill('7')
    }
    await recipient.fill('Testo esistente')
    await expect(insert).toBeDisabled()
    await recipient.fill('')
    await expect(insert).toBeEnabled()
    await insert.click()
    await expect(recipient).toHaveValue(revised)
    await expect(offer).toHaveCount(0)
    await expect(insert).toHaveCount(0)
    if (tab==='mcp') {
      await expect(page.locator('.mcp-fields [aria-label="count"]')).toHaveValue('7')
      await expect(page.locator('[data-mcp-review]')).toBeEnabled()
    }
    await check('Reviewed agent draft to ' + title + ' without overwriting or invoking the tool')
  }
  await nav('home')
  await mode('Essenziale')
  await expect(page.locator('.easy-home .goal')).toBeVisible()
  await expect(page.locator('.goal-compact')).toHaveCount(0)
  await expect(button(page.locator('.start-controls'),'Sistema')).toHaveCount(0)
  const calls = await check('Back to Essential mode without any external action')
  assert.equal(calls.filter(c=>c.method==='comfypack.info').length,5)
  assert.deepEqual(calls.filter(c=>/^(generation|comfypack|weightkit)\./.test(c.method)
    && c.method!=='generation.catalog' && c.method!=='generation.portable.status' && c.method!=='comfypack.info'),[])
  assert.equal(calls.filter(c=>c.method==='chat.new').length,1)
  assert.equal(calls.filter(c=>c.method==='profile').length,2)
  assert.equal(calls.filter(c=>c.method==='model.use').length,1)
  assert.equal((await report()).model,ids.beta)
}

async function main() {
  const generationScenario = async (...args) => (await import('./generation-scenario.mjs')).generationScenario(...args)
  const cases={'--coordinator-run':coordinatorRunScenario,'--coordinator':coordinatorScenario,'--light-launch':lightLaunchScenario,'--generation':generationScenario,'--connection-guide':connectionGuideScenario,'--screens':screensScenario,'--library-view':libraryViewScenario,'--recall':recallScenario,'--history-view':historyViewScenario,'--voice':voiceScenario,'--voice-kit':voiceKitScenario,'--chat-voice':chatVoiceScenario,'--phone':phoneScenario,'--mcpguide':mcpguideScenario,'--first-run':welcome,'--context':contextScenario,'--notes':notesScenario,'--secondary':secondaryScenario,'--daily':dailyScenario,'--desktop':desktopScenario,'--flow':flowScenario,'--recovery':recoveryScenario,'--pressure':pressureScenario,'--cloud':cloudScenario,'--vault':vaultScenario,'--activity':activityScenario,'--librarytags':libraryTagsScenario,'--engineguide':engineguideScenario,'--shortcuts':shortcutsScenario,'--rowfit':rowfitScenario,'--chat-layout':chatLayoutScenario,'--benchguide':benchguideScenario,'--teamusage':teamusageScenario,'--managed':managedScenario,'--vision':visionScenario,'--graphite':graphiteScenario,'--nocachecks':nocachecksScenario,'--noca-screens':nocaScreensScenario,'--managed-media':managedMediaScenario,'--parallelteam':parallelteamScenario}
  cases['--assistant-tools']=assistantToolsScenario
  cases['--organize']=organizeScenario
  cases['--rail-alignment']=railAlignmentScenario
  cases['--parameters']=parametersScenario
  cases['--chat-code']=chatCodeScenario
  cases['--chat-reading']=chatReadingScenario
  cases['--chat-resume']=chatResumeScenario
  cases['--chat-find']=chatFindScenario
  cases['--chat-draft']=chatDraftScenario
  cases['--chat-project-search']=chatProjectSearchScenario
  cases['--basalt-progress']=basaltProgressScenario
  cases['--basalt-return']=basaltReturnScenario
  cases['--palette']=paletteScenario
  cases['--system-metrics']=systemMetricsScenario
  cases['--home-composition']=homeCompositionScenario
  cases['--startup']=startupScenario
  cases['--locale-assets']=localeAssetsScenario
  const suites=Object.keys(cases)
  const switches=process.argv.slice(2).filter(arg=>suites.includes(arg))
  if(switches.length>1)throw Error('Use one explicit scenario per process.')
  const run=cases[switches[0]]??scenario
  const pageOrigin=run===phoneScenario ? phoneOrigin : origin
  const args = process.argv.slice(2).filter(arg=>!suites.includes(arg))
  if (args[0] !== '--headless' || args.length > 2 || (args[1] && args[1] !== '--chromium')) {
    throw Error('Explicit --headless required. Optional --chromium selects a preinstalled Playwright browser.')
  }
  const expected=resolve(outputRoot(),'dist')
  const dist = await realpath(expected)
  if (dist !== expected) throw Error('Run in the canonical repository root with a local dist directory.')
  // Import only the static TypeScript catalogue, using the same native stripping as tests/comfypack.mjs.
  const {pins} = await import(pathToFileURL(resolve('src/studio/comfypack/archive.ts')).href)
  const {chromium,expect} = await import('@playwright/test')
  const problems = []
  const browser = await chromium.launch({
    ...(args.includes('--chromium') ? {executablePath:process.env.EDEN_TEST_HEADLESS_SHELL || undefined} : {channel:'msedge'}),
    headless:true,chromiumSandbox:true,timeout:18000,
    args:['--disable-gpu','--disable-software-rasterizer','--disable-background-networking',
      '--disable-component-update','--disable-extensions','--disable-default-apps','--disable-sync',
      '--no-first-run','--disable-breakpad','--disable-quic','--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND','--renderer-process-limit=1','--js-flags=--max-old-space-size=128'],
  })
  const watchdog = setTimeout(()=>{problems.push('Time limit');void browser.close().catch(()=>{})},70000)
  try {
    const context = await browser.newContext({
      acceptDownloads:false,serviceWorkers:'block',reducedMotion:'reduce',locale:'it-IT',
      viewport:{width:1440,height:900},deviceScaleFactor:1,
    })
    context.setDefaultTimeout(5000)
    await intercept(context,dist,problems)
    let opened = 0
    context.on('page',p=>{
      if (++opened > 1) { problems.push('Popup');void p.close().catch(()=>{}) }
    })
    const page = await context.newPage()
    page.on('pageerror',error=>problems.push('Page error ' + error.name))
    page.on('crash',()=>problems.push('Page crash'))
    page.on('dialog',dialog=>{problems.push('JS dialog');void dialog.dismiss().catch(()=>{})})
    page.on('download',download=>{problems.push('Download');void download.cancel().catch(()=>{})})
    page.on('filechooser',()=>problems.push('File chooser'))
    if(run===phoneScenario)await phoneBridge(page,problems)
    else if(run===assistantToolsScenario)await page.addInitScript(assistantToolsBridge,{origin,fixture:assistantToolsFixture})
    else if(run===voiceScenario)await page.addInitScript(voiceBridge,{origin})
    else if(run===chatVoiceScenario)await page.addInitScript(chatVoiceBridge,{origin})
    else if(run===voiceKitScenario)await page.addInitScript(voiceKitBridge,{origin})
    else if(run===mcpguideScenario)await page.addInitScript(mcpguideBridge,{origin})
    else if(run===contextScenario)await page.addInitScript(contextBridge,{origin,fixture})
    else if(run===desktopScenario || run===visionScenario)await page.addInitScript(desktopBridge,{origin})
    else if(run===flowScenario)await page.addInitScript(flowBridge,{origin})
    else if(run===recoveryScenario)await page.addInitScript(recoveryBridge,{origin})
    else if(run===coordinatorRunScenario)await page.addInitScript(coordinatorRunBridge,{origin})
    else if(run===parallelteamScenario)await page.addInitScript(parallelteamBridge,{origin})
    else if(run===connectionGuideScenario)await page.addInitScript(connectionGuideBridge,{origin})
    else if(run===screensScenario)await page.addInitScript(screensBridge,{origin})
    else if(run===libraryViewScenario)await page.addInitScript(libraryViewBridge,{origin})
    else if(run===recallScenario)await page.addInitScript(recallBridge,{origin})
    else if(run===historyViewScenario)await page.addInitScript(historyViewBridge,{origin})
    else if(run===managedMediaScenario)await page.addInitScript(managedMediaBridge,{origin})
    else if(run===nocachecksScenario)await page.addInitScript(nocachecksBridge,{origin})
    else if(run===nocaScreensScenario)await page.addInitScript(nocaScreensBridge,{origin})
    else if(run===managedScenario||run===parametersScenario)await page.addInitScript(managedBridge,{origin})
    else if(run===teamusageScenario)await page.addInitScript(teamusageBridge,{origin})
    else if(run===benchguideScenario)await page.addInitScript(benchguideBridge,{origin,fixture:benchguideFixture})
    else if(run===chatReadingScenario)await page.addInitScript(rowfitBridge,{origin,layout:chatReadingFixture()})
    else if(run===chatResumeScenario)await page.addInitScript(rowfitBridge,{origin,layout:chatResumeFixture()})
    else if(run===chatFindScenario)await page.addInitScript(rowfitBridge,{origin,layout:chatFindFixture()})
    else if(run===chatProjectSearchScenario)await page.addInitScript(rowfitBridge,{origin,layout:projectLookupFixture()})
    else if(run===chatCodeScenario)await page.addInitScript(rowfitBridge,{origin,layout:chatCodeFixture()})
    else if(run===paletteScenario)await page.addInitScript(rowfitBridge,{origin,layout:paletteFixture()})
    else if(run===chatLayoutScenario)await page.addInitScript(rowfitBridge,{origin,layout:{...layoutFixture({replyUsage:true}),focusPicker:true}})
    else if(run===rowfitScenario)await page.addInitScript(rowfitBridge,{origin})
    else if(run===shortcutsScenario||run===chatDraftScenario)await page.addInitScript(shortcutsBridge,{origin})
    else if([engineguideScenario,basaltProgressScenario,basaltReturnScenario].includes(run))await page.addInitScript(engineguideBridge,{origin,fixture:engineguideFixture})
    else if(run===libraryTagsScenario)await page.addInitScript(libraryTagsBridge,{origin})
    else if(run===activityScenario)await page.addInitScript(activityBridge,{origin,fixture:activityFixture})
    else if(run===vaultScenario)await page.addInitScript(vaultBridge,{origin,fixture:vaultFixture})
    else if(run===cloudScenario)await page.addInitScript(cloudBridge,{origin,fixture:cloudFixture})
    else if(run===pressureScenario||run===systemMetricsScenario)await page.addInitScript(pressureBridge,{origin})
    else await page.addInitScript(isolatedBridge,{origin,pins,ids,words,organizeTest:run===organizeScenario,
      homeComposition:run===homeCompositionScenario,coordinatorTest:run===coordinatorScenario,
      firstRun:run===welcome||run===graphiteScenario||run===localeAssetsScenario,
      notesTest:run===notesScenario,secondaryTest:run===secondaryScenario,dailyTest:run===dailyScenario,lightLaunch:run===lightLaunchScenario})
    try {
      await page.goto(pageOrigin + '/', {waitUntil:'domcontentloaded',timeout:8500})
      await run(page,expect.configure({timeout:5000}),problems,capture)
      assert.equal(opened,1)
      assert.equal(context.pages().length,1)
      assert.equal(page.url(),pageOrigin+'/')
      assert.deepEqual(problems,[])
    } catch (error) {
      const faults = await page.evaluate(()=>window.__isolatedReport?.().faults).catch(()=>[])
      if (problems.length || faults?.length) console.error('Isolation checks', [...problems,...(faults||[])])
      throw error
    }
    await context.close()
    assert.deepEqual(problems,[])
  } finally {
    clearTimeout(watchdog)
    await browser.close()
  }
  console.log('PASS isolated UI suite')
}

// A broad tests/*.mjs command must never start a browser without explicit opt-in.
if (process.argv.length > 2) await main()
else console.log('SKIP isolated UI suite (explicit --headless required)')

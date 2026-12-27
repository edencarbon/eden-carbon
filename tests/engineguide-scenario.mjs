// Optional isolated-UI scenario. Every request is handled by engineguideBridge.
import {strict as assert} from 'node:assert'

export const engineguideFixture={
  alias:'alias-from-test-server',port:43210,
  files:[
    ['B weights','Basalt','package/data.basalt'],
    ['S weights','Strata','package/data.strata'],
    ['Tensor file','Safetensors','weights.safetensors'],
    ['ONNX file','ONNX','weights.onnx'],
    ['Lite file','TFLite','weights.tflite'],
    ['Auxiliary GGUF','GGUF','mmproj.gguf'],
    ['Wrong extension','Basalt','weights.bin'],
    ['Partial download','Strata','weights.strata','paused'],
  ],
  dual:[['AMD','AMD Radeon RX 7900 XTX'],['NVIDIA','NVIDIA GeForce RTX 5090','12.0']],
  intel:[['Intel','Intel(R) Arc(TM) B580 Graphics']],
  'no-compute':[['NVIDIA','NVIDIA GeForce RTX 5090']],
}

export async function engineguideScenario(page,expect,problems,capture){
  const f=engineguideFixture
  const changes=[]
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const modal=page.locator('dialog[open]').last()
  const guide=page.locator('[data-engine-guide]')
  const handoff=page.locator('[data-engine-switch]')
  const ctl=name=>page.locator('[data-guide="'+name+'"]')
  const row=label=>page.locator('.transfer').filter({has:page.getByRole('heading',{name:label,exact:true})})
  const adapter=name=>page.locator('[data-adapter="'+name+'"]')
  const pack=code=>page.locator('[data-group="'+code+'"]')
  const strata=pack('strata')
  const installer=strata.locator('[data-strata-step="installer"]')
  const server=strata.locator('[data-strata-step="server"]')
  const reveal=strata.locator('[data-strata-reveal]')
  const alias=page.getByLabel('Model ID',{exact:true})
  const key=page.getByLabel('Optional key',{exact:true})
  const port=page.getByLabel('Port',{exact:true})
  const probe=button('Test connection')
  const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  const command=name=>page.evaluate(n=>window.__engineguideCommand(n),name)
  async function simulate(name){
    await command(name)
    await frame()
  }
  async function check(active=null){
    await frame()
    const result=await page.evaluate(()=>window.__isolatedReport())
    assert.deepEqual([...result.faults,...problems],[])
    assert.deepEqual(result.changes,changes)
    assert.equal(result.permit,'')
    assert.equal(result.active,active)
  }
  async function downloads(){
    await page.locator('footer.statusfooter button.plain').click()
    await expect(row('S weights')).toBeVisible()
  }
  async function linkedStrata(active){
    await downloads()
    await button('Open components',row('Strata fixture')).click()
    await expect(strata.locator('.pkg-size')).toHaveText('Installer downloaded')
    await expect(server.locator('[data-strata-status]')).toHaveText(active?'Chat connected':'Test successful')
    await expect(server).toContainText(f.alias)
    await expect(server).toContainText('127.0.0.1:'+f.port)
    await button('Manage connection',server).click()
    await expect(button(active?'Open chat':'Use in chat')).toBeVisible()
    await check(active?'Strata':null)
  }
  async function choose(engine){
    await button('Set up '+engine,row(engine==='Basalt'?'B weights':'S weights')).click()
  }
  async function form(engine){
    await expect(guide).toHaveAttribute('data-engine-guide',engine)
    await expect(adapter(engine)).toHaveAttribute('aria-pressed','true')
    await expect(page.getByRole('heading',{name:'Connect '+engine,exact:true})).toBeVisible()
    await expect(alias).toHaveValue('')
    await expect(port).toHaveValue('8080')
    await expect(key).toHaveValue('')
    await expect(probe).toBeDisabled()
  }
  async function fit(){
    await page.evaluate(()=>document.fonts.ready)
    await frame()
    const overflow=await guide.evaluate(el=>Math.max(
      document.documentElement.scrollWidth-innerWidth,
      ...[el,...el.querySelectorAll('li,button')].map(n=>n.scrollWidth-n.clientWidth)))
    assert.ok(overflow<=1,'Setup overflow '+overflow)
  }

  await expect(page.locator('html')).toHaveAttribute('lang','en')
  const file=ctl('gguf-file')
  await expect(file).toHaveText('Show file')
  await check()
  await command('allow-file')
  await file.click()
  changes.push('file primary')
  await check()
  await downloads()
  // The host resolves the model ID each time. The UI never tries a cached
  // path, never falls back to the original folder, and omits stale transfers.
  await expect(row('Unregistered GGUF').locator('[data-guide="gguf-file"]')).toHaveCount(0)
  await expect(row('Internal GGUF').locator('[data-guide="gguf-file"]')).toHaveCount(1)
  await expect(ctl('original-folder')).toHaveText('Open original folder')
  await simulate('moved')
  await command('allow-file')
  await file.click()
  changes.push('file moved')
  await check()
  await simulate('missing')
  await command('allow-file')
  await file.click()
  changes.push('file missing')
  await expect(page.getByRole('alert')).toContainText('Synthetic missing location')
  await check()
  await command('allow-original')
  await ctl('original-folder').click()
  changes.push('folder original')
  await check()

  await expect(page.locator('.transfer [data-connect-engine]')).toHaveCount(2)
  for(const [name] of f.files.slice(2)){
    await expect(row(name)).toBeVisible()
    await expect(row(name).locator('[data-connect-engine]')).toHaveCount(0)
  }
  await expect(button('Show file',row('ONNX file'))).toBeVisible()
  await choose('Basalt')
  await form('Basalt')
  await expect(guide.locator('[data-gpu-hint]')).toHaveAttribute('data-gpu-hint','unknown')
  await expect(ctl('strata-gguf')).toHaveCount(0)
  await expect(guide.locator('[data-guide-revision]')).toContainText('fixture-1')
  await expect(ctl('weights')).toHaveText('Downloaded files · 1')
  await alias.fill(f.alias)
  await expect(probe).toBeDisabled()
  await check()

  // The card name alone cannot establish CUDA capability.
  await simulate('no-compute')
  await expect(adapter('Strata')).toContainText('RTX 5090')
  await expect(adapter('Basalt').locator('[data-guide="candidate"]')).toHaveCount(0)
  await simulate('dual')
  await expect(guide.locator('[data-gpu-hint="compute"]')).toContainText('RTX 5090')
  await expect(adapter('Strata')).toContainText('RX 7900')
  await simulate('online')
  await expect(probe).toBeEnabled()
  await ctl('package').click()
  await expect(page.locator('[data-group]').first()).toHaveAttribute('data-group','basalt')
  await expect(pack('basalt')).toContainText('Files verified')
  await expect(pack('basalt').locator('[data-gpu-hint]')).toContainText('12.0')
  // An external installation never requires a second installer, even with no free disk space.
  await expect(strata.getByRole('button',{name:/^Download/})).toBeDisabled()
  await expect(installer).toContainText('Already installed Strata? Go to step 2.')
  await expect(reveal).toHaveCount(0)
  await expect(server).toContainText('Local Strata server')
  await expect(server.locator('[data-strata-status]')).toHaveCount(0)
  await button('Connect Strata',server).click()
  await form('Strata')
  await expect(guide.locator('[data-guide-revision]')).toHaveCount(0)
  await expect(ctl('weights')).toHaveText('Downloaded files · 1')
  await expect(guide.locator('[data-gpu-hint="family"]')).toContainText('RX 7900')
  await ctl('package').click()
  await expect(page.locator('[data-group]').first()).toHaveAttribute('data-group','strata')
  // A download must never activate the server, launch the installer or silently reveal it.
  await simulate('strata-archive')
  await expect(strata.locator('.pkg-size')).toHaveText('Installer downloaded')
  await expect(installer.locator('code')).toHaveText('Strata-fixture-windows-x64-setup.exe')
  await expect(server.locator('[data-strata-status]')).toHaveCount(0)
  await page.setViewportSize({width:540,height:740})
  for(const [lang,label] of [['it','Verifica e mostra installer'],['es','Verificar y mostrar el instalador'],
    ['fr','Vérifier et afficher le programme d’installation'],['de','Installationsdatei prüfen und anzeigen'],
    ['en','Verify and show installer']]){
    await simulate(lang)
    await expect(reveal).toHaveText(label)
    const overflow=await strata.evaluate(el=>Math.max(
      ...[el,...el.querySelectorAll('button,[data-strata-step]')].map(n=>n.scrollWidth-n.clientWidth)))
    assert.ok(overflow<=1,'Strata card overflow '+lang+' '+overflow)
  }
  await page.setViewportSize({width:1440,height:900})
  await simulate('stop')
  await expect(reveal).toBeDisabled()
  await simulate('resume')
  await check()
  for(const [cause,message] of [
    ['error','Do not run it.'],['missing','Download not found'],
    ['explorer','File Explorer is unavailable'],['stop','Check cancelled.'],
  ]){
    await command('allow-installer-'+cause)
    await reveal.click()
    changes.push('allow-installer-'+cause)
    await expect(page.locator('.toast[role="alert"]')).toContainText(message)
    await page.locator('.toast[role="alert"] button').click()
  }
  await command('allow-installer')
  await reveal.click()
  changes.push('installer verified')
  await check()
  await button('Connect Strata',server).click()
  await ctl('models').click()
  const filters=page.locator('.discovery .chipline')
  const query=page.getByLabel('Search by name or family',{exact:true})
  await expect(button('Strata',filters)).toHaveAttribute('aria-pressed','true')
  await expect(query).toHaveValue('')
  await expect(ctl('gguf-warning')).toHaveCount(0)
  await expect(button('Search online')).toBeEnabled()
  await check()

  // A second independent shortcut, with an editable example only on click.
  await downloads()
  await choose('Strata')
  await expect(ctl('strata-gguf')).toContainText('Muse-Glimmer-1.5-30B')
  await ctl('strata-gguf').click()
  await expect(button('GGUF',filters)).toHaveAttribute('aria-pressed','true')
  await expect(button('Strata',filters)).toHaveAttribute('aria-pressed','false')
  await expect(query).toHaveValue('Muse-Glimmer-1.5-30B')
  await expect(ctl('gguf-warning')).toContainText('quantization')
  await expect(ctl('gguf-warning')).toContainText('llama.cpp')
  await query.fill('other model')
  await expect(query).toHaveValue('other model')
  await button('Reset',page.locator('.discovery')).click()
  await expect(query).toHaveValue('')
  await expect(button('All',filters)).toHaveAttribute('aria-pressed','true')
  await expect(ctl('gguf-warning')).toHaveCount(0)
  await check()

  await downloads()
  await choose('Basalt')
  await ctl('weights').click()
  await expect(page.locator('.model-library .modelitem.active')).toContainText('B weights')
  await downloads()
  await choose('Basalt')
  await ctl('models').click()
  await expect(button('Basalt',filters)).toHaveAttribute('aria-pressed','true')
  await button('Reset',page.locator('.discovery')).click()
  await expect(button('All',filters)).toHaveAttribute('aria-pressed','true')
  await downloads()
  await choose('Basalt')
  await alias.fill('discarded-alias')
  await key.fill('synthetic-placeholder')
  await port.fill('9876')
  await adapter('Strata').click()
  await form('Strata')
  await simulate('intel')
  await expect(guide.locator('[data-gpu-hint="family"]')).toContainText('B580')
  await expect(adapter('Basalt').locator('[data-guide="candidate"]')).toHaveCount(0)
  await fit()
  await capture(page,'engineguide')
  await page.setViewportSize({width:540,height:740})
  for(const [lang,models] of [['it','Modelli Strata'],['es','Modelos de Strata'],['fr','Modèles Strata'],
    ['de','Strata-Modelle'],['en','Strata models']]){
    await simulate(lang)
    await expect(ctl('models')).toHaveText(models)
    await fit()
  }
  await page.setViewportSize({width:1440,height:900})
  await ctl('weights').click()
  await expect(page.locator('.model-library .modelitem.active')).toContainText('S weights')
  await downloads()
  await choose('Strata')
  await form('Strata')
  await check()

  await port.fill(String(f.port))
  await alias.fill(f.alias)
  await probe.click()
  await expect(modal).toContainText('Reply with the single word OK.')
  await expect(modal).toContainText('http://127.0.0.1:'+f.port+'/v1/chat/completions')
  await expect(modal).toContainText(f.alias)
  await button('Cancel',modal).click()
  await probe.click()
  await simulate('pause')
  await expect(modal).toHaveCount(0)
  await expect(probe).toBeDisabled()
  await simulate('stop')
  await expect(probe).toBeDisabled()
  await simulate('resume')
  await expect(modal).toHaveCount(0)
  await probe.click()
  await check()
  await command('allow-test')
  await button('Send test',modal).click()
  changes.push('test Strata')
  await expect(button('Use in chat')).toBeVisible()
  await check()
  await linkedStrata(false)
  await command('allow-use')
  await button('Use in chat').click()
  changes.push('use Strata')
  await expect(button('Open chat')).toBeVisible()
  await check('Strata')
  await linkedStrata(true)

  // Retain the requested destination but never silently revoke the current session.
  await downloads()
  await choose('Basalt')
  await expect(handoff).toHaveAttribute('data-engine-switch','Basalt')
  await expect(handoff).toContainText('Strata')
  await expect(probe).toHaveCount(0)
  await ctl('keep').click()
  await expect(button('Open chat')).toBeVisible()
  await check('Strata')
  await downloads()
  await choose('Basalt')
  await ctl('switch').click()
  await expect(modal).toContainText('Disconnect Strata?')
  await button('Back',modal).click()
  await ctl('switch').click()
  await simulate('other-session')
  await button('Disconnect service',modal).click()
  await expect(modal).toContainText('The connection changed')
  await button('Back',modal).click()
  await check('Strata')
  await ctl('switch').click()
  await command('allow-disable')
  await button('Disconnect service',modal).click()
  changes.push('disable Strata')
  await form('Basalt')
  await check()

  await simulate('cloud')
  await expect(handoff).toContainText('Anthropic')
  await expect(ctl('keep')).toHaveText('Keep Anthropic')
  await ctl('switch').click()
  await expect(modal).toContainText('Disconnect Anthropic?')
  await check('Anthropic')
  await command('allow-disable')
  await button('Disconnect service',modal).click()
  changes.push('disable Anthropic')
  await form('Basalt')
  await check()
}

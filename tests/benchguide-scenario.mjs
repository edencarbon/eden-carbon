// Optional isolated-UI case. The bridge rejects all sends and starts.
import {strict as assert} from 'node:assert'

export const benchguideFixture={
  prompt:'Local measurement fixture.',
  rows:[
    ['new','Basalt',90,110],
    ['other','Strata',80,200],
    ['old','Basalt',70,340],
    ['tie','Basalt',70,200],
    ['earlier','Strata',60,50],
    ['history','Basalt',56,140,'B'],
    ['historical','Strata',55,280,'B'],
    ...['estimated','partial','alias','tokens','median','stopped'].map((fault,i)=>[fault,'Ollama',40-i,30,'A',fault]),
  ],
}

export async function benchguideScenario(page,expect,problems,capture){
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const modal=page.locator('dialog[open]').last()
  const back=()=>button('Back',modal).click()
  const tab=name=>button(name,page.locator('.tabs')).click()
  const device=id=>page.locator('[data-device="'+id+'"]')
  const auto=device('auto'),cuda=device('CUDA0')
  const row=name=>page.locator('[data-service-job="'+name+'"]')
  const winner=page.locator('[data-service-job][data-winner="true"]')
  const reference=page.locator('.enginesplit article select')
  const command=n=>page.evaluate(name=>window.__benchguideCommand(name),n)
  const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  const simulate=async n=>{await command(n);await frame()}
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const changes=[]
  const check=async(active='Strata',backend='CPU')=>{
    await frame()
    const result=await report()
    assert.deepEqual([...result.faults,...problems],[])
    assert.deepEqual(result.changes,changes)
    assert.equal(result.permit,'')
    assert.equal(result.active,active)
    assert.equal(result.backend,backend)
    return result
  }
  async function localComparison(){
    const summary=page.locator('#bench-gguf')
    const settings=button('GGUF settings')
    const model=modal.getByRole('combobox',{name:'Local model',exact:true})
    const context=modal.getByRole('spinbutton',{name:'Context',exact:true})
    const limit=modal.getByRole('spinbutton',{name:'Response limit',exact:true})
    const run=button('Run benchmark')
    async function openLimits(){
      await settings.click()
      await expect(model).toHaveValue('a'.repeat(64))
      await expect(modal.locator('[data-service-limits]')).toHaveCount(0)
      const advanced=modal.locator('details.parameters-advanced')
      await expect(advanced).toHaveJSProperty('open',false)
      await advanced.locator('summary').click()
      await expect(context).toHaveAttribute('max','8192')
    }
    const original=(await check()).session
    await expect(settings).toHaveAttribute('aria-describedby','bench-gguf')
    await expect(summary).toContainText('Internal GGUF')
    await expect(summary).toContainText('GGUF context · 4K')
    await expect(summary).toContainText('Response limit · 512 tokens')
    await expect(summary).toContainText('These are the default limits for chat.')
    await settings.press('Enter')
    await expect(model).toHaveValue('a'.repeat(64))
    await expect(modal.locator('[data-service-limits]')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(modal).toHaveCount(0)
    await simulate('service-limits')
    await simulate('advanced')
    await expect(page.locator('.config,.hud-config')).toHaveCount(0)
    await expect(summary).not.toContainText('These are the default limits for chat.')
    for(const [language,label] of [['it','Parametri GGUF'],['es','Ajustes GGUF'],['fr','Paramètres GGUF'],
      ['de','GGUF-Einstellungen'],['en','GGUF settings']]){
      await simulate(language)
      await expect(button(label)).toBeVisible()
    }

    // Both writes must target the local project. The service stays connected
    // with an explicit context larger than the GGUF supports.
    for(const [commandName,from,cap,to,next] of [
      ['allow-gguf-edit',4096,512,8192,48],['allow-gguf-restore',8192,48,4096,512],
    ]){
      await openLimits()
      await expect(context).toHaveValue(String(from))
      await expect(limit).toHaveValue(String(cap))
      await context.fill(String(to))
      await limit.fill(String(next))
      await command(commandName)
      await button('Apply',modal).click()
      changes.push('gguf '+to+'/'+next)
      await expect(modal).toHaveCount(0)
      await expect(summary).toContainText('GGUF context · '+(to/1024)+'K')
      await expect(summary).toContainText('Response limit · '+next+' tokens')
      const state=await check()
      assert.equal(state.session,original)
      assert.deepEqual(state.requestLimits,{context:16384,limit:2048})
      assert.deepEqual(state.local,{model:'a'.repeat(64),context:to,limit:next})
      if(next<64){
        await expect(run).toBeDisabled()
        await expect(page.getByText('Set the response limit to at least 64 tokens')).toBeVisible()
      }else await expect(run).toBeEnabled()
    }
    // A replacement session also invalidates a local dialog already open.
    await openLimits()
    await expect(context).toHaveValue('4096')
    await simulate('invalid-session')
    await expect(modal.getByRole('alert')).toContainText('The destination changed or is updating.')
    await expect(button('Apply',modal)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(modal).toHaveCount(0)
    await simulate('simple')
    await check()
  }
  async function stale(accept,commandName) {
    await expect(modal).toBeVisible()
    await simulate(commandName)
    await button(accept,modal).click()
    await expect(modal.getByRole('alert')).toContainText('Settings changed. Detect devices again.')
    await back()
    await check()
  }
  async function inventory(mode) {
    const initial=(await report()).scan
    await command(mode)
    await button('Detect devices').click()
    await expect(auto).toBeVisible()
    await frame()
    assert.ok((await report()).scan>initial)
  }
  async function select(name){
    const value=await reference.locator('option[value^="'+name+':"]').getAttribute('value')
    assert.ok(value)
    await reference.selectOption(value)
    await expect(row(name)).toHaveAttribute('data-reference','true')
  }
  const disconnect='Disconnect and continue'
  await expect(page.locator('html')).toHaveAttribute('lang','en')
  await expect(cuda).toHaveAttribute('data-recommendation','true')
  await expect(auto).toBeEnabled()
  await expect(device('CPU')).toHaveAttribute('aria-pressed','false')
  await auto.click()
  await expect(modal).toContainText('Disconnect Strata and switch to GGUF?')
  for(const name of ['test-alias','Internal GGUF','CUDA0'])await expect(modal).toContainText(name)
  await back()
  await check()
  // Same service, model, and visible label, different session ID.
  await cuda.click()
  await stale(disconnect,'invalid-session')
  await auto.click()
  await stale(disconnect,'other-project')
  await simulate('original-project')
  await simulate('busy')
  await expect(auto).toBeDisabled()
  await expect(device('Vulkan0')).toBeDisabled()
  await simulate('idle')
  await simulate('no-model')
  await expect(auto).toBeDisabled()
  await expect(page.getByText('Choose a GGUF before disconnecting the service.')).toBeVisible()
  await simulate('model')
  await expect(auto).toBeEnabled()
  for(const mode of ['threads','missing','rejected']){
    await inventory(mode)
    await expect(auto).toBeDisabled()
    await expect(page.locator('[data-recommendation="true"]')).toHaveCount(0)
    await expect(device('Vulkan0')).toBeEnabled()
  }
  await inventory('empty')
  await expect(auto).toContainText('CPU until the first comparison')
  await expect(auto).toBeEnabled()
  await expect(page.locator('[data-recommendation="true"]')).toHaveCount(0)
  await inventory('proved')
  await expect(cuda).toHaveAttribute('data-recommendation','true')
  await tab('Comparison')
  await expect(page.locator('.devicecheck')).toHaveCount(3)
  await localComparison()
  await button('Run benchmark').click()
  await expect(modal).toContainText('CUDA0')
  await stale('Start comparison','pause')
  await simulate('resume')
  await tab('Service benchmarks')
  await expect(row('new')).toHaveAttribute('data-winner','true')
  await expect(row('earlier')).toHaveAttribute('data-included','false')
  await select('old')
  await expect(row('other')).toHaveAttribute('data-winner','true')
  await expect(row('new')).toHaveAttribute('data-included','false')
  await expect(row('old')).toHaveAttribute('data-included','true')
  await expect(button('Set up Strata')).toHaveCount(0)
  await expect(page.locator('.service-lead')).toContainText('Strata took 200 ms')
  await expect(page.locator('.service-lead')).toContainText('140 ms shorter than Basalt')
  await expect(page.locator('tbody').first().locator('[data-service-job]').first()).toHaveAttribute('data-winner','true')
  await expect(page.locator('tbody').first().locator('[data-service-job]')).toHaveCount(2)
  await expect(page.locator('tbody').last().locator('[data-included="true"]')).toHaveCount(0)
  await capture(page,'benchguide-reference')
  // An equal timestamp on a second row must not replace the exact reference.
  await select('tie')
  await expect(page.locator('.service-lead')).toHaveCount(0)
  await expect(page.getByText('The fastest services tied on median time. There is no winner.')).toBeVisible()
  await expect(winner).toHaveCount(0)
  await expect(page.locator('[data-included="true"]')).toHaveCount(2)
  await select('history')
  await expect(winner).toHaveCount(0)
  await expect(row('historical')).toHaveAttribute('data-included','true')
  await expect(page.getByText(/These times are for reference only/)).toBeVisible()
  for(const name of ['estimated','partial','alias','tokens','median','stopped']){
    await select(name)
    await expect(winner).toHaveCount(0)
    await expect(page.locator('[data-included="true"]')).toHaveCount(0)
  }
  await select('old')
  await simulate('arrived')
  await expect(row('old')).toHaveAttribute('data-reference','true')
  await expect(row('other')).toHaveAttribute('data-winner','true')
  await simulate('removed')
  await expect(row('old')).toHaveCount(0)
  await expect(winner).toHaveCount(0)
  await expect(reference).toHaveValue('')
  await select('new')
  await expect(row('new')).toHaveAttribute('data-winner','true')
  await page.getByPlaceholder('Use the same label for the same variant').fill('A')
  await page.getByPlaceholder('Current version').fill('fixture')
  await button('Benchmark service').click()
  await expect(modal).toContainText(benchguideFixture.prompt)
  await stale('Confirm benchmark','invalid-session')
  await tab('Engines')
  await simulate('api')
  await page.setViewportSize({width:840,height:690})
  for(const [lang,label] of [['it','Scollega e continua'],['es','Desconectar y continuar'],['fr','Déconnecter et continuer'],['de','Trennen und fortfahren'],['en',disconnect]]){
    await simulate(lang)
    await expect(page.locator('html')).toHaveAttribute('lang',lang)
    await auto.click()
    await expect(button(label,modal)).toBeVisible()
    await expect(modal).toContainText('api-fixture')
    const overflow=await modal.evaluate(d=>Math.max(d.scrollWidth-d.clientWidth,d.getBoundingClientRect().right-innerWidth))
    assert.ok(overflow<=1,'Device confirmation overflow '+overflow)
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await check('Anthropic')
  }
  await auto.click()
  await command('will-fail')
  await button(disconnect,modal).click()
  changes.push('failed')
  await expect(modal.getByRole('alert')).toContainText('Synthetic commit failure')
  await check('Anthropic')
  await command('allow-disconnect')
  await button(disconnect,modal).click()
  changes.push('select auto')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(auto).toHaveAttribute('aria-pressed','true')
  await check(null,'auto')
  await command('allow-manual')
  await device('Vulkan0').click()
  changes.push('select Vulkan0')
  await expect(device('Vulkan0')).toHaveAttribute('aria-pressed','true')
  await check(null,'Vulkan0')
  // With the service disconnected the normal GGUF controls remain available.
  await simulate('advanced')
  await tab('Comparison')
  await expect(button('GGUF settings')).toHaveCount(0)
  const bar=page.locator('.hud-config')
  await expect(button('Choose a model · Internal GGUF · Selected',bar)).toBeVisible()
  await button('Parameters',bar).click()
  await expect(bar.getByRole('combobox',{name:'Context',exact:true})).toHaveValue('4096')
  await button('Project settings',bar).click()
  await expect(modal.getByRole('combobox',{name:'Local model',exact:true})).toHaveValue('a'.repeat(64))
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await tab('Engines')
  await simulate('simple')
  await check(null,'Vulkan0')
  // A hidden receipt must never send an archive owner to an empty history.
  await inventory('archives')
  const baseline=(await report()).scan
  await tab('Modules')
  const cudaCard=page.locator('.view-components [data-group=cuda]')
  const gpu=cudaCard.locator('[data-cuda-status]')
  await expect(cudaCard).toBeVisible()
  await expect(gpu).toHaveAttribute('data-cuda-status','absent')
  assert.equal((await report()).scan,baseline)
  await cudaCard.locator('.cuda-files > summary').click()
  const archive=key=>page.locator('.packagebox').filter({hasText:key+'.zip'})
  const acquire=archive('c').getByRole('button',{name:/^Download /})
  const install=button('Install and test',cudaCard)
  await expect(cudaCard.locator('button[data-setup-action=cuda]')).toBeEnabled({timeout:15000})
  await expect(button('Show file',archive('b'))).toBeVisible()
  await expect(archive('c')).toContainText('File missing')
  await expect(install).toHaveCount(0)
  await acquire.click()
  await expect(modal).toContainText('Download package?')
  await expect(modal).toContainText('c.zip')
  await back()
  await check(null,'Vulkan0')
  await simulate('blocked-zip')
  await expect(cudaCard.locator('button[data-setup-action=cuda]')).toBeDisabled()
  await expect(archive('c')).toContainText('Check this file')
  await archive('c').getByText('Check this file',{exact:true}).click()
  await expect(archive('c').getByText(/Check the local copy/)).toBeVisible()
  await expect(acquire).toHaveCount(0)
  // Detect devices must be reachable here and request exactly one scan.
  // The bridge rejects downloads and selections while this copy is blocked.
  const scan=(await report()).scan
  await command('probe-archives')
  await button('Detect devices',cudaCard).click()
  await expect(archive('c')).toContainText('Check this file')
  await expect(cudaCard.locator('[data-setup-action=cuda]')).toBeDisabled()
  await check(null,'Vulkan0')
  assert.equal((await report()).scan,scan+1)
  await expect(acquire).toHaveCount(0)
  await simulate('removed-zip')
  await expect(acquire).toBeEnabled()
  await simulate('offline-zip')
  await expect(acquire).toBeDisabled()
  await simulate('failed-zip')
  await simulate('online-zip')
  await acquire.click()
  await expect(modal).toContainText('Download package?')
  await command('allow-zip')
  await button('Download',modal).click()
  changes.push('retry zip')
  await expect(modal).toHaveCount(0)
  await expect(install).toHaveCount(0)
  await simulate('restored-zip')
  await expect(install).toBeVisible()
  await expect(button('Show file',archive('c'))).toBeVisible()
  await check(null,'Vulkan0')
  // The explicitly requested native install runs its own one-shot test.
  // Catalog refresh, setup preflight, receipt checks and reload stay passive.
  await command('allow-cuda')
  await install.click()
  changes.push('install cuda')
  await expect(cudaCard.locator('[data-cuda-libraries=true]')).toHaveText('Installed')
  await expect(gpu).toHaveAttribute('data-cuda-status','untested')
  await expect(gpu).toContainText('Not yet checked')
  await expect(page.locator('[data-setup-progress=cuda]')).toHaveCount(0)
  await check(null,'Vulkan0')
  assert.equal((await report()).scan,baseline+1)
  for(const [request,message] of [
    ['probe-driver','check integrity, requirements and drivers'],
    ['probe-missing','no device available with this driver'],
    ['probe-ready','Fixture CUDA'],
  ]){
    const before=(await report()).scan
    await command(request)
    await button('Detect devices',cudaCard).click()
    const available=request==='probe-ready'
    await expect(gpu).toHaveAttribute('data-cuda-status',available?'ready':'unavailable')
    await expect(available?gpu:cudaCard.getByRole('alert')).toContainText(message)
    await expect(cudaCard.locator('[data-cuda-libraries=true]')).toHaveText('Installed')
    await check(null,'Vulkan0')
    assert.equal((await report()).scan,before+1)
  }
  await expect(cudaCard.getByRole('alert')).toHaveCount(0)
  await button('Engines and GPU',cudaCard).click()
  await tab('Service benchmarks')
  await button('Set up Basalt').click()
  await expect(page.locator('[data-adapter="Basalt"]')).toHaveAttribute('aria-pressed','true')
  await expect(page.getByLabel('Model ID',{exact:true})).toHaveValue('')
  await expect(button('Test connection')).toBeDisabled()
  await check(null,'Vulkan0')
}

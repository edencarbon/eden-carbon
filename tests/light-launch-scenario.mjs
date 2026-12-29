import assert from 'node:assert/strict'
import { navigateTo } from './hud-navigation.mjs'
import { installerScenario } from './installer-scenario.mjs'

// No desktop process, model or device is used by this fixture.
export async function lightLaunchScenario(page, expect, problems, capture) {
  const hint = page.locator('[data-light-launch]')
  const info = page.locator('[data-light-info]')
  const check = async (managed = false) => {
    const {calls, faults, launch} = await page.evaluate(() => window.__isolatedReport())
    assert.deepEqual([...problems, ...faults], [])
    assert.deepEqual(launch, {start:'bench', automatic:true, gpu:true})
    assert.ok(calls.some(c => c.method==='system'))
    const allowed = ['snapshot','system','remote.signal']
    if(managed){
      allowed.push('managed.status')
      assert.ok(calls.some(c => c.method==='managed.status'))
    }
    assert.ok(calls.every(c => allowed.includes(c.method)))
  }

  await expect(page.locator('.shell.view-home')).toBeVisible()
  await expect(hint).toHaveAccessibleName('Avvio leggero')
  await check()
  await hint.click()
  await expect(info).toBeVisible()
  const reading = page.getByRole('checkbox',{name:'Monitoraggio GPU'})
  // The saved preference is on. The very first render must already show
  // suspension without depending on telemetry or allowing a profile write.
  await expect(page.locator('.threadcount')).toHaveCount(0)
  await expect(reading).toBeDisabled()
  await expect(reading).not.toBeChecked()
  await expect(page.getByText('Letture sospese per questo avvio. Il profilo resta invariato.',{exact:true})).toBeVisible()
  await check()
  await page.evaluate(()=>window.__releaseLightSample())
  await expect(page.locator('.threadcount strong')).toHaveText('4 su 8 disponibili')
  await expect(reading).toBeDisabled()
  await expect(reading).not.toBeChecked()
  await capture(page,'light-launch')
  await installerScenario(page, expect, capture)
  await check()
  await page.locator('.prefsnav').getByRole('button',{name:'Motori e componenti',exact:true}).click()
  await expect(info).toBeVisible()
  for(const width of [1440,820,390]){
    await page.setViewportSize({width,height:780})
    await expect(info).toBeVisible()
    const fit = await info.evaluate(async (el) => {
      await document.fonts.ready
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const rect = el.getBoundingClientRect()
      return rect.left >= -1 && rect.right <= innerWidth+1 && el.scrollWidth <= el.clientWidth+1
    })
    assert.equal(fit, true, 'light start settings at '+width)
  }
  await check()
  await info.getByRole('button',{name:'Modelli locali'}).click()
  const list=page.locator('.modelitem')
  await expect(list.filter({hasText:'Fixture Alpha'})).toHaveCount(1)
  await expect(list.filter({hasText:'Fixture Beta'})).toHaveCount(1)
  await check()

  // Keep the first boot's strict allowlist. On an independent light start with
  // Glimmer installed, permit the managed status read, never a start or write.
  await page.setViewportSize({width:1440,height:900})
  await page.evaluate(()=>sessionStorage.setItem('fixture:light:idle-glimmer','1'))
  await page.reload({waitUntil:'domcontentloaded'})
  await expect(page.locator('.shell.view-home')).toBeVisible()
  await expect(hint).toHaveAccessibleName('Avvio leggero')
  const managed = key => page.locator('[data-managed="'+key+'"]')
  const picker = page.locator('.view-home .goal .hud-picker[data-planned]')
  await expect(picker).toHaveAccessibleName('Scegli modello · Basalt · Glimmer 1.5 · Da avviare')
  await expect(picker.locator('bdi')).toHaveText('Glimmer 1.5',{useInnerText:true})
  await expect(managed('home').locator('h2')).toHaveText('Basalt')
  await expect(managed('state')).toHaveText('Selezionato · da caricare')
  await expect(managed('start')).toHaveAccessibleName('Avvia e collega Basalt')
  await expect(managed('start')).toBeDisabled()
  await expect(page.locator('[data-engine-switch="gguf"]')).toContainText('Ricontrolla la memoria')
  await expect(page.locator('[data-model-setup="home"]')).toHaveCount(0)
  await check(true)
  await page.evaluate(()=>window.__releaseLightSample())
  await expect(managed('start')).toBeEnabled()
  await expect(page.locator('[data-engine-switch="gguf"]')).toHaveCount(0)
  await check(true)
  await managed('manage').click()
  const choice=page.getByRole('combobox',{name:'Modello Basalt',exact:true})
  await expect(choice.locator('option:checked')).toHaveText(/^Glimmer 1\.5 · /)
  await managed('panel').locator('.managed-controls > summary').click()
  const saved = managed('autostart')
  await expect(saved).toBeChecked()
  await expect(saved).toHaveAccessibleName('Carica il modello all’avvio normale di EDEN con questo progetto')
  await expect(saved).toHaveAccessibleDescription(/In questa finestra Basalt si avvia solo su richiesta\./)
  await expect(managed('state')).toHaveText('Selezionato · da caricare')
  await check(true)

  await navigateTo(page,'system')
  await expect(page.locator('dialog[open] .hud-directory')).toHaveCount(0)
  await expect(page.locator('.view-system .meter')).toContainText('Nessun motore collegato')
  await expect(page.locator('.view-system .processes')).toContainText('Sospeso per questo avvio')
  await expect(page.locator('.view-system .meter')).not.toContainText('Nessun modello')
  await check(true)
  console.log('PASS light start, unchanged profile, visible GGUF files and idle Glimmer with saved automatic start')
}

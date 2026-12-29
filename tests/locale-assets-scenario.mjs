import {strict as assert} from 'node:assert'

// Use the packaged assets, including a failed local import and fast consecutive
// choices during setup. Neither the system language nor a real profile changes.
export async function localeAssetsScenario(page,expect,problems) {
  const panel=page.locator('.intro-shell dialog[open]')
  const option=lang=>panel.locator('.languagegrid [lang='+lang+']')
  const scripts=()=>page.evaluate(()=>performance.getEntriesByType('resource')
    .filter(row=>new URL(row.name).pathname.endsWith('.js')&&row.decodedBodySize)
    .map(row=>({name:new URL(row.name).pathname,bytes:row.decodedBodySize})))
  const titles={en:'Language and appearance',it:'Lingua e aspetto',es:'Idioma y apariencia',
    fr:'Langue et apparence',de:'Sprache und Darstellung'}
  async function check(lang) {
    await expect(page.locator('html')).toHaveAttribute('lang',lang)
    await expect(option(lang)).toHaveAttribute('aria-pressed','true')
    await expect(panel.locator('.onboarding-heading h1')).toHaveText(titles[lang])
  }
  await check('en')
  const initial=await scripts()
  await option('it').click()
  await check('it')
  assert.deepEqual(await scripts(),initial)
  await option('es').click()
  await check('es')
  const spanish=await scripts()
  assert.equal(spanish.length,initial.length+1,'Spanish should load only when selected')
  console.log('Spanish JS bytes',spanish.at(-1).bytes)
  await option('it').click()
  await check('it')
  await option('es').click()
  await check('es')
  assert.deepEqual(await scripts(),spanish)

  const origin=new URL(page.url()).origin
  await page.route(url=>url.origin===origin&&url.pathname.startsWith('/assets/')&&url.pathname.endsWith('.js'),
    route=>route.abort('failed'),{times:1})
  await option('fr').click()
  await check('en')
  await expect(panel.locator('.toast[role=alert]')).toContainText('English')
  await option('de').click()
  await check('de')
  assert.equal((await scripts()).length,spanish.length+1)
  assert.deepEqual([...problems,...await page.evaluate(()=>window.__isolatedReport().faults)],[])

  // A new document retries a missing asset. Queue choices before the first
  // translation has finished loading and check the final visible selection.
  await page.reload({waitUntil:'domcontentloaded'})
  await check('en')
  const before=await scripts()
  await panel.locator('.languagegrid').evaluate(grid=>{
    for(const lang of ['fr','de','it','fr','es'])grid.querySelector('[lang='+lang+']').click()
  })
  await check('es')
  await option('fr').click()
  await check('fr')
  assert.equal((await scripts()).length,before.length+3)
  assert.deepEqual([...problems,...await page.evaluate(()=>window.__isolatedReport().faults)],[])
  console.log('PASS five offline languages, on-demand loading, fallback, recovery and rapid choices')
}

import {strict as assert} from 'node:assert'
import {ggufLoadScenario} from './gguf-load-scenario.mjs'

// The pressure fixture supplies a 500 GiB drive with 200 GiB free.
export async function systemMetricsScenario(page,expect,problems,capture){
  const cards=page.locator('.system-metrics .gauge')
  const meter=page.locator('#system-chart')
  const command=value=>page.evaluate(v=>window.__pressureCommand(v),value)
  async function sample(kind){
    await command(kind)
    await page.waitForFunction(k=>window.__isolatedReport().last===k,kind)
  }
  async function fit(width,height){
    await page.setViewportSize({width,height})
    await page.evaluate(async()=>{
      await document.fonts.ready
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    })
    const bounds=await page.locator('.system-metrics').evaluate(parent=>{
      const {left,right}=parent.getBoundingClientRect()
      const regions=[parent,...parent.querySelectorAll('.gauge,.gauge strong,.gauge i,.meter,.meter-heading,.chartwrap,.meter-summary,.kv,.actions')]
      return {left,right,over:Math.max(...regions.map(r=>r.scrollWidth-r.clientWidth))}
    })
    assert.ok(bounds.left>=-1&&bounds.right<=width+1&&bounds.over<=1,JSON.stringify({width,bounds}))
  }
  const disk=cards.nth(2)
  await expect(cards).toHaveCount(4)
  await disk.click()
  await capture(page,'system-disk')
  await expect(disk).toContainText('300 / 500 GiB')
  await expect(disk.locator('i b.on')).toHaveCount(10)
  await expect(meter.getByRole('img')).toHaveAccessibleName(/Disco locale.*60%/)
  await expect(meter.locator('.kv').nth(0)).toContainText('60%')
  await expect(meter.locator('.kv').nth(1)).toContainText('200 GiB')
  await page.emulateMedia({forcedColors:'active'})
  await capture(page,'system-contrast')
  const contrast=await disk.locator('i b').evaluateAll(bars=>bars.map(b=>({
    color:getComputedStyle(b).backgroundColor,height:b.getBoundingClientRect().height,
  })))
  await page.emulateMedia({forcedColors:'none'})
  await sample('no-drive')
  await expect(disk.locator('strong')).toHaveText('—')
  await expect(disk).toHaveAccessibleName(/Disco.*Non disponibile/)
  await expect(meter.locator('polyline')).toHaveCount(0)
  await expect(meter.locator('.kv b').first()).toHaveText('—')
  await sample('large-drive')
  await expect(disk.locator('strong')).toHaveText('987,63 GiB / 1,75 TiB')
  await expect(meter.locator('.kv b').first()).toHaveText('55,1%')
  for(const width of [1440,1260,1170,990,820,570,390,360]){
    await fit(width,820)
    if(width===1260)await capture(page,'system-large-drive')
    if(width===360)await capture(page,'system-drive-compact')
    const widths=await disk.locator('i b').evaluateAll(nodes=>nodes.map(b=>b.getBoundingClientRect().width))
    assert.ok(widths.length===16&&Math.min(...widths)>=1,JSON.stringify({width,widths}))
  }
  await fit(1440,900)
  await cards.nth(1).focus()
  await page.keyboard.press('Enter')
  await expect(meter).toContainText('RAM disponibile')
  await sample('gpu')
  const memory=cards.filter({hasText:'RAM usata'})
  await expect(memory).toHaveAttribute('aria-pressed','true')
  await expect(memory).toBeFocused()
  await expect(meter).toContainText('RAM disponibile')
  await expect(meter).toContainText('12 GiB')
  await cards.nth(1).click()
  await expect(cards.nth(1)).toContainText('7,75 / 8 GiB')
  await expect(meter).toContainText('VRAM libera')
  await expect(meter).toContainText('256 MiB')
  await expect(meter).not.toContainText('RAM disponibile')
  await cards.first().click()
  await expect(cards.first()).toContainText('37%')
  await expect(meter).toContainText('Test 9000')
  await expect(meter).toContainText('256 MiB')
  for(const [width,height] of [[2560,1200],[1440,900],[1110,760],[820,740],[390,844],[360,780]]){
    await fit(width,height)
    if(width===1440||width===390)await capture(page,'system-gpu-'+width)
  }
  await command('advanced')
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
  for(const [code,label,average] of [
    ['it','Utilizzo GPU','Media'],['en','GPU usage','Average'],['es','Uso de GPU','Media'],
    ['fr','Utilisation du GPU','Moyenne'],['de','GPU-Auslastung','Durchschnitt'],
  ]){
    await command(code)
    await expect(page.locator('html')).toHaveAttribute('lang',code)
    await expect(meter.locator('.kv').first()).toContainText(label)
    await expect(meter.locator('.meter-summary')).toContainText(average)
    await fit(390,760)
  }
  await fit(520,700)
  await capture(page,'system-gpu-compact')
  await command('it')
  await sample('stale')
  await expect(meter).toContainText('In attesa di nuovi dati')
  await expect(cards.first().locator('strong')).toHaveText('—')
  await sample('ok')
  await expect(cards.first().locator('strong')).toHaveText('1%')
  await cards.last().click()
  await expect(meter.locator('.meter-time')).toHaveCount(0)
  await expect(meter.locator('polyline')).toHaveCount(0)
  await expect(meter.getByRole('img')).toHaveAccessibleName(/Contesto.*prima risposta/)
  await fit(360,780)
  assert.notEqual(contrast[0].color,contrast.at(-1).color,'Windows high contrast must distinguish filled and unfilled bars')
  assert.ok(contrast[0].height>contrast.at(-1).height,'High contrast bars must not rely on color alone')
  await ggufLoadScenario(page,expect,command,fit)
  assert.deepEqual(await page.evaluate(()=>window.__isolatedReport().faults),[])
  assert.deepEqual(problems,[])
}

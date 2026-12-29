import {exercise} from './app.mjs'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
assert.ok(process.argv.includes('--fresh'))
await exercise(async({page,size,shot,click,tab})=>{
 await click('Salta per ora')
 await page.locator('.hud-shell.view-home').waitFor()
 for(const z of [90,80,75]){
  await page.keyboard.press('Control+-')
  await page.locator('html[data-zoom="'+z+'"]').waitFor()
  await delay(260)
 }
 const audit=async (zoom,layout='expanded')=>{
   await page.locator('.hud-shell[data-hud-layout="'+layout+'"]').waitFor()
   const r=await page.evaluate(()=>{
     const doc=document.documentElement
     const bounds=selector=>document.querySelector(selector).getBoundingClientRect()
     const rail=bounds('.hud-shell > .hud-rail')
     // Measure the unused space from the rail's right edge to the active view.
     const frames=['.hud-shell','.hud-titlebar','main.content'].map(selector=>{
       const box=bounds(selector)
       const start=selector==='main.content'?rail.right:0
       return [selector,box.left-start,doc.clientWidth-box.right]
     })
     const label=bounds('.hud-shell > .hud-rail [data-view=studio] > span')
     return {viewport:doc.clientWidth,width:doc.scrollWidth,zoom:Number(doc.dataset.zoom),labels:label.width>0,
       railLeft:rail.left,railWidth:rail.width,frames}
   })
   assert.equal(r.zoom,zoom)
   assert.equal(r.labels,layout==='expanded')
   assert.ok(r.width<=r.viewport+1,JSON.stringify(r))
   const [min,max]=layout==='expanded'?[204,233]:[57,59]
   assert.ok(Math.abs(r.railLeft)<=1&&r.railWidth>=min&&r.railWidth<=max,JSON.stringify(r))
   for(const [name,x,y] of r.frames){
     const limit=name==='main.content'?70:1
     assert.ok(x>=-1&&x<=limit&&y>=-1&&y<=limit,JSON.stringify(r))
   }
 }
 for(const w of [2560,3180,3440,3840,5120]){
   await size(w,1380)
   await audit(75)
 }
 await page.keyboard.press('Control+=')
 await page.locator('html[data-zoom="80"]').waitFor()
 await size(3180,1700)
 await click('Avanzata',page.locator('.hud-titlebar .mode-switch'))
 await page.locator('.hud-shell[data-mode=hard]').waitFor()
 await audit(80)
 await shot('home-80-full')
 for(const view of ['spaces','studio','chat','downloads','system','hub','home']){
   await tab(view)
   if(view==='studio')await page.locator('.studio-views').waitFor()
   await audit(80)
 }
 await page.locator('[data-hud-toggle]').press('Enter')
 await audit(80,'icons')
 await page.keyboard.press('Control+0')
 await page.locator('html[data-zoom="100"]').waitFor()
 await delay(260)
 await audit(100,'icons')
 await page.locator('[data-hud-toggle]').press('Enter')
 await audit(100)
 console.log('No external gutters at 75/80% and viewport widths 2560 to 5120 CSS px across both modes')
})

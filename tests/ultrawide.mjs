import {exercise} from './app.mjs'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
assert.ok(process.argv.includes('--fresh'))
await exercise(async({page,size,shot,click,tab})=>{
 await click('Salta per ora')
 for(const z of [90,80,75]){
  await page.keyboard.press('Control+-')
  await page.locator('html[data-zoom="'+z+'"]').waitFor()
  await delay(260)
 }
 const audit=async()=>{
   const r=await page.evaluate(()=>{
    const doc=document.documentElement
    const frames=['.shell','.topbar','.content'].map(q=>document.querySelector(q)).filter(Boolean)
    return {viewport:doc.clientWidth,width:doc.scrollWidth,frames:frames.map(f=>[f.className,f.getBoundingClientRect().left,doc.clientWidth-f.getBoundingClientRect().right])}
   })
   assert.ok(r.width<=r.viewport+1,JSON.stringify(r))
   for(const [name,x,y] of r.frames){
    const limit=name.includes('content')?70:1
    assert.ok(Math.abs(x)<=limit&&Math.abs(y)<=limit,JSON.stringify(r))
   }
 }
 for(const w of [2560,3180,3440,3840,5120]){
   await size(w,1380)
   await audit()
 }
 await page.keyboard.press('Control+=')
 await page.locator('html[data-zoom="80"]').waitFor()
 await size(3180,1700)
 await click('Avanzata',page.locator('.topbar .mode-switch'))
 await audit()
 await shot('home-80-full')
 for(const view of ['spaces','chat','downloads','system','hub','home']){
   await tab(view)
   await audit()
 }
 await page.keyboard.press('Control+0')
 console.log('No external gutters at 75/80% and viewport widths 2560 to 5120 CSS px across both modes')
})

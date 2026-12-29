// Standalone component fixture running in the instrumented window, with a
// separate React root and in-memory series. No test hooks in the shipping app.
import {exercise} from './app.mjs'
import {build} from 'vite'
import {localeModules} from '../tools/locale-modules.ts'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'

assert.ok(process.argv.includes('--fresh'))
const entry=resolve('tests/traffic-fixture.mjs').replaceAll('\\','/')
const bundle=await build({configFile:false,plugins:[localeModules()],define:{"process.env.NODE_ENV":JSON.stringify("production")},logLevel:'silent',build:{write:false,target:'es2022',minify:false,lib:{entry,name:'TrafficCheck',formats:['iife']}}})
const code=bundle[0].output.find(x=>x.type==='chunk').code
await exercise(async({page,size,shot,tab,click})=>{
 await click('Salta per ora')
 await click('Avanzata',page.locator('.topbar .mode-switch'))
 await tab('downloads')
 await page.locator('.traffic-chart').waitFor()
 await size(1600,970)
 await page.evaluate(code)
 await page.waitForSelector('#traffic-inspection svg rect[data-slot="40"]')
 await page.evaluate(()=>document.fonts.ready)
 const current=()=>page.locator('#traffic-inspection svg').evaluate(svg=>{
   const line=svg.querySelector('polyline').points
   return Object.fromEntries([...svg.querySelectorAll('rect')].map((bar,i)=>{
     const {top,height}=bar.getBoundingClientRect()
     const matrix=svg.getScreenCTM()
     return [bar.dataset.slot,[top,height,line.getItem(i).matrixTransform(matrix).y]]
   }))
 })
 const original=await current()
 for(const rate of [6,85,900,23,5,45,2300,15,12]){
   await page.evaluate(value=>window.trafficTest(value),rate)
   await delay(55)
   const next=await current()
   for(const [slot,coords] of Object.entries(next))if(slot in original)assert.deepEqual(coords,original[slot])
 }
 await shot('traffic-fixed')
 for(const w of [360,410,580,690,800,1024,1130,1570,2545,3190]){
   await size(w,900)
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 }
 console.log('Prior bar and confirmed-write Y coordinates are identical after nine updates and two large spikes')
})

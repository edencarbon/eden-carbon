import {exercise} from './app.mjs'
import {execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
assert.ok(process.argv.includes('--fresh'))
await exercise(async({page,proc,size,shot,btn,click,tab})=>{
 const state=(op='state')=>JSON.parse(execFileSync('py.exe',['-3.13','-B','tests/native_dialog.py',String(proc.pid),op],{encoding:'utf8',windowsHide:true}))
 const original=state()
 console.log('Native window',original)
 assert.ok(original.sizing)
 assert.ok(original.outer[1]-original.client[1]<20)
 assert.equal(await page.locator('dialog[open] .win-caption button').count(),3)
 await click('Salta per ora')
 if(!process.argv.includes('--layouts-only')){
 const frame=page.locator('header.topbar .win-caption')
 await click('Ingrandisci finestra',frame)
 await frame.locator('[data-maximized=true]').waitFor()
 assert.equal(state().maximized,true)
 await click('Ripristina finestra',frame)
 await frame.locator('[data-maximized=false]').waitFor()
 assert.equal(state().maximized,false)
 await click('Riduci a icona',frame)
 await delay(350)
 assert.equal(state().minimized,true)
 state('unminimize')
 await delay(350)
 assert.equal(state().minimized,false)
 await page.keyboard.press('F11')
 await frame.waitFor({state:'hidden'})
 await page.keyboard.press('Escape')
 await frame.waitFor()
 await shot('frame-home')
 }
 for (const v of ['home','noca','nodes']){
   await size(1540,930)
   await tab(v)
   const header=page.locator(v==='nodes'?'header.nodebar':'header.topbar')
   await header.locator('.win-close').waitFor()
   if(v==='nodes')assert.equal(await page.locator('header.topbar').isVisible(),false)
   for (const w of [2560,1920,1600,1520,1490,1440,1366,1310,1280,1190,1100,1050,965,910,845,745,720,620,550,480,428,390,360,320]){
     await size(w,w>900?960:690)
     const analysis=await header.evaluate(el=>{
       const boxes=[...el.querySelectorAll('button')].map(e=>[e,e.getBoundingClientRect()]).filter(p=>p[1].width&&p[1].height)
       const name=el=>el.getAttribute('aria-label')||el.innerText
       const violations=[]
       for(const [a,r] of boxes){
         if(r.right>innerWidth+1||r.left< -1||r.top< -1)violations.push(name(a)+' exceeds window')
         for(const [b,s] of boxes)if(a!==b&&r.left<s.right-1&&r.right>s.left+1&&r.top<s.bottom-1&&r.bottom>s.top+1)violations.push(name(a)+' vs '+name(b))
       }
       const free=[...Array(Math.floor(innerWidth/8))].some((_,i)=>document.elementFromPoint(i*8,6)?.hasAttribute('data-tauri-drag-region'))
       return {violations,free}
     })
     if([360,845,1366,1920].includes(w))await shot('frame-'+v+'-'+w)
     assert.deepEqual(analysis,{violations:[],free:true},v+' at '+w+'px '+JSON.stringify(analysis))
   }
 }
 console.log('72 responsive layouts and drag regions passed including the node editor')
 if(!process.argv.includes('--layouts-only'))console.log('Window minimize, restore, maximize and F11 passed')
})
await exercise(async({page,proc})=>{
 await page.locator('header.topbar .win-close').click({noWaitAfter:true}).catch(e=>{if(!page.isClosed())throw e})
 for(let i=0;i<80&&proc.exitCode===null;i++)await delay(60)
 assert.equal(proc.exitCode,0)
 console.log('Closed gracefully from the new window button')
})

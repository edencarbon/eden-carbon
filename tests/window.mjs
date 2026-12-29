import {exercise} from './app.mjs'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
assert.ok(process.argv.includes('--fresh'))
async function scale(page,n){
 await page.locator('html[data-zoom="'+n+'"]').waitFor()
 await delay(240)
 const {width,body,button,layout,compact,expanded}=await page.evaluate(()=>({
   width:innerWidth,body:document.documentElement.scrollWidth,
   button:document.querySelector('.hud-titlebar .zoom-toggle span').textContent,
   layout:document.querySelector('.hud-shell').dataset.hudLayout,
   compact:document.querySelector('.hud-shell > .hud-rail')?.dataset.compact,
   expanded:document.querySelector('[data-hud-toggle]').getAttribute('aria-expanded'),
 }))
 console.log(n+'%',width,body,button,layout)
 assert.equal(button,n+'%')
 assert.ok(body<=width+1,'Page clips at '+n+'%')
 assert.equal(layout,width<820?'drawer':width<1110?'icons':'expanded','Sidebar at '+n+'%, '+width+' CSS px')
 assert.equal(compact,layout==='drawer'?undefined:String(layout==='icons'))
 assert.equal(expanded,String(layout==='expanded'))
}
async function closeZoom(page){
 await page.keyboard.press('Escape')
 await page.locator('.view-menu').waitFor({state:'hidden'})
 await page.locator('.hud-titlebar .zoom-toggle:focus').waitFor()
}
async function tools(page,shot){
 const drawer=(await page.locator('.hud-shell').getAttribute('data-hud-layout'))==='drawer'
 if(drawer)await page.locator('[data-hud-toggle]').press('Enter')
 const open=page.locator(drawer?'dialog[open] [data-hud-tools]':'.hud-shell > .hud-rail [data-hud-tools]')
 await open.waitFor()
 await open.press('Enter')
 const directory=page.getByRole('dialog',{name:'Strumenti',exact:true})
 await directory.locator('input:focus').waitFor()
 await page.keyboard.press('ArrowDown')
 await directory.locator('.hud-directory-results button:focus').waitFor()
 await page.keyboard.press('ArrowUp')
 await directory.locator('input:focus').waitFor()
 if(shot)await shot('layout-more')
 await page.keyboard.press('Escape')
 await directory.waitFor({state:'hidden'})
 await page.locator(drawer?'[data-hud-toggle]:focus':'[data-hud-tools]:focus').waitFor()
}
await exercise(async({page,click,tab,shot})=>{
 await click('Salta per ora')
 await page.locator('.hud-shell.view-home').waitFor()
 await scale(page,100);await shot('layout-dark')
 const popup=page.locator('.view-menu')
 await click('Vista e zoom')
 await click('Ingrandisci interfaccia',popup);await scale(page,110)
 await closeZoom(page)
 await page.keyboard.press('Control+=');await scale(page,125)
 await shot('layout-125')
 await page.keyboard.press('Control+-');await scale(page,110)
 await page.keyboard.press('Control+0');await scale(page,100)
 await click('Vista e zoom')
 await shot('layout-view')
 await click('Ingrandisci finestra',popup)
 await page.locator('.hud-titlebar .win-max[data-maximized="true"]').waitFor()
 await click('Vista e zoom')
 await click('Ripristina finestra',popup)
 await page.locator('.hud-titlebar .win-max[data-maximized="false"]').waitFor()
 await page.keyboard.press('F11')
 await page.locator('html.window-fullscreen').waitFor()
 await page.keyboard.press('F11')
 await page.locator('html.window-fullscreen').waitFor({state:'detached'})
 await tools(page,shot)
 for(const n of [110,125,140,150,175,200]){
   await page.keyboard.press('Control+=');await scale(page,n)
 }
 await shot('layout-200')
 await tools(page)
 await page.keyboard.press('Control+0');await scale(page,100)
 await tab('chat')
 await scale(page,100)
 await page.keyboard.press('F11');await page.locator('html.window-fullscreen').waitFor()
 await page.keyboard.press('Escape');await page.locator('html.window-fullscreen').waitFor({state:'detached'})
 await click('Vista e zoom')
 await click('Riduci interfaccia',popup);await scale(page,90)
 await closeZoom(page)
 await page.keyboard.press('Control+0');await scale(page,100)
 await page.keyboard.press('Control+=');await scale(page,110)
 await shot('layout-chat')
 console.log('Zoom, maximize/restore, full screen and Escape passed')
})
await exercise(async({page})=>{
 await scale(page,110)
 await page.keyboard.press('Control+0');await scale(page,100)
 console.log('Zoom preference restored after restart')
})

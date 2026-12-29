import {exercise} from './app.mjs'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
assert.ok(process.argv.includes('--languages'))
async function fits(page,tag){
 const stats=await page.evaluate(()=>{
 const shifted=[...document.querySelectorAll('button,select,input,textarea')].filter(el=>{const b=el.getBoundingClientRect();return b.width&&b.height&&(b.right>innerWidth+3||b.left<-3)&&!el.closest('.popup,.tabs,.prefsnav,.react-flow,.block,.cm-editor,.scroll')}).map(el=>el.title||el.innerText||el.placeholder).slice(0,5)
 const hud=[...document.querySelectorAll('.hud-titlebar,nav.hud-rail')].map(el=>el.scrollWidth-el.clientWidth)
 return {width:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,shifted,hud}
 })
 if(stats.width>stats.client+1||stats.shifted.length)console.log(tag,stats)
 assert.ok(stats.width<=stats.client+1,'Page overflow '+tag)
 assert.ok(stats.hud.every(extra=>extra<=1),'Navigation overflow '+tag)
}
await exercise(async({size,shot,page,click,tab,btn,cdp})=>{
 await size(1440,900)
 const dialog=page.locator('dialog[open]')
 await btn('English',dialog).waitFor()
 assert.equal(await btn('English',dialog).getAttribute('aria-pressed'),'true')
 assert.equal(await dialog.locator('.langflag').count(),5)
 await shot('languages-en')
 for(const [name,code,title] of [['Deutsch','de','Sprache auswählen'],['Español','es','Elige tu idioma'],['Français','fr','Choisissez votre langue'],['English','en','Choose your language']]){
   await click(name,dialog)
   await dialog.getByText(title,{exact:true}).waitFor()
   assert.equal(await page.locator('html').getAttribute('lang'),code)
 }
 await click('Light',dialog)
 await page.locator('html[data-theme=light]').waitFor()
 await shot('languages-light')
 await size(384,640);await fits(page,'setup-small');await shot('first-small')
 await size(1440,900)
 await click('Continue',dialog)
 await shot('first-en')
 await click('Skip for now',dialog)
 await dialog.waitFor({state:'hidden'})
 await shot('home-en')
 await page.keyboard.press('Control+,')
 await page.locator('.view-settings').waitFor()
 await click('Use Windows setting')
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]})
 await page.locator('html[data-theme=dark]').waitFor()
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]})
 await page.locator('html[data-theme=light]').waitFor()
 await click('Light')
 await click('Italiano')
 await page.getByText('Aspetto',{exact:true}).waitFor()
 await shot('impostazioni-light')
 await click('Motori e componenti')
 const energy=page.locator('.energypick select')
 await energy.selectOption('fast')
 await page.waitForFunction(()=>{const a=document.querySelector('.threadcount strong')?.textContent?.match(/\d+/g);return a&&a[0]===a[1]})
 console.log('English first, all five language options, Windows + dark + light themes and adaptive thread budget OK')
 await shot('energie')
 await tab('home')
 for(const [w,h,dpr] of [[1600,1000,1],[1440,900,1.25],[2560,1440,1],[1024,720,1.5],[800,600,1],[640,460,1],[390,720,1],[360,380,1]]){
  await size(w,h,dpr)
  const layout=w<820?'drawer':w<1110?'icons':'expanded'
  const home=page.locator('.view-home[data-hud-layout="'+layout+'"]')
  await home.locator('.hud-titlebar [data-hud-toggle]').waitFor()
  await home.locator('nav.hud-rail [data-view="home"][aria-current="page"]').waitFor({state:layout==='drawer'?'hidden':'visible'})
  if([1600,390,800,360].includes(w))await shot('home-light-'+w)
  await fits(page,'home-'+w)
 }
 for(const v of ['chat','automations','studio','settings','hub','components','system','spaces']){
  await tab(v)
  if(v==='automations')await page.locator('.rt-editor').waitFor()
  if(v==='studio'){
   await page.locator('.gen-editor').waitFor()
   assert.equal(await btn('Genera',page.locator('.studio-views')).getAttribute('aria-pressed'),'true')
  }
  await delay(200);await fits(page,v+'-small')
 }
 await size(1440,900)
 await click('Avanzata',page.locator('.hud-titlebar .mode-switch'))
 await page.locator('.shell[data-mode=hard]').waitFor()
 await tab('chat')
 const separator=page.getByRole('separator',{name:'Ridimensiona dettagli'})
 await separator.waitFor({state:'hidden'})
 await click('Mostra dettagli')
 await separator.focus();await separator.press('ArrowLeft')
 assert.equal(await separator.getAttribute('aria-valuenow'),'32')
 await click('Nascondi dettagli')
 await separator.waitFor({state:'hidden'})
 await click('Mostra dettagli')
 await separator.waitFor()
 await shot('chat-light')
 console.log('DPI and small viewport checks, chat keyboard resize and panel toggle OK')
})
await exercise(async({page,tab})=>{
 await page.locator('html[data-theme=light][lang=it]').waitFor()
 await tab('chat')
 assert.equal(await page.getByRole('separator',{name:'Ridimensiona dettagli'}).getAttribute('aria-valuenow'),'32')
 console.log('Italian, light and chat panel size restored on restart')
})

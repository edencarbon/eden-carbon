// An authorized, local text GGUF is the only weight used. No service requests.
import {exercise,qa} from './app.mjs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
const prompt='Riporta il giorno di apertura della biblioteca con una frase.'
const fit=async (page,size,width,height)=>{
 await size(width,height)
 const extent=await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth])
 assert.ok(extent[1]<=extent[0]+1,'Unexpected horizontal overflow '+extent)
}
await exercise(async({page,tab,shot,btn,click,size,pick,fileDialog})=>{
 await size(1540,960)
 if(await btn('Importa GGUF').isVisible()){
   await click('Importa GGUF');console.log(pick())
   await click('Importa e usa');await page.getByLabel('Messaggio',{exact:true}).waitFor({timeout:30000})
 }
 await tab('arena')
 await page.getByLabel('Richiesta comune').fill(prompt)
 await page.locator('.arena input[type=file]').setInputFiles({name:'apertura.txt',mimeType:'text/plain',buffer:Buffer.from('La biblioteca apre venerdì.')})
 await page.getByRole('button',{name:'Rimuovi apertura.txt'}).waitFor()
 await page.getByLabel('Confronto cieco').check()
 await page.getByLabel('Token per risposta').fill('64')
 await click('Aggiungi modello');await click('Rimuovi C')
 await page.locator('.toast').waitFor({state:'hidden',timeout:8500})
 await shot('arena-setup')
 await fit(page,size,390,780);await shot('arena-compact')
 await fit(page,size,1440,900)
 await click('Rivedi confronto')
 await page.locator('dialog .arena-review').getByText(/venerdì/).or(page.locator('dialog .arena-review').filter({hasText:'venerdì'})).first().waitFor()
 await click('Avvia confronto')
 await btn('Rivela modelli').waitFor({timeout:42000})
 assert.equal(await page.locator('.arena-answer').count(),2)
 assert.equal(await page.locator('.arena-metrics').count(),0)
 assert.equal(await page.locator('article .markdown').count(),2)
 assert.ok(!/qwen|q4_k_m|cpu|cuda/i.test(await page.locator('.arena-grid').innerText()))
 await click('A · 4/5')
 await page.locator('.arena-stars button[aria-pressed=true]').waitFor()
 await shot('arena-blind')
 await click('Rivela modelli')
 await page.locator('.arena-metrics').last().waitFor()
 assert.equal(await page.locator('.arena-metrics').count(),2)
 assert.match(await page.locator('article').first().innerText(),/Q4_K_M/)
 await page.locator('.toast').waitFor({state:'hidden',timeout:8500})
 await fit(page,size,1500,1050)
 await shot('arena-revealed')
 const folder=join(qa,'exports');mkdirSync(folder,{recursive:true})
 for(const [name,extension] of [['JSON','json'],['Markdown','md']]){
   const path=join(folder,randomUUID()+'.'+extension)
   await click(name);console.log(fileDialog('document',path))
   for(let i=0;i<60&&!existsSync(path);i++)await delay(60)
   const output=readFileSync(path,'utf8')
   if(extension==='json'){
     const report=JSON.parse(output)
     assert.equal(report.results[0].rating,4)
     assert.equal(report.results.length,2)
     assert.equal(report.attachments[0],'apertura.txt')
     assert.ok(!output.includes('connection'))
   } else assert.match(output,/Model Arena/)
 }
 await fit(page,size,360,600)
 console.log('Both responses, attachment, anonymous scoring and GGUF metadata verified')
})
await exercise(async({page,tab,click,btn,size})=>{
 await size(1400,920)
 await tab('arena')
 await page.getByLabel('Confronti salvati').selectOption({index:1})
 await page.locator('.arena-metrics').last().waitFor()
 assert.equal(await btn('A · 4/5').getAttribute('aria-pressed'),'true')
 await click('Ripeti con modifiche')
 assert.equal(await page.getByLabel('Richiesta comune').inputValue(),prompt)
 await page.getByLabel('Richiesta comune').fill('Elenca tutti i numeri da 1 a 1000, in ordine crescente.')
 await page.getByLabel('Token per risposta').fill('1024')
 await click('Rivedi confronto');await click('Avvia confronto')
 await click('Interrompi B')
 await click('Ferma confronto')
 await btn('Rivela modelli').waitFor({timeout:15000})
 await delay(150)
 assert.match(await page.locator('.arena-grid').innerText(),/Interrotto/)
 console.log('Reopen, edit and repeat, individual and room cancellation passed')
})

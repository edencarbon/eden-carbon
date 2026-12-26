// Public metadata + a preseeded complete .part from the approved test model.
// No new model bytes are requested from the network.
import {exercise,data} from './app.mjs'
import {copyFileSync,mkdirSync,readFileSync,statSync,constants} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import assert from 'node:assert/strict'
assert.ok(process.argv.includes('--fresh'))
const known=JSON.parse(readFileSync('src-tauri/catalog.json','utf8'))[0]
const file=process.env.EDEN_TEST_MODEL||join('.local','test-models',known.file)
assert.equal(statSync(file).size,known.bytes)
assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),known.id)
await exercise(async({size,shot,page,btn,click,tab})=>{
 await size(1600,1000)
 await click('Salta per ora')
 await tab('hub')
 await click('Catalogo online')
 await shot('catalog')
 const dialog=page.locator('dialog[open]').last()
 const panel=page.locator('.discovery')
 const variants=panel.getByLabel('Variante',{exact:true})
 for(const label of ['Abliterated','Uncensored','Unrestricted','Unfiltered','Unbound','Tutte le varianti']){
   await variants.selectOption({label})
 }
 await click('GGUF',panel)
 await panel.getByLabel('Lingua dichiarata',{exact:true}).selectOption('it')
 await click('Cerca online',panel)
 await panel.locator('.cataloghits .modelitem').first().waitFor({timeout:42000})
 assert.equal(await panel.locator('.cataloghits .modelitem').filter({hasNotText:'Italiano'}).count(),0)
 console.log('Combined GGUF + Italian tag OK')
 for(const [kind,author,term] of [['Basalt','jesdga','Qwen'],['Strata','strata-engine','Qwen'],['GGUF','Qwen','Qwen2.5-0.5B-Instruct-GGUF']]){
   await click('Azzera',panel)
   await click(kind,panel)
   await panel.getByPlaceholder('Tutti gli autori').fill(author)
   await panel.getByPlaceholder('Cerca per nome o famiglia').fill(term)
   await click('Cerca online',panel)
   await panel.locator('.cataloghits .modelitem').first().waitFor({timeout:42000})
   const selected=panel.locator('.cataloghits button.grow').filter({hasText:kind==='GGUF'?known.repo:author+'/'}).first()
   await selected.click()
   await page.locator('.filechoice').first().waitFor({timeout:42000})
   if(kind==='GGUF')await panel.getByPlaceholder('Nome del file o quantizzazione').fill('q4_k_m')
   const current=panel.locator('.filechoice[aria-pressed=true]'),name=await current.innerText()
   assert.ok(name.toLowerCase().includes('.'+kind.toLowerCase()))
   await shot('catalog-'+kind)
   if(kind!=='GGUF'){
    const button=panel.locator('.catalogside').getByRole('button',{name:/^Scarica /}).first()
    if(await button.isEnabled()){
      await button.click()
      await dialog.getByText('Conferma download').waitFor()
      await click('Annulla',dialog)
    }
    console.log(kind,'file selection and metadata OK')
    continue
   }
   assert.ok(name.includes(known.file))
   await panel.locator('.catalogside').getByRole('button',{name:/^Scarica /}).click()
   await dialog.getByText(known.id,{exact:true}).waitFor()
   await dialog.getByText(known.revision,{exact:true}).waitFor()
   await shot('catalog-confirm')
   const folder=join(data,'Modelli')
   mkdirSync(folder,{recursive:true})
   copyFileSync(file,join(folder,known.id+'.part'),constants.COPYFILE_EXCL)
   await dialog.getByRole('button',{name:/^Scarica /}).click()
   await btn('Usa nella chat').waitFor({timeout:22000})
   await shot('catalog-completed')
   await click('Limiti')
   await dialog.getByLabel('Download simultanei',{exact:true}).selectOption('2')
   await dialog.getByRole('spinbutton').fill('12')
   await dialog.getByRole('checkbox').check()
   await click('Salva limiti',dialog)
   await dialog.waitFor({state:'hidden'})
   await click('Limiti')
   assert.equal(await dialog.getByRole('spinbutton').inputValue(),'12')
   assert.equal(await dialog.getByRole('checkbox').isChecked(),true)
   await click('Ripristina valori',dialog);await click('Salva limiti',dialog)
   await dialog.waitFor({state:'hidden'})
   console.log('Transfer count, bandwidth and inference deferral persisted and reset OK')
   await click('Usa nella chat')
   const box=page.getByLabel('Messaggio',{exact:true})
   await box.fill('Scrivi la parola ciao.');await box.press('Enter')
   await page.locator('.bubble.assistant .markdown').first().waitFor({timeout:22000})
   console.log('GGUF full partial from approval cache -> digest verified -> model registered -> real chat OK')
 }
})

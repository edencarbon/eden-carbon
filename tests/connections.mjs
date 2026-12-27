import {exercise} from './app.mjs'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
const key=randomUUID(),calls=[]
let redirect=true,waiting
const server=createServer(async(req,res)=>{
  let raw=''
  for await (const chunk of req)raw+=chunk
  assert.equal(req.method,'POST')
  assert.equal(req.url,'/v1/chat/completions')
  assert.equal(req.headers.authorization,'Bearer '+key)
  const body=JSON.parse(raw)
  assert.equal(body.messages.length,1)
  calls.push(body)
  assert.equal(body.model,'qa-local')
  if(redirect){
    redirect=false
    res.writeHead(307,{Location:'/never'});res.end()
    return
  }
  if(body.messages[0].content==='Attendi'){
    waiting=once(res,'close');res.writeHead(200,{'Content-Type':'text/event-stream'})
    res.write('data: '+JSON.stringify({choices:[{delta:{content:'Parziale'}}]})+'\n\n')
    return
  }
  if(body.stream_options?.include_usage){
    assert.ok([8,64].includes(body.max_tokens))
    const count=body.max_tokens
    await delay(body.reasoning_effort?40:140)
    res.writeHead(200,{'Content-Type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{content:'Test fixture'}}],usage:{prompt_tokens:35,completion_tokens:count,total_tokens:35+count}}))
    return
  }
  if(body.max_tokens===24){
    res.writeHead(200,{'Content-Type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{content:'OK'}}]}))
    return
  }
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const out=Buffer.from('data: '+JSON.stringify({choices:[{delta:{reasoning_content:'hidden',content:'Città '}}]})+'\r\n\r\ndata: '+JSON.stringify({choices:[{delta:{content:'di prova'},finish_reason:'stop'}],usage:{total_tokens:12,prompt_tokens:7,completion_tokens:5}})+'\n\ndata: [DONE]\n\n')
  const i=out.indexOf(Buffer.from('à'))+1
  res.write(out.subarray(0,i));await delay(60);res.end(out.subarray(i))
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const {port}=server.address()
try{
 await exercise(async({size,shot,page,btn,click,tab})=>{
  await size(1600,1000)
  if(await btn('Salta per ora').isVisible())await click('Salta per ora')
  await tab('connections')
  await click('Servizi locali',page.locator('.tabs'))
  const dialog=page.locator('dialog[open]').last()
  for(const name of ['Basalt','Strata','Ollama','LM Studio','vLLM','Compatibile']){
   await page.locator('.adaptergrid button').filter({hasText:name}).first().click()
   await page.getByRole('heading',{name:'Collega '+name}).waitFor()
   if(name==='Strata')await shot('strata')
  }
  const probe=async name=>{
   await page.locator('.adaptergrid button').filter({hasText:name}).click()
   await page.getByLabel('Porta',{exact:true}).fill(String(port))
   await page.getByLabel('Identificatore del modello').fill('qa-local')
   await page.getByLabel('Chiave facoltativa').fill(key)
   const prev=calls.length
   await click('Prova collegamento')
   await dialog.getByText('Reply with the single word OK.').waitFor()
   assert.equal(calls.length,prev)
   await click('Invia prova',dialog)
  }
  await probe('Basalt')
  await page.getByText(/Reindirizzamento rifiutato/).first().waitFor()
  await probe('Basalt')
  await btn('Usa nella chat').waitFor()
  assert.equal(calls.length,2)
  assert.equal(calls.at(-1).reasoning_effort,'none')
  const benchmark=async()=>{
    await click('Usa nella chat');await click('Misura questo servizio')
    await page.getByPlaceholder('Stessa dicitura per la stessa variante').fill('Fixture A Q4')
    await page.getByPlaceholder('Versione in uso').fill('0.1-test')
    await click('Misura servizio');await click('Conferma misura',dialog)
    await page.getByText(/Completato · Prova completata/).first().waitFor({timeout:15000})
  }
  await benchmark()
  assert.equal(calls.length,6)
  await click('Cambia servizio');await click('Scollega servizio')
  await btn('Prova collegamento').waitFor()
  await probe('Strata')
  await benchmark()
  await page.getByRole('heading',{name:'Più rapido · Basalt'}).waitFor()
  assert.equal(calls.length,11)
  assert.equal(calls.at(-1).reasoning_effort,undefined)
  await tab('chat')
  const box=page.getByLabel('Messaggio',{exact:true})
  await box.fill('Richiesta controllata')
  await box.press('Enter')
  await dialog.getByText('Richiesta controllata',{exact:true}).waitFor()
  await click('Annulla',dialog)
  assert.equal(calls.length,11)
  assert.equal(await box.inputValue(),'Richiesta controllata')
  await box.press('Enter')
  await shot('service-preview')
  await click('Conferma invio',dialog)
  await page.locator('.bubble.assistant .markdown').getByText('Città di prova',{exact:true}).waitFor()
  assert.equal(calls.length,12)
  assert.equal(calls.at(-1).messages[0].content,'Richiesta controllata')
  assert.ok(!(await page.locator('body').innerText()).includes(key))
  await box.fill('Attendi');await box.press('Enter')
  await click('Conferma invio',dialog)
  await page.locator('.stream').getByText('Parziale').or(page.locator('.stream').filter({hasText:'Parziale'})).first().waitFor()
  await click('Interrompi')
  await page.getByText(/Interrotto su richiesta/).first().waitFor()
  await Promise.race([waiting,delay(2500).then(()=>{throw Error('Connection not closed')})])
  await page.locator('.bubble.assistant .markdown').getByText('Parziale',{exact:true}).waitFor()
  assert.equal(calls.length,13)
  await click('Profilo')
  await page.getByRole('checkbox',{name:'Solo locale'}).check()
  await click('Salva',dialog)
  await tab('connections')
  await click('Servizi locali',page.locator('.tabs'))
  assert.equal(await btn('Prova collegamento').isDisabled(),true)
  await page.getByText(/Solo locale blocca/).first().waitFor()
  console.log('Six adapters selectable. Local HTTP fixture: JSON, SSE, preview, refusal of redirects, cancellation with partial reply, offline revocation OK.')
 })
 await exercise(async({tab,page,click})=>{
  await tab('connections')
  await click('Servizi locali',page.locator('.tabs'))
  await page.getByText(/Solo locale blocca/).first().waitFor()
  assert.equal(await page.getByLabel('Chiave facoltativa').inputValue(),'')
  assert.equal(await page.getByLabel('Identificatore del modello').inputValue(),'')
  console.log('Restart: no key or active external server retained')
 })
}finally{server.closeAllConnections();server.close()}

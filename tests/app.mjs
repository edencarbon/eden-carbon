import {chromium} from '@playwright/test'
import {spawn,execFileSync} from 'node:child_process'
import {existsSync,readFileSync,mkdirSync,writeFileSync,statSync,appendFileSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import {createServer} from 'node:net'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
export const qa=resolve('.local/qa')
mkdirSync(qa,{recursive:true})
const runId=join(qa,'profile.id')
if(!existsSync(runId)||process.argv.includes('--fresh')){
 const id=randomUUID().replaceAll('-','')
 writeFileSync(runId,id);appendFileSync(join(qa,'owned-profiles.txt'),id+'\n')
}
const profile=readFileSync(runId,'ascii').trim()
assert.match(profile,/^[0-9a-f]{32}$/)
export const data=join(process.env.LOCALAPPDATA,'local.eden.carbon','Profili',profile,'Dati')
const installed=process.argv.includes('--installed')
const exe=installed?join(qa,'Città test','EDEN Carbon','app','EDEN Carbon.exe'):join(qa,'build','EDEN Carbon QA.exe')
const cmd=(pid,op,...args)=>execFileSync('py.exe',['-3.13','-B','tests/native_dialog.py',String(pid),op,...args],{windowsHide:true,encoding:'utf8',timeout:20000})
const unused=async()=>{const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const {port}=server.address();await new Promise(r=>server.close(r));return port}
export async function launch(copy){
 if(copy)assert.match(copy,/^[0-9a-f]{32}$/)
 assert.ok(existsSync(exe),'Run tools/smoke-setup.ps1 first.')
 let port=await unused()
 const errors=[],external=[]
 const start=Date.now()
 const web=join(qa,'wv-'+profile+(copy?'-'+copy:''))
 const proc=spawn(exe,['--profile-id',profile,...(copy?['--restore-id',copy]:[])],{cwd:dirname(exe),windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_USER_DATA_FOLDER:web,...installed?{WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port}:{}}})
 assert.ok(Number.isInteger(proc.pid)&&proc.pid>0)
 let browser,page,cdp
 async function close(){
   try{
    if(proc.exitCode===null)cmd(proc.pid,'close')
    if(browser)await browser.close().catch(()=>{})
   }finally{
    for(let i=0;i<60&&proc.exitCode===null;i++)await delay(60)
    if(proc.exitCode===null){proc.kill();throw Error('Test application did not exit cleanly')}
   }
 }
 try{
 if(!installed){
  const active=join(web,'EBWebView','DevToolsActivePort')
  for(let i=0;i<80;i++){
   if(existsSync(active)&&statSync(active).mtimeMs>start-100){port=Number(readFileSync(active,'ascii').split('\n')[0]);break}
   await delay(80)
  }
 }
 const addr='http://127.0.0.1:'+port
 for(let i=0;i<140;i++){
   if(proc.exitCode!=null)throw Error('Startup failed '+proc.exitCode)
   if(await fetch(addr+'/json/version').then(r=>r.ok,()=>false))break
   await delay(80)
 }
 browser=await chromium.connectOverCDP(addr,{timeout:6000})
 for(let i=0;i<60;i++){
  page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('tauri.localhost'))
  if(page)break
  await delay(100)
 }
 if(!page)throw Error('EDEN webview missing')
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(['warning','error'].includes(m.type()))errors.push(m.text().slice(0,200))})
 page.on('request',req=>{const url=new URL(req.url());if(['http:','https:'].includes(url.protocol)&&!['tauri.localhost','ipc.localhost'].includes(url.hostname))external.push(url.origin)})
 page.setDefaultTimeout(7500)
 cdp=await page.context().newCDPSession(page)
 const size=async(width,height,dpr=1)=>{await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:dpr});await delay(200)}
 const shot=async(name)=>{await page.evaluate(()=>document.fonts.ready);await delay(220);await page.screenshot({path:join(qa,name+'.png'),animations:'disabled',timeout:9000})}
 const btn=(name,root=page)=>root.getByRole('button',{name,exact:true})
 const click=async(name,root)=>btn(name,root).click()
 const tab=async view=>{const item=page.locator('button[data-view="'+view+'"]');if(!await item.isVisible())await click('Altro');if(!await item.isVisible()&&await page.locator('.advanced-nav>summary').isVisible())await page.locator('.advanced-nav>summary').click();await item.click();await page.locator('.view-'+view).waitFor()}
 const pick=()=>cmd(proc.pid,'pick',resolve(process.env.EDEN_TEST_MODEL||'.local/test-models/qwen2.5-0.5b-instruct-q4_k_m.gguf'))
 await page.locator('.shell,.splash p').first().waitFor({timeout:15000})
 if(!await page.locator('.shell').isVisible())throw Error('Boot failed: '+await page.locator('.splash p').innerText())
 if(!existsSync(data))throw Error('Unexpected data profile')
 console.log(installed?'Installed':'Instrumented','window ready in',Date.now()-start,'ms')
 if(!process.argv.includes('--languages')&&await page.getByRole('button',{name:'Italiano',exact:true}).isVisible()){
   await click('Italiano');await click('Continua');await btn('Salta per ora').waitFor()
 }
 const cuda=()=>cmd(proc.pid,'cuda',...['cudart-llama-bin-win-cuda-13.5-x64.zip','llama-b13665-bin-win-cuda-13.5-x64.zip'].map(n=>resolve('.local/downloads',n)))
 const packages=()=>cmd(proc.pid,'components',join(qa,'approved-packages'))
 const fileDialog=(op,path)=>cmd(proc.pid,op,path)
 return {errors,external,size,shot,page,proc,close,btn,click,tab,pick,cdp,cuda,packages,fileDialog}
 }catch(e){if(page)console.log((await page.locator('body').innerText()).slice(0,250));await close();throw e}
}
export async function exercise(fn,copy){
 const app=await launch(copy)
 try{await fn(app);assert.deepEqual(app.errors,[]);assert.deepEqual(app.external,[])}
 catch(e){await app.shot('issue').catch(()=>{});console.error(app.errors,(await app.page.locator('body').innerText().catch(()=>'' )).slice(-470));throw e}
 finally{await app.close()}
}

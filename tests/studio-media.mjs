// node tests/studio-media.mjs --unit
// node tests/studio-media.mjs --fresh   (QA app + approved offline FFmpeg package)
import {randomUUID} from 'node:crypto'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {initial,dimensions,estimate,lengthMs,normalize,outputAt,parseSubtitles,readDraft,sidecar} from '../src/studio/media/edit.ts'

function units(){
 const video={duration:4000,video:0,audio:1,width:1920,height:1080,fps:24,bitrate:2500000}
 const edit=initial(video)
 const recipe={...edit.recipe,cuts:[[500,1500],[2000,3500]],speed:125,ratio:'portrait',size:720}
 assert.equal(lengthMs(recipe),2000)
 assert.equal(outputAt(300,recipe),0)
 assert.equal(outputAt(1800,recipe),800)
 assert.equal(outputAt(2200,recipe),960)
 assert.deepEqual(dimensions(video,recipe),{width:720,height:1280})
 assert.equal(normalize({...recipe,fade:5000}).fade,1000)
 assert.equal(normalize({...recipe,muted:true,format:'wav'}).muted,false)
 assert.equal(estimate(video,{...recipe,format:'wav'}),384000)
 const cues=parseSubtitles('WEBVTT\r\n\r\n00:00.200 --> 00:01.100\r\nA\r\n\r\n00:01.650 --> 00:01.800\r\nOut\r\n\r\n00:01.900 --> 00:02.500\r\n<i>B</i>\r\n',4000)
 assert.equal(sidecar({recipe,cues},'srt'),'1\n00:00:00,000 --> 00:00:00,480\nA\n\n2\n00:00:00,800 --> 00:00:01,200\nB\n')
 assert.deepEqual(parseSubtitles(sidecar({recipe,cues},'vtt'),2000),[{from:0,to:480,text:'A'},{from:800,to:1200,text:'B'}])
 assert.throws(()=>parseSubtitles('1\nnot time\nx',2000))
 assert.throws(()=>sidecar({recipe,cues:[cues[1]]},'vtt'))
 const draft={type:'media.1',sha256:'4'.repeat(64),recipe,cues}
 assert.deepEqual(readDraft({...draft,path:'forbidden',ticket:'forbidden'},4000),draft)
 for(const change of [{format:'txt'},{speed:101},{cuts:[[0,100]]},{cuts:[[50,1000],[990,2000]]},{cuts:[[0,5000]]},{cuts:[[0,NaN]]}])
  assert.throws(()=>readDraft({...draft,recipe:{...recipe,...change}},4000))
 console.log('Media timeline, edit validation and subtitles passed')
}

function tone(){
 // Three-second nonmusical 640 Hz calibration signal, mono PCM16.
 const hz=48000,frames=hz*3
 const wav=Buffer.alloc(44+frames*2)
 wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
 wav.writeUInt32LE(hz,24);wav.writeUInt32LE(hz*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34)
 wav.write('data',36);wav.writeUInt32LE(frames*2,40)
 for(let i=0;i<frames;i++)wav.writeInt16LE(Math.round(1800*Math.sin(2*Math.PI*i*640/hz)),44+2*i)
 return wav
}

async function native(){
 if(!process.argv.includes('--fresh'))throw Error('Use an isolated --fresh profile or --unit')
 const {exercise,qa}=await import('./app.mjs')
 const folder=join(qa,'exports'),id=randomUUID().slice(0,12)
 const source=join(folder,'tone-'+id+'.wav'),output=join(folder,'cut-'+id+'.wav')
 mkdirSync(folder,{recursive:true})
 const wav=tone()
 writeFileSync(source,wav,{flag:'wx'})
 async function start({page,tab,click,size}){
   await size(1600,1000)
   await tab('studio')
   const tabs=page.locator('.studio-views')
   await tabs.waitFor()
   assert.equal(await tabs.getByRole('button',{name:'Genera',exact:true}).getAttribute('aria-pressed'),'true')
   await click('Modifica video e audio',tabs)
   const studio=page.locator('.media-studio')
   await studio.waitFor()
   return studio
 }
 async function waitForClip(studio){
   await studio.locator('.av-heading').waitFor({timeout:30000})
   const player=studio.locator('video')
   await player.evaluate(async el=>{
     if(el.readyState<2&&!el.error)await Promise.race([
      new Promise(resolve=>el.addEventListener('loadeddata',resolve,{once:true})),
      new Promise(resolve=>setTimeout(resolve,3000)),
     ])
     if(el.error||el.readyState<2||Math.abs(el.duration-3)>0.1)throw Error('WebM proxy failed to load')
   })
   assert.equal(await studio.locator('.av-track line').count(),385)
 }
 await exercise(async app=>{
  const {page,btn,click,size,tab,shot,packages,fileDialog}=app
  await size(1600,1000)
  await click('Salta per ora')
  await tab('components')
  await page.locator('button.pkg-line[data-group="ffmpeg"]').click()
  const group=page.locator('.pkg-focus article[data-group="ffmpeg"]')
  await click('Importa cartella',group)
  packages()
  await btn('Installa e verifica',group).waitFor({timeout:20000})
  await click('Installa e verifica',group)
  assert.equal(await page.locator('dialog[open]').count(),0)
  await btn('Verifica',group).waitFor({timeout:30000})
  const studio=await start(app)
  await click('Importa clip',studio)
  fileDialog('media-in',source)
  await waitForClip(studio)
  const from=studio.getByLabel('Inizio in secondi',{exact:true})
  await from.fill('0.5');await from.blur()
  await click('Annulla modifica',studio)
  assert.equal(Number(await from.inputValue()),0)
  await click('Ripeti modifica',studio)
  assert.equal(Number(await from.inputValue()),.5)
  await studio.locator('.av-subtitles summary').click()
  await studio.locator('input[type=file]').setInputFiles({name:'qa.srt',mimeType:'text/plain',buffer:Buffer.from('1\n00:00:00,600 --> 00:00:02,800\nEDEN QA')})
  const subtitle=studio.getByLabel('Testo dei sottotitoli',{exact:true})
  await subtitle.waitFor()
  assert.equal(await subtitle.inputValue(),'EDEN QA')
  await subtitle.fill('Local QA')
  await click('Salva versione',studio)
  await studio.locator('.av-heading small').filter({hasText:/^v\d+$/}).waitFor()
  for(const [w,h] of [[360,740],[950,650],[1600,1000],[2560,1440]]){
   await size(w,h)
   assert.ok(await studio.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Media overflow at '+w)
   if(w===360||w===1600)await shot('studio-media-'+w)
  }
  await click('Esporta',studio)
  fileDialog('media-out',output)
  await studio.locator('[data-media-result]').waitFor({timeout:30000})
  const raw=readFileSync(output)
  assert.equal(raw.toString('ascii',0,4),'RIFF')
  assert.equal(raw.toString('ascii',8,12),'WAVE')
  const chunk=raw.indexOf('data',12,'ascii')
  assert.ok(chunk>12)
  assert.ok(Math.abs(raw.readUInt32LE(chunk+4)-48000*2*2*2.5)<4800)
  assert.deepEqual(readFileSync(source),wav)
 })
 await exercise(async app=>{
   const studio=await start(app)
   await app.click('Ricollega',studio)
   app.fileDialog('media-in',source)
   await waitForClip(studio)
   assert.equal(Number(await studio.getByLabel('Inizio in secondi',{exact:true}).inputValue()),.5)
   await studio.locator('.av-subtitles summary').click()
   assert.equal(await studio.getByLabel('Testo dei sottotitoli',{exact:true}).inputValue(),'Local QA')
   await app.click('Chiudi montaggio',studio)
   await app.btn('Importa clip',studio).waitFor()
 })
 console.log('Verified FFmpeg, WAV trim, subtitle persistence and original relink passed')
}
units()
if(!process.argv.includes('--unit'))await native()

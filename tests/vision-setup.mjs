// In-memory manifests only. These tests never load an engine, device, model or external page.
import assert from 'node:assert/strict'
import test from 'node:test'
import {componentMatcher,setupAliases} from '../src/setup/find.ts'
import {enoughSpace,readVision,visionError,visionKey,visionOrder,visionStep,visionTTL} from '../src/setup/vision.ts'

import {visionProgress,visionTransferEngine} from '../src/setup/vision-live.ts'
import {profile,qRev,oRev,gguf,mmproj,omni,qTicket,oTicket,visionSample,visionReceipt} from './vision-setup-fixture.mjs'

test('vision progress tracks each file through pause, retry and completion without issuing a ticket',()=>{
 const base=visionReceipt(gguf)
 const read=rows=>visionProgress('qwen',rows,[mmproj])
 assert.equal(read([base]).stage,'unknown')
 assert.equal(visionProgress('qwen',[base]).stage,'partial')
 for(const state of ['queued','running','paused','error','running','checking','done','cancelled','removed']){
  const live=read([visionReceipt(omni,'error'),visionReceipt(mmproj,state),base])
  assert.equal(live.stage,state)
  assert.deepEqual(live.files.map(f=>f.stage),['done',state])
  assert.equal(live.target,['done','removed','cancelled'].includes(state)?undefined:'vision:'+mmproj)
  assert.ok(!('ticket'in live))
 }
 const failed=read([visionReceipt(gguf,'running'),visionReceipt(mmproj,'error')])
 assert.equal(failed.target,'vision:'+mmproj)
 assert.equal(failed.files[0].percent,50)
 assert.equal(visionProgress('omni',[base,visionReceipt(omni)]).stage,'done')
 assert.equal(visionProgress('omni',[base],[mmproj]).stage,undefined)
})

test('vision shortcuts only match the reviewed downloads and never infer compatibility from a filename',()=>{
 for(const id of [gguf,mmproj,omni]){
  assert.equal(visionTransferEngine(visionReceipt(id)),id===omni?'omni':'qwen')
  for(const change of [
   t=>t.meta.revision='a'.repeat(40),t=>t.meta.repo='different',t=>t.meta.license='mit',
   t=>t.meta.origin='vendor',t=>t.meta.external=!t.meta.external,t=>t.meta.component='package',
   t=>t.meta.file+='x',t=>t.meta.id='0'.repeat(64),t=>t.id='0'.repeat(64),t=>t.meta.container='other',
   t=>t.meta.bytes--,t=>t.size--,t=>t.done--,t=>t.state='other',
   t=>t.meta.weightkit=true,t=>t.meta.ticket='expired',t=>t.meta.blocked='blocked',
  ]){
   const row=visionReceipt(id)
   change(row)
   assert.equal(visionTransferEngine(row),undefined)
  }
 }
 assert.equal(visionProgress('qwen',[visionReceipt(gguf),visionReceipt(mmproj),visionReceipt(mmproj)]).stage,'partial')
})

test('local vision identifies the two bundles and computes one exact request without granting consent',()=>{
 for(const term of ['OmniParser','Qwen3-VL','Qwen3VL','mmproj','HUD'])assert.ok(componentMatcher(term)(setupAliases.imageModels))
 const source=visionSample()
 const result=readVision(source,profile)
 assert.equal(visionTTL,120000)
 assert.deepEqual(visionOrder(result,'qwen'),{profile,engine:'qwen',revision:qRev,ticket:qTicket,
  files:[gguf,mmproj],bytes:3333461920})
 assert.deepEqual(visionOrder(result,'omni'),{profile,engine:'omni',revision:oRev,ticket:oTicket,
  files:[omni],bytes:116430055})
 source.groups[0].files[0].state='present'
 assert.deepEqual(visionOrder(readVision(source,profile),'qwen').files,[mmproj])
 assert.deepEqual(visionOrder(result,'qwen').files,[gguf,mmproj])
 const needed=836180256+32*1024**2
 assert.equal(enoughSpace(836180256,needed),true)
 for(const free of [undefined,0,needed-1,NaN,Infinity])assert.equal(enoughSpace(836180256,free),false)
})

test('repair and in-progress receipts cannot grant a new download',()=>{
 for(const state of ['busy','restore','review']){
  const source=visionSample(),group=source.groups[0]
  group.files[0].state=state
  assert.throws(()=>readVision(source,profile),{message:visionError})
  delete group.ticket
  const result=readVision(source,profile)
  assert.equal(visionStep(result.groups[0]),state)
  assert.throws(()=>visionOrder(result,'qwen'),{message:visionError})
 }
 const source=visionSample()
 source.groups[0].files[1].state='restore'
 assert.deepEqual(visionOrder(readVision(source,profile),'qwen').files,[gguf])
 source.groups[0].files[0].state='present'
 delete source.groups[0].ticket
 assert.equal(visionStep(readVision(source,profile).groups[0]),'restore')
 source.groups[0].files[1].state='present'
 assert.equal(visionStep(readVision(source,profile).groups[0]),'present')
})

test('rejects a stale owner, altered file identity, unexpected terms, URL or ticket',()=>{
 for(const change of [
  data=>data.profile='wrong',data=>data.groups.pop(),data=>data.groups.push(data.groups[0]),
  data=>data.groups[0].files.reverse(),data=>data.groups[1].files.push(data.groups[0].files[0]),
  data=>data.groups[0].files[0].id=mmproj,data=>data.groups[0].files[1].file='other.gguf',
  data=>data.groups[1].license='mit',data=>data.groups[0].revision='e'.repeat(40),
  data=>data.groups[1].licensePage='https://example.invalid/',data=>data.groups[1].files[0].page='other',
  data=>data.groups[0].files[1].external=false,data=>data.groups[0].files[0].bytes++,
  data=>data.groups[0].files[1].state='done',data=>data.groups[1].ticket=qTicket,
  data=>data.groups[0].ticket='BAD',data=>delete data.groups[0].ticket,
 ]){
  const source=visionSample()
  change(source)
  assert.throws(()=>readVision(source,profile),{message:visionError})
 }
})

test('a different active chat, connectivity, model or vision receipt invalidates the displayed summary',()=>{
 const state={profile:{id:profile,offline:false},project:'p',chat:'c',paused:false,stopped:false,transfers:[],models:[]}
 const key=visionKey(state)
 for(const change of [
  s=>s.profile.id='new',s=>s.profile.offline=true,s=>s.project='other',s=>s.chat='other',s=>s.paused=true,s=>s.stopped=true,
  s=>s.models.push({id:gguf}),s=>s.transfers.push({id:mmproj}),s=>s.transfers.push({id:omni}),
 ]){
  const next=structuredClone(state)
  change(next)
  assert.notEqual(visionKey(next),key)
 }
 state.transfers.push({id:'other'})
 assert.equal(visionKey(state),key)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {localPackageChecks, localPackageRequest} from '../src/setup/plan.ts'

function fixture() {
  const pin = {code:'whisper', name:'Speech', repo:'fixture', file:'voice.zip', bytes:1024,
    revision:'v1', url:'https://example.invalid', source:'https://example.invalid/file',
    id:'a'.repeat(64), origin:'vendor', component:'package', license:'test'}
  const transfer = {id:pin.id, size:pin.bytes, done:0, state:'error', historyEntry:null, updated:41, meta:{...pin}}
  const inv = {items:[pin], stage:''}
  const state = {profile:{id:'local',offline:true},project:'p',chat:'c',transfers:[transfer]}
  return {pin, transfer, inv, state}
}

test('official packages can be checked locally after clearing history, even at zero recorded bytes', () => {
  for (const offline of [true,false]) for (const status of ['paused','error']) {
    const {state, inv, transfer} = fixture()
    state.profile.offline = offline
    transfer.state = status
    const [item] = localPackageChecks(state,inv)
    assert.equal(item.pin.code,'whisper')
    assert.deepEqual(localPackageRequest(state,inv,item), {
      profile:'local',project:'p',chat:'c',id:transfer.id,updated:41,consent:true
    })
    assert.equal(transfer.historyEntry,null)
  }
})

test('a cancelled package needs the exact surviving final-file hint before a local check', () => {
  for (const offline of [true,false]) for (const historyEntry of [null,12]) {
    const {state, inv, transfer} = fixture()
    state.profile.offline = offline
    Object.assign(transfer,{state:'cancelled',historyEntry})
    for (const hints of [{}, {[transfer.id]:40}, {other:41}]) {
      inv.cancelledPackageChecks = hints
      assert.deepEqual(localPackageChecks(state,inv),[])
    }
    inv.cancelledPackageChecks = {[transfer.id]:41}
    const [item] = localPackageChecks(state,inv)
    assert.deepEqual(localPackageRequest(state,inv,item), {
      profile:'local',project:'p',chat:'c',id:transfer.id,updated:41,consent:true
    })
    assert.equal(transfer.historyEntry,historyEntry)
    assert.equal(localPackageRequest(state,{...inv,cancelledPackageChecks:{}},item),undefined)
    for(const patch of [{done:1},{state:'removed'},{state:'done'},{updated:42},
      {meta:{...transfer.meta,file:'unrelated'}},{meta:{...transfer.meta,origin:'hf'}}]){
      const current = {...state,transfers:[{...transfer,...patch}]}
      assert.deepEqual(localPackageChecks(current,inv),[])
      assert.equal(localPackageRequest(current,inv,item),undefined)
    }
  }
})

test('no local receipt repair for altered, untrusted or ambiguous files', () => {
  for (const patch of [{component:'cuda'}, {component:'comfypack'}, {external:true}, {ticket:'external'},
    {weightkit:true}, {origin:'hf'}, {blocked:'review'}, {revision:'stale'}, {code:'wrong'},
    {file:'other'}, {license:'unknown'}, {url:'https://bad.invalid'}, {source:'https://bad.invalid'}, {id:'b'.repeat(64)}]) {
    const {state, inv, transfer} = fixture()
    Object.assign(transfer.meta,patch)
    assert.deepEqual(localPackageChecks(state,inv),[])
  }
  for(const patch of [{done:1025},{size:0},{updated:0},{updated:NaN},{state:'cancelled'},{state:'removed'},
    {state:'done'},{state:'queued'},{state:'checking'},{state:'running'}]){
    const {state, inv, transfer} = fixture()
    Object.assign(transfer,patch)
    assert.deepEqual(localPackageChecks(state,inv),[])
  }
  const {state, inv, transfer} = fixture()
  state.transfers.push(transfer)
  assert.deepEqual(localPackageChecks(state,inv),[])
  state.transfers.pop()
  inv.items.push({...inv.items[0]})
  assert.deepEqual(localPackageChecks(state,inv),[])
})

test('the click is bound to the displayed profile, receipt, project and chat', () => {
  for (const patch of [{paused:true},{stopped:true},{profile:{id:'other'}},{project:'z'},{chat:'d'}]) {
    const {state, inv} = fixture()
    const [item] = localPackageChecks(state,inv)
    assert.equal(localPackageRequest({...state,...patch},inv,item),undefined)
  }
  const {state, inv, transfer} = fixture()
  const [item] = localPackageChecks(state,inv)
  assert.equal(localPackageRequest(state,{...inv,stage:'active'},item),undefined)
  transfer.updated++
  assert.equal(localPackageRequest(state,inv,item),undefined)
  state.transfers = []
  assert.equal(localPackageRequest(state,inv,item),undefined)
})

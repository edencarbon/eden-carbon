// Pure UI rules, no renderer, native calls, real paths, models or service.
import test from 'node:test'
import assert from 'node:assert/strict'
import {nocaControls,validModelId} from '../src/noca-state.ts'

const saved = {port:8081,planning:'fixture/plan:1',general:'fixture/vision:2',
  gateway:100,agent:110,routes:120,models:130,probe:140}
const idle = {record:saved,registered:true,session:false,owned:false,
  live:{phase:'idle',agent:false,routes:false,models:false,probe:false}}
const open = {...idle,session:true,owned:true,live:{...idle.live,phase:'open'}}
const checked = {...open,live:{...open.live,agent:true,routes:true,models:true,probe:true}}
const controls = (s,port='8081',planning=saved.planning,general=saved.general) =>
  nocaControls(s,port,planning,general)

test('past dates offer a restart without enabling any checks',()=>{
  const c = controls(idle)
  assert.ok(c.canStart)
  assert.ok(!c.ready && !c.canApply && !c.canCheckNames && !c.canProbe)
  assert.ok(!controls({...idle,record:{}}).canStart)
  assert.ok(!controls({...idle,registered:false}).canStart)
  assert.ok(!controls({...checked,live:undefined}).ready)
})

test('an explicit launch still requires a router in this session',()=>{
  for (const agent of [false,true]) {
    const c = controls({...open,live:{...open.live,agent}})
    assert.ok(c.ready && c.canApply && !c.canStart)
    assert.ok(!c.canCheckNames && !c.canProbe)
    assert.ok(!c.namesChecked && !c.connectionChecked)
  }
  const router = {...open, live:{...open.live,routes:true}}
  assert.ok(controls(router).canCheckNames)
  assert.ok(!controls(router).canProbe)
  assert.ok(controls({...router,live:{...router.live,agent:true}}).canProbe)
  assert.ok(controls(checked).namesChecked && controls(checked).connectionChecked)
})

test('unsaved changes block both tests, same ID in both roles is allowed',()=>{
  for (const c of [controls(checked,'8888'),controls(checked,'8081','other'),
    controls(checked,'8081',saved.planning,'other')]) {
    assert.ok(c.canApply && !c.same && !c.canCheckNames && !c.canProbe)
  }
  const shared = {...checked,record:{...saved,general:saved.planning}}
  const same = controls(shared,'8081',saved.planning,' '+saved.planning+' ')
  assert.ok(same.canCheckNames && same.canProbe)
})

test('lost, stopping or unconfirmed sessions do not expose old permissions',()=>{
  for (const phase of ['lost','unconfirmed','starting','stopping']) {
    const c = controls({...checked,live:{...checked.live,phase}})
    assert.ok(c.needsStop || c.moving)
    assert.ok(!c.canStart && !c.ready && !c.canApply && !c.canCheckNames && !c.canProbe)
    assert.ok(!c.namesChecked && !c.connectionChecked)
  }
  for(const key of ['registered','session','owned']) {
    const c = controls({...checked,[key]:false})
    assert.ok(c.needsStop && !c.ready && !c.canStart)
  }
  assert.ok(controls({...idle,live:{...idle.live,phase:'forced'}}).canStart)
})

test('model fields and reserved ports follow native restrictions',()=>{
  for (const id of ['','-bad','x y','test..bad','é','x\nz','a'.repeat(161)]) {
    assert.equal(validModelId(id),false)
    assert.ok(!controls(open,'8081',id).canApply)
    assert.ok(!controls(open,'8081',saved.planning,id).canApply)
  }
  for (const id of ['a','x_y:1/vision-2.0','a'.repeat(160)]) assert.ok(validModelId(id))
  for (const port of ['','1023','8080','8090','65536','1234.5','NaN']) {
    assert.ok(!controls(open,port).canApply)
  }
  for (const port of ['1024','65535','8081']) assert.ok(controls(open,port).canApply)
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createNotebook, draftIssue, scopeKey, pickRoute} from '../src/coordinator/state.ts'

const scope={profile:{id:'local'},project:'p',chat:'c'}
const goal='Summarize my project'
const draft={goal,choice:'plan'}
test('A coordinator draft is transient, bound to one conversation and contains no credentials, approval or extra fields',()=>{
  const book=createNotebook()
  const key=scopeKey(scope)
  book.save(key,{...draft,ticket:'should not be stored'})
  assert.deepEqual(book.read(key),draft)
  assert.equal(book.read('another room'),undefined)
  const copy=book.read(key)
  copy.goal='changed'
  assert.equal(book.read(key).goal,goal)
  for(const other of [{chat:'next'},{project:'other'},{profile:{id:'other'}},{personalProfile:true},{portable:true},{restored:true}]){
    book.save(key,draft)
    const changed=scopeKey({...scope,...other})
    assert.notEqual(key,changed)
    const stamp=book.epoch()
    book.visit(changed)
    book.visit(key)
    assert.notEqual(book.epoch(),stamp)
    book.save(key,draft,stamp)
    assert.equal(book.read(key),undefined)
  }
  const first=book.epoch()
  book.visit(key)
  assert.equal(first,book.epoch())
  book.save(key,draft)
  book.visit(undefined)
  assert.equal(book.read(key),undefined)
  for(const value of ['','  ','/api private','/noca plan example','token=private','ｔｏｋｅｎ＝private','x'.repeat(20001)]){
    book.save(key,{...draft,goal:value})
    assert.equal(book.read(key),undefined)
  }
})
test('Coordinator checks independent limits for local plans, managed assignments and generation',()=>{
  const over='è'.repeat(2000)
  assert.equal(draftIssue('team',over,true),'')
  assert.ok(draftIssue('team',over+'è',false))
  assert.ok(draftIssue('delegate',over+'è',true))
  assert.equal(draftIssue('delegate',over+'è',false),'')
  assert.equal(draftIssue('plan',over+over,false),'')
  assert.ok(draftIssue('plan',over+over+'x',false))
  for(const kind of ['image','video']){
    assert.equal(draftIssue(kind,'💡'.repeat(700),false),'')
    assert.ok(draftIssue(kind,'💡'.repeat(701),false))
  }
  assert.ok(draftIssue('chat','/stop',false))
  assert.equal(draftIssue('noca-plan','è'.repeat(512),false),'')
  assert.ok(draftIssue('noca-plan','è'.repeat(513),true))
  assert.ok(draftIssue('noca-plan','password=private',true))
  assert.ok(draftIssue('plan','password=private',false))
  assert.ok(draftIssue('plan','API_KEY=example',true))
  assert.equal(draftIssue('chat','x'.repeat(20000),false),'')
  assert.ok(draftIssue('chat','x'.repeat(20001),false))
})
test('A managed-only setup suggests A01 for a plan and keeps the selected route under manual control',()=>{
  const plan={destination:'plan',agent:'A02'}
  assert.deepEqual(pickRoute(plan,'auto',true,false),{destination:'delegate',agent:'A01'})
  assert.deepEqual(pickRoute(plan,'auto',false,false),plan)
  assert.deepEqual(pickRoute(plan,'auto',true,true),plan)
  assert.deepEqual(pickRoute(plan,'plan',true,false),plan)
  assert.deepEqual(pickRoute(plan,'a01',true,true),{destination:'delegate',agent:'A01'})
  assert.deepEqual(pickRoute(plan,'delegate',false,true),{destination:'delegate',agent:'A02'})
  assert.deepEqual(pickRoute(plan,'image',true,true),{destination:'image',agent:'A02'})
  assert.deepEqual(pickRoute({...plan,destination:'team'},'auto',true,false),{destination:'team',agent:'A02'})
})

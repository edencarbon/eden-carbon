import assert from 'node:assert/strict'
import {test} from 'node:test'
import {ReplyStreams} from '../src/chat-layout/liveText.ts'

function session(text=''){
  const streams=new ReplyStreams()
  const message={id:'m',role:'assistant',status:'streaming',text}
  const job={id:'j',kind:'chat',attempt:1,status:'running',spec:{message:'m'}}
  const state={project:'p',chat:'c',jobs:[job],messages:[message]}
  let chunks={}
  let release
  const sync=(saved,attempt=1,status='running')=>{
    Object.assign(job,{status,attempt})
    Object.assign(message,{status:status==='running'?'streaming':status,text:saved})
    chunks=streams.reconcile(state,chunks)
    release?.()
    return chunks.j
  }
  const receive=(offset,text,savedThrough=0,attempt=1,patch={})=>{
    const result=streams.receive(state,chunks,{kind:'chunk',project:'p',chat:'c',id:'j',message:'m',
      attempt,offset,text,savedThrough,...patch})
    chunks=result.chunks
    if(result.afterRead)release=result.afterRead
    return [chunks.j,!!result.afterRead]
  }
  return {state,receive,sync,streams,failedRead:()=>release?.()}
}

test('UTF-16 offsets preserve repeated letters, including overlaps on either side of a snapshot',()=>{
  const {receive,sync}=session('A😀éé')
  assert.deepEqual(receive(3,'ééé'),['A😀ééé',false])
  assert.deepEqual(receive(3,'ééé'),['A😀ééé',false])
  assert.deepEqual(receive(0,'A😀'),['A😀ééé',false])
  assert.equal(sync('A😀ééé tu'), 'A😀ééé tu')
  assert.deepEqual(receive(6,' tu\u0300'),['A😀ééé tu\u0300',false])
  assert.equal(sync('A😀ééé'), 'A😀ééé tu\u0300')
})

test('only one recovery is requested after persistence reaches a missing interval',()=>{
  const {receive,sync}=session('A')
  assert.deepEqual(receive(4,'C',1),['A',false])
  assert.deepEqual(receive(5,'D',4),['A',true])
  assert.deepEqual(receive(6,'EF',4),['A',false])
  assert.deepEqual(receive(8,'G',6),['A',false])
  assert.equal(sync('A😀BC'), 'A😀BCDEFG')
  assert.deepEqual(receive(10,'I',9),['A😀BCDEFG',false])
  assert.deepEqual(receive(9,'H',9),['A😀BCDEFGHI',false])
})

test('a failed read waits for a new commit, and a second gap gets a separate recovery',()=>{
  const {receive,sync,failedRead}=session('A')
  assert.deepEqual(receive(3,'D',3),['A',true])
  failedRead()
  assert.deepEqual(receive(4,'E',3),['A',false])
  assert.deepEqual(receive(5,'F',4),['A',true])
  assert.deepEqual(receive(7,'H',7),['A',false])
  assert.equal(sync('ABCD'),'ABCD')
  assert.deepEqual(receive(8,'I',7),['ABCD',true])
  assert.equal(sync('ABCDEFG'),'ABCDEFGHI')
  assert.deepEqual(receive(9,'J',9),['ABCDEFGHIJ',false])
})

test('inactive chats wait for selection, and stale snapshots cannot shorten the live reply',()=>{
  const {state,receive,sync}=session('no other chat')
  state.chat='another'
  assert.deepEqual(receive(3,'c',3),[undefined,false])
  assert.deepEqual(receive(4,'d',4),[undefined,false])
  state.chat='c'
  assert.equal(sync('a😀'), 'a😀cd')
  assert.deepEqual(receive(5,'e',4),['a😀cde',false])
  assert.equal(sync('a😀c'), 'a😀cde')
  assert.deepEqual(receive(6,'p',0,1,{project:'wrong'}),['a😀cde',false])
  assert.deepEqual(receive(6,'p',0,1,{message:'wrong'}),['a😀cde',false])
  assert.deepEqual(receive(6,'p',0,1,{chat:'wrong'}),['a😀cde',false])
})

test('a later attempt can beat the queued snapshot but never append to a paused answer',()=>{
  const {receive,sync}=session()
  assert.deepEqual(receive(0,'Prima'),['Prima',false])
  assert.equal(sync('Prima',1,'paused'),undefined)
  assert.deepEqual(receive(5,' ...'),[undefined,false])
  assert.equal(sync('Prima',1,'queued'),undefined)
  assert.deepEqual(receive(0,'Prima'),[undefined,false])
  assert.deepEqual(receive(0,'Altra',0,2),['Altra',false])
  assert.equal(sync('Prima',1,'queued'),'Altra')
  assert.deepEqual(receive(5,' ...',5,1),['Altra',false])
  assert.equal(sync('',2),'Altra')
  assert.equal(sync('Strumento',2,'done'),undefined)
  assert.deepEqual(receive(5,' proposta',5,2),[undefined,false])
})

test('a job can arrive after the initial frame, old formats remain append-only',()=>{
  const {state,receive,sync,streams}=session()
  const row=state.jobs.pop()
  assert.deepEqual(receive(0,'Prima'),['Prima',false])
  state.jobs.push(row)
  assert.equal(sync('Pr'),'Prima')
  streams.clear()
  const unrelated={kind:'chunk',id:'b',text:'perf',project:'p'}
  assert.deepEqual(streams.receive(state,{b:'X'},unrelated).chunks,{b:'Xperf'})
})

test('every split of a Unicode phrase recovers the same prefix without extra reads',()=>{
  const units=Array.from('Una 🪶 e\u0300 una 🪶. 字の書き方.')
  for(let i=0;i<units.length;i++){
    const prefix=units.slice(0,i).join('')
    const {receive}=session(prefix)
    let visible=''
    for(const unit of units){
      const offset=visible.length
      visible+=unit
      assert.deepEqual(receive(offset,unit,0),[visible.length<prefix.length?prefix:visible,false])
    }
  }
})

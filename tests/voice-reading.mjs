import assert from 'node:assert/strict'
import { readPhrases } from '../src/voice/reading.ts'

function deferred() {
  let resolve
  let reject
  const promise = new Promise((ok,fail) => {resolve=ok;reject=fail})
  return {promise,resolve,reject}
}
function fixture() {
  const events = []
  const pending = new Map()
  const audio = new Map()
  const before = new Map()
  let valid = true
  const request = {
    active: () => valid,
    preparing() { events.push('preparing') },
    async synthesize(text) {
      events.push('read ' + text)
      const task = deferred()
      pending.set(text,task)
      await task.promise
      return { wav: text }
    },
    async play({wav},text,started) {
      assert.equal(wav,text)
      events.push('play ' + text)
      const task = deferred()
      audio.set(text,task)
      before.set(text,started)
      await task.promise
      events.push('end ' + text)
    },
    async cancelPending() { events.push('stop') },
  }
  return { events,pending,audio,before,request,invalidate:()=>{valid=false} }
}
const tick = () => new Promise(resolve => setImmediate(resolve))

export async function voiceReading() {
  {
    const {events,pending,audio,before,request} = fixture()
    const result = readPhrases(['one','two','three'],request)
    assert.deepEqual(events,['preparing','read one'])
    pending.get('one').resolve()
    await tick()
    assert.deepEqual(events,['preparing','read one','play one'])
    // Wait for the audio device. Repeated start notifications must not
    // cause multiple reservations or enqueue all following phrases.
    before.get('one')()
    before.get('one')()
    pending.get('two').resolve()
    await tick()
    assert.deepEqual(events.slice(3),['read two'])
    audio.get('one').resolve()
    await tick()
    assert.deepEqual(events.slice(4),['end one','play two'])
    before.get('two')()
    audio.get('two').resolve()
    await tick()
    assert.deepEqual(events.slice(6),['read three','end two','preparing'])
    pending.get('three').resolve()
    await tick()
    before.get('three')()
    audio.get('three').resolve()
    await result
    assert.deepEqual(events.slice(9),['play three','end three'])
  }
  for(const reason of ['stop','failure','output','pending','late']) {
    const {events,pending,audio,before,request,invalidate} = fixture()
    const result = readPhrases(['a','b','c'],request)
    pending.get('a').resolve()
    await tick()
    if(reason==='late') {
      invalidate()
      audio.get('a').resolve()
      await result
      before.get('a')()
      assert.deepEqual(events,['preparing','read a','play a','end a'])
      continue
    }
    before.get('a')()
    if(reason==='output') {
      audio.get('a').reject(Error('device'))
      await assert.rejects(result,/device/)
      pending.get('b').reject(Error('retired'))
      assert.equal(events.at(-1),'stop')
    } else if(reason==='failure') {
      pending.get('b').reject(Error('timeout'))
      await tick()
      audio.get('a').resolve()
      await assert.rejects(result,/timeout/)
    } else {
      if(reason==='stop') invalidate()
      audio.get('a').resolve()
      await tick()
      invalidate()
      pending.get('b').resolve()
      await result
    }
    await tick()
    assert.ok(!events.includes('play b') && !events.includes('read c'), reason)
    assert.equal(events.filter(x=>x==='stop').length,reason==='output'?1:0)
  }
}

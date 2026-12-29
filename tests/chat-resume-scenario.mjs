import {strict as assert} from 'node:assert'
import {chatReadingFixture} from './chat-reading-scenario.mjs'

export function chatResumeFixture(){
  const view=chatReadingFixture()
  view.resume=true
  view.messages.at(-1).text='A😀B'
  return view
}

export async function chatResumeScenario(page,expect,problems){
  const bubble=page.locator('.chat-log [data-chat-seq="80"]')
  const reply=bubble.locator('.stream')
  const received=(...args)=>page.evaluate(args=>window.__replyFrame(...args),args)
  const stored=record=>page.evaluate(record=>window.__storedReply(record),record)
  const reads=()=>page.evaluate(()=>window.__isolatedReport().calls.filter(c=>c==='snapshot').length)
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  const project=async name=>{
    await page.evaluate(name=>window.__layoutVariant(name),name)
    await settle()
  }
  await expect(reply).toHaveText('A😀B')
  const started=await reads()
  await received('BC',3,4)
  await expect(reply).toHaveText('A😀BC')
  await received('BC',3,4)
  await received('D',5,4)
  await expect(reply).toHaveText('A😀BCD')
  assert.equal(await reads(),started,'Contiguous and repeated deltas need no extra read')

  // The other project misses the middle of the reply. Its tail alone would
  // look like a tool instruction and must never replace the visible prefix.
  await project('other-project')
  await received('per un altro progetto',6,5)
  await stored({text:'A😀BCD',notify:false})
  await project('original-scope')
  await expect(reply).toHaveText('A😀BCD')
  const before=await reads()
  await received('EDEN:',9,6)
  await settle()
  await expect(reply).toHaveText('A😀BCD')
  assert.equal(await reads(),before,'Do not poll while the middle is still missing on disk')
  await stored({text:'A😀BCD / ED',notify:false})
  await page.evaluate(()=>{
    window.__replyFrame(' prova',14,11)
    window.__replyFrame(' 1',20,11)
  })
  await expect(reply).toHaveText('A😀BCD / EDEN: prova 1')
  assert.equal(await reads(),before+1,'One read repairs a gap across several frames')

  // Pausing saves the incomplete answer. Re-queueing starts a new attempt.
  await stored({text:'Pausa salvata',status:'paused'})
  await expect(reply).toHaveCount(0)
  await expect(bubble).toContainText('Pausa salvata')
  await received('in ritardo',0,0)
  await stored({text:'Pausa salvata',status:'queued'})
  await expect(reply).toHaveText('')
  await received('in ritardo',0,0)
  await settle()
  await expect(reply).toHaveText('')
  await received('Nuova ',0,0,2)
  await expect(reply).toHaveText('Nuova ')
  await stored({text:'Nuova ',attempt:2})
  await received('vecchia',6,0,1)
  await received('risposta',6,6,2)
  await expect(reply).toHaveText('Nuova risposta')
  await stored({text:'Testo finale',status:'done',attempt:2})
  await received('fantasma',14,14,2)
  await expect(reply).toHaveCount(0)
  await expect(bubble).toContainText('Testo finale')
  const {faults,calls}=await page.evaluate(()=>window.__isolatedReport())
  assert.deepEqual(calls.filter(c=>!['snapshot','system','remote.signal'].includes(c)),[])
  assert.deepEqual(faults,[])
  assert.deepEqual(problems,[])
  console.log('PASS Chat re-entry, overlapping batches, single gap recovery, pause, retry and late events')
}

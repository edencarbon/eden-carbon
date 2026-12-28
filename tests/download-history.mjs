// Synthetic transfer records only. No IPC, local files, network or model loads.
import {strict as assert} from 'node:assert'
import test from 'node:test'
import {downloadLists, downloadStatus, filterDownloads, hasHistoryEntry, historySelection, transferHint} from '../src/DownloadsHistory.ts'

const row = (id, state, historyEntry, meta = {}) => ({
  id, state, historyEntry, updated:1, size:100, done:0, reason:'',
  meta:{id, name:id, file:id+'.gguf', repo:'sample/files', revision:'fff1', ...meta},
})

test('only visible errors count towards the review shortcut, with active and paused downloads counted separately', () => {
  const rows = [
    row('a','queued',null),row('b','running',null),row('c','checking',null),
    row('p','paused',null),row('e','error',42),row('event','error',undefined),
    row('hidden','error',null),row('removed','removed',43),row('done','done',44),row('stop','cancelled',45),
  ]
  assert.deepEqual(downloadStatus(rows), {active:3,paused:1,failed:2})
  const {history} = downloadLists(rows,[])
  assert.equal(downloadStatus(rows).failed,filterDownloads(history,'','','error').length)
  for (const t of rows) if (t.state==='error') t.historyEntry=null
  assert.deepEqual(downloadStatus(rows), {active:3,paused:1,failed:0})
})

test('resume notices distinguish an automatic retry, a manual retry and a full restart', () => {
  const start='Il server non supporta la ripresa. Download ricominciato da zero.'
  const wait='Attendo la fine della generazione'
  const hints=[wait,'Nuovo tentativo automatico (2 di 3)','Nuovo tentativo automatico (3 di 3)']
  for (const reason of hints) {
    assert.equal(transferHint({state:'running',reason}),reason)
    assert.equal(transferHint({state:'done',reason}),'')
  }
  for (const state of ['running','checking','done']) assert.equal(transferHint({state,reason:start}),start)
  assert.equal(transferHint({state:'paused',reason:'Interrotto alla chiusura'}),'Interrotto alla chiusura')
  const pending={state:'paused',done:1024,size:1024,reason:'Interrotto alla chiusura'}
  assert.equal(transferHint(pending),'Dati ricevuti. Premi Riprendi per verificare il file.')
  assert.equal(transferHint(pending,false),'Interrotto alla chiusura')
  assert.equal(transferHint({...pending,done:1023}),'Interrotto alla chiusura')
  assert.equal(transferHint({state:'error',reason:'Rete interrotta. Riprendi per continuare'}),'Rete interrotta. Premi Riprova per continuare.')
  assert.equal(transferHint({state:'error',reason:'Rete interrotta. Riprendi per continuare'},false),'Connessione interrotta.')
  assert.equal(transferHint({state:'error',reason:'Tempo scaduto. Controlla la connessione e premi Riprova.'},false),'Tempo di connessione scaduto.')
  assert.equal(transferHint({state:'running',reason:'Additional internal field'}),'')
})

test('the queue is always visible, ordered independently of the history filters', () => {
  const transfers = [
    row('a','queued',null), row('done','done',20),
    row('paused','paused',null), row('b','queued',null),
    row('live','running',null), row('check','checking',null),
    row('failed','error',21), row('old','removed',19),
    row('retry','cancelled',22),
  ]
  const copy = structuredClone(transfers)
  const {queue, history} = downloadLists(transfers, ['b','a'])
  assert.deepEqual(queue.map(t=>t.id), ['live','check','b','a','paused'])
  assert.deepEqual(historySelection(history), [22,21,20,19])
  assert.deepEqual(historySelection(queue), [])
  assert.deepEqual(transfers, copy)
})

test('clearing history keeps GGUF, external engines and packages in the operational inventory', () => {
  const transfers = [
    row('gguf','done',null),
    row('external','done',null,{external:true,container:'Basalt'}),
    row('component','done',null,{component:'package'}),
    row('zero','error',null),
    {...row('part','error',null), done:80},
    row('again','done',23),
  ]
  const {queue,history,partials} = downloadLists(transfers, [])
  assert.equal(queue.length,0)
  assert.deepEqual(partials.map(t=>t.id), ['part'])
  assert.deepEqual(historySelection(history), [23])
  assert.deepEqual(transfers.filter(t=>t.state==='done').map(t=>t.id), ['gguf','external','component','again'])
})

test('a filtered review only removes the displayed entries and never a later generation', () => {
  const source = [
    row('one','done',7,{file:'Weights/One.GGUF'}),
    row('two','error',8,{file:'Weights/Two.gguf'}),
    row('three','done',9,{external:true,container:'Strata'}),
    row('four','done',10,{component:'cuda'}),
  ]
  const filter = (query='', type='', state='') => historySelection(filterDownloads(source,query,type,state))
  assert.deepEqual(filter(' weights/ ', 'GGUF', 'done'),[7])
  assert.deepEqual(filter('STRATA', 'Pacchetti'),[9])
  assert.deepEqual(filter('', 'Componenti'),[10])
  assert.deepEqual(filter('fff1', '', 'error'),[8])
  assert.deepEqual(filter('absent'),[])
  const captured = filter()
  source[0] = row('one','done',11)
  assert.deepEqual(captured,[7,8,9,10])
  assert.deepEqual(filter(),[11,8,9,10])
})

test('a terminal progress event has no removable entry until confirmed by a fresh snapshot', () => {
  const t = row('checking','done',undefined)
  const {history} = downloadLists([t],[])
  assert.deepEqual(history,[t])
  assert.deepEqual(historySelection(history),[])
  const stale = {...t, state:'running', historyEntry:5}
  assert.deepEqual(historySelection([stale]),[])
})

test('only visible, uniquely addressable attempts are removable after a filter change or resume',()=>{
  const completed=row('complete','done',15)
  const pending=row('waiting','error',undefined)
  const hidden=row('hidden','error',null)
  const listed=()=>downloadLists([completed,pending,hidden],[]).history
  const selection=query=>filterDownloads(listed(),query,'GGUF','')
  assert.equal(selection('').length,2)
  assert.equal(selection('').every(hasHistoryEntry),false)
  assert.deepEqual(historySelection(selection('complete')),[15])
  assert.equal(selection('complete').every(hasHistoryEntry),true)
  assert.deepEqual(historySelection(selection('waiting')),[])
  for(const entry of [0,-1,1.5,NaN,Number.MAX_SAFE_INTEGER+1,'23']){
    assert.equal(hasHistoryEntry({...pending,historyEntry:entry}),false)
  }
  pending.historyEntry=23
  const reviewed=historySelection(selection('waiting'))
  assert.deepEqual(reviewed,[23])
  pending.state='queued'
  assert.equal(hasHistoryEntry(pending),false)
  assert.deepEqual(selection('waiting'),[])
  pending.state='done'
  pending.historyEntry=24
  assert.deepEqual(historySelection(selection('waiting')),[24])
  assert.deepEqual(reviewed,[23])
})

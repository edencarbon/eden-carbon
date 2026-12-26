// Synthetic in-memory records only. No app, hardware access, files or requests.
import test from 'node:test'
import assert from 'node:assert/strict'
import {benchmarkPanel, compareSeries, matchesSelection, projectHistory} from '../src/benchview/history.ts'

function fixture(n, options={}) {
  const {
    model='a'.repeat(64), context=4096, threads=4, prompt='Synthetic benchmark',
    devices=['CPU','CUDA0'], input=20, engine='llama.cpp fixture', os='Fixture OS',
    driver='fixture.1', app='0.0.0', ram=2**34, cpu='Test CPU',
    elapsed=[200,100], first=[8,13], rates=[100,200],
  } = options
  const adapters = [{name:'Test GPU',vendor:'Fixture',index:0,driver,dedicated:2**32,shared:2**31}]
  const hardware = {cpu,logicalCores:8,ram,adapters,os,app}
  const rows = devices.map((id,i) => {
    const runs = [1,-1,0].map(offset => ({
      model,engine,context,backend:id,prompt:input,output:64,total:input+64,
      skipped:0,estimated:false,ttft:first[i]+offset,tps:rates[i]+offset,
      duration:elapsed[i]+offset,
    }))
    return {id,input,output:64,elapsed:elapsed[i],ttft:first[i],tps:rates[i],runs}
  })
  const benchmark = {
    at:1700000000000+n*1000,model,threads,context,prompt,engine,hardware,rows,
    seed:42,maxTokens:64,samples:3,fitMiB:1024,best:'CPU',used:1000,
  }
  return {
    id:'test-'+n,status:'done',kind:'benchmark',result:{benchmark,error:null},
    spec:{devices,prompt,settings:{model,context}},
  }
}

test('paired medians, observed spread and winners follow the requested metric', () => {
  const jobs = [fixture(1),fixture(2,{elapsed:[221,110],first:[8,17],rates:[90,210]})]
  const before = structuredClone(jobs)
  const {series,total} = projectHistory(jobs)
  assert.equal(total,2)
  assert.equal(series.length,1)
  const [group] = series
  assert.deepEqual(group.sessions.map(s => s.id),['test-2','test-1'])
  const speed = compareSeries(group,'elapsed')
  assert.deepEqual(speed.rows,[
    {id:'CUDA0',value:105,min:100,max:110},
    {id:'CPU',value:210.5,min:200,max:221},
  ])
  assert.equal(speed.leader.id,'CUDA0')
  assert.equal(speed.wins,2)
  assert.equal(compareSeries(group,'ttft').leader.id,'CPU')
  assert.equal(compareSeries(group,'tps').leader.value,205)
  assert.deepEqual(jobs,before)
})

test('a different leader across sessions and an outlier stay visible', () => {
  const {series:[group]} = projectHistory([
    fixture(3,{elapsed:[203,1800]}),fixture(1),fixture(2,{elapsed:[205,110]}),
  ])
  const report = compareSeries(group,'elapsed')
  assert.equal(report.leader.id,'CUDA0')
  assert.equal(report.leader.value,110)
  assert.equal(report.leader.max,1800)
  assert.equal(report.wins,2)
})

test('insufficient evidence, a tie and imperceptibly close rates produce no winner', () => {
  const report = (jobs,metric='elapsed') => compareSeries(projectHistory(jobs).series[0],metric)
  assert.equal(report([fixture(1)]).enough,false)
  assert.equal(report([fixture(1)]).leader,undefined)
  assert.equal(report([fixture(1,{devices:['CPU']}),fixture(2,{devices:['CPU']})]).leader,undefined)
  const tied = report([fixture(1),fixture(2,{elapsed:[100,200]})])
  assert.equal(tied.enough,true)
  assert.equal(tied.leader,undefined)
  const close = {rates:[120.001,120.004]}
  assert.equal(report([fixture(1,close),fixture(2,close)],'tps').leader,undefined)
})

test('different files, protocol, environment or device order never share medians', () => {
  const changes = [
    {model:'b'.repeat(64)},{context:8192},{threads:8},{prompt:'Another prompt'},
    {devices:['CUDA0','CPU']},{devices:['CPU','Vulkan0']},{devices:['CPU']},
    {input:21},{engine:'llama.cpp fixture 2'},{driver:'fixture.2'},
    {os:'Fixture OS 2'},{app:'0.0.1'},{cpu:'Other CPU'},{ram:2**35},
  ]
  const jobs = [fixture(1),...changes.map((opt,i) => fixture(i+2,opt))]
  const {series} = projectHistory(jobs)
  assert.equal(series.length,jobs.length)
  assert.ok(series.every(group => !compareSeries(group,'elapsed').leader))
})

test('stable hardware identity ignores only JSON property order', () => {
  const other = fixture(2)
  const {adapters} = other.result.benchmark.hardware
  adapters[0] = Object.fromEntries(Object.entries(adapters[0]).reverse())
  assert.equal(projectHistory([fixture(1),other]).series.length,1)
  adapters[0].index = 1
  assert.equal(projectHistory([fixture(1),other]).series.length,2)
})

test('a partial device set, inconsistent medians or invalid raw metrics exclude the whole session', () => {
  const changes = [
    r => {r.rows[1] = {id:'CUDA0',error:'failed'}},
    r => {r.rows.pop()}, r => {r.rows[1].id = 'CPU'}, r => {r.rows[0] = null},
    r => {r.rows[0].runs = null}, r => {r.rows[1].runs.pop()},
    r => {r.rows[0].input++}, r => {r.rows[0].elapsed++},
    r => {r.rows[1].tps = Infinity}, r => {r.rows[1].ttft = -1},
    r => {r.samples = 2}, r => {r.seed = 7}, r => {r.maxTokens = 63},
    r => {delete r.fitMiB}, r => {r.model = 'short'}, r => {r.at = Number.MAX_SAFE_INTEGER},
  ]
  for (const [field,value] of Object.entries({
    duration:NaN,estimated:true,ttft:900000,tps:-10,model:'other',context:1,
    backend:'CPU',engine:'service',prompt:99,output:63,total:80,skipped:1,external:true,cloud:true,
  })) changes.push(r => {r.rows[1].runs[0][field] = value})
  const jobs = changes.map((change,i) => {
    const job = fixture(i+1)
    change(job.result.benchmark)
    return job
  })
  const history = projectHistory(jobs)
  assert.equal(history.series.length,0)
  assert.equal(history.excluded.incomplete,changes.length)
})

test('missing hardware, duplicates and failed runs are counted without mixing services or active work', () => {
  const jobs = Array.from({length:10},(_,i) => fixture(i+1))
  jobs[1].id = jobs[0].id
  jobs[2].result.benchmark.at = jobs[0].result.benchmark.at
  jobs[3].kind = 'servicebench'
  jobs[4].status = 'running'
  jobs[5].status = 'cancelled'
  jobs[6].status = 'error'
  delete jobs[7].result.benchmark.hardware
  jobs[8].result.benchmark.hardware.adapters[0].driver = null
  jobs[9].result.benchmark.hardware.adapters = []
  const history = projectHistory(jobs)
  assert.equal(history.total,8)
  assert.deepEqual(history.excluded,{incomplete:2, missingHardware:3, duplicate:2})
  assert.equal(history.series[0].sessions.length,1)
})

test('history and the active GGUF setup are checked independently', () => {
  const job = fixture(1)
  const {series:[group]} = projectHistory([job,fixture(2)])
  const {settings,devices,prompt} = job.spec
  const items = devices.map(id => ({id}))
  const data = {items,prompt,adapters:structuredClone(group.hardware.adapters)}
  assert.equal(matchesSelection(group,settings,data,4),true)
  assert.equal(matchesSelection(group,settings,data,8),false)
  assert.equal(matchesSelection(group,{...settings,model:'b'.repeat(64)},data,4),false)
  assert.equal(matchesSelection(group,settings,{...data,items:items.slice(0,1)},4),false)
  data.adapters[0].driver = 'new'
  assert.equal(matchesSelection(group,settings,data,4),false)
})

test('only the current device cache can provide the winner in Engines', () => {
  const current = fixture(2), advice = current.result.benchmark
  advice.best = 'CUDA0'
  const {settings,devices,prompt} = current.spec
  const data = {items:devices.map(id=>({id})),prompt,advice}
  const foreign = fixture(3,{model:'b'.repeat(64)}).result.benchmark
  assert.deepEqual(benchmarkPanel(settings,data,foreign,4),{winner:'CUDA0',result:advice})
  const noAdvice = {winner:undefined,result:undefined}
  assert.deepEqual(benchmarkPanel({...settings,context:8192},data,advice,4),noAdvice)
  assert.deepEqual(benchmarkPanel(settings,data,advice,12),noAdvice)
  assert.deepEqual(benchmarkPanel(settings,{...data,items:[{id:'CPU'}]},advice,4),noAdvice)
  assert.deepEqual(benchmarkPanel(settings,{...data,advice:null},advice,4),noAdvice)
  const single = fixture(3,{devices:['CPU']}).result.benchmark
  single.best = null
  assert.deepEqual(benchmarkPanel(settings,data,single,4),{winner:'CUDA0',result:single})
  assert.equal(benchmarkPanel(settings,data,{...single,at:1},4).result,advice)
  assert.equal(benchmarkPanel(settings,data,{...single,model:foreign.model},4).result,advice)
})

// Synthetic snapshots only. No UI, IPC, filesystem, services or model loads.
import {strict as assert} from 'node:assert'
import test from 'node:test'
import {
  activityScope, jobLink, recentJobs, routineProgress, teamLink, teamSummary,
} from '../src/coordinator/activity-state.ts'

const owner = {
  profile:{id:'profile-a'}, project:'project-a', chat:'chat-a', managedInstalled:true,
  personalProfile:false, restored:false, jobs:[],
}
const job = (id,status,at,parent) => ({
  id, status, title:'Title '+id, parent, created:at, modified:at, attempt:1,
  kind:parent ? 'routine' : 'agent', spec:{prompt:'do not copy'}, result:{text:'do not copy'},
})

test('one visible item per run, with active jobs first and no result or prompt copies',()=>{
  const jobs = [
    job('first','done',20,'plan'), job('recent','done',99),
    job('next','running',21,'plan'), job('awaiting','approval',24),
    job('waiting','queued',25), job('older','done',18),
  ]
  const rows = recentJobs(jobs)
  assert.deepEqual(rows.map(row=>row.id),['next','waiting','awaiting'])
  assert.equal(jobs[0].id,'first')
  assert.equal(JSON.stringify(rows).includes('do not copy'),false)
  assert.equal(recentJobs([job('done','done',19),job('newer','done',21)])[0].id,'newer')
  assert.deepEqual(recentJobs([]),[])
})

test('routine progress requires a matching run, latest revision and step, including unqueued steps',()=>{
  const jobs = [job('step','running',10,'plan')]
  const rows = recentJobs(jobs)
  const run = {
    project:owner.project,id:'plan',modified:10,status:'running',
    steps:[{job:'prior',status:'done'}, {job:'step',status:'running'}, {job:null,status:'waiting'}],
  }
  const progress = change=>routineProgress(owner.project,rows,[{...run,...change}]).get('step')
  assert.deepEqual(progress({}),{done:1,total:3,status:'running'})
  assert.equal(progress({project:'foreign'}),undefined)
  assert.equal(progress({id:'another'}),undefined)
  assert.equal(progress({modified:9}),undefined)
  assert.equal(progress({steps:[{job:'later',status:'running'}]}),undefined)
  assert.equal(progress({status:'done'}),undefined)
  assert.equal(routineProgress(owner.project,rows,[]).size,0)
})

test('the last visible completed step is not proof the entire plan completed',()=>{
  const rows = recentJobs([job('step','done',40,'plan')])
  const run = {
    project:owner.project,id:'plan',modified:40,status:'interrupted',
    steps:[{job:'step',status:'interrupted'},{job:null,status:'skipped'}],
  }
  assert.deepEqual(routineProgress(owner.project,rows,[run]).get('step'),{status:'interrupted',done:0,total:2})
})

test('links resolve the original project snapshot and cannot switch to another attempt',()=>{
  const s = {...owner,jobs:[job('step','running',10,'plan')]}
  const key = activityScope(s)
  const [row] = recentJobs(s.jobs)
  assert.deepEqual(jobLink(s,key,row,'home'),{view:'automations',target:'job:step'})
  assert.deepEqual(jobLink(s,key,row,'automations'),{view:'agents',target:'step'})
  for (const patch of [
    {profile:{id:'other'}},{personalProfile:true},{restored:true},{project:'other'},{chat:'other'},
    {jobs:[]},{jobs:[{...row,attempt:2}]},{jobs:[{...row,status:'done'}]},{jobs:[{...row,parent:'other'}]},
  ]) assert.equal(jobLink({...s,...patch},key,row,'home'),undefined)
})

test('Basalt links retain project and chat, and only reference a real summary',()=>{
  const saved = {id:'a'.repeat(32),status:'done',updated:40,count:2,done:2,goal:'private draft'}
  const current = {...saved,id:'b'.repeat(32),status:'running',done:1,updated:45}
  const input = {active:current.id,history:[saved,current]}
  const summary = teamSummary(owner,input)
  assert.deepEqual(summary,{id:current.id,status:'running',done:1,total:2,updated:45})
  const key = activityScope(owner)
  assert.deepEqual(teamLink(owner,key,summary),{view:'agents',target:'parallel:project-a:chat-a:'+current.id})
  assert.equal(teamLink({...owner,chat:'other'},key,summary),undefined)
  assert.equal(teamLink({...owner,managedInstalled:false},key,summary),undefined)
  assert.equal(teamSummary({...owner,managedInstalled:false},input),undefined)
  assert.equal(teamSummary(owner,{...input,active:null}).id,saved.id)
  assert.equal(teamSummary(owner,{...input,history:[saved]}),undefined)
  assert.equal(teamSummary(owner,{active:null,history:[{...saved,id:'history'}]}),undefined)
  assert.equal(teamSummary(owner,{active:null,history:[{...saved,done:3}]}),undefined)
})

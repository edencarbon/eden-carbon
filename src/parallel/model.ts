export type Client = {project:string,chat:string}
export type Member = {role:string,context:string}
export type Config = Client & {goal:string,agents:Member[],limit:number,budget:number,concurrency:number}
export type Plan = Omit<Config, 'chat'|'agents'> & {
  model:string,context:number,parallel:number,reasoning:string,
  agents:(Member & {prompt:string,reserved:number})[],reserved:number
}
export type Summary = {
  id:string,created:number,updated:number,
  status:'running'|'done'|'failed'|'cancelled'|'interrupted',
  model:string,count:number,done:number,failed:number,goal:string
}
export type Run = Summary & {
  plan:Plan, used:number,withheld:number,
  results:{status:Summary['status']|'queued',text:string,input:number|null,
           output:number|null,partial:boolean}[]
}
export type State = {ready:boolean,model:string|null,context:number,parallel:number,
              reasoning:string,budget:number,active:string|null,history:Summary[]}

export type Approval = {ticket:string, expiresIn:number, plan:Plan}
export type Form = {goal:string, agents:Member[], limit:string, budget:string, concurrency:string}

function whole(value:string,max:number):number {
  if(!/^[1-9]\d{0,8}$/.test(value))return 0
  const n=Number(value)
  return n<=max?n:0
}

const bytes=(text:string)=>new TextEncoder().encode(text).length

export function candidate(scope:Client,form:Form,state?:State):Config|undefined{
  if(!state?.ready||state.active||!state.model||!form.goal.trim()||bytes(form.goal)>4000)return
  if(form.agents.length<1||form.agents.length>64)return
  if(form.agents.some(a=>!a.role.trim()||bytes(a.role)>160||bytes(a.context)>8000))return
  const limit=whole(form.limit,4096)
  const budget=whole(form.budget,state.budget)
  const concurrency=whole(form.concurrency,Math.min(state.parallel,form.agents.length))
  if(!budget||!limit||!concurrency||limit*form.agents.length>budget)return
  return {...scope,goal:form.goal,agents:form.agents.map(({role,context})=>({role,context})),limit,budget,concurrency}
}

export function accepts(review:Approval,cfg:Config,state:State):boolean{
  const {plan:p}=review
  return !!review.ticket&&review.expiresIn>0&&review.expiresIn<=120&&
    p.project===cfg.project&&p.model===state.model&&p.parallel===state.parallel&&p.context===state.context&&
    p.reasoning===state.reasoning&&p.goal===cfg.goal&&p.limit===cfg.limit&&p.budget===cfg.budget&&
    p.concurrency===cfg.concurrency&&p.agents.length===cfg.agents.length&&
    p.agents.every((a,i)=>a.role===cfg.agents[i].role&&a.context===cfg.agents[i].context&&!!a.prompt&&Number.isSafeInteger(a.reserved)&&a.reserved>0)&&
    p.reserved===p.agents.reduce((n,a)=>n+a.reserved,0)&&p.reserved<=p.budget
}

export function updated(form:Form,index:number,member?:Member):Form {
  const agents=member ? form.agents.map((a,i)=>index===i?member:a) : form.agents.filter((_,i)=>index!==i)
  const concurrency=Number(form.concurrency)>agents.length?String(agents.length):form.concurrency
  return {...form,agents,concurrency}
}

// Each list uses the stable built-in role order, independent of language.
const groups = {
  plan: [0,4], review: [2,4], summary: [1,5], all: [0,1,2,3,4,5]
}
export type Group = keyof typeof groups
export function roleGroup(defaults:Member[],group:Group){
  if(defaults.length!==6)return defaults
  return groups[group].map(i=>defaults[i])
}
export function presetFor(members:Member[],defaults:Member[]){
  if(defaults.length!==6)return
  return (Object.keys(groups) as Group[]).find(group=>{
    const list=roleGroup(defaults,group)
    return list.length===members.length && list.every(({role,context},i)=>
      role===members[i].role && context===members[i].context)
  })
}

export function report(run:Run):string{
  return [run.goal,run.model,...run.plan.agents.flatMap((agent,i)=>[
    String(i+1).padStart(2,'0')+' · '+agent.role,run.results[i]?.text||'—'
  ])].join('\n\n')
}

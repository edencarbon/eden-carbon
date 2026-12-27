export type CapabilityOutcome = 'pass'|'mismatch'|'rejected'|'invalid'|'unavailable'|'timeout'|'cancelled'|'skipped'
export type CapabilityReport = {
  status:'complete'|'partial'|'failed'|'cancelled'|'timeout'
  planningTool:CapabilityOutcome
  generalTool:CapabilityOutcome
  generalVision:CapabilityOutcome
}
export type ModelRoute = {port:number;planning:string;general:string}
export type TestOffer = ModelRoute & {
  ticket:string; expires:number; requests:3; maxTokens:136|576; timeoutSeconds:90
}

export type BasaltOffer = {ticket:string; expires:number; model:string; port:number; borrow:boolean}
export type BasaltLink = Pick<BasaltOffer,'model'|'port'|'borrow'> & {connected:boolean}
export type BasaltTarget = {model:string;port:number}

export const validTicket = (value:unknown):value is string =>
  typeof value==='string' && value.length===32 && /^[a-f0-9]{32}$/.test(value)
const validPortNumber = (n:unknown):n is number =>
  typeof n==='number' && Number.isInteger(n) && n>=1024 && n<=65535 && n!==8080 && n!==8090
const ownFields=(value:unknown,count:number)=>!!value && typeof value==='object' &&
  !Array.isArray(value) && Object.keys(value).length===count
const fresh = (offer:Pick<TestOffer,'ticket'|'expires'>, now:number) =>
  !!offer && validTicket(offer.ticket) && Number.isSafeInteger(offer.expires)
  && now<offer.expires && offer.expires-now<=120_000

export function basaltTarget(status?:{installed:boolean;state:string;ready:boolean;port?:number;model?:string}):BasaltTarget|undefined {
  if(status?.installed===true && status.state==='ready' && status.ready===true &&
     validPortNumber(status.port) && typeof status.model==='string' && validModelId(status.model))
    return {port:status.port,model:status.model}
}

export function matchesBasalt(offer:BasaltOffer, target:BasaltTarget|undefined, now:number) {
  return !!target && ownFields(offer,5) && fresh(offer,now) && typeof offer.borrow==='boolean' &&
    validPortNumber(target.port) && validModelId(target.model) &&
    offer.port===target.port && offer.model===target.model
}

export function matchesOffer(offer:TestOffer, target:ModelRoute, now:number, bridge?:BasaltLink) {
  const valid=bridge
    ? bridge.connected===true && validPortNumber(bridge.port) && typeof bridge.borrow==='boolean'
        && target.port===8090 && target.planning===bridge.model && target.general===bridge.model
    : validPortNumber(target.port)
  return valid && validModelId(target.planning) && validModelId(target.general) &&
    ownFields(offer,8) && fresh(offer,now) && offer.requests===3 && offer.maxTokens===(bridge?576:136) && offer.timeoutSeconds===90 &&
    target.port===offer.port && target.planning===offer.planning && target.general===offer.general
}

export const checks = ['planningTool','generalTool','generalVision'] as const
const outcomes = ['pass','mismatch','rejected','invalid','unavailable','timeout','cancelled','skipped']

// A check that stops the sequence leaves the remaining slots untouched.
// Never display arbitrary server strings as labels, instructions or errors.
export function validReport(value:unknown):value is CapabilityReport {
  if(!ownFields(value,4))return false
  const report=value as CapabilityReport
  const list=checks.map(key=>report[key])
  let stopped=false
  for(const item of list) {
    if(!outcomes.includes(item)||stopped!==(item==='skipped'))return false
    if(!['pass','mismatch','rejected'].includes(item))stopped=true
  }
  const status=list.includes('cancelled')?'cancelled':list.includes('timeout')?'timeout':
    list.every(n=>n==='pass')?'complete':list.includes('pass')?'partial':'failed'
  return report.status===status
}

export interface NocaRecord {
  gateway?: number
  agent?: number
  routes?: number
  models?: number
  probe?: number
  port?: number
  planning?: string
  general?: string
}
export interface NocaStatus {
  host: {file:boolean; wsl:boolean; pending:boolean; compute:boolean; hypervisor:boolean; ready:boolean}
  record: NocaRecord
  registered: boolean
  session: boolean
  owned: boolean
  image: string
  version: string
  live?: {
    phase:'idle'|'starting'|'open'|'stopping'|'unconfirmed'|'lost'|'forced'
    agent:boolean
    agentTicket?:string
    desktops?:boolean
    routes:boolean
    models:boolean
    probe:boolean
    capabilities?:CapabilityReport|null
    testing?:boolean
    basalt?:BasaltLink
  }
}

export function validModelId(id:string) {
  return typeof id==='string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/.test(id) && !id.includes('..')
}

// A success date is historical. It is never enough to grant a connection test.
export function nocaControls(state:NocaStatus, port:string, planning:string, general:string) {
  const {record,live} = state
  const phase = live?.phase ?? (state.owned || state.session ? 'unconfirmed' : 'idle')
  const ready = state.registered && state.session && state.owned && phase==='open'
  const bridge = live?.basalt
  const managed = bridge != null
  const linked = !!bridge && bridge.connected===true && validPortNumber(bridge.port) &&
    typeof bridge.borrow==='boolean' && validModelId(bridge.model) &&
    record.port===8090 && record.planning===bridge.model && record.general===bridge.model
  const needsStop = phase==='lost' || phase==='unconfirmed' || (phase==='open' && !ready) ||
    (managed && (!linked || !ready))
  const moving = phase==='starting' || phase==='stopping'
  const params = linked && bridge ? {port:8090,planning:bridge.model,general:bridge.model} :
    {port:Number(port),planning:planning.trim(),general:general.trim()}
  const validPort = validPortNumber(params.port)
  const validNames = validModelId(params.planning) && validModelId(params.general)
  const same = managed ? linked : validPort && validNames && record.port===params.port &&
    record.planning===params.planning && record.general===params.general
  const agent = ready && !!live?.agent
  const agentTicket = ready && !agent && !!record.agent && !bridge?.borrow &&
    (!managed || linked) && typeof live?.agentTicket==='string' && /^[a-f0-9]{32}$/.test(live.agentTicket)
    ? live.agentTicket : undefined
  const applied = ready && !!live?.routes && (!managed||linked)
  const current = applied && same
  return {
    phase,ready,needsStop,moving,params,validPort,validNames,same,agent,agentTicket,applied,managed,bridge,linked,
    namesChecked:applied && !!live?.models,
    connectionChecked:agent && applied && !!live?.probe,
    canStart:state.registered && !!record.gateway && !state.owned && !state.session && !moving && !needsStop,
    canApply:!managed && ready && validPort && validNames,
    canCheckNames:!managed && current,
    canTestModels:current && !!live?.models,
    canProbe:current && agent,
  }
}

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
    routes:boolean
    models:boolean
    probe:boolean
  }
}

export function validModelId(id:string) {
  return /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/.test(id) && !id.includes('..')
}

// A success date is historical. It is never enough to grant a connection test.
export function nocaControls(state:NocaStatus, port:string, planning:string, general:string) {
  const {record,live} = state
  const phase = live?.phase ?? (state.owned || state.session ? 'unconfirmed' : 'idle')
  const ready = state.registered && state.session && state.owned && phase==='open'
  const needsStop = phase==='lost' || phase==='unconfirmed' || (phase==='open' && !ready)
  const moving = phase==='starting' || phase==='stopping'
  const params = {port:Number(port),planning:planning.trim(),general:general.trim()}
  const validPort = Number.isInteger(params.port) && params.port>=1024 && params.port<=65535 &&
    ![8080,8090].includes(params.port)
  const validNames = validModelId(params.planning) && validModelId(params.general)
  const same = validPort && validNames && record.port===params.port &&
    record.planning===params.planning && record.general===params.general
  const agent = ready && !!live?.agent
  const applied = ready && !!live?.routes
  const current = applied && same
  return {
    phase,ready,needsStop,moving,params,validPort,validNames,same,agent,applied,
    namesChecked:applied && !!live?.models,
    connectionChecked:agent && applied && !!live?.probe,
    canStart:state.registered && !!record.gateway && !state.owned && !state.session && !moving && !needsStop,
    canApply:ready && validPort && validNames,
    canCheckNames:current,
    canProbe:current && agent,
  }
}

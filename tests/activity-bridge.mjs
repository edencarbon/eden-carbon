// Optional isolated browser fixture. Provides a local, read-only usage report.
// This function is serialized into the page. No external service or installed model.
export function activityBridge({origin,fixture:f}) {
  if (location.origin!==origin || window!==window.top) return
  const faults=[],calls=[],events=new Map(),callbacks=new Map()
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(1000),chat=id(1001),other=id(1002)
  const model={id:'a'.repeat(64),name:'Modello locale di prova',context:8192,format:'Q4',tags:[],bytes:1e9}
  const thread={id:chat,title:'Workshop notes',draft:'',refs:[],created:now,modified:now}
  const state={
    project,chat,profile:{id:id(1010),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'chat',offline:true,energy:'balanced',theme:'dark',motion:false},
    settings:{model:model.id,mode:'Diretta',task:'Chat',context:8192,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:f.name,space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:68,models:[model],catalog:[model],connection:null,objects:[],notes:[],assets:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
    messages:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  state.projects.push({...state.projects[0],id:other,name:f.other})
  const queries=[]
  let counter=0,mode='',pending=null
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function command(name){
    switch(name){
      case 'hold':case 'error':case 'wrongProject':case 'wrongScope':case 'malformed':
      case 'overCoverage':case 'missingCoverage':case 'coverageMismatch':case 'concealed':
        check(!mode&&!pending,'incompatible simulation')
        mode=name
        return
      case 'release':
        check(!!pending,'no late response')
        pending()
        pending=null
        return
      case 'project':
        state.project=other
        state.chat=id(1003)
        state.chats=[{...thread,id:state.chat,title:'Second project'}]
        break
      case 'de':case 'fr':case 'it':case 'es':case 'en':
        state.profile.locale=name
        state.profile.theme=name==='en'?'dark':'light'
        break
      default:reject('unknown simulation')
    }
    refresh()
  }
  function report(period,scope){
    const from={today:f.midnight,'7d':f.midnight-6*86400000,'30d':f.midnight-29*86400000,all:null}[period]
    const rows=state.project===other||period==='today' ? [] : structuredClone([
      ...(scope==='arena'?[]:f.chat),
      ...(scope==='chat'?[]:f.arena),
    ])
    if(rows.length && period==='all' && scope!=='arena'){
      for(let i=0;i<7;i++)rows.push({...f.extra,model:f.extra.model+i})
    }
    const totals={}
    for(const k of Object.keys(f.extra)){
      if(k!=='provider'&&k!=='model')totals[k]=rows.reduce((value,row)=>value+row[k],0)
    }
    return {project:state.project,period,scope,from,asOf:f.midnight+50700000,partial:rows.length>0,rows,totals}
  }
  function call(method,a) {
    calls.push(method)
    if(method==='snapshot')return state
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(a.project===state.project && a.chat===state.chat && state.profile.offline,'unscoped read')
    // Chat → API connections mounts the credential status label before the usage tab.
    if(method==='connection.saved'){
      check(exact(a,'project chat engine') && a.engine==='Anthropic','unexpected saved-key lookup')
      return {saved:false}
    }
    if(method!=='connection.activity')reject('unexpected IPC '+method)
    check(exact(a,'project chat period scope') && ['today','7d','30d','all'].includes(a.period),'invalid usage period')
    check(['chat','arena','all'].includes(a.scope),'invalid usage scope')
    queries.push((state.project===other?'other/':'')+a.scope+'/'+a.period)
    const result=report(a.period,a.scope)
    const issue=mode
    mode=''
    if(issue==='hold')return new Promise(resolve=>{pending=()=>resolve(result)})
    if(issue==='error')throw Error('Synthetic internal diagnostic')
    if(issue==='concealed'){
      check(a.scope==='arena','concealed outside Arena')
      result.rows=[]
      for(const field of Object.keys(result.totals))result.totals[field]=0
      result.partial=true
    }
    if(issue==='wrongProject')result.project=other
    if(issue==='wrongScope')result.scope=a.scope==='chat'?'arena':'chat'
    if(issue==='malformed')result.totals.requests++
    if(issue==='coverageMismatch')result.totals.inputKnown--
    if(issue==='overCoverage'||issue==='missingCoverage'){
      // Keep aggregate sums consistent so only bad coverage can explain a refusal.
      const first=result.rows[0]
      result.totals.inputKnown-=first.inputKnown
      first.inputKnown=issue==='overCoverage'?first.requests+1:0
      result.totals.inputKnown+=first.inputKnown
    }
    return result
  }
  addEventListener('securitypolicyviolation',e=>faults.push('CSP '+e.violatedDirective))
  window.isTauri=true
  window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:(_,handler)=>callbacks.delete(handler)}
  window.__TAURI_INTERNALS__={
    metadata:{currentWindow:{label:'main'},currentWebview:{windowLabel:'main',label:'main'}},
    callbacks,
    transformCallback(fn,once=false) {
      const handler=++counter
      callbacks.set(handler,value=>{if(once)callbacks.delete(handler);fn?.(value)})
      return handler
    },
    unregisterCallback:handler=>callbacks.delete(handler),
    runCallback:(handler,value)=>callbacks.get(handler)?.(value),
    async invoke(op,payload={}) {
      switch(op) {
        case 'plugin:event|listen':events.set(payload.handler,payload.event);return payload.handler
        case 'plugin:event|unlisten':events.delete(payload.eventId);return null
        case 'plugin:webview|set_webview_zoom':return null
        case 'plugin:window|is_maximized':
        case 'plugin:window|is_fullscreen':return false
        case 'plugin:window|inner_size':return {width:innerWidth,height:innerHeight}
        case 'plugin:window|scale_factor':return 1
        case 'call':return structuredClone(await call(payload.method,payload.args || {}))
        default:reject('unexpected platform command '+op)
      }
    },
  }
  Object.defineProperty(window,'__activityCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,calls,queries,pending:!!pending})})
}

// Synthetic IPC only. No actual MCP endpoint, session, API key or tool.
export function mcpguideBridge({origin}){
  if(location.origin!==origin || window!==window.top)return
  const faults=[],changes=[],events=new Map(),callbacks=new Map()
  const reject=reason=>{faults.push(reason);throw Error('Rejected mock operation')}
  const check=(ok,message)=>{if(!ok)reject(message)}
  const exact=(obj,keys)=>Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(101),chat=id(102),now=1735689600000
  const state={
    project,chat,profile:{id:id(103),name:'Fixture',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'extensions',offline:false,energy:'balanced',theme:'dark',motion:false},
    settings:{model:'',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Test project',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[{id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}],
    usage:0,models:[],catalog:[],connection:null,objects:[],notes:[],assets:[],messages:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],portable:false,
    transfers:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:0,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const inventory={servers:[],running:null}
  const specimen={action:'connect',server:id(222),url:'https://mcp.example.org/fixture',
    local:false,name:'Fixture',auth:true,client:{name:'eden-carbon',version:'test'}}
  let counter=0,permit='',seq=400,pending=null
  function review(modern,guided,compatibility){
    pending={...specimen,modern,guided,compatibility,ticket:id(++seq),
      version:modern?'2026-07-28':'2025-11-25',
      methods:modern?['tools/list']:['initialize','notifications/initialized','tools/list']}
    return pending
  }
  function refresh(){
    check(events.size>0,'missing refresh listener')
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function command(name){
    if(name==='stop'||name==='resume'){
      state.stopped=name==='stop'
      if(state.stopped){pending=null;inventory.servers=[]}
      refresh()
      return
    }
    check(!permit&&['probe','changed','approve','disable'].includes(name),'invalid approval')
    permit=name
  }
  function call(method,a){
    if(method==='snapshot')return state
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    if(method==='system')return {...system,at:Date.now()}
    check(a.project===project&&a.chat===chat,'wrong scope')
    if(['extension.catalog','extension.list','extension.invalid'].includes(method))return []
    if(method==='mcp.list')return inventory
    if(method==='mcp.cancel'){
      check(exact(a,'project chat ticket'),'invalid cancel')
      if(pending?.ticket===a.ticket){pending=null;changes.push('discard')}
      return null
    }
    check(!state.stopped,'blocked by stop')
    if(method==='mcp.prepare'){
      check(!pending&&exact(a,'project chat action name url modern guided auth')&&a.action==='connect'&&
        specimen.name===a.name&&specimen.url===a.url&&specimen.auth===a.auth,'bad preview')
      return review(a.modern,a.guided,false)
    }
    if(method==='mcp.disable'){
      check(permit==='disable'&&a.server===specimen.server,'unapproved disconnect')
      permit=''
      changes.push('disable')
      inventory.servers=[{...inventory.servers[0],active:false,tools:[],version:null}]
      return null
    }
    check(method==='mcp.run'&&permit&&pending&&a.approved===true&&pending.ticket===a.ticket&&
      exact(a,'project chat ticket approved token'),'unexpected operation '+method)
    const intent=permit
    permit=''
    changes.push(intent)
    if(intent==='probe'||intent==='changed'){
      check(pending.guided&&pending.modern&&!pending.compatibility&&a.token==='synthetic-first','wrong first stage')
      const retry=review(false,false,true)
      if(intent==='changed')retry.url+='/changed'
      return {server:specimen.server,retry}
    }
    check(intent==='approve'&&pending.compatibility&&!pending.guided&&!pending.modern&&
      a.token==='synthetic-second','wrong second approval')
    pending=null
    inventory.servers=[{...specimen,id:specimen.server,version:'2025-11-25',modern:false,active:true,skipped:0,
      tools:[{name:'fixture_echo',description:'Synthetic only',allowed:false,mirrors:[],destructive:false,
        inputSchema:{type:'object',properties:{text:{type:'string'}}}}]}]
    return {server:specimen.server}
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
  Object.defineProperty(window,'__mcpguideCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,changes,permit,
    pending:pending?.version||'',active:!!inventory.servers[0]?.active})})
}

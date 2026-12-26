// Synthetic team and paused job. No actions, prompts or requests may be sent.
export function teamusageBridge({origin}) {
  const f={name:'Team usage',other:'Second project'}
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
    project,chat,profile:{id:id(1010),name:'Utente',greeting:'Bentornato',mode:'advanced',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'agents',offline:true,energy:'balanced',theme:'dark',motion:false},
    settings:{model:model.id,mode:'Diretta',task:'Chat',context:8192,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:f.name,space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:68,models:[model],catalog:[],connection:null,objects:[],notes:[],assets:[],
    favorites:['connessioni','api-keys','offline'],recent:['chat'],jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
    messages:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  state.projects.push({...state.projects[0],id:other,name:f.other})
  let counter=0
  const step={id:id(2100),parent:'',agent:'A01',task:'Review the assumptions',priority:5,needs:[]}
  const team={kind:'delegation',id:id(2101),project,rev:1,name:'Review team',
    data:{version:1,goal:'Plan the next release',steps:[step],teamBudget:900},modified:now}
  const job={kind:'agent',id:id(2102),project,title:'Review the assumptions',attempt:2,priority:5,
    status:'paused',created:now,modified:now,spec:{step:step.id,shared:[],agent:step.agent,team:team.id,teamBudget:900}}
  state.objects=[team]
  state.jobs=[job]
  const saves=[]
  async function call(method,a){
    calls.push(method)
    if(method==='snapshot')return state
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    if(method==='job.events'){
      check(exact(a,'project chat id')&&a.project===project&&a.chat===chat && a.id===job.id,'wrong job')
      return [{status:'paused',at:now,info:'Waiting for review'}]
    }
    check(a.project===state.project && a.chat===chat && a.id===team.id && a.rev===team.rev,'unscoped or stale team '+method+' rev='+String(a.rev)+' expected='+String(team.rev))
    if(method==='delegation.jobs'){
      check(exact(a,'project chat id rev step usage')&&a.usage===true&&a.step===step.id,'missing team ledger')
      const limit=team.data.teamBudget
      return {jobs:[job],budget:{limit,used:603,input:485,output:118,reserved:0,withheld:167,
        remaining:limit-770,warning:770>=limit*.8}}
    }
    if(method==='object.save'){
      check(exact(a,'project chat kind id rev name data')&&a.name===team.name&&a.kind===team.kind,'team identity changed')
      check(a.data.teamBudget===2400&&saves.length===0,'unexpected change to the cap')
      check(JSON.stringify(a.data)===JSON.stringify({...team.data,teamBudget:2400}),'job contents changed')
      saves.push(a.data.teamBudget)
      team.data=a.data
      team.rev++
      return {id:team.id}
    }
    reject('unexpected operation '+method)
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

  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,calls,saves,status:job.status})})
}

// Runs inside the isolated WebView fixture. No send, connector or guess of a key is permitted.
export function shortcutsBridge({origin}) {
  const f={name:'Service shortcuts',other:'Second project'}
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
      zoom:100,density:'normal',start:'chat',offline:false,energy:'balanced',theme:'dark',motion:false},
    settings:{model:model.id,mode:'Diretta',task:'Chat',context:8192,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:f.name,space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:68,models:[],catalog:[],connection:null,objects:[],notes:[],assets:[],
    favorites:['connessioni','api-keys','offline'],recent:['chat'],jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
    messages:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  state.projects.push({...state.projects[0],id:other,name:f.other})
  let counter=0
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }

  const drafts=[],preferences=[],previews=[]
  let hold=false,release
  function command(name){
    if(name==='link')state.connection={id:id(1012),active:true,engine:'Anthropic',authenticated:true,
      cloud:true,model:'fixture-dialogue',host:'api.anthropic.com',port:0,latency:1,tested:now,pending:false}
    else if(name==='rotate')state.connection.id=id(1013)
    else if(name==='hold'){hold=true;return}
    else if(name==='release'){
      check(!!release,'no pending write')
      release()
      release=null
      return
    }
    else if(name==='refresh'){refresh();return}
    else reject('Unknown simulation')
    refresh()
  }
  function call(method,a) {
    calls.push(method)
    if(method==='snapshot')return state
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(a.project===state.project && a.chat===state.chat,'unscoped call')
    check(!JSON.stringify(a).includes('argument-must-stay-local'),'command arguments left the composer')
    if(method==='draft'){
      check(exact(a,'project chat text refs') && Array.isArray(a.refs),'invalid draft')
      drafts.push(a.text)
      const commit=()=>{thread.draft=a.text;thread.refs=a.refs}
      check(!release,'overlapping writes')
      if(hold){
        hold=false
        return new Promise(resolve=>{release=()=>{commit();resolve(null)}})
      }
      commit()
      return null
    }
    if(method==='preferences'){
      check(a.key==='recent' && Array.isArray(a.value),'unexpected preferences')
      preferences.push(a.value[0])
      state.recent=a.value
      return null
    }
    if(method==='profile'){
      check(a.value.offline===true && state.profile.offline===false,'wrong privacy change')
      state.profile=a.value
      state.connection=null
      return null
    }
    if(method==='connection.saved')return {saved:false}
    if(method==='connection.activity'){
      check(exact(a,'project chat period scope'),'invalid activity')
      const totals={}
      for(const field of ['requests','reportedRequests','estimatedRequests','uncounted','interrupted','reportedTokens','estimatedTokens','budgetTokens'])totals[field]=0
      for(const field of ['input','output','cacheRead','cacheWrite','cachedPrompt','reasoning']){
        totals[field]=0
        totals[field+'Known']=0
      }
      return {project,period:a.period,scope:a.scope,from:now-6*86400000,asOf:now+1000,partial:false,rows:[],totals}
    }
    if(method==='connection.preview'){
      check(a.text==='Outline the report' && !a.history && a.connection===id(1012) &&
         a.refs.length===1 && a.refs[0].type==='provider' && a.refs[0].model==='fixture-dialogue' &&
         a.refs[0].id===a.connection,'wrong preview')
      previews.push(a.text)
      return {text:a.text,bytes:a.text.length,digest:'review-only',reserve:540}
    }
    reject('unexpected IPC '+method)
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

  Object.defineProperty(window,'__shortcutsCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,calls,drafts,preferences,previews,offline:state.profile.offline,pending:!!release,saved:thread.draft})})
}

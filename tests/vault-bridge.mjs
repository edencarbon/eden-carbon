// Playwright serializes this whole function into the isolated application page.
// The "vault" only tracks version numbers. No credential manager or network.
export function vaultBridge({origin,fixture:f}) {
  if (location.origin!==origin || window!==window.top) return
  const faults=[],calls=[],events=new Map(),callbacks=new Map()
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(1000),chat=id(1001)
  const model={id:'a'.repeat(64),name:'Modello locale di prova',context:8192,format:'Q4',tags:[],bytes:1e9}
  const thread={id:chat,title:'Scaletta della presentazione',draft:'Bozza locale di prova.',refs:[],created:now,modified:now}
  const state={
    project,chat,profile:{id:id(1010),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'it',timezone:'UTC',
      zoom:100,density:'normal',start:'chat',offline:false,energy:'balanced',theme:'dark',motion:false},
    settings:{model:model.id,mode:'Diretta',task:'Chat',context:8192,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Esempio locale',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:68,models:[model],catalog:[model],connection:null,objects:[],notes:[],assets:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
    messages:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const actions=[]
  const engine='Azure OpenAI'
  const lookups={[f.resource]:0,[f.alternate]:0}
  const owner='project chat',scope=owner+' engine resource'
  const containsToken=value=>value.includes(f.first)||value.includes(f.second)
  let counter=0,serial=2000,session=0,saved=0,hold=false,pending=null
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function command(name) {
    switch(name) {
      case 'defer':
        check(!hold && !pending && !!saved,'invalid lookup hold')
        hold=true
        return
      case 'release':
        check(!!pending,'missing held lookup')
        pending()
        pending=null
        return
      case 'light':
        state.profile.theme='light'
        refresh()
        return
      default:reject('unknown simulation')
    }
  }
  function call(method,a) {
    calls.push(method)
    if(method!=='connection.models')check(!containsToken(JSON.stringify(a)),'credential in unrelated IPC')
    if(method==='snapshot')return state
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(a.project===project&&a.chat===chat,'wrong scope')
    if(method==='connection.saved'){
      if(a.engine!==engine){
        check(['Anthropic','Gemini','OpenAI','OpenRouter'].includes(a.engine) &&
          (exact(a,owner+' engine') || (exact(a,scope) && a.resource==='')),'unexpected lookup')
        return {saved:false}
      }
      check(exact(a,scope)&&[f.resource,f.alternate].includes(a.resource),'unexpected Azure lookup')
      lookups[a.resource]++
      const result={saved:a.resource===f.resource && !!saved}
      if(hold && a.resource===f.resource){
        hold=false
        return new Promise(resolve=>{pending=()=>resolve(result)})
      }
      return result
    }
    const c=state.connection
    if(method==='connection.disable'){
      check(c && exact(a,owner+' id') && c.id===a.id,'unrelated disconnect')
      actions.push('disconnect')
      state.connection=null
      session=0
      return null
    }
    check(a.engine===engine && a.resource===f.resource,'unexpected resource or provider')
    check(a.consent===true,'missing consent')
    switch(method){
      case 'connection.models': {
        const fields=scope+' deployment consent authorized'
        check(!c && !session && a.authorized===true && a.deployment===f.deployment,'unapproved verification')
        if(a.useSaved===true){
          check(exact(a,fields+' useSaved') && !!saved,'missing saved item or mixed credentials')
          actions.push('reuse')
          session=saved
        }else{
          check(exact(a,fields+' key') || (exact(a,fields+' key useSaved') && a.useSaved===false),
            'unexpected catalogue parameters')
          check(a.key===f.first || a.key===f.second,'unexpected synthetic value')
          session=a.key===f.first?1:2
          actions.push('verify')
        }
        state.connection={cloud:true,host:'https://'+f.resource+'.openai.azure.com',
          engine,resource:f.resource,deployment:f.deployment,port:0,id:id(++serial),
          model:f.deployment,models:[f.deployment],active:false,latency:10,tested:now,pending:false,authenticated:true}
        return state.connection
      }
      case 'connection.remember':
        check(exact(a,scope+' id consent replace') && c && session!==0 && c.id===a.id &&
          a.replace===!!saved && c.engine===a.engine && c.resource===a.resource,'unverified save or replacement')
        actions.push(a.replace?'replace':'save')
        saved=session
        return {saved:true}
      case 'connection.forget':
        check(exact(a,scope+' consent') && !!saved,'unexpected removal')
        actions.push('forget')
        saved=0
        return {saved:false}
      default:reject('unexpected IPC '+method)
    }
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
  Object.defineProperty(window,'__vaultCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,calls,actions,session,saved,lookups,pending:!!pending,
    clean:![JSON.stringify(state),JSON.stringify(localStorage),JSON.stringify(sessionStorage),
      document.body?.textContent||''].some(containsToken),
  })})
}

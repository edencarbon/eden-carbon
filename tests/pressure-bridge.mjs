// Optional isolated page only. These are fabricated counters, never live OS data.
export function pressureBridge({origin}){
  if (location.origin!==origin || window!==window.top) return
  const faults=[],calls=[],events=new Map(),callbacks=new Map()
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(100),chat=id(101),GiB=1024**3
  const model={id:'a'.repeat(64),name:'GGUF dimostrativo',context:8192,format:'Q4',tags:[],bytes:5*GiB}
  const settings={model:model.id,mode:'Diretta',task:'Chat',context:4096,limit:512,budget:8000,backend:'auto',
    temperature:.55,preset:'Bilanciato',instructions:'Test'}
  const state={
    project,chat,settings,profile:{id:id(102),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'it',
      timezone:'UTC',zoom:100,density:'normal',start:'system',offline:true,energy:'balanced',theme:'dark',motion:false},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Esempio locale',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[{id:chat,title:'Bozza',draft:'',refs:[],created:now,modified:now}],usage:0,
    messages:[],models:[model],catalog:[model],connection:null,objects:[],notes:[],assets:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
  }
  let counter=0,sample='ok',last='',measurements=0,withoutModel=0,leaving=false,suspended=false,review=false
  let gguf=null,releaseSettings
  const loaded=[]
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function command(value){
    if(value?.gguf){
      check(!gguf&&!releaseSettings,'unused GGUF action')
      gguf=value
      return
    }
    switch(value){
      case 'en':case 'it':case 'fr':case 'de':case 'es':state.profile.locale=value;break
      case 'advanced':state.profile.mode='advanced';state.profile.theme='light';break
      case 'choose':settings.model='';break
      case 'hold-paused':state.paused=true;break
      case 'resume-work':state.paused=false;break
      case 'resolve-settings':
        check(!!releaseSettings,'no pending settings')
        releaseSettings();releaseSettings=undefined
        return
      case 'service':case 'tested':
        state.profile.offline=false
        state.connection={active:value==='service',cloud:true,id:id(201),engine:'Anthropic',model:'Esempio',
          models:['Esempio'],authenticated:true,pending:false,tested:now,latency:1,port:0,residentContext:null}
        break
      case 'review':
        check(!review&&state.connection?.active,'unexpected account review')
        review=true
        return
      case 'local':state.profile.offline=true;state.connection=null;settings.model=model.id;break
      case 'gpu':case 'no-drive':case 'large-drive':
      case 'ok':case 'ram':case 'commit':case 'both':case 'resident':case 'unconfirmed':case 'stale':case 'invalid':case 'old-context':
        sample=value
        return
      case 'left':leaving=true;return
      case 'suspend':suspended=true;return
      default:reject('unknown simulation')
    }
    refresh()
  }
  function call(method,a){
    calls.push(method)
    if(method==='snapshot')return state
    if(method==='options'){
      check(gguf?.gguf==='save'&&exact(a,'project chat value')&&a.project===project&&a.chat===chat&&
        !state.paused&&!state.connection&&exact(a.value,Object.keys(settings).join(' '))&&
        Object.entries(settings).every(([key,v])=>a.value[key]===(
          key==='context'?gguf.context:key==='limit'?gguf.limit:v)),'unexpected GGUF settings')
      const {hold,load}=gguf
      gguf=load?{gguf:'load',context:gguf.context,limit:gguf.limit}:null
      if(hold)return new Promise(resolve=>{releaseSettings=()=>{Object.assign(settings,a.value);resolve(null)}})
      Object.assign(settings,a.value)
      return null
    }
    if(method==='engine.load'){
      check(gguf?.gguf==='load'&&exact(a,'project chat')&&a.project===project&&a.chat===chat&&
        settings.context===gguf.context&&settings.limit===gguf.limit&&settings.model===model.id&&
        !state.paused&&!state.connection&&!releaseSettings,'unexpected GGUF load')
      loaded.push([settings.context,settings.limit])
      gguf=null
      return null
    }
    // The API settings view checks for a saved credential. No actual
    // credential, provider, network operation or model catalog is involved.
    if(method==='connection.saved'){
      check(review&&state.connection?.active&&exact(a,'project chat engine')&&
        a.project===project&&a.chat===chat&&a.engine==='Anthropic','unrequested credential status')
      review=false
      return {saved:false}
    }
    if(method==='profile'){
      check(!suspended && typeof a.value.gpuMonitor==='boolean','unexpected monitoring state')
      check(a.value.offline===state.profile.offline && a.value.id===state.profile.id,'profile changed')
      state.profile=a.value
      return true
    }
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(method==='system','unexpected IPC '+method)
    const inSystem=!!document.querySelector('.view-system') || !measurements
    const selected=!leaving && inSystem && settings.model && !state.connection?.active
    check(a.project===project && a.chat===chat,'wrong selection')
    if(selected){
      check(exact(a,'project chat memoryModel memoryBytes memoryContext') &&
        a.memoryModel===model.id && a.memoryBytes===model.bytes && a.memoryContext===settings.context,'invalid assessment request')
    }else{
      check(exact(a,'project chat'),'unexpected model data')
      withoutModel++
    }
    measurements++
    last=sample
    const lowRam=['ram','both','resident'].includes(sample)
    const lowCommit=['commit','both','resident'].includes(sample)
    const available=lowRam?3*GiB:12*GiB
    const memoryCheck=selected && sample!=='invalid' ? {
      model:model.id,context:sample==='old-context'?8192:settings.context,required:6*GiB,
      state:sample==='resident'?'both':lowRam||lowCommit?sample:'ok',
    }:null
    const engine=['resident','unconfirmed'].includes(sample)?{
      model:model.id,context:4096,backend:'CPU',threads:2,idle:0,pid:1,
      ...(sample==='resident'?{generation:id(400)}:{})
    }:null
    const gpu=sample==='gpu'?{name:'NVIDIA GeForce Test 9000 – Very Long Graphics Adapter Name · Local Workstation Edition',
      used:7.75*GiB,total:8*GiB,load:37,driver:'test'}:null
    return {gpu,gpuMonitorSuspended:suspended,gpuMonitor:!suspended&&state.profile.gpuMonitor!==false,
      cpu:1,threads:2,cores:2,total:32*GiB,used:32*GiB-available,available,
      commitAvailable:sample==='invalid'?null:lowCommit?0:15.5*GiB,commitLimit:48*GiB,memoryCheck,
      diskFree:sample==='no-drive'?null:sample==='large-drive'?804.375*GiB:200*GiB,
      diskTotal:sample==='large-drive'?1792*GiB:500*GiB,threadProfiles:{eco:1,balanced:2,performance:2},
      at:Date.now()-(sample==='stale'?60000:0),engine,engineAvailable:true,adapters:[],runtime:'llama.cpp'}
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
  Object.defineProperty(window,'__pressureCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,calls,measurements,last,withoutModel,
    loaded,waitingSettings:!!releaseSettings,ggufPending:!!gguf,limits:[settings.context,settings.limit]})})
}

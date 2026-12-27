// In-memory fixture for the isolated --engineguide scenario. No local endpoints,
// installed software, files, service discovery, credentials or hardware are used.
export function engineguideBridge({origin,fixture:f}) {
  if(location.origin!==origin || window!==window.top)return
  const faults=[],changes=[],events=new Map(),callbacks=new Map()
  const reject=reason=>{faults.push(reason);throw Error('Rejected mock operation')}
  const check=(ok,message)=>{if(!ok)reject(message)}
  const exact=(obj,keys)=>Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(101),chat=id(102),now=1735689600000
  const model={id:'a'.repeat(64),repo:'test/internal',name:'Internal GGUF',file:'local.gguf',revision:'a'.repeat(40),
    format:'Q4',context:8192,license:'Fixture',bytes:1000,verified:false}
  const pin=(engine,key,format)=>({id:key.repeat(64),repo:'test/app',origin:'vendor',code:engine.toLowerCase(),
    name:engine+' fixture',file:'app.'+format.toLowerCase(),format,revision:'fixture-1',bytes:1234,
    source:'https://example.invalid/app',url:'https://example.invalid/license',license:'Fixture',component:'package'})
  const items=[pin('Basalt','b','ZIP'),{...pin('Strata','c','EXE'),file:'Strata-fixture-windows-x64-setup.exe'}]
  const inventory={items,groups:{basalt:['basalt'],strata:['strata']},stage:'',installed:{}}
  const transfer=(meta,state='done')=>({id:meta.id,state,done:state==='done'?meta.bytes:2,
    size:meta.bytes,updated:now,reason:'',meta})
  const data=f.files.map(([name,container,file,status],i)=>transfer({
    ...model,id:(i+200).toString(16).padStart(64,'0'),name,repo:'test/weights',container,
    file,format:container,origin:'hf',external:true},status))
  const registered={...model,origin:'hf',container:'GGUF',external:false,blocked:''}
  const orphan={...registered,id:'e'.repeat(64),name:'Unregistered GGUF',file:'stale.gguf'}
  const state={
    project,chat,profile:{id:id(103),name:'Fixture',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'hub',offline:true,energy:'balanced',theme:'dark',motion:false},
    settings:{model:'',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Test project',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[{id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}],
    usage:0,models:[{...model,source:'Fixture',installed:now,tested:0,architecture:'test'}],catalog:[model],connection:null,objects:[],notes:[],assets:[],messages:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],portable:false,
    transfers:[...data,transfer(items[0]),transfer(registered),transfer(orphan)],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:0,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const session={id:id(301),cloud:false,engine:'Strata',model:f.alias,port:f.port,
    tested:now,authenticated:false,active:false,pending:false,latency:12}
  let counter=0,permit='',locationState='primary'
  function refresh(){
    check(events.size>0,'missing refresh listener')
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  const installerErrors=new Map([
    ['allow-installer-error','Il file non corrisponde all’installer ufficiale. Non eseguirlo. Controlla il pacchetto in Componenti.'],
    ['allow-installer-missing','Download assente'],
    ['allow-installer-explorer','Esplora file non disponibile'],
    ['allow-installer-stop','Importazione interrotta'],
  ])
  function command(name){
    if(installerErrors.has(name)){
      check(!permit,'unused approval')
      permit=name
      return
    }
    switch(name){
      case 'strata-archive':
        check(!state.transfers.some(t=>t.id===items[1].id),'duplicate Strata installer')
        state.transfers.push({...transfer(items[1]),historyEntry:33})
        break
      case 'allow-installer':
        check(!permit,'unused approval')
        permit=name
        return
      case 'allow-file':case 'allow-original':
        check(!permit,'unused folder approval')
        permit=name==='allow-file'?'download.folder':'open.folder'
        return
      case 'moved':case 'missing':
        locationState=name
        break
      case 'allow-test':case 'allow-use':case 'allow-disable':
        check(!permit,'unused approval')
        permit='connection.'+name.slice(6)
        return
      case 'dual':case 'intel':case 'no-compute':
        system.adapters=f[name].map(([vendor,label,compute],index)=>({vendor,name:label,compute,index,
          dedicated:8e9,shared:2e9}))
        break
      case 'online':state.profile.offline=false;break
      case 'pause':state.paused=true;break
      case 'stop':state.stopped=true;state.paused=false;break
      case 'resume':state.paused=false;state.stopped=false;break
      case 'other-session':
        check(state.connection?.active,'no active session to replace')
        state.connection={...state.connection,id:id(302)}
        break
      case 'cloud':
        check(!state.connection,'unexpected old service')
        state.connection={...session,id:id(303),cloud:true,host:'https://example.invalid',port:0,active:true,
          engine:'Anthropic',model:'fixture-api',models:['fixture-api']}
        break
      case 'it':case 'fr':case 'en':case 'de':case 'es':
        state.profile.locale=name
        state.profile.theme=name==='en'?'dark':'light'
        break
      default:reject('invalid simulation')
    }
    refresh()
  }
  function call(method,a){
    if(method==='snapshot')return state
    if(method==='system')return {...system,at:Date.now()}
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(a.project===project&&a.chat===chat,'wrong scope')
    if(method==='component.status'){
      check(exact(a,'project chat'),'unexpected inventory parameters')
      return inventory
    }
    if(method==='download.folder'&&a.id===items[1].id){
      check((permit==='allow-installer'||installerErrors.has(permit))&&exact(a,'project chat id')&&
        state.transfers.some(t=>t.id===a.id&&t.state==='done')&&!state.stopped&&!state.paused,
        'unexpected Strata installer reveal')
      const failed=installerErrors.get(permit)
      changes.push(failed?permit:'installer verified')
      permit=''
      if(failed)throw Error(failed)
      return null
    }
    check(permit===method,'unexpected IPC '+method)
    permit=''
    if(method==='download.folder'){
      check(exact(a,'project chat id')&&a.id===registered.id,'invalid file selection')
      changes.push('file '+locationState)
      if(locationState==='missing')throw Error('Synthetic missing location')
      return null
    }
    if(method==='open.folder'){
      check(exact(a,'project chat area')&&a.area==='models','invalid folder selection')
      changes.push('folder original')
      return null
    }
    if(method==='connection.disable'){
      check(exact(a,'project chat id')&&a.id===state.connection?.id,'unscoped disconnect')
      changes.push('disable '+state.connection.engine)
      state.connection=null
      return null
    }
    check(!state.profile.offline&&!state.stopped&&!state.paused&&a.consent===true,'blocked operation')
    if(method==='connection.test'){
      check(exact(a,'project chat engine port model key consent')&&!state.connection&&a.key===''&&
        a.engine===session.engine&&a.port===session.port&&a.model===session.model,'invalid probe')
      changes.push('test '+session.engine)
      state.connection={...session}
      return state.connection
    }
    if(method==='connection.use'){
      check(exact(a,'project chat id consent')&&state.connection?.id===a.id&&
        a.id===session.id&&!state.connection.active,'invalid activation')
      changes.push('use '+session.engine)
      state.connection.active=true
      return state.connection
    }
    reject('unexpected command')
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
  Object.defineProperty(window,'__engineguideCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,changes,permit,
    active:state.connection?.active?state.connection.engine:null})})
}

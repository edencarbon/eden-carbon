// The isolated WebView simulates one local receipt with a fixed attachment.
// All other submissions and all actual connections are rejected.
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
  const packages=['ubuntu','noca','cosign']
  const inventory={groups:{noca:packages},stage:'',installed:{},packageIssues:{},
    items:packages.map((code,i)=>({code,component:'package',id:String(i+1).repeat(64),bytes:1000,
      file:code+'.zip',name:code,repo:'fixture',revision:'v1',source:'https://example.invalid/'+code,
      url:'https://example.invalid/license',license:'test'}))}
  const runtime=['basalt','python','numpy','psutil','pyyaml','pillow','jinja2','markupsafe',
    'colorama','pypdf','regex','tqdm','attrs','jsonschema','jsonschema-specifications','referencing','rpds-py','basalt-cuda','basalt-ffmpeg']
  const pins=runtime.map((code,i)=>({...inventory.items[0],code,name:code,file:code+'.zip',revision:code==='basalt'?'v0.12.0':'v1',
    component:code==='basalt-cuda'?'cuda':'package',id:(5000+i).toString(16).padStart(64,'0')}))
  const weight={id:'b'.repeat(64),name:'Fixture model',bytes:4096,origin:'hf',external:true,
    file:'fixture.basalt',container:'Basalt',format:'Basalt',repo:'fixture/example',revision:'c'.repeat(40),
    license:'test',url:'https://example.invalid/license'}
  let interruptBasalt=false,priorConnection
  const idle={phase:'idle',models:false,routes:false,agent:false,probe:false}
  const noca={host:{file:true,wsl:true,pending:false,compute:true,hypervisor:true,ready:true},
    image:'a'.repeat(12),version:'fixture',registered:false,session:false,owned:false,record:{},live:idle}
  const basalt={connected:true,port:8082,model:'fixture/shared:1',borrow:false}
  let gatewayPermitted=false,stopPermitted=false,running=[],installed=true,permittedStart=false
  let failStatus=false
  let delayImage=false,finishImage,minimized=false,hidden=false
  const resizeListeners=()=>[...events].filter(([handler,event])=>event==='tauri://resize'&&callbacks.has(handler))
  state.projects.push({...state.projects[0],id:other,name:f.other})
  let counter=0
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }

  const drafts=[],preferences=[],previews=[]
  let hold=false,release,allowTools=false,allowModel=false,failWrite=false
  let copied='',denyCopy=false
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
    if(denyCopy){denyCopy=false;throw new DOMException('Denied','NotAllowedError')}
    copied=text
  }}})
  let holdReceipt=false,releaseReceipt
  let holdReferences=false,releaseReferences
  function command(name){
    if(name==='link')state.connection={id:id(1012),active:true,engine:'Anthropic',authenticated:true,
      cloud:true,model:'fixture-dialogue',host:'api.anthropic.com',port:0,latency:1,tested:now,pending:false}
    else if(name==='rotate')state.connection.id=id(1013)
    else if(name==='rotate-choice'){
      state.connection.id=id(1013)
      state.connection.model='replacement-service'
    }
    else if(name==='picker'){
      state.models=[model]
      state.assets=[{id:id(1014),kind:'text',name:'Brief'}]
    }
    else if(name==='choose-gguf'){
      check(state.connection?.active&&state.models[0]?.id===model.id&&!allowModel,'unexpected model selection')
      allowModel=true
      return
    }
    else if(name==='hold-receipt'){
      check(!state.connection&&!holdReceipt&&!releaseReceipt&&!calls.includes('chat.send')&&
        state.models[0]?.id===model.id&&state.settings.model===model.id,'expected selected fixture model')
      holdReceipt=true
      return
    }
    else if(name==='release-receipt'){
      check(!!releaseReceipt,'no pending local receipt')
      releaseReceipt()
      releaseReceipt=undefined
      return
    }
    else if(name==='hold-references'){
      check(state.chat===chat&&!holdReferences&&!releaseReferences,'unexpected preview request')
      holdReferences=true
      return
    }
    else if(name==='release-references'){
      check(!!releaseReferences,'no pending preview')
      releaseReferences()
      releaseReferences=undefined
      return
    }
    else if(name==='hide-picker'){
      check(!state.connection&&!allowModel,'model change not approved')
      state.models=[]
      state.assets=[]
    }
    else if(name==='wsl-missing'||name==='wsl-ready'){
      const ready=name==='wsl-ready'
      noca.host={...noca.host,ready,wsl:ready}
    }
    else if(name==='desktop-off'||name==='desktop-on'){
      running=name==='desktop-off'?[5]:[3,5]
      return
    }
    else if(name==='missing-image'){
      check(!delayImage&&!finishImage&&!permittedStart,'prior setup still pending')
      installed=false
      running=[]
      return
    }
    else if(name==='hold-desktop-3'){
      check(!installed&&!running.length&&!permittedStart&&!delayImage&&!finishImage,'unexpected deferred setup')
      delayImage=true
      return
    }
    else if(name==='minimize-desktop'||name==='restore-desktop'){
      check(!!finishImage&&minimized!==(name==='minimize-desktop'),'unexpected window change')
      minimized=name==='minimize-desktop'
      for(const [handler,event] of resizeListeners()){
        callbacks.get(handler)?.({event,id:handler,payload:{width:innerWidth,height:innerHeight}})
      }
      return
    }
    else if(name==='hide-desktop'||name==='show-desktop'){
      check(!!finishImage&&hidden!==(name==='hide-desktop'),'unexpected visibility change')
      hidden=name==='hide-desktop'
      if(hidden)Object.defineProperty(document,'hidden',{value:true,configurable:true})
      else Reflect.deleteProperty(document,'hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      return
    }
    else if(name==='finish-desktop-image'){
      check(!!finishImage&&!minimized&&!document.hidden&&!permittedStart,'expected restored window')
      finishImage()
      finishImage=undefined
      return
    }
    else if(name==='approve-desktop-3'){
      check(!installed&&!running.length&&!permittedStart,'unexpected start grant')
      permittedStart=true
      return
    }
    else if(name==='history')state.messages=['Earlier message','Earlier reply'].map((text,seq)=>({
      id:id(1015+seq),seq,text,role:seq?'assistant':'user',status:'done',meta:{},created:now+seq
    }))
    else if(name==='clear-history')state.messages=[]
    else if(name==='tools'){allowTools=true;return}
    else if(name==='other-chat'){
      state.chat=id(1004)
      state.chats=[thread,{...thread,id:state.chat,title:'Second chat',draft:'Other chat draft',refs:[]}]
    }
    else if(name==='first-chat'){
      state.chat=chat
      state.chats=[thread]
    }
    else if(/^locale-(it|en|de|es|fr)$/.test(name))state.profile.locale=name.slice(7)
    else if(name==='status-failed'||name==='status-ready'){
      check(noca.owned,'expected active NOCA test session')
      failStatus=name==='status-failed'
      return
    }
    else if(name==='hide-plan'||name==='restore-plan'){
      check(noca.owned&&!failStatus,'expected a reachable NOCA test session')
      noca.live.models=name==='restore-plan'
      return
    }
    else if(name==='noca-idle'){
      noca.registered=true
      noca.record={gateway:now}
    }
    else if(name==='interrupt-basalt'){
      check(!interruptBasalt&&!priorConnection&&!state.managedInstalled&&!inventory.groups.basalt,'unexpected runtime setup')
      inventory.groups.basalt=runtime
      inventory.items.push(...pins)
      interruptBasalt=true
      return
    }
    else if(name==='fixture-engine'){
      check(!interruptBasalt&&!priorConnection&&state.connection?.cloud&&!state.transfers.length,'expected interrupted runtime')
      // Simulate a fresh snapshot after setup, without installing anything.
      priorConnection=state.connection
      state.connection=null
      state.managedInstalled=true
      state.personalCount=1
    }
    else if(name==='fixture-weight'){
      check(priorConnection&&state.managedInstalled&&!state.transfers.length,'expected empty model library')
      state.transfers=[{id:weight.id,meta:weight,state:'done',done:weight.bytes,size:weight.bytes,updated:now}]
    }
    else if(name==='fixture-ready'||name==='fixture-idle'){
      check(priorConnection&&state.managedInstalled&&state.transfers[0]?.id===weight.id&&
        !!state.connection?.managed===(name==='fixture-idle'),'unexpected managed fixture state')
      state.connection=name==='fixture-ready'?{id:id(1018),engine:'Basalt',managed:true,cloud:false,
        active:true,pending:false,model:basalt.model,port:basalt.port,residentContext:8192}:null
    }
    else if(name==='restore-service'){
      check(priorConnection&&state.managedInstalled&&state.transfers[0]?.id===weight.id,'unexpected service restore')
      state.connection=priorConnection
      priorConnection=undefined
      delete state.managedInstalled
      delete state.personalCount
      state.transfers=[]
      delete inventory.groups.basalt
      inventory.items=inventory.items.filter(p=>packages.includes(p.code))
    }
    else if(name==='noca-open'){
      check(noca.registered&&!noca.owned&&!gatewayPermitted&&!stopPermitted,'incorrect NOCA transition')
      noca.owned=noca.session=true
      running=[3]
      noca.record={gateway:now,port:8090,planning:basalt.model,general:basalt.model,models:now,routes:now}
      noca.live={...idle,phase:'open',models:true,routes:true,basalt}
    }
    else if(name==='authorize-start'){
      check(!gatewayPermitted&&!stopPermitted&&noca.registered&&noca.record.gateway&&
        !noca.owned&&!noca.session&&!running.length,'invalid NOCA start authorization')
      gatewayPermitted=true
      return
    }
    else if(name==='authorize-stop'){
      check(noca.owned&&!stopPermitted,'NOCA stop was already permitted')
      stopPermitted=true
      return
    }
    else if(name==='hold'){hold=true;return}
    else if(name==='deny-copy'){denyCopy=true;return}
    else if(/^draft-(it|de|es|fr|en)$/.test(name)){
      state.profile.locale=name.slice(6)
      state.projects[0].name='Podcast'
      thread.title='Scaletta della puntata'
    }
    else if(name==='other-profile'){
      state.profile.id=id(1030)
      state.chats=[{...thread,draft:'Separate profile',refs:[]}]
    }
    else if(name==='restore-profile'){
      state.profile.id=id(1010)
      state.chats=[thread]
    }
    else if(name==='reject-drafts'){failWrite=true;return}
    else if(name==='reject-held'){
      check(!!release,'no held draft')
      failWrite=true
      release()
      release=null
      failWrite=false
      return
    }
    else if(name==='allow-drafts'){failWrite=false;return}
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
    if(method==='download.start'){
      check(interruptBasalt&&exact(a,'project chat id consent')&&a.id===pins[0].id&&a.consent===true,
        'runtime download must have a fresh explicit click')
      interruptBasalt=false
      throw Error('Simulated download interruption')
    }
    if(method==='managed.status'){
      check(priorConnection&&state.managedInstalled&&exact(a,'project chat'),'unexpected managed status')
      if(state.connection?.managed)return {installed:true,state:'ready',ready:true,attached:true,
        selected:weight.id,model:basalt.model,port:basalt.port,context:8192,parallel:1,reasoning:'high',
        live:{id:weight.id,generation:id(1019)},choices:[{id:weight.id,name:weight.name,bytes:weight.bytes}]}
      return {installed:true,state:'idle',ready:false,attached:false,choices:state.transfers.length?
        [{id:weight.id,name:weight.name,bytes:weight.bytes}]:[]}
    }
    if(method==='model.use'){
      check(allowModel&&state.connection?.engine==='Anthropic'&&state.connection.id===id(1013)&&
        exact(a,'project chat id')&&a.id===model.id,'unreviewed model change')
      allowModel=false
      state.connection=null
      state.settings.model=model.id
      return null
    }
    if(method==='extension.list'){
      check(allowTools&&exact(a,'project chat kind activeOnly')&&a.kind==='skill'&&a.activeOnly===true,'unexpected skill lookup')
      allowTools=false
      return []
    }
    if(method==='component.status'||method==='noca.status'){
      check(exact(a,'project chat'),'unexpected NOCA status payload')
      if(method==='noca.status'&&failStatus)throw Error('Temporary mock failure')
      return method==='component.status'?inventory:noca
    }
    if(method==='noca.screens.status'){
      if(!noca.owned&&!noca.host.ready){
        check(exact(a,'project chat'),'unexpected unavailable desktop status payload')
        return {available:false,installed:false,running:[],busy:false}
      }
      check(noca.owned&&exact(a,'project chat'),'unexpected Linux desktop status payload')
      return {available:true,installed,running,busy:false}
    }
    if(method==='noca.screens.prepare'){
      check((permittedStart||delayImage)&&noca.owned&&!installed&&!running.length&&a.consent===true&&
        exact(a,'project chat consent'),'unrequested shared image')
      if(delayImage){
        delayImage=false
        return new Promise(resolve=>{finishImage=()=>{
          installed=true
          resolve({available:true,installed,running,busy:false})
        }})
      }
      installed=true
      return {available:true,installed,running,busy:false}
    }
    if(method==='noca.screens.start'){
      check(permittedStart&&noca.owned&&installed&&!running.length&&a.slot===3&&a.consent===true&&
        exact(a,'project chat consent slot'),'unrequested desktop start')
      permittedStart=false
      running=[3]
      return {available:true,installed,running,busy:false}
    }
    if(method==='noca.start'){
      check(gatewayPermitted&&exact(a,'project chat consent')&&a.project===project&&a.chat===chat&&a.consent===true&&
        !state.paused&&!state.stopped&&!state.profile.offline&&noca.host.ready&&!noca.host.pending&&
        noca.registered&&noca.record.gateway&&!noca.owned&&!noca.session&&noca.live.phase==='idle'&&
        !running.length,'unconfirmed NOCA start')
      gatewayPermitted=false
      noca.owned=noca.session=true
      noca.live={...idle,phase:'open'}
      return noca.record
    }
    if(method==='noca.stop'){
      check(stopPermitted&&noca.owned&&a.consent===true&&exact(a,'project chat consent'),'unconfirmed NOCA stop')
      stopPermitted=false
      noca.owned=noca.session=false
      running=[]
      noca.live=idle
      noca.record={gateway:now}
      return {forced:false}
    }
    if(method==='references'){
      check(holdReferences&&state.chat===chat&&exact(a,'project chat refs')&&a.refs.length===1&&
        a.refs[0].id===id(1014)&&a.refs[0].type==='file'&&a.refs[0].name==='Brief'&&
        JSON.stringify(a.refs)===JSON.stringify(thread.refs),'unexpected preview content')
      holdReferences=false
      return new Promise(resolve=>{releaseReferences=()=>resolve([{name:'Brief',text:'Excerpt for the first chat'}])})
    }
    if(method==='chat.send'){
      check(holdReceipt&&!state.connection&&state.chat===chat&&exact(a,'project chat text refs')&&
        a.text==='Review attached file '&&a.text===thread.draft&&a.refs.length===1&&
        a.refs[0].id===id(1014)&&a.refs[0].type==='file'&&a.refs[0].name==='Brief'&&
        JSON.stringify(a.refs)===JSON.stringify(thread.refs),'unexpected local submission')
      holdReceipt=false
      // The queue clears the draft before delivering the receipt to React.
      thread.draft=''
      thread.refs=[]
      return new Promise(resolve=>{releaseReceipt=()=>resolve({id:id(1021),message:id(1022)})})
    }
    if(method==='draft'){
      check(exact(a,'project chat text refs') && Array.isArray(a.refs),'invalid draft')
      if(new TextEncoder().encode(a.text).length>256000||new TextEncoder().encode(JSON.stringify(a.refs)).length>20000)
        throw Error('Bozza troppo lunga')
      drafts.push(a.text)
      const destination=state.chats.find(row=>row.id===a.chat)
      check(!!destination,'unknown fixture chat')
      const commit=()=>{destination.draft=a.text;destination.refs=a.refs}
      check(!release,'overlapping writes')
      if(hold){
        hold=false
        return new Promise((resolve,reject)=>{release=()=>{
          if(failWrite)return reject(Error('Draft storage unavailable'))
          commit();resolve(null)
        }})
      }
      if(failWrite)throw Error('Draft storage unavailable')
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
        case 'plugin:window|is_minimized':return minimized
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
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,calls,drafts,preferences,previews,offline:state.profile.offline,pending:!!release,saved:thread.draft,
    receiptPending:!!releaseReceipt,referencesPending:!!releaseReferences,copied,
    imagePending:!!finishImage,resizeListeners:resizeListeners().length,running})})
}

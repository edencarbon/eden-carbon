// Isolated browser bridge for the comparison and device review. No service,
// actual machine probing, downloads, generation or files.
export function benchguideBridge({origin,fixture:f}){
  if(location.origin!==origin || window!==window.top)return
  const faults=[],changes=[],events=new Map(),callbacks=new Map()
  const reject=reason=>{faults.push(reason);throw Error('Rejected mock operation')}
  const check=(ok,message)=>{if(!ok)reject(message)}
  const exact=(obj,keys)=>Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(101),chat=id(102),now=1735689600000
  const model={id:'a'.repeat(64),repo:'test/internal',name:'Internal GGUF',file:'local.gguf',revision:'a'.repeat(40),
    format:'Q4',context:8192,license:'Fixture',bytes:1000,verified:false}
  const session={id:id(301),cloud:false,engine:'Strata',model:'test-alias',port:43210,
    tested:now,authenticated:false,active:true,pending:false,latency:12}
  const cards=[{index:0,vendor:'Synthetic',name:'Fixture adapter',driver:'0',dedicated:2e9,shared:4e9}]
  const archives=['b','c'].map(key=>({id:key.repeat(64),component:'cuda',file:key+'.zip',name:'Archive '+key,
    license:'Fixture',url:'https://fixture.invalid/license',bytes:1000,repo:'test/zip',revision:'test'}))
  const archiveRow=(meta,state='done',updated=now)=>({id:meta.id,state,updated,meta,historyEntry:null,
    done:state==='done'?meta.bytes:0,size:meta.bytes,reason:''})
  const hardware={cpu:'Fixture',logicalCores:2,ram:8e9,adapters:cards,os:'Fixture OS',app:'test'}
  function makeJob([name,engine,time,elapsed,variant='A',fault='']){
    const context=variant==='B'?8192:4096, alias=engine+'-alias', version='test-'+name, at=now+time
    const base={engine,variant,version,prompt:f.prompt}
    const spec={...base,connection:id(100+time),settings:{model:alias,context,temperature:0}}
    const runs=[-1,0,1].map(offset=>({external:true,cloud:false,backend:engine,model:alias,context,prompt:12,
      output:64,total:76,ttft:9,duration:elapsed+offset,estimated:false,partialUsage:false}))
    if(fault==='estimated')runs[0].estimated=true
    if(fault==='partial')runs[1].partialUsage=true
    if(fault==='tokens')runs[2].output=32
    if(fault==='alias')runs[0].model='other'
    const summary={valid:true,elapsed:fault==='median'?elapsed+1:elapsed,input:12,ttft:9,tps:64000/elapsed}
    const service={...base,at,model:alias,context,samples:3,maxTokens:64,temperature:0,runs,summary,hardware}
    return {id:name,kind:'servicebench',title:'Fixture',created:at-1,modified:at,status:fault==='stopped'?'cancelled':'done',
      priority:4,attempt:1,spec,result:{service,text:'Fixture'}}
  }
  const state={
    project,chat,profile:{id:id(103),name:'Fixture',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'bench',offline:false,energy:'balanced',theme:'dark',motion:false},
    settings:{model:model.id,backend:'CPU',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Test project',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[{id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}],
    usage:0,models:[{...model,source:'Fixture',installed:now,tested:0,architecture:'test'}],catalog:[model],connection:{...session},objects:[],notes:[],assets:[],messages:[],
    favorites:null,recent:null,jobs:f.rows.map(makeJob),downloads:{active:[],waiting:[]},tags:[],portable:false,
    transfers:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:0,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  system.adapters=cards
  let counter=0,permit='',scan=0,ticket='',mode='proved',nextSession=301,installed=false
  const cudaStatus=()=>({cuda:installed,packages:archives,packageIssues:{[archives[1].id]:{kind:'missing',updated:now}}})
  function inventory(){
    ticket=id(500+(++scan))
    const row=(backend,elapsed)=>({id:backend,input:12,output:64,ttft:9,elapsed,tps:20,coldMs:60,
      runs:[-1,0,1].map(offset=>({backend,engine:'llama.cpp b13665',model:model.id,estimated:false,
        skipped:0,output:64,prompt:12,total:76,ttft:9,duration:elapsed+offset,tps:20,context:4096}))})
    const advice={at:now,model:model.id,prompt:f.prompt,context:4096,threads:mode==='threads'?8:2,
      hardware,fitMiB:1024,engine:'llama.cpp b13665',seed:42,samples:3,maxTokens:64,used:500,
      rows:[row('CPU',320),row('CUDA0',115)],best:'CUDA0'}
    const items=[{id:'CPU',kind:'CPU',name:'Processore'},{id:'Vulkan0',kind:'Vulkan',name:'Fixture Vulkan'}]
    if(mode!=='missing')items.push({id:'CUDA0',kind:'CUDA',name:'Fixture CUDA'})
    const automatic=mode==='rejected'||mode==='missing'?null:mode==='empty'?'CPU':'CUDA0'
    const selection={ticket,model:state.settings.model,context:state.settings.context,previous:state.settings.backend,automatic}
    return {items,adapters:cards,prompt:f.prompt,cuda:mode!=='archives',issues:[],packages:archives,selection,
      packageIssues:mode==='archives'?{[archives[1].id]:{kind:'missing',updated:now}}:{},
      advice:mode==='empty'?null:advice,effective:state.settings.backend==='auto'?automatic:state.settings.backend}
  }
  function refresh(){
    check(events.size>0,'missing refresh listener')
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function command(name){
    switch(name){
      case 'proved': case 'threads': case 'missing': case 'empty': case 'rejected': mode=name; return
      case 'archives':
        mode=name
        state.profile.gpuMonitor=false
        system.gpuMonitor=false
        state.transfers=archives.map(x=>archiveRow(x))
        system.diskFree=1e9
        break
      case 'removed-zip':case 'failed-zip':case 'restored-zip':
        state.transfers[1]=archiveRow(archives[1],name==='removed-zip'?'removed':name==='failed-zip'?'error':'done',now+1)
        break
      case 'blocked-zip':
        state.transfers[1]=archiveRow({...archives[1],component:'package'})
        break
      case 'offline-zip': case 'online-zip': state.profile.offline=name==='offline-zip';break
      case 'advanced': case 'simple': state.profile.mode=name;break
      case 'service-limits':
        check(state.connection?.active&&state.connection.engine==='Strata','missing service for scope test')
        state.connection.requestLimits={context:16384,limit:2048}
        break
      case 'allow-gguf-edit':case 'allow-gguf-restore':
      case 'allow-cuda':case 'probe-archives':case 'probe-driver':case 'probe-missing':case 'probe-ready':
      case 'will-fail': case 'allow-disconnect': case 'allow-manual':case 'allow-zip':
        check(!permit,'unused approval')
        permit=name
        return
      case 'invalid-session':
        check(state.connection?.active,'expected an active session')
        state.connection={...state.connection,id:id(++nextSession),requestLimits:null}
        break
      case 'other-project': case 'original-project':
        state.project=name==='other-project'?id(104):project
        state.chat=name==='other-project'?id(105):chat
        state.chats[0].id=state.chat
        state.projects[0].id=state.project
        break
      case 'busy':
        state.jobs.unshift({id:'busy',kind:'chat',status:'paused',priority:4,created:now,modified:now,
          title:'Fixture',attempt:1,spec:{settings:state.settings,connection:state.connection.id},result:{}})
        break
      case 'idle':state.jobs=state.jobs.filter(job=>job.id!=='busy');break
      case 'no-model':state.settings.model='';break
      case 'model':state.settings.model=model.id;break
      case 'pause':state.paused=true;break
      case 'resume':state.paused=false;break
      case 'api':
        state.connection={...session,id:id(++nextSession),cloud:true,host:'https://example.invalid',
          engine:'Anthropic',model:'api-fixture',models:['api-fixture'],port:0}
        break
      case 'arrived':state.jobs.unshift(makeJob(['latest','Basalt',99,21]));break
      case 'removed':state.jobs=state.jobs.filter(job=>job.id!=='old');break
      case 'en':case 'it':case 'fr':case 'de':case 'es':state.profile.locale=name;break
      default: reject('unexpected scenario control')
    }
    refresh()
  }
  function call(method,a){
    if(method==='snapshot')return state
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    if(method==='system')return {...system,at:Date.now()}
    check(a.project===state.project&&a.chat===state.chat,'wrong project or chat')
    if(method==='component.status'){
      check(mode==='archives'&&exact(a,'project chat'),'unexpected component check')
      return {groups:{},stage:'',items:[],installed:{},cuda:cudaStatus()}
    }
    if(method==='cuda.install'){
      check(permit==='allow-cuda'&&!installed&&exact(a,'project chat consent')&&a.consent===true&&
        !state.profile.gpuMonitor&&state.transfers.every(t=>t.state==='done'),'unexpected CUDA installation')
      permit=''
      installed=true
      changes.push('install cuda')
      return true
    }
    if(method==='engine.devices'){
      if(mode==='archives'&&exact(a,'project chat')){
        const probe=permit
        check(probe.startsWith('probe-')&&!state.profile.gpuMonitor,'automatic or duplicate GPU probe')
        permit=''
        const d={...inventory(),...cudaStatus()}
        if(probe!=='probe-ready')d.items=d.items.filter(item=>item.kind!=='CUDA')
        if(probe==='probe-driver')d.issues=['CUDA · verifica integrità, requisiti e driver in Componenti']
        if(probe==='probe-missing')d.issues=['CUDA · nessun dispositivo disponibile con questo driver']
        return d
      }
      check(exact(a,'project chat forSelection')&&a.forSelection===true,'unreviewed inventory')
      return inventory()
    }
    if(method==='download.start'){
      check(permit==='allow-zip'&&exact(a,'project chat id consent')&&a.id===archives[1].id&&
        !state.profile.offline&&a.consent===true&&state.transfers[1].state==='error','unexpected CUDA retry')
      permit=''
      changes.push('retry zip')
      state.transfers[1]=archiveRow(archives[1],'queued',now+2)
      return {id:a.id}
    }
    if(method==='options'){
      const edit=permit==='allow-gguf-edit'
      const c=state.connection
      check((edit||permit==='allow-gguf-restore')&&exact(a,'project chat value')&&
        c?.active&&c.engine==='Strata'&&c.requestLimits?.context===16384&&c.requestLimits.limit===2048,
        'expected a local GGUF edit with independent service settings')
      const expected={...state.settings,context:edit?8192:4096,limit:edit?48:512}
      check(a.value&&exact(a.value,Object.keys(expected).join(' '))&&
        Object.keys(expected).every(k=>a.value[k]===expected[k]),'unexpected GGUF settings')
      permit=''
      changes.push('gguf '+a.value.context+'/'+a.value.limit)
      state.settings={...a.value}
      return {}
    }
    // A real service request, an extra disconnect or a second write fails this test.
    check(method==='engine.select'&&permit,'unexpected IPC '+method)
    const intent=permit
    permit=''
    const c=state.connection
    check(exact(a,'project chat ticket backend connection active disconnect consent')&&a.consent===true&&
      a.ticket===ticket&&ticket&&a.active===!!c?.active&&a.connection===(c?.id??null)&&a.disconnect===!!c,
      'invalid choice or session')
    check(!state.paused&&!state.stopped&&!state.jobs.some(job=>job.status==='paused')&&
      state.project===project&&state.settings.model===model.id,'choice in blocked state')
    if(intent==='allow-manual'){
      check(!c&&a.backend==='Vulkan0','manual preference changed session')
    }else{
      check(c?.engine==='Anthropic'&&c.active&&a.backend==='auto'&&mode==='proved','unexpected disconnect')
    }
    if(intent==='will-fail'){
      changes.push('failed')
      throw Error('Synthetic commit failure')
    }
    changes.push('select '+a.backend)
    state.settings.backend=a.backend
    state.connection=null
    ticket=''
    return null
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
  Object.defineProperty(window,'__benchguideCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,changes,permit,scan,
    active:state.connection?.engine??null,backend:state.settings.backend,
    requestLimits:state.connection?.requestLimits??null,session:state.connection?.id??null,
    local:{model:state.settings.model,context:state.settings.context,limit:state.settings.limit}})})
}

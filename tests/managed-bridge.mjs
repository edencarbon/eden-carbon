// Synthetic Basalt service. No endpoint, executable, model, key, GPU,
// filesystem selection, network request or actual chat submission.
export function managedBridge({origin}) {
  if(location.origin!==origin || window!==window.top)return
  const faults=[],changes=[],events=new Map(),callbacks=new Map()
  const reject=reason=>{faults.push(reason);throw Error('Rejected mock operation')}
  const check=(ok,message)=>{if(!ok)reject(message)}
  const exact=(obj,keys)=>Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(101),chat=id(102),now=1735689600000
  const thread={id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}
  const prompt='Summarise the sample table.'
  const state={
    project,chat,managedInstalled:false,
    profile:{id:id(103),name:'Fixture',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'home',offline:true,energy:'balanced',theme:'dark',motion:false},
    settings:{model:'',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Test project',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:0,models:[],catalog:[],connection:null,objects:[],notes:[],assets:[],messages:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],portable:false,transfers:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:0,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,performance:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const first={id:'a',name:'Sample A',bytes:8e9,requiredMiB:12288,reserveMiB:2048}
  const second={id:'b',name:'Sample B',bytes:11e9,requiredMiB:18432,reserveMiB:2048}
  const status={installed:true,ready:false,state:'idle',context:8192,parallel:1,reasoning:'none',
    kv:'INT8',spec:2,freeMiB:16384,attached:false,selected:first.id,choices:[first,second]}
  let counter=0,revision=1000,reads=0,approval='',hold='',pending=null
  function refresh(){
    check(events.size>0,'missing refresh listener')
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function delay(kind,value){
    const copy=structuredClone(value)
    if(kind!==hold)return copy
    hold=''
    check(!pending,'concurrent delayed operations')
    return new Promise(resolve=>{pending={kind,done:()=>resolve(copy)}})
  }
  function command(name){
    if(name.startsWith('allow-')){
      check(!approval,'unused approval')
      approval=name.slice(6)
      return
    }
    switch(name){
      case 'enable':state.managedInstalled=true;break
      case 'absent':status.installed=false;return
      case 'present':status.installed=true;return
      case 'hold-start':case 'hold-status':hold=name.slice(5);return
      case 'release':check(!!pending,'no late action');pending.done();pending=null;return
      case 'other':
        check(!state.connection&&!status.ready,'conflicting fake service')
        state.profile.offline=false
        state.connection={id:id(++revision),engine:'Basalt',model:'Manual sample',cloud:false,active:true,
          authenticated:false,tested:now,port:8081,latency:1,pending:false}
        break
      case 'restore':
        check(!state.connection?.managed,'cannot clear managed state in the fixture')
        state.connection=null;state.profile.offline=true;break
      case 'pause':state.paused=true;break
      case 'global':state.paused=true;state.stopped=true;break
      case 'resume':state.paused=false;state.stopped=false;break
      case 'advanced':state.profile.mode='advanced';break
      case 'other-project':
        check(!state.connection,'unexpected project change')
        state.project=id(201);state.chat=id(202)
        state.managedInstalled=false
        state.projects=[{...state.projects[0],id:state.project,name:'Second project'}]
        state.chats=[{...thread,id:state.chat,draft:'',title:'Second thread'}]
        break
      case 'it':case 'en':case 'es':case 'fr':case 'de':
        state.profile.locale=name;state.profile.theme=name==='en'?'dark':'light'
        break
      default: reject('unexpected scenario operation')
    }
    refresh()
  }
  function attach(){
    status.attached=true;status.ready=true;status.state='ready';status.port=3456
    status.model=status.choices.find(item=>item.id===status.selected).name
    state.connection={id:id(++revision),managed:true,cloud:false,engine:'Basalt',model:status.model,
      active:true,authenticated:false,tested:now,port:status.port,latency:1,pending:false}
  }
  function call(method,a){
    if(method==='snapshot')return state
    if(method==='system')return {...system,at:Date.now()}
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    const base='project chat'
    check(a.project===state.project && a.chat===state.chat,'wrong project or chat')
    if(method==='draft'){
      check(exact(a,base+' text refs') && Array.isArray(a.refs) && !a.refs.length && a.text===prompt,'unexpected draft')
      thread.draft=a.text
      return null
    }
    if(method==='managed.status'){
      check(state.managedInstalled && exact(a,base),'status without package or unexpected arguments')
      ++reads
      return delay('status',status.installed?status:{installed:false,ready:false,state:'absent'})
    }
    check(approval===method,'unexpected IPC '+method)
    approval=''
    changes.push(method)
    if(method==='managed.autostart'){
      check(exact(a,base+' enabled consent')&&a.consent===true&&typeof a.enabled==='boolean'&&
        (!a.enabled||state.connection?.managed&&status.ready&&status.attached&&!state.paused&&!state.stopped),
        'unexpected automatic startup preference')
      status.autoStart=a.enabled
      return status
    }
    if(method==='managed.stop'){
      check(exact(a,base)&&(!state.connection||state.connection.managed),'stop targeted another process')
      state.connection=null
      Object.assign(status,{ready:false,state:'idle',attached:false})
      return status
    }
    check(state.managedInstalled && status.installed && !state.paused && !state.stopped &&
      state.profile.offline,'expected a local-only operation')
    if(method==='managed.start'){
      check(exact(a,base+' consent id context parallel reasoning')&&a.consent===true &&
        !state.connection&&status.state==='idle','invalid start')
      check(a.id==='a' && a.context===8192 && a.parallel===1 && a.reasoning==='none' ||
        a.id==='b' && a.context===32768 && a.parallel===3 && a.reasoning==='high','unreviewed model settings')
      Object.assign(status,{selected:a.id,context:a.context,parallel:a.parallel,reasoning:a.reasoning})
      if(hold==='start'){
        status.state='starting'
        return delay('start',{...status,ready:true,attached:true,state:'ready',name:'Late reply'})
      }
      attach()
      return status
    }
    if(method==='managed.attach'){
      check(exact(a,base+' consent') && a.consent && status.ready && !status.attached && !state.connection,
        'unexpected reconnect')
      attach()
      return status
    }
    if(method==='connection.disable'){
      check(exact(a,base+' id') && state.connection?.managed && a.id===state.connection.id,'unscoped disconnect')
      state.connection=null
      status.attached=false
      return null
    }
    if(method==='connection.preview'){
      check(exact(a,base+' text refs connection history') && state.connection?.managed &&
        a.connection===state.connection.id && a.text===thread.draft && a.text===prompt &&
        Array.isArray(a.refs) && !a.refs.length && a.history===false,'unreviewed text')
      return {text:a.text,bytes:a.text.length,digest:'f'.repeat(64)}
    }
    reject('unknown method')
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
  Object.defineProperty(window,'__managedCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,changes,approval,reads,pending:pending?.kind,offline:state.profile.offline,
    active:state.connection?.active===true,managed:state.connection?.managed===true,
    state:status.state,hasDraft:thread.draft===prompt,
  })})
}

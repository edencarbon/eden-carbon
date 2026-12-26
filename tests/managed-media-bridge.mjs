// Standalone synthetic IPC. There is no native picker, clipboard, model,
// decoder, server, filesystem access or network connection in this fixture.
export function managedMediaBridge({origin}) {
  if(location.origin!==origin || window!==window.top)return
  const faults=[],changes=[],events=new Map(),callbacks=new Map()
  const reject=reason=>{faults.push(reason);throw Error('Rejected mock operation')}
  const check=(ok,message)=>{if(!ok)reject(message)}
  const exact=(obj,keys)=>Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(101),chat=id(102),now=1735689600000
  const thread={id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}
  const original='Keep this existing draft.'
  thread.draft=original
  const state={
    project,chat,managedInstalled:true,
    profile:{id:id(103),name:'Fixture',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'chat',offline:true,energy:'balanced',theme:'dark',motion:false},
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
  const model='Local fixture model'
  const response='Two glass panels. <button>Not an action</button>'
  const revised='Review the glass panels.'
  let counter=0,revision=1000,next='',active=null,late=null,copied=0
  function refresh(){
    check(events.size>0,'missing refresh listener')
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function managed(){
    state.connection={id:id(++revision),engine:'Basalt',cloud:false,managed:true,model,active:true,
      authenticated:false,tested:now,port:3456,latency:1,pending:false}
  }
  function delay(kind,result){
    check(!late,'multiple deferred operations')
    return new Promise(resolve=>{late={kind,done:()=>resolve(result)}})
  }
  function command(name){
    if(name.startsWith('allow-')){
      check(!next,'unused explicit action')
      next=name.slice(6)
      return
    }
    switch(name){
      case 'managed':managed();break
      case 'manual':managed();delete state.connection.managed;break
      case 'cloud':managed();state.connection.cloud=true;delete state.connection.managed;break
      case 'disconnect':state.connection=null;break
      case 'pause':state.paused=true;break
      case 'stop':state.stopped=true;state.paused=true;break
      case 'resume':state.paused=false;state.stopped=false;break
      case 'chat':
        state.chat=id(++revision)
        state.chats.unshift({...thread,id:state.chat,title:'Other thread',draft:original});break
      case 'project':
        state.project=id(++revision)
        state.projects=[{...state.projects[0],id:state.project,name:'Other project'}]
        state.chat=id(++revision)
        state.chats=[{...thread,id:state.chat,title:'Other project chat',draft:original}];managed();break
      case 'release':check(!!late,'missing deferred operation');late.done();late=null;return
      case 'it':case 'en':case 'fr':case 'de':case 'es':
        state.profile.locale=name
        state.profile.theme=name==='de'?'light':name==='en'?'graphite':'dark'
        break
      default:reject('unexpected fixture command')
    }
    refresh()
  }
  function approve(kind){
    const option=next.split('-')
    check(option[0]===kind,'missing click for '+kind)
    changes.push(kind)
    next=''
    return option[1]
  }
  function call(method,a){
    if(method==='snapshot')return state
    if(method==='system')return {...system,at:Date.now()}
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    const base='project chat'
    if(method==='managed.status'){
      const attached=!!state.connection?.managed && !state.connection.cloud
      return {installed:true,state:attached?'ready':'idle',ready:attached,attached,model,
        context:8192,parallel:1,port:3456,selected:'a',choices:[{id:'a',name:model,bytes:8e9}]}
    }
    if(method==='managed.media.cancel'){
      check(exact(a,base+' ticket') && active && a.ticket===active.ticket &&
        a.project===active.project && a.chat===active.chat,'cancel wrong ticket or changed scope')
      active=null
      changes.push('cancel')
      return null
    }
    check(a.project===state.project && a.chat===state.chat && state.connection?.managed===true &&
      !state.connection.cloud && state.connection.active && !state.paused && !state.stopped && state.profile.offline,
      'wrong owner or blocked service')
    if(method==='managed.media.pick'){
      check(!active && exact(a,base),'unrequested picker fields or ticket still live')
      const mode=approve('pick')
      if(mode==='abort')return null
      if(mode==='tools')throw Error('MD-TOOLS')
      const video=mode==='video'
      const ticket=id(++revision)
      active={ticket,chat:a.chat,project:a.project,asked:false,session:state.connection.id}
      const item={ticket,model,kind:video?'video':'image',bytes:video?16*1024**2:2**20,
        width:640,height:360,expiresIn:mode==='short'?1:120,
        name:video?'Sample clip.mp4':'Sample photo.png',...(video?{durationMs:9970}:{})}
      if(mode==='invalid')item.model='Another model'
      return mode==='defer'?delay('pick',item):item
    }
    if(method==='managed.media.ask'){
      check(exact(a,base+' ticket prompt consent') && active && a.ticket===active.ticket &&
        active.session===state.connection.id && !active.asked && a.consent===true &&
        a.prompt==='Describe the background.','invalid media request or wrong text')
      const mode=approve('ask')
      active.asked=true
      if(mode==='defer')return delay('ask',{text:'Late response',elapsed:2,model})
      if(mode==='budget')throw Error('MD-BUDGET')
      if(mode==='invalid')return {text:'Other response',elapsed:20,model:'other'}
      active=null
      return {text:response,elapsed:1325,model,partial:true}
    }
    if(method==='chat.new'){
      check(!active && exact(a,base+' draft') && a.draft===revised,'unreviewed or modified draft')
      approve('draft')
      state.chat=id(++revision)
      state.chats.unshift({...thread,id:state.chat,draft:a.draft,title:'New draft'})
      return {id:state.chat}
    }
    reject('unexpected IPC '+method)
  }
  Object.defineProperty(navigator,'clipboard',{value:{
    async writeText(text){
      check(text===response,'wrong clipboard data')
      approve('copy')
      copied++
    },
    readText(){reject('clipboard read')},
  }})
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
  Object.defineProperty(window,'__managedMediaCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,changes,next,issued:!!active,pending:late?.kind,offline:state.profile.offline,copied,
    preserved:thread.draft===original,draft:state.chats.find(item=>item.id===state.chat).draft===revised,
    messages:state.messages.length,assets:state.assets.length,
  })})
}

// Serialized into the isolated harness. All catalogues and replies are synthetic.
// The journal records operation names and synthetic model choices only.
export function cloudBridge({origin,fixture:f}) {
  if (location.origin!==origin || window!==window.top) return
  const faults=[],calls=[],events=new Map(),callbacks=new Map()
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(1000),chat=id(1001)
  const model={id:'a'.repeat(64),name:'Modello locale di prova',context:8192,format:'Q4',tags:[],bytes:1e9}
  const thread={id:chat,title:'Scaletta della presentazione',draft:'',refs:[],created:now,modified:now}
  const state={
    project,chat,profile:{id:id(1010),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'it',timezone:'UTC',
      zoom:100,density:'normal',start:'chat',offline:false,energy:'balanced',theme:'dark',motion:false},
    settings:{model:model.id,mode:'Diretta',task:'Chat',context:8192,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:f.privateInstruction},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Esempio locale',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:68,models:[model],catalog:[model],connection:null,objects:[],notes:[],assets:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
    messages:f.history.map(({role,text},i)=>({id:id(20+i),seq:i+1,role,text,status:'done',created:now+i,
      meta:role==='user'?{}:{engine:'llama.cpp local',context:8192,total:68,estimated:false}})),
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const actions=[]
  let counter=0,serial=2000,hold='',pending=null
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  // A held reply is released by an explicit step, with no timer or service.
  function command(name) {
    switch(name) {
      case 'deferPreview':
      case 'deferCatalogue':
        check(!pending&&!hold,'overlapping holds')
        hold=name==='deferPreview'?'connection.preview':'connection.models'
        return
      case 'release':
        check(!!pending,'missing held reply')
        pending.release()
        pending=null
        return
      case 'replace': {
        const c=state.connection
        check(c?.active && !state.profile.offline,'cannot change selection')
        // Simulate a concurrent host-side model choice. Activation rotates the ID.
        state.connection={...c,id:id(++serial),model:c.models.find(m=>m!==c.model),requestLimits:null}
        break
      }
      case 'advanced':
      case 'simple':state.profile.mode=name;break
      case 'light':state.profile.theme='light';break
      default:reject('unknown simulation')
    }
    refresh()
  }
  function deliver(method,value) {
    if(hold!==method)return value
    const copy=structuredClone(value)
    hold=''
    return new Promise(resolve=>{pending={method,release:()=>resolve(copy)}})
  }
  function call(method,a) {
    calls.push(method)
    if(method!=='connection.models')check(!JSON.stringify(a).includes(f.key),'credential outside catalogue')
    if(method==='snapshot')return state
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(a.project===project&&a.chat===chat,'wrong scope')
    const base='project chat'
    if(method==='draft') {
      check(exact(a,base+' text refs') && Array.isArray(a.refs) && !a.refs.length && a.text===f.prompt,'unexpected local draft')
      thread.draft=a.text
      return null
    }
    if(method==='profile') {
      check(exact(a,base+' value') && a.value?.offline===true && state.profile.offline===false &&
        exact(a.value,Object.keys(state.profile).join(' ')) &&
        Object.keys(state.profile).every(k=>k==='offline'||state.profile[k]===a.value[k]),'unexpected profile update')
      state.profile.offline=true
      state.connection=null
      actions.push('offline')
      return null
    }
    if(method==='connection.saved') {
      check(typeof a.engine==='string' && Object.keys(a).every(k=>['project','chat','engine','resource'].includes(k)),
        'unexpected saved-key lookup')
      return {saved:false}
    }
    check(!state.profile.offline,'service request in local mode')
    const c=state.connection
    switch(method) {
      case 'connection.models': {
        const p=f.providers.find(item=>item.engine===a.engine)
        const fields=base+' engine key consent authorized'
        check(!c && !!p && (exact(a,fields) || (exact(a,fields+' useSaved') && a.useSaved===false)) &&
          a.key===f.key && a.authorized===true && a.consent===true,'unapproved catalogue request')
        actions.push('models '+p.engine)
        state.connection={cloud:true,host:'https://'+p.host,models:[...p.models],engine:p.engine,port:0,
          model:'',id:id(++serial),active:false,latency:12,tested:now,pending:false,authenticated:true}
        return deliver(method,state.connection)
      }
      case 'connection.use':
        check(c && exact(a,base+' id model consent') && c.id===a.id && a.consent===true &&
          c.models.includes(a.model) && a.model!==c.model,'unreviewed model')
        actions.push('use '+a.model)
        state.connection={...c,model:a.model,id:id(++serial),active:true,requestLimits:null}
        return state.connection
      case 'options': {
        check(c?.active && c.cloud && !c.pending && !c.requestLimits && a.connection===c.id &&
          c.model===f.providers[0].models[1] && exact(a,base+' connection value'),
          'limits outside the selected cloud connection')
        const {context,limit}=a.value||{}
        check(context===16384 && limit===768 && exact(a.value,Object.keys(state.settings).join(' ')) &&
          Object.keys(state.settings).every(k=>k==='context'||k==='limit'||a.value[k]===state.settings[k]),
          'unexpected project or GGUF edit')
        actions.push('options '+c.model)
        c.requestLimits={context,limit}
        return {}
      }
      case 'connection.disable':
        check(exact(a,base+' id') || (a.id===undefined && exact(a,base)),'unexpected disconnect arguments')
        if(pending?.method==='connection.models' && a.id==null) {
          check(c && !c.active,'cancel outside catalogue')
          actions.push('cancel')
          state.connection=null
        }else if(!c && actions.at(-1)==='cancel' && a.id===id(serial)) {
          // A catalogue success can already be in transit at cancellation.
          actions.push('cleanup')
        }else{
          check(c && a.id===c.id,'disconnecting another session')
          actions.push('disable '+c.engine)
          state.connection=null
        }
        return null
      case 'connection.preview': {
        check(c?.active && exact(a,base+' text refs connection history') && a.connection===c.id &&
          a.text===thread.draft && a.text===f.prompt && Array.isArray(a.refs) && !a.refs.length &&
          typeof a.history==='boolean','preview selection, draft or history mismatch')
        actions.push('preview '+c.model+(a.history?' history':''))
        const text=a.history?'Previous messages in this chat (context only):\n'+JSON.stringify(f.history)+
          '\n\nNew message:\n'+a.text:a.text
        const limit=c.requestLimits?.limit??state.settings.limit
        return deliver(method,{text,bytes:new TextEncoder().encode(text).length,
          reserve:(a.history?744:583)+limit-state.settings.limit,digest:String(actions.length).padStart(64,'0')})
      }
      case 'chat.send':reject('unapproved submission')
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
  Object.defineProperty(window,'__cloudCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,calls,actions,pending:pending?.method||'',offline:state.profile.offline,
    active:state.connection?.active===true,connected:!!state.connection,hasDraft:thread.draft===f.prompt,
    activeModel:state.connection?.model,requestLimits:state.connection?.requestLimits??null,
    local:{model:state.settings.model,context:state.settings.context,limit:state.settings.limit},
    clean:![JSON.stringify(state),JSON.stringify(localStorage),JSON.stringify(sessionStorage),
      document.body?.textContent||''].some(value=>value.includes(f.key)),
  })})
}

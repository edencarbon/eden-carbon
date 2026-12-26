// Read-only synthetic notes. No project files, original Markdown or real IPC.
export function libraryTagsBridge({origin}) {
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
      zoom:100,density:'normal',start:'library',offline:true,energy:'balanced',theme:'dark',motion:false},
    settings:{model:model.id,mode:'Diretta',task:'Chat',context:8192,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Studio',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:68,models:[model],catalog:[model],connection:null,objects:[],notes:[],assets:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
    messages:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  state.projects.push({...state.projects[0],id:other,name:'Workshop'})
  const numberOf=new Map()
  function note(n){
    const uid=id(10000+n)
    numberOf.set(uid,n)
    const title={1:'Notebook',189:'Autumn plan',198:'Meeting report',210:'Archive of ideas',501:'Second workspace'}[n]
    return {id:uid,title:title||'Idea '+n,kind:[189,198].includes(n)?'report':'note',modified:now-n,
      rev:1,excluded:+(n===198),archived:+(n===210),favorite:+(n===1||n===189),excerpt:''}
  }
  state.notes=Array.from({length:210},(_,i)=>note(i+1)).sort((a,b)=>b.favorite-a.favorite)
  function tags(n,rev){
    if(n===189)return [rev===1?'design/review':'design/ready','café']
    if(n===198)return ['design']
    if(n===210)return ['previous']
    if(n===501)return ['workshop']
    return ['studio','topic/'+n%8]
  }
  const batches=[],queries=[],reads=[]
  let counter=0,mode='',pending=null
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function command(name){
    switch(name){
      case 'deferTags':case 'deferMatches':case 'omit':case 'badScope':case 'error':
        check(!mode&&!pending,'incompatible simulation')
        mode=name
        return
      case 'release':
        check(!!pending,'missing late reply')
        pending.release()
        pending=null
        return
      case 'pause':state.paused=true;break
      case 'resume':state.paused=false;break
      case 'revision':
        state.notes.find(n=>numberOf.get(n.id)===189).rev++
        break
      case 'light':state.profile.theme='light';break
      case 'project':
        state.project=other
        state.chat=id(1003)
        state.chats=[{...thread,id:state.chat,title:'Workshop'}]
        state.notes=[note(501)]
        break
      default:reject('unknown simulation')
    }
    refresh()
  }
  function deliver(method,result){
    if(mode!==method)return result
    mode=''
    const copy=structuredClone(result)
    return new Promise(resolve=>{pending={method,release:()=>resolve(copy)}})
  }
  function call(method,a) {
    calls.push(method)
    if(method==='snapshot')return state
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(a.project===state.project && a.chat===state.chat && state.profile.offline,'unscoped read')
    if(method==='note.read'){
      check(exact(a,'project chat id'),'unexpected note parameters')
      const row=state.notes.find(n=>n.id===a.id)
      check(!!row,'unknown note')
      const n=numberOf.get(row.id)
      reads.push(n)
      const content='---\ntags: ['+tags(n,row.rev).join(', ')+']\n---\n\n'+(n>1&&n<=205?'deadline':'outline')
      return {...row,content}
    }
    if(method==='note.matches'){
      check(exact(a,'project chat q') && typeof a.q==='string' && a.q && Array.from(a.q).length<=512,'invalid query')
      queries.push(a.q)
      if(mode==='error'){mode='';throw Error('Synthetic internal diagnostic')}
      const ids=state.notes.filter(row=>{
        const n=numberOf.get(row.id)
        if(row.archived)return false
        if(a.q==='deadline')return n>1&&n<=205
        if(a.q==='partial')return n===198
        if(a.q==='slow')return n===1
        return false
      }).map(row=>row.id).sort()
      return deliver('deferMatches',{project:state.project,ids,partial:a.q==='partial'})
    }
    if(method==='note.properties'){
      check(exact(a,'project chat entries') && Array.isArray(a.entries) && a.entries.length>0 &&
        a.entries.length<=96 && new Set(a.entries.map(e=>e.id)).size===a.entries.length,'invalid metadata batch')
      const batch=[]
      const entries=a.entries.map(e=>{
        const note=state.notes.find(n=>n.id===e.id)
        check(exact(e,'id rev') && note?.rev===e.rev && typeof e.rev==='number','unexpected revision or fields')
        const n=numberOf.get(note.id)
        batch.push(n)
        return {id:note.id,rev:note.rev,tags:tags(n,note.rev),partial:n===7}
      })
      batches.push(batch)
      if(mode==='badScope'){mode='';return {project:other,entries}}
      if(mode==='omit'){mode='';return {project:state.project,entries:entries.filter(e=>numberOf.get(e.id)!==6)}}
      return deliver('deferTags',{project:state.project,entries})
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
  Object.defineProperty(window,'__libraryTagsCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,calls,batches,queries,reads,pending:pending?.method||'',
  })})
}

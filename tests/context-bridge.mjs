// Read-only synthetic history plus the narrowly scoped preference and draft mutations.
// This function is serialized into an isolated page before the app starts. No host IPC.
export function contextBridge({origin,fixture:f}) {
  if (location.origin!==origin || window!==window.top) return
  const faults=[],calls=[],events=new Map(),callbacks=new Map()
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(1000), chat=id(1001), other=id(1002), target=id(1003)
  const model={id:'a'.repeat(64),name:'Modello di prova',context:8192,format:'Q4',tags:[],bytes:1e9}
  const head=206
  const archive=Array.from({length:head},(_,index)=>{
    const seq=index+1, answer=seq%2===0
    const text=seq===1 ? f.original : seq===head ? f.last : 'Esempio '+seq
    return {seq,id:id(seq),role:answer?'assistant':'user',text,status:'done',created:now+seq,
      meta:answer ? {engine:'llama.cpp local',context:4096,total:seq===head?3071:512,estimated:false} : {}}
  })
  // The oldest pair is absent from the real 200-row slice supplied to React.
  const excerpts=[1,2,201,202,203,204,205,206].map(n=>{
    const {id,role,created,text}=archive[n-1]
    const chars=Array.from(text)
    return {id,role,created,text:chars.slice(0,480).join(''),truncated:chars.length>480}
  })
  const draft='Estratti della chat locale\nProgetto · '+project+excerpts.map(e=>
    '\n\n'+(e.role==='user'?'Utente':'Assistente')+' ['+e.id+']\n> '+e.text+(e.truncated?' […]':'')).join('')
  const existing={id:chat,title:f.title,draft:f.prior,refs:[],created:now,modified:now}
  const state={
    project,chat,profile:{id:id(1010),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'it',timezone:'UTC',
      zoom:100,density:'normal',start:'chat',offline:false,energy:'balanced',theme:'dark',motion:false},
    settings:{model:model.id,mode:'Diretta',task:'Chat',context:8192,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Esempio locale',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[existing,{...existing,id:other,title:f.other,draft:''}],usage:65001,
    messages:archive.slice(-200),models:[model],catalog:[model],connection:null,objects:[],notes:[],assets:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,performance:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const marker={project,chat,through:id(head),used:3071,capacity:4096,estimated:false,revoked:false,revision:0}
  // Opaque stand-in tokens only. These cannot authorize any real operation.
  const token=()=>String(marker.revision+1).padStart(64,'0')
  let pending=null,hold='',counter=0
  function select(chatId) {
    check(state.chats.some(c=>c.id===chatId),'unknown chat')
    state.chat=chatId
    state.messages=chatId===chat ? archive.slice(-200) : []
  }
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  // Pause one response deterministically. Release the already-copied data even
  // if the mock state has changed, like an old IPC reply still in transit.
  function deliver(method,value) {
    const data=structuredClone(value)
    if(hold!==method)return data
    check(!pending,'concurrent hold')
    hold=''
    return new Promise(resolve=>{pending={method,release:()=>resolve(data)}})
  }
  function command(name) {
    switch(name) {
      case 'threshold':
        marker.used=3072
        archive.at(-1).meta.total=marker.used
        break
      case 'refresh':break
      case 'holdRead':case 'holdSource':
        check(!hold && !pending,'overlapping holds')
        hold=name==='holdRead'?'context.read':'context.source'
        return
      case 'release':
        check(!!pending,'no pending read')
        pending.release()
        pending=null
        return
      case 'cloud':
        state.connection={active:true,cloud:true,id:'example',engine:'API di prova',model:'Esempio',authenticated:true}
        break
      case 'local':
        state.connection=null
        break
      case 'light':
        state.profile.theme='light'
        break
      case 'other':
        select(other)
        break
      default:reject('unknown simulation')
    }
    refresh()
  }
  function bound(a,source=a) {
    check(state.chat===chat && a.project===project && a.chat===chat && !state.connection?.active &&
      marker.used===3072 && source?.through===marker.through && source?.revision===marker.revision,
      'stale context')
  }
  function call(method,a) {
    calls.push({method,revision:marker.revision})
    if (method==='snapshot') {
      // Keep the marker deliberately stale on the below-threshold and API
      // snapshots. The UI must still suppress both even before a native read.
      return {...state,contextSummary:state.chat===chat ? marker : null}
    }
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    if(method==='chat.select') {
      check(state.chat===other && a.project===project && a.chat===chat,'wrong selection')
      select(chat)
      return null
    }
    if(method==='chat.new') {
      const t=a.contextSource
      bound(a,t)
      check(!marker.revoked && exact(a,'project chat contextSource draft') &&
        exact(t,'consent through revision digest') && t.consent===true && t.digest===token() &&
        a.draft===f.edited && !state.chats.some(c=>c.id===target),'unreviewed or duplicate draft')
      marker.revision++
      state.chats.unshift({...existing,id:target,title:'Nuova chat',draft:a.draft})
      select(target)
      return {id:target}
    }
    bound(a)
    const base='project chat through revision'
    switch(method) {
      case 'context.read':
        check(!marker.revoked && exact(a,base),'read while disabled')
        return deliver(method,{...marker,digest:token(),items:excerpts,draft})
      case 'context.source': {
        check(!marker.revoked && exact(a,base+' id digest') && a.digest===token() &&
          excerpts.some(row=>row.id===a.id),'unbound reference')
        const {id,role,created,text}=archive.find(row=>row.id===a.id)
        return deliver(method,{id,role,created,text})
      }
      case 'context.revoke':case 'context.enable': {
        const revoked=method==='context.revoke'
        check(exact(a,base+' consent') && a.consent===true && marker.revoked!==revoked,'toggle without consent')
        marker.revoked=revoked
        return {revoked,revision:++marker.revision}
      }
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
  Object.defineProperty(window,'__contextCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,calls,pending:pending?.method || '',revision:marker.revision,revoked:marker.revoked,
    active:state.chat===target?'target':state.chat===chat?'original':'other',
    prior:existing.draft,created:state.chats.length-2,archive:archive.length,visible:state.messages.length,
    saved:state.chats.find(c=>c.id===target)?.draft,
  })})
}

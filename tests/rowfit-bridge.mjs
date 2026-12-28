// Serialized by the optional isolated browser harness. This is a static inventory.
// Only this in-memory fixture changes. No real preferences, tool sessions or file access.
export function rowfitBridge({origin,layout}) {
  if(location.origin!==origin || window!==window.top)return
  const faults=[],calls=[],events=new Map(),callbacks=new Map(),navigation=[],selected=[]
  let counter=0
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const index=i=>String(i+1).padStart(2,'0')
  const rows=(n,make)=>Array.from({length:n},(_,i)=>make(i))
  // Repeated stems and unique endings catch clipping that would make two choices look identical.
  const title=i=>i===1?'Chat /api 02':(i%2?'Preservation workflow and exhibition schedule':'PreservationAndExhibitionDocumentation')+' — '+index(i)
  const chats=rows(24,i=>({id:id(101+i),title:'ThreadVault '+(i?title(i):index(i)),
    draft:'',refs:[],created:now-i*60000,modified:now-i*60000}))
  const projects=rows(24,i=>({id:id(201+i),name:'BranchDesk '+(i?title(i):index(i)),
    space:'s',data:{},modified:now-i*60000,archived:0,favorite:0}))
  projects.push({...projects[0],id:id(401),space:'private',name:'BranchDesk private item'},
    {...projects[0],id:id(402),archived:1,name:'BranchDesk archived item'})
  const notes=rows(34,i=>({id:id(301+i),kind:'note',title:'Catalogue '+title(i),rev:1,
    modified:now-i*60000,archived:0,excluded:0,favorite:0}))
  const links=rows(10,i=>({from:notes[i].id,target:'Reference '+title(i),snippet:'',to:null}))
  const project=projects[0].id,chat=chats[0].id
  const model={id:'a'.repeat(64),name:'Fixture',context:8192,format:'Q4',tags:[],bytes:1e9,
    source:'Fixture',architecture:'synthetic',installed:now,tested:0}
  const local={...model,id:'b'.repeat(64),name:'Glimmer'}
  const recommended={...model,id:'c'.repeat(64),name:'Glimmer catalog only',repo:'sample/recommendation',
    file:'recommended.gguf',revision:'a'.repeat(40),license:'fixture'}
  function weight(digit,name,state) {
    const meta={id:digit.repeat(64),name,origin:'hf',external:true,blocked:'',container:'Basalt',
      file:'weights/long-quantized-example.basalt',repo:'sample/Glimmer',revision:'b'.repeat(40),bytes:12345,
      license:'fixture',format:'Basalt'}
    return {id:meta.id,state,meta,historyEntry:null,updated:now,size:meta.bytes,done:state==='done'?meta.bytes:0}
  }
  const state={
    project,chat,projects,chats,notes,profile:{id:id(1010),name:'Fixture',greeting:'Bentornato',mode:'simple',locale:'en',
      timezone:'UTC',zoom:150,density:'normal',start:'chat',offline:false,energy:'balanced',theme:'dark',motion:false},
    settings:{model:model.id,mode:'Diretta',task:'Chat',context:8192,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Collection',icon:'folder',private:0},{id:'private',name:'Other',icon:'folder',private:1}],
    usage:0,models:[model,local],catalog:[recommended],connection:null,objects:[],assets:[],
    favorites:['genera-immagine','automations','connessioni'],recent:null,jobs:[],downloads:{active:[],waiting:[]},
    tags:[],transfers:[weight('d','Muse-Glimmer-LongModelVariantWithTheSamePrefix-30B','done'),
      weight('e','Glimmer deleted copy','removed'),weight('f','Glimmer incomplete copy','error')],
    portable:false,messages:[],managedInstalled:false,
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  // The fake profile permits focusing the controls. The isolated browser stays offline,
  // and even mcp.prepare and mcp.call are rejected by this bridge.
  const mcp={running:null,servers:[{
    id:'fixture',name:'Fixture inventory',url:'https://fixture.invalid/mcp',auth:false,active:true,modern:true,skipped:0,
    tools:rows(24,i=>({name:'exhibitions_search_archive_by_accession_and_catalogue_key_'+index(i),
      allowed:false,destructive:false,description:'Synthetic entry',mirrors:[],
      inputSchema:{type:'object',properties:{},additionalProperties:false}})),
  }]}
  let holdZoom=false,releaseZoom
  if(layout){
    Object.assign(state.profile,layout.profile)
    state.spaces[0].name='Ricerca e AI'
    state.projects[0].name=layout.project
    state.chats=layout.names.map((title,i)=>({...chats[0],title,id:id(101+i),modified:Date.now()-i*60*60*20000}))
    state.models=[{...model,name:layout.model}]
    state.transfers=[]
    state.messages=layout.messages
    state.usage=382
    window.__layoutVariant=(name)=>{
      if(name==='other-profile'||name==='other-project'||name==='original-scope'){
        // Identical titles and chat IDs make stale filter state observable.
        state.profile.id=id(name==='other-profile'?1011:1010)
        state.project=name==='other-project'?projects[1].id:project
      }else{
        const variant=layout.variants[name]
        check(variant && Object.hasOwn(layout.variants,name),'invalid variant')
        Object.assign(state.profile,variant)
      }
      for(const [handler,event] of events)if(event==='carbon')callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
    window.__layoutHoldZoom=next=>{
      if(next){
        check(!holdZoom&&!releaseZoom,'duplicate zoom hold')
        holdZoom=true
      }else{
        check(!!releaseZoom,'expected one pending zoom write')
        releaseZoom()
        releaseZoom=undefined
      }
    }
  }
  function call(method,a) {
    calls.push(method)
    if(method==='snapshot')return state
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    if(layout && method==='chat.select'){
      check(exact(a,'project chat') && a.project===project&&state.chats.some(c=>c.id===a.chat),'invalid thread')
      state.chat=a.chat
      state.messages=a.chat===chat ? layout.messages : []
      return null
    }
    if(layout && method==='draft'){
      const dest=state.chats.find(c=>c.id===a.chat)
      check(dest && a.project===project && Array.isArray(a.refs)&&!a.refs.length&&typeof a.text==='string','invalid draft')
      dest.draft=a.text
      return null
    }
    if(layout && method==='profile'){
      check(a.project===project&&a.chat===state.chat&&a.value?.id===state.profile.id,'invalid preference')
      check(!releaseZoom,'profile save overtook pending zoom')
      if(holdZoom){
        check(a.value.zoom!==state.profile.zoom,'expected a zoom change')
        holdZoom=false
        return new Promise(resolve=>{releaseZoom=()=>{state.profile=a.value;resolve(null)}})
      }
      state.profile=a.value
      return null
    }
    if(method==='chat.select'){
      check(exact(a,'project chat')&&a.project===project&&a.chat===chats[23].id,'unexpected chat')
      state.chat=a.chat
      selected.push('chat/24')
      return null
    }
    if(method==='project.select'){
      check(exact(a,'project chat')&&a.project===projects[1].id&&a.chat===state.chat,'unexpected project')
      state.project=a.project
      state.chat=id(501)
      state.chats=[{...chats[0],title:'New project chat',id:state.chat}]
      state.notes=[]
      selected.push('project/02')
      return null
    }
    check(a.project===state.project&&a.chat===state.chat,'project or chat changed')
    if(method==='preferences'){
      check(exact(a,'project chat key value')&&Array.isArray(a.value),'unexpected preference')
      if(a.key==='favorites'){
        check(a.value.every(v=>['genera-immagine','automations','connessioni'].includes(v)),'unexpected favorite')
        state.favorites=[...a.value]
      } else {
        check(a.key==='recent'&&a.value.length===1&&['aiuto','api-keys','spazi','grafo','mcp'].includes(a.value[0]),
          'unexpected navigation')
        navigation.push(a.value[0])
      }
      return null
    }
    if(method==='connection.saved'){
      check(exact(a,'project chat engine') && a.engine==='Anthropic','unexpected saved-key query')
      return {saved:false}
    }
    if(method==='note.links'){
      check(exact(a,'project chat summary')&&a.summary===true,'unexpected graph request')
      return {links,truncated:false}
    }
    if(method==='mcp.list'){
      check(exact(a,'project chat'),'unexpected MCP arguments')
      return mcp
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
        case 'plugin:window|inner_size':return {width:Math.round(innerWidth*1.5),height:Math.round(innerHeight*1.5)}
        case 'plugin:window|scale_factor':return 1
        case 'call':return structuredClone(await call(payload.method,payload.args || {}))
        default:reject('unexpected platform command '+op)
      }
    },
  }
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,calls,navigation,selected,
    favorites:state.favorites,activeModel:state.settings.model,
    layout:layout?{name:state.profile.name,zoom:state.profile.zoom,panel:state.profile.chatPanel,pending:!!releaseZoom}:undefined})})
}

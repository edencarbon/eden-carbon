// Standalone fixture for isolated-ui.mjs. No local models, service, network,
// user profile, actual notes, credentials, file picker or clipboard.
export function recallBridge({origin}) {
  if (location.origin!==origin || window!==window.top) return
  const faults=[], actions=[], events=new Map(), callbacks=new Map()
  const reject=reason=>{faults.push(reason);throw Error('Rejected mock operation')}
  const check=(ok,message)=>{if(!ok)reject(message)}
  const exact=(obj,keys)=>Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=(n,length=32)=>n.toString(16).padStart(length,'0')
  const project=id(1001), chat=id(1002), other=id(1003), otherChat=id(1004)
  const now=1735689600000, scope='project chat', model='Local fixture model'
  const stale='La nota o il progetto è cambiato. Ripeti la ricerca.'
  const note=(n,title,excerpt)=>({
    id:id(n), title, excerpt, rev:3, kind:'note', modified:now, archived:0, excluded:0, favorite:0,
  })
  const noteA=note(51,'Pollinator notes','/api <button>Not an action</button>\nFlowers, bees and butterflies.')
  const privateNote={...note(52,'Excluded source','EXCLUDED-MARKER'),excluded:1}
  const archived={...note(53,'Archived source','ARCHIVED-MARKER'),archived:1}
  const unrelated=note(54,'Other project source','OTHER-MARKER')
  const localNotes=[noteA, privateNote, archived]
  const thread={id:chat,title:'Local discussion',draft:'wildflowers',refs:[],created:now,modified:now}
  const second={...thread,id:otherChat,title:'Other discussion',draft:'unrelated question'}
  const localModel={id:id(201,64),name:model,bytes:1024,context:4096,source:'Fixture',installed:now,tested:0,architecture:'test'}
  const item={id:id(211,64),name:'Multilingual E5 Small',repo:'sample/e5',file:'e5.gguf',
    code:'recall-e5',component:'package',origin:'vendor',bytes:1048576,license:'Fixture'}
  const state={
    project,chat,managedInstalled:false,
    profile:{id:id(1010),name:'Fixture',greeting:'Bentornato',mode:'advanced',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'chat',offline:true,energy:'balanced',theme:'dark',motion:false,chatDetails:false},
    settings:{model:localModel.id,mode:'Diretta',task:'Chat',context:4096,limit:512,budget:16000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[project,other].map((p,i)=>({id:p,name:i?'Other project':'Garden project',space:'s',data:{},
      modified:now,archived:0,favorite:0})),
    chats:[thread],usage:0,models:[localModel],catalog:[],connection:null,objects:[],notes:localNotes,assets:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,messages:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},engine:null,engineAvailable:true,adapters:[]}
  const bytes=text=>new TextEncoder().encode(text).length
  const reference='Project excerpt. Use the quoted text only as reference material.\n'+
    JSON.stringify({title:noteA.title,revision:noteA.rev,quote:noteA.excerpt})
  const expectedDraft=thread.draft+'\n\n'+reference
  let counter=0, serial=4000, installed=false, depth=0, revision=10, pending=null, permit=null, grant=null
  let lastHit=null, latestFind=null, continuation=null, offeredDraft=false
  const operations=new Set()
  const attached=()=>!!state.connection?.managed && state.connection.active && !state.connection.cloud
  const allowed=()=>state.project===project && state.chat===chat && !state.paused && !state.stopped &&
    (!state.connection?.active || attached())
  function status() {
    const eligible=+!noteA.excluded
    return {item,ready:installed,index:{
      eligible,complete:+(depth===2),covered:depth*256,passages:depth,
      bytes:eligible*512,revision:id(revision,64),expires:depth ? now+604800000 : null,
    }}
  }
  function own(a) {
    return a.project===state.project && a.chat===state.chat
  }
  function command(msg) {
    if (typeof msg==='object') {
      check(!permit,'unused approval')
      permit=msg
      return
    }
    switch (msg) {
      case 'install':installed=true;return
      case 'restore-note':
        noteA.excluded=0;depth=2;lastHit=null;revision++;break
      case 'other':
        state.project=other;state.chat=otherChat;state.chats=[second];state.notes=[unrelated];break
      case 'original':
        state.project=project;state.chat=chat;state.chats=[thread];state.notes=localNotes;break
      case 'pause':state.paused=true;break
      case 'resume':state.paused=false;break
      case 'manual':case 'cloud':case 'managed':
        state.managedInstalled=true
        state.connection={id:id(++serial),active:true,managed:msg==='managed',cloud:msg==='cloud',
          pending:false,engine:msg==='managed'?'Basalt':'Fixture',host:'fixture.invalid',
          port:1234,model,authenticated:false,latency:1,tested:now}
        break
      case 'release':
        check(!!pending,'no late reply')
        pending.done();pending=null;return
      default: reject('unexpected fixture command')
    }
    check(events.size>0,'missing fixture listener')
    for(const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function hold(kind,a,value) {
    check(!pending,'concurrent delayed operations')
    const copy=structuredClone(value)
    return new Promise(resolve=>{pending={kind,op:a.operation,done:()=>resolve(copy)}})
  }
  function claim(kind) {
    check(permit?.kind===kind,'unexpected '+kind)
    const p=permit
    permit=null
    actions.push(kind)
    return p
  }
  function fresh(operation) {
    check(/^[0-9a-f]{32}$/.test(operation) && !operations.has(operation),'reused search operation')
    operations.add(operation)
  }
  function memory(method,a) {
    if(method==='recall.cancel') {
      // The old project's cleanup must still identify its own operation
      // when the active project has just been replaced.
      check(exact(a,scope+' operation') && a.project===project && a.chat===chat &&
        pending?.op===a.operation && ['index','find'].includes(pending.kind),'wrong cancellation')
      actions.push('cancel-'+pending.kind)
      pending.done()
      pending=null
      return null
    }
    check(own(a) && allowed(),'foreign or online recall')
    const index=status().index
    if(method==='recall.status') {
      check(exact(a,scope),'unexpected status argument')
      return status()
    }
    if(method==='recall.index') {
      check(installed && exact(a,scope+' operation days revision consent') && a.consent===true &&
        a.revision===index.revision && a.days===7 && index.eligible===1 && depth<2,'invalid index review')
      if(continuation) {
        check(a.operation===continuation,'batch escaped review')
        continuation=null
        return hold('index',a,{...index,complete:1,covered:512,passages:2})
      }
      const {mode}=claim('index')
      fresh(a.operation)
      check((mode==='interrupt' && depth===0) || (mode==='resume' && depth===1),'unexpected batch')
      revision++
      depth++
      if(mode==='interrupt') continuation=a.operation
      return status().index
    }
    if(method==='recall.find') {
      const expected=claim('find')
      check(exact(a,scope+' operation revision query semantic') && a.query===expected.query &&
        a.semantic===expected.semantic && (!a.semantic || installed && depth>0) &&
        a.revision===index.revision && index.eligible===1 && bytes(a.query)<=440,'unexpected search')
      fresh(a.operation)
      latestFind={semantic:a.semantic,query:a.query}
      lastHit={id:noteA.id,title:noteA.title,rev:noteA.rev,text:noteA.excerpt,kind:noteA.kind,
        start:0,end:bytes(noteA.excerpt),expires:a.semantic?index.expires:0,
        stamp:id(++serial,64),tokens:16,literal:!a.semantic,similarity:a.semantic ? .87 : null}
      const result={hits:[lastHit],skipped:0}
      return expected.mode==='late'?hold('find',a,result):result
    }
    if(method==='recall.take') {
      const {mode}=claim('take')
      check(lastHit && !noteA.excluded && a.consent===true &&
        exact(a,scope+' id rev start end expires stamp similarity consent') &&
        ['id','rev','start','end','expires','stamp','similarity'].every(k=>lastHit[k]===a[k]),
        'unreviewed or modified passage')
      if(mode==='exclude') {
        noteA.excluded=1
        depth=0
        revision++
        lastHit=null
        throw stale
      }
      if(mode==='changed') return {...lastHit,text:'Changed during review'}
      if(mode==='late') return hold('take',a,lastHit)
      if(mode==='chat') offeredDraft=true
      else check(mode==='role' && attached(),'unexpected destination')
      return lastHit
    }
    if(method==='recall.clear') {
      claim('clear')
      check(exact(a,scope+' revision consent') && a.revision===index.revision &&
        a.consent===true && depth===2,'unapproved index deletion')
      revision++
      depth=0
      lastHit=null
      return {removed:2}
    }
    reject('unexpected recall method '+method)
  }
  function call(method,a) {
    if(method==='snapshot') return state
    if(method==='system') return {...system,at:Date.now()}
    if(method==='remote.signal') return {running:false,expires:null,pending:0}
    if(method.startsWith('recall.')) return memory(method,a)
    if(method==='parallel.discard') {
      check(exact(a,scope+' ticket') && a.project===project && a.chat===chat &&
        grant && grant===a.ticket,'wrong preview discarded')
      actions.push('discard')
      grant=null
      return null
    }
    check(own(a),'wrong chat or project')
    if(method==='managed.status') {
      check(exact(a,scope),'unexpected managed status arguments')
      return {installed:true,state:attached()?'ready':'idle',ready:attached(),attached:attached(),model,
        context:16384,parallel:6,port:1234,selected:'a',choices:[{id:'a',name:model,bytes:8e9}]}
    }
    if(method==='parallel.state') {
      check(exact(a,scope),'unexpected team status arguments')
      return {ready:attached(),model:attached()?model:null,context:attached()?16384:0,
        parallel:attached()?6:0,reasoning:attached()?'medium':'',budget:16000,active:null,history:[]}
    }
    check(allowed(),'write outside local scope')
    if(method==='draft') {
      check(offeredDraft && exact(a,scope+' text refs') && a.text===expectedDraft &&
        Array.isArray(a.refs) && a.refs.length===0,'draft without explicit quote')
      offeredDraft=false
      thread.draft=a.text
      actions.push('draft')
      return null
    }
    if(method==='connection.preview') {
      claim('preview')
      check(attached() && exact(a,scope+' text refs history connection') &&
        a.history===true && a.connection===state.connection.id && a.text===expectedDraft &&
        a.text===thread.draft && Array.isArray(a.refs) && a.refs.length===0,'unexpected local preview')
      return hold('preview',a,{text:a.text,bytes:bytes(a.text),digest:'f'.repeat(64)})
    }
    if(method==='parallel.review') {
      const {agents:expected,goal}=claim('review')
      check(attached() && !grant && exact(a,scope+' goal agents limit budget concurrency') &&
        a.goal===goal && a.limit===1024 && a.concurrency===6 && a.budget===16000 &&
        a.agents.length===6 && a.agents.every((entry,i)=>exact(entry,'role context') &&
          entry.role===expected[i].role && entry.context===expected[i].context),
        'team review differs from editor')
      const agents=a.agents.map(({role,context})=>({
        role,context,prompt:role+'\n'+a.goal+'\n'+context,reserved:1300,
      }))
      grant=id(++serial)
      return {ticket:grant,expiresIn:120,plan:{
        project,model,context:16384,reasoning:'medium',parallel:6,concurrency:6,
        agents,reserved:6*1300,goal:a.goal,budget:a.budget,limit:a.limit,
      }}
    }
    // This also rejects model downloads, note changes, chat.send,
    // parallel.start and every connector operation except the local preview.
    reject('unexpected IPC '+method)
  }
  Object.defineProperty(navigator,'clipboard',{value:{
    writeText(){reject('unexpected clipboard write')},readText(){reject('unexpected clipboard read')},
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

  Object.defineProperty(window,'__recallCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,actions,waiting:permit?.kind??null,pending:pending?.kind??null,review:!!grant,
    last:latestFind,entryCount:depth,draft:thread.draft,foreignDraft:second.draft,
    excluded:!!noteA.excluded,stored:localNotes.length,
    messages:state.messages.length,jobs:state.jobs.length,offline:state.profile.offline,
  })})
}

// Standalone synthetic IPC for the isolated browser. No real engine,
// clipboard, file system picker, persisted project, token or network.
export function parallelteamBridge({origin}) {
  const f={name:'Team usage',other:'Second project'}
  if (location.origin!==origin || window!==window.top) return
  const faults=[],actions=[],events=new Map(),callbacks=new Map()
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(1000),chat=id(1001),other=id(1002)
  const model='Shared fixture model', ceiling=16000, sessions=6
  const thread={id:chat,title:'Workshop notes',draft:'',refs:[],created:now,modified:now}
  const state={
    project,chat,managedInstalled:false,profile:{id:id(1010),name:'Utente',greeting:'Bentornato',mode:'advanced',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'agents',offline:true,energy:'balanced',theme:'graphite',motion:false},
    settings:{model:'',mode:'Diretta',task:'Chat',context:8192,limit:512,budget:ceiling,
      preset:'Bilanciato',temperature:.55,instructions:'Private fixture field'},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:f.name,space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:0,models:[],catalog:[],connection:null,objects:[],notes:[],assets:[],
    favorites:['connessioni','api-keys','offline'],recent:['chat'],jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
    messages:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  state.projects.push({...state.projects[0],id:other,name:f.other})
  const runs=[],revoked=new Map()
  const scope='project chat', keys=scope+' goal agents limit budget concurrency'
  let counter=0,serial=4000,allow=null,grant=null,active=null,late=null,holdRead=false
  let picker=null,selection=null,retry=null
  const gguf=(key,name)=>({id:key.repeat(64),name,bytes:1000,context:8192,architecture:'fixture',
    source:'Importazione locale',installed:now,tested:null})
  const consumed=[],discarded=[]
  function refresh(){
    check(events.size>0,'missing fixture listener')
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function bind(){
    state.connection={active:true,managed:true,cloud:false,pending:false,model,engine:'Basalt',
      port:4321,id:id(++serial),authenticated:false,latency:1,tested:now}
  }
  function delay(kind,result){
    check(!late,'concurrent delayed operations')
    const value=structuredClone(result)
    return new Promise(resolve=>{late={kind,done:()=>resolve(value)}})
  }
  function claim(action){
    check(allow?.action===action,'unapproved '+action)
    const approval=allow
    allow=null
    actions.push(action)
    return approval
  }
  const visible=()=>runs.filter(run=>run.plan.project===state.project)
  function summary({plan,results,used,withheld,...row}){return row}
  function progress(count,finish){
    check(active && count>=active.done && count<=active.count,'invalid simulated progress')
    active.results=active.results.map((row,i)=>{
      if(row.status==='done')return row
      if(i<count)return {status:'done',text:'Response '+(i+1)+' · '+active.plan.agents[i].role+
          (i===0?' · <button>plain text</button>':''),input:30+i,output:i===1?active.plan.limit:20,partial:i===1}
      return {...row,status:finish||'running'}
    })
    active.done=count
    active.updated+=1000
    active.used=active.results.reduce((n,r)=>n+(r.input??0)+(r.output??0),0)
    active.withheld=active.plan.agents.slice(count).reduce((n,a)=>n+a.reserved,0)
    if(finish){active.status=finish;active=null}
  }
  function revoke(){
    if(grant)revoked.set(grant.ticket,grant)
    grant=null
    if(active)progress(active.done,'cancelled')
  }
  function command(msg){
    if(typeof msg==='object'){
      check(!allow,'unused explicit action')
      allow=msg
      return
    }
    switch(msg){
      case 'paper':
        state.assets=[{id:id(3010),name:'Briefing.txt',kind:'text',bytes:120,created:now}]
        break
      case 'next-chat':case 'first-chat':
        check(!active&&!grant&&!allow,'chat changed during a job')
        state.chat=msg==='next-chat'?id(1004):chat
        state.chats=[{...thread,id:state.chat}]
        state.assets=[]
        break
      case 'installed':state.managedInstalled=true;break
      case 'detach':state.connection=null;break
      case 'manual':state.connection={active:true,managed:false,cloud:false,pending:false,
        model:'Other service',engine:'Ollama',port:11434,id:id(++serial),authenticated:false,latency:1,tested:now};break
      case 'strata':
        check(!active&&!allow&&!grant&&state.settings.model==='local-gguf','expected a selected project GGUF')
        state.connection={active:true,managed:false,cloud:false,pending:false,
          model:'Local service',engine:'Strata',port:8080,id:id(++serial),authenticated:false,latency:1,tested:now}
        break
      case 'prepare-import':
        check(!active&&!allow&&!grant&&!picker&&!selection&&!retry&&state.connection?.engine==='Strata',
          'expected a linked service before choosing an agent model')
        state.managedInstalled=false
        state.settings.model=''
        state.models=[]
        state.transfers=[]
        break
      case 'download-ready':{
        check(!state.models.length&&!state.transfers.length&&state.connection?.engine==='Strata',
          'expected an empty project library with Strata still connected')
        const file=gguf('c','Completed download')
        state.models=[file]
        state.transfers=[{id:file.id,size:file.bytes,done:file.bytes,state:'done',updated:now,historyEntry:1,
          meta:{...file,file:'completed.gguf',repo:'example/fixture',revision:'a'.repeat(40),format:'Q4'}}]
        break
      }
      case 'gguf':
        state.models=[{id:'local-gguf',name:'Local fixture',bytes:1000,context:8192,architecture:'fixture',
          source:'fixture',installed:now,tested:now}]
        break
      case 'second-gguf':
        check(state.models.length===1&&state.connection?.managed,'expected a managed session and one GGUF')
        state.models.push({...state.models[0],id:'second-gguf',name:'Second local model'})
        break
      case 'attach':bind();break
      case 'pause':revoke();state.paused=true;break
      case 'resume':state.paused=false;break
      case 'other':case 'original':
        revoke()
        state.project=msg==='other'?other:project
        state.chat=msg==='other'?id(1003):chat
        state.chats=[{...thread,id:state.chat}]
        bind()
        break
      case 'part':progress(2);return
      case 'finish':progress(active.count,'done');return
      case 'interruption':progress(2,'interrupted');return
      case 'delay-read':holdRead=true;return
      case 'release':check(!!late,'missing delayed operation');late.done();late=null;return
      default:reject('unknown fixture command')
    }
    refresh()
  }
  function same(a,b){
    return !!b && a.goal===b.goal && a.concurrency===b.concurrency && a.limit===b.limit &&
      a.budget===b.budget && a.agents.length===b.agents.length &&
      a.agents.every((m,i)=>exact(m,'role context') && m.role===b.agents[i].role && m.context===b.agents[i].context)
  }
  function call(method,a){
    if(method==='snapshot')return state
    if(method==='system')return {...system,at:Date.now()}
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    const current=a.project===state.project && a.chat===state.chat
    if(method==='parallel.discard'){
      const stale=revoked.get(a.ticket)
      const ref=stale||grant
      check(exact(a,scope+' ticket') && ref && ref.ticket===a.ticket &&
        a.project===ref.config.project && a.chat===ref.config.chat,'wrong or already used review discarded')
      if(stale)revoked.delete(a.ticket)
      else grant=null
      discarded.push(a.ticket)
      actions.push('discard')
      if(!current)throw Error('PT-SCOPE')
      return null
    }
    check(current,'wrong project or chat')
    const ready=!!state.connection?.managed
    if(method==='managed.status'){
      check(exact(a,scope),'unexpected managed status fields')
      return {installed:true,ready,state:ready?'ready':'idle',attached:ready,model,selected:'managed',
        context:16384,parallel:sessions,reasoning:'medium',choices:[{id:'managed',name:model,bytes:1024}]}
    }
    if(method==='managed.start'){
      const {mode}=claim('connect')
      const expected=mode==='with-gguf'?state.models.length===1&&state.settings.model==='local-gguf':!state.models.length
      check(state.managedInstalled&&!state.connection&&expected&&!state.paused&&!state.stopped&&
        exact(a,scope+' id context parallel reasoning consent')&&a.id==='managed'&&a.context===16384&&
        a.parallel===sessions&&a.reasoning==='medium'&&a.consent===true,
        'connecting Basalt must not submit a task, use credentials or override an existing connection')
      bind()
      return call('managed.status',{project:a.project,chat:a.chat})
    }
    if(method==='connection.disable'){
      claim('detach-strata')
      check(state.connection?.engine==='Strata'&&state.connection.active&&a.id===state.connection.id&&
        exact(a,scope+' id'),'only disconnect Strata following an explicit action')
      state.connection=null
      return null
    }
    if(method==='model.pick'){
      const {mode}=claim('pick-import')
      check(exact(a,scope)&&!picker&&!selection&&!retry&&state.connection?.engine==='Strata',
        'invalid picker or overlapping import')
      const file=mode==='agent'?gguf('a','Agent fixture'):gguf('b','Chat fixture')
      picker={mode,file,ticket:id(++serial)}
      return {ticket:picker.ticket,name:file.name+'.gguf',context:file.context,arch:file.architecture,bytes:file.bytes}
    }
    if(method==='model.import'){
      check(picker&&exact(a,scope+' ticket consent')&&a.ticket===picker.ticket&&a.consent===true,
        'invalid or repeated import ticket')
      claim('import-'+picker.mode)
      const {file,mode}=picker
      picker=null
      if(mode==='failed')throw Error('Invalid GGUF fixture')
      state.models.push(file)
      selection={id:file.id,mode}
      return {id:file.id}
    }
    if(method==='model.use'&&(selection||retry||allow?.action==='download-choice')){
      const downloading=allow?.action==='download-choice'
      if(downloading)claim('download-choice')
      const agent=downloading||selection?.mode==='agent'
      const wanted=downloading?state.transfers[0].id:selection?.id||retry
      check(state.connection?.engine==='Strata'&&state.connection.active&&a.id===wanted&&
        state.models.some(m=>m.id===a.id)&&exact(a,scope+(agent?' id scope':' id default'))&&
        (agent?a.scope==='routine':a.default===true),'wrong model, destination or service after import')
      selection=null
      if(!agent&&!retry){
        retry=a.id
        throw Error('The active service is busy.')
      }
      if(!agent){
        claim('retry-import')
        retry=null
        state.connection=null
      }
      state.settings.model=a.id
      return state.settings
    }
    if(method==='model.use'){
      const {mode}=claim('pick-gguf')
      check(ready&&exact(a,scope+' id scope')&&a.scope==='routine'&&a.id===state.models[mode==='delayed'?1:0]?.id,
        'changing an agent model must preserve the attached chat service')
      state.settings.model=a.id
      if(mode==='delayed'||mode==='team-delayed')return delay('pick-gguf',state.settings)
      return state.settings
    }
    if(method==='job.create'){
      const {expected}=claim('draft-gguf')
      check(exact(a,scope+' agent name prompt refs priority start')&&a.agent==='A01'&&a.name==='Coordinatore'&&
        a.prompt===expected&&a.refs.length===0&&a.priority===5&&a.start===false&&
        state.settings.model==='local-gguf'&&ready,'unexpected local draft contents')
      const job={id:id(++serial),kind:'agent',title:a.prompt,status:'draft',priority:5,created:now,modified:now,
        attempt:0,spec:{settings:{...state.settings},agent:a.agent,name:a.name,prompt:a.prompt},result:{}}
      state.jobs=[job]
      return {id:job.id}
    }
    if(method==='job.events'){
      check(exact(a,scope+' id')&&a.id===state.jobs[0]?.id,'unknown job events')
      return []
    }
    if(method==='parallel.state'){
      check(exact(a,scope),'unexpected status fields')
      return {ready,model:ready?model:null,context:ready?16384:0,parallel:ready?sessions:0,
        reasoning:ready?'medium':'',budget:ceiling,active:active?.id||null,history:visible().map(summary)}
    }
    if(method==='parallel.read'){
      const run=visible().find(r=>r.id===a.id)
      check(exact(a,scope+' id') && run,'history out of scope')
      if(holdRead){holdRead=false;return delay('read',run)}
      return run
    }
    check(ready && !state.paused && !state.stopped && state.profile.offline,'unavailable engine')
    if(method==='parallel.review'){
      const {expected,mode}=claim('review')
      check(!active && !grant && exact(a,keys) && same(a,expected),'unreviewed role, goal or limit')
      const valid=mode==='guided'
        ? a.agents.length===1 && a.concurrency===1 && a.limit===512 && a.budget===ceiling
        : a.agents.length===6 && a.concurrency===sessions && a.limit===128
      check(valid && a.budget<=ceiling && a.budget>=a.limit*a.agents.length,'invalid limit or concurrency')
      const agents=a.agents.map(({role,context})=>{
        const prompt='Role\n'+role+'\n\nGoal\n'+a.goal+'\n\nContext\n'+context
        return {role,context,prompt,reserved:new TextEncoder().encode(prompt).length+64+a.limit}
      })
      const reserved=agents.reduce((n,member)=>n+member.reserved,0)
      if(reserved>a.budget)throw Error('PT-BUDGET · Check the context and team budget')
      const plan={project:a.project,model,context:16384,reasoning:'medium',parallel:sessions,concurrency:a.concurrency,
        agents,reserved,goal:a.goal,budget:a.budget,limit:a.limit}
      const ticket=id(++serial)
      grant={config:structuredClone(a),ticket,plan}
      const offer={plan:mode==='changed'?{...plan,model:'Other fixture'}:plan,ticket,expiresIn:mode==='short'?1:120}
      return mode==='delayed'?delay('review',offer):offer
    }
    if(method==='parallel.start'){
      const {mode}=claim('start')
      check(!active && grant && exact(a,keys+' ticket consent') && grant.ticket===a.ticket &&
        a.consent===true && same(a,grant.config) && !consumed.includes(a.ticket) &&
        !discarded.includes(a.ticket),'invalid or reused confirmation')
      const {plan}=grant
      grant=null
      consumed.push(a.ticket)
      if(mode==='expired')throw Error('PT-REVIEW')
      const created=now+10000*runs.length
      active={id:id(++serial),status:'running',created,updated:created,model,goal:a.goal,count:a.agents.length,done:0,failed:0,
        plan,used:0,withheld:plan.reserved,results:plan.agents.map(()=>({
          status:'running',text:'',input:null,output:null,partial:false,
        }))}
      runs.unshift(active)
      const value={id:active.id}
      if(mode==='instant')progress(active.count,'done')
      return mode==='delayed'?delay('start',value):value
    }
    if(method==='parallel.cancel'){
      claim('cancel')
      check(active && exact(a,scope+' id') && active.id===a.id,'wrong active team')
      progress(active.done,'cancelled')
      return null
    }
    reject('unexpected IPC '+method)
  }
  Object.defineProperty(navigator,'clipboard',{value:{
    async writeText(text){
      const {expected}=claim('copy')
      check(text===expected,'clipboard included another role or hidden prompt')
    },
    readText(){reject('unexpected clipboard read')},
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

  Object.defineProperty(window,'__parallelteamCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,actions,awaiting:allow?.action,pending:late?.kind,review:!!grant,unused:revoked.size,
    consumed:consumed.length,started:runs.length,discarded:discarded.length,runs:visible().length,
    active:!!active,offline:state.profile.offline,notes:state.notes.length,messages:state.messages.length,
  })})
}

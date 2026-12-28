// Serialized by isolated-ui with a fresh, offline browser context. Nothing here
// crosses the browser boundary. Only the two reviewed, synthetic inputs qualify.
export function coordinatorRunBridge({origin}) {
  if(location.origin!==origin || window!==window.top)return
  const calls=[],faults=[],events=new Map(),callbacks=new Map()
  const reject=why=>{faults.push(why);throw Error('Rejected fixture request')}
  const check=(ok,why)=>{if(!ok)reject(why)}
  const exact=(value,keys)=>value && Object.keys(value).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(100),chat=id(101),runId=id(102),otherId=id(103)
  const now=Date.now()-60000
  const model={id:'a'.repeat(64),name:'Fixture local GGUF',context:8192,format:'Q4',tags:[],
    source:'Fixture',architecture:'synthetic',installed:now,tested:0,bytes:1000000000}
  const settings={model:model.id,mode:'Diretta',task:'Chat',context:4096,limit:512,
    budget:80000,preset:'Bilanciato',temperature:.55,instructions:''}
  const state={
    project,chat,settings,profile:{id:id(104),name:'Fixture',greeting:'Welcome',mode:'simple',locale:'en',
      timezone:'UTC',zoom:100,density:'normal',start:'home',offline:true,energy:'balanced',theme:'dark',motion:false},
    spaces:[{id:'s',name:'Collection',icon:'folder',private:0}],
    projects:[{id:project,name:'Fixture project',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[{id:chat,title:'Fixture thread',draft:'',refs:[],created:now,modified:now}],
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    usage:0,models:[model],catalog:[],connection:null,objects:[],assets:[],notes:[],messages:[],jobs:[],
    downloads:{active:[],waiting:[]},favorites:[],recent:null,tags:[],transfers:[],portable:false,managedInstalled:false,
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const goal='Analyze this data and write a report'
  const assignments=[
    ['A02','Research','Compare the supplied data. List relevant facts with their sources and flag missing information.'],
    ['A05','Verification','Check that the totals agree.'],
    ['A06','Documentation','Write in the requested format. Keep the source references and flag any uncertain conclusions.'],
  ]
  const revision='Check that the totals agree and flag incomplete rows.'
  const result=['Fixture observations','Fixture totals checked','Fixture final report with verified totals']
  const history=[]
  let counter=0,previews=0,receipt,gesture

  // The trusted click must land on the relevant UX control. A timer, loading
  // a result, checking the box, or clicking Continue cannot authorize IPC.
  addEventListener('click',event=>{
    gesture=undefined
    const button=event.target.closest?.('button:enabled')
    if(!event.isTrusted || !button)return
    if(button.matches('.view-automations .rt-summary button.primary'))gesture={method:'routine.preview'}
    const panel=button.closest('dialog[open]')
    if(button.matches('footer button.primary[type=submit]') &&
        panel?.querySelector('.rt-review .rt-consent input:checked'))gesture={method:'routine.start'}
    const current=gesture
    if(current)setTimeout(()=>{if(gesture===current)gesture=undefined},0)
  },true)

  function plan(args,version) {
    check(args.goal===goal && args.note===null && args.saveNote===false,'unexpected goal or note')
    check(Array.isArray(args.steps) && args.steps.length===3,'unexpected number of steps')
    return assignments.map(([agent,name,original],i)=>{
      const task=i===1 && version===2 ? revision : original
      const row=args.steps[i]
      check(exact(row,'agent task') && row.agent===agent && row.task===task,'unexpected handoff '+i)
      return {agent,name,task,model:model.id,modelName:model.name,context:settings.context,limit:settings.limit}
    })
  }
  function finish(rows) {
    // Include a more recent, unrelated historical item with the same goal.
    // Defaulting to history[0] must fail even if the UI shows the right goal.
    const make=(key,first,offset,steps)=>({
      id:key,project,goal,saveNote:false,note:null,noteId:null,status:'done',created:now+offset,
      modified:now+offset+steps.length*1000,budget:settings.budget,used:steps.length*50,estimated:false,error:'',
      steps:steps.map((row,i)=>({...row,status:'done',job:id(first+i),error:'',used:50,
        text:key===runId?result[i]:'Unrelated fixture result'})),
    })
    history.push(make(otherId,300,8000,[rows[0]]),make(runId,200,0,rows))
    state.jobs=history.flatMap(run=>run.steps.map((row,i)=>({
      id:row.job,kind:'routine',parent:run.id,status:row.status,attempt:1,priority:5,
      created:run.created+i*1000,modified:run.created+(i+1)*1000,
      title:run.id===runId?'Fixture step '+row.agent:'Other fixture run',
      spec:{settings,agent:row.agent},result:{},
    })).reverse())
    return {id:runId}
  }
  function call(method,args) {
    calls.push({method,id:args.id})
    const scoped=args.project===project && args.chat===chat
    if(['snapshot','system','remote.signal'].includes(method)){
      check(exact(args,'project chat') && (scoped || (!args.project && !args.chat)),'unexpected read arguments')
      if(method==='snapshot')return state
      if(method==='system')return {...system,at:Date.now()}
      return {running:false,expires:null,pending:0}
    }
    check(scoped,'project or chat changed')
    if(method==='routine.list'){
      if(exact(args,'project chat'))return history.map(run=>({...run,steps:run.steps.map(row=>({...row,text:''}))}))
      check(exact(args,'project chat id') && history.length && args.id===runId,'unexpected detail request')
      check(!document.querySelector('dialog[open] .coord-activity'),'activity fetched a result body')
      return history.filter(row=>row.id===args.id)
    }
    check(method==='routine.preview'||method==='routine.start','unexpected IPC '+method)
    check(gesture?.method===method && !history.length,'automatic or repeated request')
    gesture=undefined
    const fields='project chat steps goal note saveNote'
    if(method==='routine.preview'){
      check(exact(args,fields) && previews<2,'unexpected preview')
      const rows=plan(args,++previews)
      receipt={ticket:id(400+previews),digest:String(previews).repeat(64)}
      return {...receipt,expiresIn:240,project,goal,saveNote:false,note:null,budget:settings.budget,priority:5,
        steps:rows.map(row=>({...row,system:'Fixture role '+row.agent}))}
    }
    check(exact(args,fields+' ticket digest consent') && args.consent===true &&
      previews===2 && receipt && receipt.ticket===args.ticket && receipt.digest===args.digest,'missing or stale review')
    receipt=undefined
    return finish(plan(args,2))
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
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,calls,runId})})
}

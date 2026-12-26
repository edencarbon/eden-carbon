// Optional recovery check only. All data, including source names, are synthetic.
export function recoveryBridge({origin}) {
  if (location.origin!==origin || window!==window.top) return
  const faults=[],calls=[],events=new Map(),callbacks=new Map()
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(1000),other=id(2000)
  const model={id:'a'.repeat(64),name:'Modello di prova',context:8192,format:'Q4',tags:[],bytes:1e9}
  const settings={model:model.id,mode:'Diretta',task:'Chat',context:4096,limit:512,budget:8000,
    preset:'Bilanciato',temperature:.55,instructions:''}
  const prompt='Rivedi <em>il testo</em> in tre punti.\nDistingui i fatti dalle ipotesi e cita @verbale'
  const refs=[
    {type:'file',id:id(701),name:'<b>Bilancio</b>\u202e.md'},
    {type:'note',id:id(702),name:'Verbale '+('1'.repeat(96))},
    {type:'chat',id:id(703),name:'Confronto [interno](#prova)'},
  ]
  const room=(key,title,draft='',refs=[])=>({id:id(key),title,draft,refs,created:now,modified:now})
  const main=room(11,'Verifica del testo')
  const sources=room(21,'Riferimento presente','',[refs[1]])
  const target=room(31,'Altra chat','Bozza del secondo progetto.')
  function turn(room,key){
    const row=(n,role,text,status='done',meta={})=>({seq:n,id:id(key+n),role,text,status,created:now+n,meta})
    const user=row(3,'user',prompt,'done',{refs})
    const answer=row(5,'assistant','Risposta parziale','error')
    const messages=[row(1,'user','Una domanda precedente.'),row(2,'assistant','Presentazione.'),user,
      row(4,'assistant','Versione precedente.'),answer]
    const job={id:id(key+6),kind:'chat',title:'Rivedi',priority:7,status:answer.status,modified:now+5,created:now+5,
      attempt:1,spec:{settings,message:answer.id,user:user.id,refs},result:{}}
    return {room,messages,job,user,answer}
  }
  const first=turn(main,100),second=turn(sources,200)
  const state={
    project,chat:main.id,profile:{id:id(3000),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'it',timezone:'UTC',
      zoom:100,density:'normal',start:'chat',offline:true,energy:'balanced',theme:'dark',motion:false},
    settings,stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[project,other].map((p,i)=>({id:p,name:i?'Altro progetto':'Esempio locale',space:'s',data:{},
      modified:now,archived:0,favorite:0})),
    chats:[main,sources],usage:145,messages:first.messages,models:[model],catalog:[model],connection:null,
    objects:[],notes:[],assets:[],favorites:null,recent:null,jobs:[first.job,second.job],
    downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,performance:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const conflict='Bozza arrivata durante la revisione.'
  let counter=0,regular=0,restored=0,tries=0,refuse=false,hold=false,pending
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function command(name){
    switch(name){
      case 'refresh':break
      case 'pause':state.paused=true;break
      case 'stop':state.stopped=true;break
      case 'resume':state.paused=state.stopped=false;break
      case 'api':
        state.profile.offline=false
        state.connection={active:true,cloud:true,id:'example',engine:'API di prova',model:'Esempio',authenticated:true}
        break
      case 'local':state.connection=null;state.profile.offline=true;break
      case 'api-job':first.job.spec.connection='example';break
      case 'local-job':delete first.job.spec.connection;break
      case 'done':case 'cancelled':case 'interrupted':case 'error':
        first.job.status=first.answer.status=name
        first.job.modified++
        break
      case 'missing-source':state.messages=first.messages.slice(-2);break
      case 'references':state.chat=sources.id;state.messages=second.messages;break
      case 'main':state.chat=main.id;state.messages=first.messages;break
      case 'no-refs':first.job.spec.refs=first.user.meta.refs=[];break
      case 'project':
        state.project=other;state.chat=target.id;state.chats=[target];state.messages=[];state.jobs=[]
        break
      case 'light':state.profile.theme='light';state.profile.mode='advanced';break
      case 'conflict':refuse=true;return
      case 'hold':hold=true;return
      case 'release':check(pending,'no response to release');pending();pending=null;return
      default:reject('unknown simulation')
    }
    refresh()
  }
  function call(method,a){
    calls.push(method)
    if(method==='snapshot')return state
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(method==='draft','unexpected IPC '+method)
    check(a.project===project && state.project===project && a.chat===main.id && state.chat===main.id &&
      Array.isArray(a.refs) && a.refs.length===0,'draft scope or attachment')
    const approval=a.expectedRecovery
    if(!approval){
      // A regular save must have come from an explicit change to the editor.
      check(exact(a,'project chat text refs') && ['','Appunto nuovo.'].includes(a.text),'unexpected autosave')
      regular++
      main.draft=a.text
      return null
    }
    check(!pending && !state.paused && !state.stopped && !state.connection?.active &&
      !first.job.spec.connection && ['error','cancelled','interrupted'].includes(first.answer.status) &&
      first.job.status===first.answer.status && first.messages.at(-1)===first.answer &&
      exact(a,'project chat text refs expectedRecovery') && exact(approval,'job user message consent') &&
      approval.consent===true && approval.job===first.job.id && approval.user===first.user.id &&
      approval.message===first.answer.id && a.text===prompt,'unapproved edit')
    tries++
    if(refuse){
      refuse=false
      main.draft=conflict
      throw Error('La chat o la bozza è cambiata. Controlla prima di recuperare la richiesta.')
    }
    check(main.draft==='' && main.refs.length===0,'draft overwrite')
    main.draft=a.text
    restored++
    if(!hold)return null
    hold=false
    return new Promise(resolve=>{pending=()=>resolve(null)})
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
  Object.defineProperty(window,'__recoveryCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,calls,regular,tries,restored,pending:!!pending,conflict:main.draft===conflict,
    original:main.draft===prompt && main.refs.length===0,intact:target.draft==='Bozza del secondo progetto.' &&
      first.user.text===prompt && sources.refs.length===1 && sources.draft==='' && first.messages.length===5,
  })})
}

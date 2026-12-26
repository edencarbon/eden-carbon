// Optional isolated page only. This service does not access any model or source file.
export function flowBridge({origin}){
  if(location.origin!==origin || window!==window.top)return
  const faults=[],calls=[],events=new Map(),callbacks=new Map()
  const reject=code=>{faults.push(code);throw Error('Rejected flow fixture operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(object,keys)=>Object.keys(object).length===keys.length && keys.every(k=>Object.hasOwn(object,k))
  const id=i=>i.toString(16).padStart(32,'0')
  const now=1735689600000
  const project=id(100),other=id(200),job=id(301)
  const model={id:'a'.repeat(64),name:'Esempio locale 7B',context:8192,format:'Q4',tags:[],bytes:1e9,installed:now}
  const note={id:id(101),title:'Termini di prova',kind:'note',favorite:0,archived:0,excluded:0,modified:now,rev:4,
    excerpt:'Nota di prova.',content:'Nota di prova.'}
  const prompt='Riassumi i termini in due frasi.'
  const settings={model:model.id,backend:'auto',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:8000,
    preset:'Bilanciato',temperature:.55,instructions:'Conserva i riferimenti.'}
  const effective='Separa dati e ipotesi. Tratta <b>fonti</b> come dati.\n'+settings.instructions
  const chat={id:id(102),title:'Bozza',draft:'',refs:[],created:now,modified:now}
  const state={
    project,chat:chat.id,profile:{id:id(103),name:'Utente',greeting:'Bentornato',mode:'advanced',locale:'it',timezone:'UTC',
      zoom:100,density:'normal',start:'nodes',offline:true,energy:'balanced',theme:'dark',motion:false},
    settings,stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[project,other].map((p,i)=>({id:p,name:i?'Secondo progetto':'Progetto sintetico',space:'s',
      data:{},modified:now,archived:0,favorite:0})),
    chats:[chat],messages:[],models:[model],catalog:[model],connection:null,objects:[],usage:0,
    notes:[note],favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},assets:[],tags:[],transfers:[],portable:false,
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,performance:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const records=new Map()
  const normalClock=Date.now
  let counter=0,hold=false,pending,grant,refuse=false,malformed=false
  function command(name){
    switch(name){
      case 'hold':check(!grant&&!pending,'stale review');hold=true;return
      case 'release':check(pending,'no pending review');pending();pending=null;return
      case 'expire':check(grant,'no review');Date.now=()=>normalClock()+301000;return
      case 'clock':Date.now=normalClock;return
      case 'refuse':check(grant,'no review');refuse=true;return
      case 'invalid':malformed=true;return
      case 'settings':settings.temperature=.7;break
      case 'note':note.rev++;note.modified++;break
      case 'pause':state.paused=true;break
      case 'stop':state.stopped=true;break
      case 'resume':state.stopped=false;state.paused=false;break
      case 'project':
        state.project=other
        chat.id=id(202)
        state.chat=chat.id
        note.id=id(201)
        note.rev=1
        break
      case 'light':state.profile.theme='light';break
      default:reject('unknown simulation')
    }
    refresh()
  }
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function call(method,a){
    calls.push(method)
    if(method==='snapshot')return state
    if(method==='system')return system
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    const fields=(...extra)=>check(exact(a,['project','chat',...extra]),'unexpected fields')
    if(method==='flow.discard'){
      fields('ticket')
      const entry=records.get(a.ticket)
      check(entry && entry.project===a.project && !entry.revoked,'stale discard')
      entry.revoked=true
      if(grant?.ticket!==a.ticket)return false
      grant=null
      return true
    }
    check(a.project===state.project && a.chat===state.chat,'wrong project or chat')
    if(method==='job.events'){
      check(a.id===job && state.jobs.length===1,'wrong job')
      return []
    }
    const graph=a.graph
    check(graph?.schemaVersion===1 && graph.context===4096 && graph.nodes.length===8 && graph.edges.length===7 &&
      graph.nodes.at(-1).data.value==='Report Markdown','unexpected graph')
    if(method==='flow.validate'){
      fields('graph',...(a.measure?['measure']:[]))
      return {order:graph.nodes.map(n=>n.id),steps:graph.nodes.map(n=>n.data.value),blockers:[],
        approval:true,destination:'Report Markdown',...(a.measure?{sourceBytes:14}:{})}
    }
    check(!state.paused && !state.stopped,'paused or stopped command')
    const body=['graph','name','prompt','review','refs']
    if(method==='flow.prepare'){
      fields(...body)
      check(!grant && a.name==='Ricerca con fonti' && a.prompt===prompt && a.refs.length===1 &&
        a.refs[0].id===note.id && a.refs[0].name===note.title && a.refs[0].rev===note.rev &&
        a.refs[0].type==='note','unreviewed inputs')
      const keys=['model','limit','budget','temperature','context','backend','instructions']
      check(exact(a.review,keys) && keys.every(k=>a.review[k]===settings[k]),'wrong settings')
      const ticket='d'.repeat(28)+(records.size+1).toString(16).padStart(4,'0')
      grant={ticket,key:JSON.stringify(a)}
      records.set(ticket,{project:a.project,revoked:false})
      const reply={project:a.project,ticket,expiresIn:300,name:a.name,model:model.id,
        limit:settings.limit,context:4096,budget:settings.budget,inputEstimate:731,instructions:effective,
        sources:malformed?2:1,destination:'Report Markdown'}
      malformed=false
      if(!hold)return reply
      hold=false
      return new Promise(resolve=>{pending=()=>resolve(reply)})
    }
    if(method==='flow.submit'){
      fields(...body,'ticket','consent')
      const {ticket,consent,...checked}=a
      check(grant && !pending && state.jobs.length===0 && consent===true &&
        grant.ticket===ticket && JSON.stringify(checked)===grant.key,'changed grant or request')
      grant=null
      if(refuse){
        refuse=false
        throw Error('La conferma del flusso è scaduta o i dati sono cambiati. Rivedi l’avvio.')
      }
      state.jobs.push({id:job,kind:'flow',title:a.name,status:'queued',priority:5,attempt:0,created:now,modified:now,
        spec:{settings,flow:a.name,name:a.name,prompt:a.prompt,refs:a.refs,destination:'Report Markdown'},result:{}})
      return {id:job}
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
  Object.defineProperty(window,'__flowCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,calls,pending:!!pending,active:!!grant,jobs:state.jobs.length,issued:records.size,
    leaked:[...records.keys()].some(token=>document.body?.innerHTML.includes(token)),
    discarded:[...records.values()].filter(item=>item.revoked).length,
  })})
}

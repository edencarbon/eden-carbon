// Synthetic transfers only. The isolated UI runner blocks requests outside
// its in-memory app origin. No file, network, model or device is touched.
export function historyViewBridge({origin}) {
  if (location.origin !== origin || window !== window.top) return
  const faults = [], actions = [], checks = [], events = new Map(), callbacks = new Map()
  const reject = code => { faults.push(code); throw Error('Rejected mock operation') }
  const check = (ok,code) => {if (!ok) reject(code)}
  const id = (i,n=32) => i.toString(16).padStart(n,'0')
  const project = id(101), chat = id(102), now = 1735689600000
  const create = (i,name,state,historyEntry,patch={}) => {
    const meta = {
      id:id(i,64), name, origin:'hf', container:'GGUF', repo:'sample/models', file:'file-'+i+'.gguf',
      revision:'a'.repeat(40), format:'Q4', context:4096, license:'Fixture', bytes:1048576,
      external:false, blocked:'', verified:false, ...patch,
    }
    const done = state==='done' ? meta.bytes : ['queued','cancelled'].includes(state) ? 0 : 4096
    return {id:meta.id,state,meta,historyEntry,done,size:meta.bytes,reason:'',updated:now+i}
  }
  const gguf = create(1,'Local GGUF','done',11)
  const basalt = create(2,'Basalt file','done',12,{
    external:true, file:'sample.basalt', repo:'batch/external', container:'Basalt', format:'Basalt',
  })
  const pkg = create(3,'Tool archive','done',13,{
    origin:'vendor', repo:'batch/tools', component:'package', code:'ffmpeg',
    container:'ZIP', format:'ZIP', file:'archive.zip',
  })
  const cancelled = create(4,'Cancelled transfer','cancelled',14)
  const failed = create(5,'Unfinished transfer','error',15)
  const running = create(6,'Live transfer','running',null)
  const paused = create(7,'Paused transfer','paused',null)
  Object.assign(paused,{done:paused.size,reason:'Interrotto alla chiusura'})
  const waiting = create(8,'Pending transfer','queued',null)
  const checking = create(9,'Checking transfer','checking',null)
  failed.reason='Rete interrotta. Premi Riprova per continuare.'
  running.reason='Nuovo tentativo automatico (2 di 3)'
  const orphan = create(10,'Final copy after cancel','cancelled',null)
  const cli = create(11,'Whisper archive','paused',null,{
    origin:'vendor',component:'package',code:'whisper',format:'ZIP',file:'whisper-bin-x64.zip',
  })
  Object.assign(cli,{done:cli.size,reason:'Interrotto alla chiusura'})
  const state = {
    project,chat,managedInstalled:false,profile:{id:id(103),name:'Fixture',greeting:'Bentornato',
      mode:'advanced',locale:'en',timezone:'UTC',zoom:100,density:'normal',start:'downloads',
      offline:false,energy:'balanced',theme:'dark',motion:false},
    settings:{model:gguf.id,mode:'Diretta',task:'Chat',context:4096,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'History fixture',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[{id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}],
    usage:0,models:[{...gguf.meta,source:'Fixture',installed:now,tested:0,architecture:'test'}],
    catalog:[gguf.meta],connection:null,objects:[],notes:[],assets:[],messages:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[running.id,checking.id],waiting:[waiting.id]},tags:[],portable:false,
    transfers:[gguf,basalt,pkg,cancelled,failed,running,paused,waiting,checking,orphan],
  }
  const system = {
    gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},engine:null,engineAvailable:true,adapters:[],
  }
  let counter=0, permit=null, profileView='original', receiptRead='', releaseRead, releaseStop
  const historyReads=[]
  function command(msg) {
    if (Array.isArray(msg)) {
      check(!permit && msg.length>0,'unconsumed review')
      permit = msg
      return
    }
    if (['check-incomplete','check-final','check-package','model.inventory','model.recover','profiles.list'].includes(msg)) {
      check(!permit && state.profile.offline,'unapproved local review')
      permit=msg
      return
    }
    if (['pause','stop','resume'].includes(msg)) {
      check(!permit && !releaseStop && profileView==='original','unexpected queue command')
      permit=msg
      return
    }
    if (msg==='release-stop') {
      check(!!releaseStop,'missing pending stop')
      releaseStop()
      releaseStop=undefined
      return
    }
    if(msg==='history-release'){
      check(!!releaseRead,'missing in-flight snapshot')
      releaseRead()
      releaseRead=undefined
      return
    }
    if (['history-held','history-failed','history-pending','history-confirmed'].includes(msg)) {
      check(!permit && !receiptRead && !releaseRead && profileView==='original','unexpected history read')
      receiptRead=msg
      return
    }
    if (msg==='network-error') {
      for (const [handler,event] of events) if (event==='carbon') {
        callbacks.get(handler)?.({event,id:handler,payload:{kind:'transfer',id:running.id,state:'error',
          done:running.done,speed:0,time:now+50,reason:'Tempo scaduto. Controlla la connessione e premi Riprova.'}})
      }
      return
    }
    if (msg==='capped') state.downloads.settings={mbps:2,binary:false,parallel:1,defer:false}
    else if (['empty-standard','empty-personal','empty-restored','original','idle','package-only','only-active'].includes(msg)) profileView=msg
    else if (msg==='offline' || msg==='online') state.profile.offline=msg==='offline'
    else if (['en','it','de','es','fr'].includes(msg)) state.profile.locale=msg
    else if (msg==='finish-check') {
      check(paused.state==='checking' && state.profile.offline,'no offline check in progress')
      Object.assign(paused,{state:'done',reason:'Copia verificata',updated:now+80,historyEntry:18})
      state.models.push({...paused.meta,source:'Fixture',installed:now+80,tested:0,architecture:'test'})
      state.downloads.active=[checking.id]
    } else if (msg==='finish') {
      // A file completes and another attempt finishes for a previously
      // cancelled file while the old confirmation is still on screen.
      Object.assign(running,{state:'done',done:running.size,historyEntry:16,updated:now+60,reason:'Il server non supporta la ripresa. Download ricominciato da zero.'})
      Object.assign(cancelled,{state:'done',done:cancelled.size,historyEntry:17,updated:now+70})
      state.downloads.active=[checking.id]
    } else if (msg==='compact') {
      state.profile.mode='simple'
      state.profile.theme='light'
    } else if (msg!=='refresh') reject('unexpected fixture command')
    check(events.size>0,'missing fixture listener')
    for (const [handler,event] of events) if (event==='carbon') {
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function call(method,args) {
    if (method==='snapshot' && receiptRead) {
      check(!permit&&Object.keys(args).sort().join(' ')==='chat project'&&args.project===project&&args.chat===chat,
        'history refresh may only read this session')
      const read=receiptRead
      receiptRead=''
      historyReads.push(read)
      if(read==='history-failed')throw Error('Synthetic snapshot unavailable')
      const latest={...running,state:'error',historyEntry:read==='history-confirmed'?99:undefined,
        reason:'Tempo scaduto. Controlla la connessione e premi Riprova.',updated:now+50}
      if(read==='history-held')return new Promise(resolve=>{
        const snapshot={...state,transfers:state.transfers.map(t=>t===running?latest:t)}
        releaseRead=()=>resolve(snapshot)
      })
      return {...state,transfers:[latest],downloads:{...state.downloads,active:[],waiting:[]}}
    }
    if (method==='snapshot' && profileView==='only-active') return {
      ...state,transfers:[running],downloads:{...state.downloads,active:[running.id],waiting:[]},
    }
    if (method==='snapshot' && profileView==='package-only') return {
      ...state, transfers:[cli], downloads:{active:[],waiting:[]},
    }
    if (method==='snapshot' && profileView==='idle') return {
      ...state, transfers:[paused,failed,orphan], downloads:{active:[],waiting:[]},
    }
    if (method==='snapshot') return profileView==='original'?state:{
      ...state, personalProfile:profileView==='empty-personal', restored:profileView==='empty-restored',
      models:[], transfers:[], settings:{...state.settings,model:''}, downloads:{active:[],waiting:[]},
    }
    if (method==='system') return {...system,at:Date.now()}
    if (method==='remote.signal') return {running:false,expires:null,pending:0}
    if (method==='global') {
      check(['pause','stop','resume'].includes(permit) && permit===args.action &&
        args.project===project && args.chat===chat &&
        Object.keys(args).sort().join(' ')==='action chat project','unexpected global action')
      permit=null
      if (args.action==='stop') return new Promise(resolve=>{
        releaseStop=()=>{
          state.paused=true
          state.stopped=true
          resolve(null)
        }
      })
      state.paused=args.action==='pause'
      state.stopped=false
      return null
    }
    if (method==='profiles.list') {
      check(permit===method && profileView==='empty-standard' &&
        Object.keys(args).sort().join(' ')==='chat project' && args.project===project && args.chat===chat,
        'unexpected profile probe')
      permit=null
      checks.push(method)
      return [{key:id(81,64),personal:false,current:true},{key:id(82,64),personal:true,current:false}]
    }
    if (method==='model.inventory' || method==='model.recover') {
      check(permit===method && args.project===project && args.chat===chat && state.profile.offline &&
        orphan.state==='cancelled' && orphan.historyEntry===null && orphan.done===0,'unexpected cancelled-file recovery')
      permit=null
      checks.push(method)
      if (method==='model.inventory') {
        check(Object.keys(args).sort().join(' ')==='chat project','unexpected inventory arguments')
        return {missing:[], recoverable:[{id:orphan.id,updated:orphan.updated,published:true}]}
      }
      check(Object.keys(args).sort().join(' ')==='chat consent id project updated' &&
        args.id===orphan.id && args.updated===orphan.updated && args.consent===true &&
        checks.at(-2)==='model.inventory','unexpected cancelled-file review')
      Object.assign(orphan,{state:'done',done:orphan.size,updated:now+90})
      state.models.push({...orphan.meta,source:'Fixture',installed:now+90,tested:0,architecture:'test'})
      return {id:orphan.id}
    }
    if (method==='download.recheck' && permit==='check-package') {
      check(state.profile.offline && profileView==='package-only' && cli.state==='paused' &&
        Object.keys(args).sort().join(' ')==='chat consent id profile project updated' &&
        args.project===project && args.chat===chat && args.profile===state.profile.id &&
        args.id===cli.id && args.updated===cli.updated && args.consent===true,'invalid offline package approval')
      checks.push(permit)
      permit=null
      Object.assign(cli,{state:'done',reason:'Copia verificata',updated:now+95,historyEntry:19})
      return {id:cli.id}
    }
    if (method==='download.recheck') {
      const current = permit==='check-incomplete'?failed:paused
      check(['check-incomplete','check-final'].includes(permit) && state.profile.offline &&
        !state.paused && !state.stopped && current.historyEntry===null &&
        Object.keys(args).sort().join(' ')==='chat consent id project' &&
        args.project===project && args.chat===chat && args.id===current.id && args.consent===true,
        'unexpected local review, ID, path or network')
      checks.push(permit)
      permit=null
      if (current===failed) throw Error('La copia locale è incompleta. Usa Riprendi per scaricare i dati mancanti.')
      check(paused.state==='paused' && paused.done===paused.size,'expected a completed interrupted file')
      Object.assign(paused,{state:'checking',reason:'Verifica integrità'})
      state.downloads.active.push(paused.id)
      return {id:paused.id}
    }
    if (method!=='download.clearHistory') reject('unexpected IPC '+method)
    check(permit!==null,'unapproved history change')
    check(Object.keys(args).sort().join(' ')==='chat consent entries project' && args.project===project &&
      args.chat===chat && args.consent===true &&
      Array.isArray(args.entries) && args.entries.every(Number.isSafeInteger),'invalid history arguments')
    const ids = [...args.entries].sort((a,b)=>a-b)
    check(JSON.stringify(permit)===JSON.stringify(ids),'selection changed after review')
    permit=null
    let removed=0
    for (const t of state.transfers) if (ids.includes(t.historyEntry)) {
      check(['done','cancelled','error','removed'].includes(t.state),'queue affected')
      t.historyEntry=null
      removed++
    }
    actions.push({ids,removed})
    return {removed}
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
      switch (op) {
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
  Object.defineProperty(window,'__historyViewCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,actions,checks,permit,historyReads,receiptRead,reading:!!releaseRead,
    selected:state.settings.model===gguf.id,
    models:state.models.map(m=>m.name),
    files:state.transfers.filter(t=>t.state==='done').map(t=>t.meta.name),
    queue:state.transfers.filter(t=>['paused','queued','running','checking'].includes(t.state)).map(t=>t.state),
    entries:state.transfers.flatMap(t=>t.historyEntry?[t.historyEntry]:[]),
    partial:failed.done,
  })})
}

// Self-contained function serialized by Playwright, called before the Vite entry point.
// Derived from tests/localization.mjs. No imports, host IPC, fetches, paths or credentials.
export function isolatedBridge({origin, pins, ids, words, firstRun=false,homeComposition=false,notesTest=false,secondaryTest=false,dailyTest=false,lightLaunch=false,coordinatorTest=false,organizeTest=false}) {
  if (location.origin !== origin || window !== window.top) return
  const faults = [], calls = []
  function reject(method) {
    faults.push(String(method).slice(0, 60))
    throw new Error('Rejected fixture operation')
  }
  addEventListener('securitypolicyviolation', event => faults.push('CSP ' + event.violatedDirective))
  const now = 1735689600000
  const system = {
    gpu:{name:'Synthetic GPU',used:1e9,total:6e9,load:8,driver:'fixture'},cpu:10,threads:8,cores:4,total:12e9,
    engine:null,portable:false,engineAvailable:true,runtime:'fixture',os:'Windows',webview:'fixture',version:'0.0.0',
    threadProfiles:{eco:2,balanced:4,performance:8},
    used:4e9,available:8e9,diskFree:200e9,diskTotal:500e9,adapters:[],at:now,
  }
  const models = [ids.alpha, ids.beta].map((id, i) => ({
    name:i ? 'Fixture Beta' : 'Fixture Alpha',file:'prova' + i + '.gguf',repo:'test/prova',id,
    source:'Importazione locale',bytes:1e9,context:4096,arch:'test',architecture:'test',
    revision:'a',format:'Q4',ram:'2 GB',license:'test',tags:[],formats:['GGUF'],origin:'hf',container:'GGUF',
  }))
  const settings = {model:ids.alpha,mode:'Diretta',task:'Chat',context:4096,limit:1024,budget:80000,
    preset:'Bilanciato',temperature:0.55,instructions:''}
  const project = ids.project
  const themes = ['dark','light','system','graphite','midnight','nebula','alpine','cinder','forest','plum','ink','slate']
  const accents = ['default','amethyst','ocean','amber','leaf','rose','iris','sky','cyan','jade','lime','lemon','coral','crimson','orchid','peach']
  const backdrops = ['interactive','still','off']
  function step(job, task, text) {
    return {agent:'A02',name:'Ricerca',task,model:ids.alpha,modelName:models[0].name,context:4096,limit:1024,
      status:'done',job,text,used:22,error:''}
  }
  const base = {project,status:'done',saveNote:false,note:null,noteId:null,budget:80000,estimated:false,error:''}
  const recent = {...base,id:ids.newRun,goal:words.newGoal,created:now,modified:now+60,used:22,
    steps:[step(ids.newJob,'Ultimo passo',words.newOutput)]}
  // The target is deliberately neither the first summary nor the last step of its run.
  const prior = {...base,id:ids.oldRun,goal:words.oldGoal,created:now-7200,modified:now-7100,used:44,
    steps:[step(ids.oldJob,words.oldTitle,words.oldOutput),step(ids.lastJob,'Conclusione','Riepilogo finale separato')]}
  const jobs = [recent,prior].flatMap(run => run.steps.map(row => ({
    id:row.job,kind:'routine',parent:run.id,title:row.task,status:'done',priority:5,attempt:1,
    created:run.created,modified:run.modified,spec:{settings:{...settings},agent:row.agent,name:row.name},
    result:{text:row.text},
  })))
  jobs.push({id:ids.agentJob,kind:'agent',title:words.agentTitle,status:'done',priority:5,attempt:1,
    created:now-5000,modified:now-4900,spec:{settings:{...settings},agent:'A02',name:'Ricerca'},
    result:{text:words.agentOutput}})
  const state = {
    profile:{id:'test',mode:'simple',locale:'it',timezone:'UTC',name:'Fixture',greeting:'Bentornato',density:'normal',
      zoom:100,start:'home',offline:false,energy:'balanced',theme:'dark'},
    intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},stopped:false,paused:false,settings,project,
    connection:{active:true,cloud:true,id:'api-fixture',engine:words.api,model:'Cloud fixture',
      port:0,authenticated:true,latency:0,tested:now,pending:false},
    recent:null,favorites:null,portable:false,usage:0,
    objects:[{id:'a',rev:1,kind:'agent',name:'Comandi',data:{instructions:'Aggiungi',model:''}}],
    tags:[],transfers:[],catalog:models,models,chat:ids.chat,
    chats:[{id:ids.chat,title:'Nuova chat',draft:'',refs:[],created:now,modified:now}],
    projects:[{id:project,name:'Progetto sintetico',space:'s',data:{},modified:now,archived:0,favorite:0}],
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    notes:[],assets:[],messages:[],jobs,downloads:{waiting:[],active:[]},
  }
  let nextChat=704
  const chatId=n=>n.toString(16).padStart(32,'0')
  if(organizeTest){
    state.profile.start='chat'
    state.connection=null
    state.chats=['Chat corrente','Chat recente','Chat laterale','Chat di riserva'].map((title,index)=>({
      id:index?chatId(701+index):ids.chat,title,created:now-index,modified:now-index,draft:'',refs:[],hasDraft:index===1,
    }))
  }
  // The snapshot contains only the active project's chats and objects.
  // A row action can target a different chat without switching the composer.
  let holdFirstRemoval=organizeTest
  function removeChat(args){
    const row=state.chats.find(item=>item.id===args.chat)
    if(Object.keys(args).sort().join(' ')!=='chat consent modified project title'||args.consent!==true||
       !row||row.title!==args.title||row.modified!==args.modified)reject('chat.delete.fields')
    const active=['queued','starting','running','writing','paused']
    if(state.jobs.some(job=>job.chat===row.id&&active.includes(job.status))||
       state.chat===row.id&&state.messages.some(message=>active.includes(message.status)||message.status==='streaming'))
      reject('chat.delete.busy')
    if(holdFirstRemoval){
      holdFirstRemoval=false
      calls.push({method:'chat.delete',...args})
      throw new Error('La chat ha una richiesta in corso. Attendi o interrompila prima di eliminarla.')
    }
    state.chats=state.chats.filter(item=>item!==row)
    let selected=null
    if(row.id===state.chat){
      if(!state.chats.length){
        const id=chatId(++nextChat),modified=now+nextChat
        state.chats.push({id,title:'Nuova chat',created:modified,modified,draft:'',refs:[]})
      }
      selected=state.chats.reduce((a,b)=>a.modified>=b.modified?a:b).id
      state.chat=selected
      state.messages=[]
    }
    return {id:row.id,chat:state.chat,selected}
  }
  // Simulate each native dependency refusing deletion. Recording an
  // attempt separately from the object list catches unintended retries.
  const agentBlocks=organizeTest?[
    'Termina i lavori attivi dell’agente prima di eliminarlo.',
    'Sostituisci l’agente nelle automazioni salvate prima di eliminarlo.',
    'Sostituisci l’agente negli incarichi della squadra ancora da assegnare.',
  ]:[]
  function removeAgent(args){
    const row=state.objects.find(item=>item.id===args.id)
    if(Object.keys(args).sort().join(' ')!=='chat consent id kind project rev'||args.chat!==state.chat||
       args.consent!==true||args.kind!=='agent'||row?.kind!=='agent'||args.rev!==row.rev)reject('object.delete.fields')
    if(state.jobs.some(job=>['agent','routine'].includes(job.kind)&&job.spec?.agent===row.id&&
       ['queued','starting','running','writing','paused'].includes(job.status)))reject('object.delete.busy')
    for(const item of state.objects){
      if(!['routineTemplate','delegation'].includes(item.kind))continue
      for(const step of item.data.steps||[]){
        if(step.agent!==row.id)continue
        if(item.kind==='routineTemplate'||!state.jobs.some(job=>
           job.kind==='agent'&&job.parent===item.id&&job.spec?.step===step.id))reject('object.delete.dependency')
      }
    }
    if(agentBlocks.length){
      calls.push({method:'object.delete',...args})
      throw new Error(agentBlocks.shift())
    }
    state.objects=state.objects.filter(item=>item!==row)
    return null
  }
  let firstSample, lightBasalt
  if(lightLaunch){
    state.lightLaunch=true
    state.personalProfile=true
    state.connection=undefined
    state.profile.start='bench'
    state.profile.gpuMonitor=true
    state.update.auto=true
    state.update.checked=now
    state.update.available=true
    state.update.dismissed=true
    state.update.latest={version:'2.0.0',tag:'v2.0.0',preview:true,notes:'',date:'2024-06-07T08:09:10.000Z',receipt:'preview-2',installer:{
      name:'EDEN-Carbon-Setup-2.0.0-x64.exe',size:3,
      sha256:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    }}
    const originalUpdate=structuredClone(state.update)
    Object.defineProperty(window,'__releaseFixture',{value:mode=>{
      const update=structuredClone(originalUpdate)
      const entry=update.latest
      if(mode==='same'||mode==='stale'||mode==='older'){
        update.available=false
        update.version=mode==='older'?'2.1.0':entry.version
        update.stale=mode==='stale'
      }else if(mode==='replacement'){
        entry.receipt='stable-2'
        entry.preview=false
        entry.installer.sha256='b'.repeat(64)
      }else if(mode==='large'){
        entry.receipt='large-2'
        entry.installer.size=128*1024*1024+1
      }else if(mode==='guide'||mode==='both'){
        update.guide={version:'3.0.0',tag:'v3.0.0',preview:false,notes:'<b>Fixture guide</b>',
          date:'2024-12-10T12:00:00.000Z',receipt:'guide-3',installer:null}
        if(mode==='guide'){
          update.latest=null
          update.available=false
        }
      }else if(mode==='old'){
        update.latest=null
        update.available=false
        update.needsCheck=true
      }else if(mode!=='initial')return reject('unknown release fixture')
      state.update=update
      const listener=callbacks.get(carbonListener)
      if(!listener)return reject('missing fixture listener')
      listener({event:'carbon',id:carbonListener,payload:{kind:'refresh'}})
    }})
    system.gpu=null
    system.gpuMonitor=false
    system.gpuMonitorSuspended=true
    // A second isolated boot has a managed model on disk and no selected GGUF.
    // Opening the session must not act on the saved automatic-start preference.
    if(sessionStorage.getItem('fixture:light:idle-glimmer')==='1'){
      sessionStorage.removeItem('fixture:light:idle-glimmer')
      state.managedInstalled=true
      state.settings.model=''
      state.models=[]
      state.catalog=[]
      state.jobs=[]
      const id='a'.repeat(64)
      lightBasalt={
        installed:true,ready:false,state:'idle',attached:false,autoStart:true,selected:id,
        context:8192,parallel:1,reasoning:'none',
        choices:[{id,name:'Glimmer 1.5',bytes:16e9}],
      }
    }
    // Let the scenario inspect the actual controls before the first sample.
    firstSample=new Promise(resolve=>{
      Object.defineProperty(window,'__releaseLightSample',{value:()=>resolve({...system,at:Date.now()})})
    })
  }
  const items = ['python','torch-cpu','torch-cu130','ffmpeg','whisper','recall-e5','basalt','strata','noca']
    .map(code => ({...models[0],code,id:'test-' + code,file:code + '.zip',name:'Fixture ' + code,origin:'vendor'}))
  const components = {items,groups:Object.fromEntries(items.map(({code})=>[code,[code]])),stage:'',installed:{}}
  const recipes = ['sd15.1','wan21.1'].map((recipe,i) => {
    const height = i ? 288 : 512, frames = i ? 17 : 1
    return {recipe,name:i ? 'Fixture Wan' : 'Fixture SD',repository:'test/dummy',revision:'a'.repeat(40),
      license:'Fixture',sampler:'fixture',scheduler:'fixture',
      files:[{folder:'checkpoints',name:'fixture.safetensors',bytes:4096,sha256:'f'.repeat(64)}],
      sizes:[[512,height]],frames:[frames],fps:i ? 16 : 0,
      defaults:{width:512,height,frames,prompt:'',negative:'',seed:0,steps:24,cfg:7}}
  })
  const mcp = {running:null,servers:[{
    id:'fixture',name:'Fixture MCP',url:'http://127.0.0.1:1/mcp',auth:false,active:true,modern:true,skipped:0,
    tools:[{name:'fixture_note',description:'Dati sintetici',allowed:true,destructive:false,mirrors:[],
      inputSchema:{type:'object',properties:{message:{type:'string'},count:{type:'integer'}},
        required:['message'],additionalProperties:false}}],
  }]}
  let holdNextProfile=false,releaseProfile
  if(firstRun){
    Object.defineProperty(window,'__introSave',{value:{
      hold(){holdNextProfile=true},
      release(){
        if(!releaseProfile)reject('profile.pending')
        releaseProfile()
        releaseProfile=undefined
      },
    }})
    state.profile.locale='en'
    state.profile.name='Utente'
    state.intro=false
    state.models=[]
    state.settings.model=''
    state.connection=null
    state.jobs=[]
    state.catalog=[]
  }
  // All "paths", free space, counters and file identifiers below are display
  // fixtures. No picker, clock manipulation, filesystem or host IPC is involved.
  let carbonListener,releaseDraft
  if(coordinatorTest)Object.defineProperty(window,'__coordTest',{value:{
    release(){
      if(!releaseDraft)reject('draft.pending')
      releaseDraft()
      releaseDraft=undefined
    },
    switchChat(other){
      state.chat=other?'alt-chat':ids.chat
      state.chats[0].id=state.chat
      callbacks.get(carbonListener)({event:'carbon',id:carbonListener,payload:{kind:'refresh'}})
    }
  }})
  function folderFixture() {
    Object.assign(state.profile,{start:'storage',mode:'advanced',offline:true})
    state.connection=null
    state.jobs=[]
    state.catalog=[]
    models[0].id='ab'.repeat(32)
    models[1].id='cd'.repeat(32)
    state.settings.model=models[0].id
    const base='X:\\Synthetic\\'+('long-folder-name-'.repeat(6))+'\\EDEN-GGUF-'
    const home='Y:\\Synthetic\\Originals'
    let serial=0, picker='ok', offer=null, record=null, running=null, pending
    const legal={
      scan:[], moveStatus:[], movePreview:[], moveReturnPreview:['id'], moveDiscard:['ticket'],
      moveStart:['ticket','consent'], moveReturn:['ticket','consent'], moveCancel:['id'], moveDismiss:['id','consent'],
    }
    function check(ok){if(!ok)reject('secondary.transition')}
    const bytes=()=>models.reduce((n,m)=>n+m.bytes,0)
    function preview(action){
      const moving=action==='move'
      check(!offer && !pending && (moving ? !record : record?.state==='active'))
      const choice=picker
      picker='ok'
      if(moving && choice==='cancel')return null
      const token=(++serial).toString(16).padStart(32,'0')
      const id=moving?'d'+token.slice(1):record.id
      const group=moving ? {id,folder:base+id,ids:models.map(m=>m.id),count:models.length,bytes:bytes()} :
        {id,folder:home,ids:record.ids,count:record.count,bytes:record.bytes}
      const fits=choice!=='full'
      offer={group,ticket:token,action,fits}
      return {...group,action,ticket:token,expiresIn:600,fits,required:moving?group.bytes+33554432:0,
        free:moving?(fits?8e9:1000):null}
    }
    function start(action,args){
      check(!pending && offer?.fits && offer.action===action && offer.ticket===args.ticket)
      const {id,folder,bytes,count}=offer.group
      const moving=action==='move'
      if(moving) record={...offer.group,state:'copying'}
      offer=null
      running={id,action,phase:moving?'copy':'verify',done:bytes/2,total:moving?2*bytes:bytes}
      return new Promise((resolve,fail)=>{
        pending={finish:()=>resolve({id,action,bytes,count,folder}),
          stop:()=>fail(Error('Spostamento interrotto. La posizione attiva non è cambiata.'))}
      })
    }
    function handle(method,args){
      const op=method.slice('storage.'.length)
      if(!Object.hasOwn(legal,op))reject(method)
      const keys=['project','chat',...legal[op]].sort()
      if(args.chat!==state.chat || Object.keys(args).length!==keys.length || keys.some(k=>!Object.hasOwn(args,k)) ||
         (keys.includes('consent') && args.consent!==true))reject('secondary.fields')
      calls.push({method})
      switch(op){
        case 'scan':
          check(!pending && !offer)
          return {at:now,capacity:500e9,free:200e9,meter:{total:bytes(),groups:{models:bytes()},files:models.length,skipped:0},
            models:models.map(({id,name,bytes})=>({id,name,bytes,loaded:false,projects:1,refs:0,jobs:0})),packages:[]}
        case 'moveStatus':return {record,running}
        case 'movePreview':return preview('move')
        case 'moveReturnPreview':
          check(record && args.id===record.id)
          return preview('return')
        case 'moveDiscard':
          check(offer && args.ticket===offer.ticket)
          offer=null
          return true
        case 'moveStart':return start('move',args)
        case 'moveReturn':return start('return',args)
        case 'moveCancel':
          check(pending && running && args.id===running.id && running.phase!=='commit')
          running=null
          pending.stop()
          pending=undefined
          return true
        case 'moveDismiss':
          check(!offer && !pending && record && record.id===args.id && record.state!=='active')
          record=null
          return true
        default:return reject(method)
      }
    }
    Object.defineProperty(window,'__secondaryCommand',{value:command=>{
      if(command==='full'||command==='cancel'){
        check(!record && !offer && !pending)
        picker=command
      }else if(command==='replace'){
        check(offer?.action==='move' && !record && !pending)
        models[1].id='ef'.repeat(32)
        const listener=callbacks.get(carbonListener)
        check(listener)
        listener({event:'carbon',id:carbonListener,payload:{kind:'refresh'}})
      }else if(command==='verify'){
        check(pending && running?.phase==='copy')
        running={...running,phase:'verify',done:3*running.total/4}
      }else if(command==='commit'){
        check(pending && running?.phase==='verify')
        running={...running,phase:'commit',done:running.total}
      }else if(command==='finish'){
        check(pending && running?.phase==='commit')
        record={...record,state:running.action==='move'?'active':'retained'}
        running=null
        pending.finish()
        pending=undefined
      }else reject('secondary.command')
    }})
    return {handle,report:()=>({ticket:!!offer,state:record?.state||'empty',phase:running?.phase||'idle'})}
  }
  const secondary=secondaryTest?folderFixture():null
  const daily={project,rev:0,enabled:false,time:'08:00',zone:'Europe/Rome',next:null,yesterday:'2024-12-31',history:[]}
  if(dailyTest){
    state.profile.start='automations'
    state.profile.offline=true
    state.connection=null
    state.models=[]
    state.settings.model=''
    state.jobs=[]
    Object.defineProperty(window,'__dailyCommand',{value:command=>{
      let payload
      if(command==='pause'||command==='resume'){
        state.paused=command==='pause'
        payload={kind:'refresh'}
      }else if(command==='completed'){
        daily.next=now+90000000
        payload={kind:'daily',project}
      }else reject('daily command')
      callbacks.get(carbonListener)({event:'carbon',id:carbonListener,payload})
    }})
  }
  function dailyCall(method,args){
    calls.push({method,enabled:args.enabled})
    if(method==='daily.read')return daily
    if(args.rev!==daily.rev||args.project!==project)reject('stale summary')
    if(method==='daily.run'&&args.consent===true&&args.day===daily.yesterday&&!state.paused){
      if(!daily.history.length)daily.history.push({day:daily.yesterday,created:now,manual:true,zone:daily.zone,
        done:4,failed:1,stopped:2,messages:12,notes:23,reports:6,files:5})
    }else if(method==='daily.configure'&&args.zone==='UTC'&&args.time==='09:45'&&
      ((args.enabled===true&&args.consent===true&&!state.paused)||args.enabled===false)){
      Object.assign(daily,{enabled:args.enabled,rev:daily.rev+1,zone:args.zone,time:args.time,next:args.enabled?now+35100000:null})
    }else reject('daily unapproved')
    return daily
  }
  let hold=true,release,commits=0
  const digest='9'.repeat(64)
  if(notesTest){
    state.profile.start='library'
    state.profile.mode='advanced'
    state.connection=null
    state.notes=Array.from({length:146},(_,i)=>({
      id:'a'+(i+1).toString(16).padStart(31,'0'),kind:'note',modified:now,rev:3,
      excluded:0,archived:i===145?1:0,favorite:0,
      title:['Appunti','Fonti'][i]||'Nota '+(i+1),excerpt:'',content:i?'Vedi [[Appunti]].':'Testo attuale.',
    }))
    Object.defineProperty(window,'__notesCommand',{value:()=>{
      if(!release)reject('notes.pending')
      release();release=undefined
    }})
  }
  function fixtureNote(method,args) {
    const [main,other]=state.notes
    if(method==='note.links'&&args.summary===true){
      return {truncated:true,links:[
        ...state.notes.slice(1,145).map(n=>({from:n.id,to:main.id,target:main.title,snippet:''})),
        ...Array.from({length:2000},(_,i)=>({from:other.id,to:null,target:'Da rivedere '+i,snippet:''})),
      ]}
    }
    const n=state.notes.find(n=>n.id===args.id)
    if(!n)reject('note.id')
    if(method==='note.read')return n
    if(n.rev!==args.rev)reject('note.rev')
    if(method==='note.history'){
      const rev=args.version||((args.before||3)-1)
      const title=n.title+' · '+rev
      if(args.version)return {id:n.id,rev,title,content:'Versione precedente '+rev+'.'}
      const page={id:n.id,rev:n.rev,items:[{rev,title,modified:now-rev,excerpt:'Testo di prova.'}],more:rev>1}
      if(hold&&n===main){
        hold=false
        return new Promise(resolve=>{release=()=>resolve(page)})
      }
      return page
    }
    if(n!==main||args.kind!=='note'||args.title!=='Appunti · 1'||args.content!=='Versione precedente 1.')reject('note.fields')
    if(method==='note.rename.preview')return {count:2,lost:2,gained:0,affected:2,archived:1,digest,
      examples:[other,state.notes.at(-1)].map(note=>({source:note.id,title:note.title,archived:!!note.archived,
        before:n.id,after:null,sample:'[[Appunti]]',target:n.title}))}
    if(method==='note.save'&&args.rename?.consent===true&&args.rename.digest===digest&&!commits){
      ++commits
      Object.assign(n,{title:args.title,content:args.content,modified:now+5,rev:n.rev+1})
      return n
    }
    return reject(method)
  }
  function extension(kind) {
    if (!['plugin','skill'].includes(kind)) reject('extension.kind')
    const id = 'fixture.' + kind
    const manifest = {schema:1,kind,id,name:'Fixture ' + kind,version:'1.0.0',minVersion:'0.3.0',
      description:'Esempio',license:'MIT',origin:'catalog',dependencies:[],sha256:'b'.repeat(64),
      ...(kind === 'plugin' ? {permissions:['text.transform'],operation:'checklist'} :
        {permissions:['chat.draft'],instructions:'Rivedi {{input}}'})}
    return {id,rev:1,enabled:true,modified:now,manifest,history:[]}
  }
  // This is the entire simulated service. Record the operation even when the
  // frontend catches errors. Never silently accept a new write, preview or send.
  function call(method,args) {
    if (args.project !== project && !(method === 'snapshot' && args.project === undefined)) reject('project')
    if(secondary && method.startsWith('storage.'))return secondary.handle(method,args)
    if(secondary && !['snapshot','system','remote.signal'].includes(method))reject(method)
    if(dailyTest&&method.startsWith('daily.'))return dailyCall(method,args)
    if(dailyTest&&!['snapshot','system','remote.signal','routine.list'].includes(method))reject(method)
    if(lightBasalt&&method==='managed.status'){
      if(args.chat!==state.chat||Object.keys(args).length!==2)reject(method)
      calls.push({method,project:args.project,chat:args.chat})
      return lightBasalt
    }
    if(lightLaunch&&!['snapshot','system','remote.signal'].includes(method))reject(method)
    if(coordinatorTest&&JSON.stringify(args).includes('draft-private-marker'))reject('coordinator text left the editor')
    if(organizeTest&&(method==='chat.delete'||method==='object.delete')){
      if(args.project!==state.project||!state.projects.some(item=>item.id===args.project&&!item.archived))reject('delete.project')
      const result=method==='chat.delete'?removeChat(args):removeAgent(args)
      calls.push({method,...args})
      return result
    }
    if (args.consent !== undefined) reject('consent')
    calls.push({method,id:args.id,scope:args.scope,kind:args.kind,project:args.project})
    if(notesTest&&method.startsWith('note.'))return fixtureNote(method,args)
    switch (method) {
      case 'snapshot': return state
      case 'system': {
        const sample=firstSample??(lightLaunch?{...system,at:Date.now()}:system)
        firstSample=undefined
        return sample
      }
      case 'remote.signal': return {running:false}
      case 'component.status': return components
      case 'generation.catalog': return {version:pins.version,flags:[],recipes}
      case 'generation.portable.status': return {state:'idle'}
      case 'comfypack.info': return pins
      case 'job.events': return []
      case 'extension.catalog':
      case 'extension.invalid': return []
      case 'extension.list': return [extension(args.kind)]
      case 'mcp.list': return mcp
      case 'routine.list':
        if (!args.id) return [{...recent,steps:recent.steps.map(row => ({...row,text:''}))}]
        return [recent,prior].filter(run => args.id === run.id)
      case 'preferences':
        if(!firstRun||args.key!=='intro'||args.value!==true)reject('preferences')
        state.intro=true
        return null
      case 'profile': {
        const mode = args.value?.mode
        if (!['simple','advanced'].includes(mode)) reject('profile.mode')
        if(args.value.wavePaused!==undefined){
          if(typeof args.value.wavePaused!=='boolean')reject('profile.wavePaused')
          state.profile.wavePaused=args.value.wavePaused
        }
        if(firstRun||homeComposition){
          const {locale,theme,accent,backdrop}=args.value
          if(!['en','fr','it','de','es'].includes(locale)||!themes.includes(theme))reject('language or theme')
          if(accent!==undefined&&!accents.includes(accent))reject('profile.accent')
          if(backdrop!==undefined&&!backdrops.includes(backdrop))reject('profile.backdrop')
          Object.assign(state.profile,args.value)
        }
        state.profile.mode = mode
        return null
      }
      case 'model.use':
        if (args.scope !== 'routine' || !models.some(model => model.id === args.id)) reject('model.scope')
        state.settings.model = args.id
        return null
      case 'chat.new':
        if (args.draft !== words.chat || state.chat !== ids.chat) reject('chat.draft')
        state.chat = ids.newChat
        state.chats.unshift({...state.chats[0],id:state.chat,draft:args.draft})
        return {id:state.chat}
      case 'draft':
        if (args.chat !== state.chat || state.chat !== ids.newChat) reject('draft.chat')
        return null
      default: reject(method)
    }
  }
  let counter = 0
  const callbacks = new Map()
  window.isTauri = true
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {unregisterListener:(_,id)=>callbacks.delete(id)}
  window.__TAURI_INTERNALS__ = {
    metadata:{currentWindow:{label:'main'},currentWebview:{windowLabel:'main',label:'main'}},
    callbacks,
    transformCallback(fn,once=false) {
      const id = ++counter
      callbacks.set(id,data=>{if(once) callbacks.delete(id); fn?.(data)})
      return id
    },
    unregisterCallback:id=>callbacks.delete(id),
    runCallback:(id,data)=>callbacks.get(id)?.(data),
    async invoke(command,payload={}) {
      switch (command) {
        case 'plugin:event|listen':
          if((secondary||dailyTest||lightLaunch||coordinatorTest) && payload.event==='carbon')carbonListener=payload.handler
          return payload.handler
        case 'plugin:event|unlisten':
        case 'plugin:webview|set_webview_zoom': return null
        case 'plugin:window|is_maximized':
        case 'plugin:window|is_fullscreen': return false
        case 'plugin:window|inner_size': return {width:innerWidth,height:innerHeight}
        case 'plugin:window|scale_factor': return 1
        case 'call':
          if(coordinatorTest&&payload.method==='chat.new'){
            if(releaseDraft)reject('duplicate chat.new')
            await new Promise(resolve=>{releaseDraft=resolve})
          }
          if(holdNextProfile && payload.method==='profile'){
            holdNextProfile=false
            await new Promise(resolve=>{releaseProfile=resolve})
          }
          return structuredClone(await call(payload.method,payload.args || {}))
        default: reject(command)
      }
    },
  }
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,calls,model:state.settings.model,api:!!state.connection?.active,mode:state.profile.mode,theme:state.profile.theme,
    accent:state.profile.accent??'default',backdrop:state.profile.backdrop??'interactive',
    chats:state.chats.map(({id,title,modified})=>({id,title,modified})),
    agents:state.objects.filter(item=>item.kind==='agent').map(({id,name,rev})=>({id,name,rev})),
    pendingProfile:!!releaseProfile,pendingDraft:!!releaseDraft,project:state.project,currentChat:state.chat,
    notesTest:notesTest?{pending:!!release,commits}:undefined,
    secondaryTest:secondary?.report(),
    launch:lightLaunch?{start:state.profile.start,automatic:state.update.auto,gpu:state.profile.gpuMonitor}:undefined,
  })})
}

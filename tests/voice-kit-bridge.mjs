// Serialized inside the isolated UI runner. No OS, browser audio or network operation is allowed.
export function voiceKitBridge({origin}){
 if(location.origin!==origin||window!==window.top)return
 const calls=[],faults=[],events=new Map(),callbacks=new Map()
 const reject=why=>{faults.push(why);throw Error('Rejected audio fixture operation')}
 const check=(ok,why)=>{if(!ok)reject(why)}
 const exact=(a,keys)=>Object.keys(a).sort().join(' ')===keys.split(' ').sort().join(' ')
 const id=(n,length=32)=>n.toString(16).padStart(length,'0')
 const project=id(100),chat=id(101),now=1735689600000,key='voice-kit'
 const codes=[key,'whisper','whisper-turbo','kokoro-lexicon','kokoro-if-sara','kokoro-im-nicola',
  'kokoro-af-heart','kokoro-am-michael','kokoro-ef-dora','kokoro-em-alex','kokoro-ff-siwis',
  'espeak-ng','python','numpy','omnivision','flatbuffers','protobuf','packaging']
 const items=[...codes,'whisper-tiny'].map((code,i)=>({
  code,component:'package',name:code,repo:'fixture',revision:i?'v1':'a'.repeat(40),
  bytes:1024,id:id(i+1,64),file:code+'.fixture',license:'test',source:'https://example.invalid/'+code,
  url:'https://example.invalid',origin:'vendor',format:i?'file':'ONNX',
 }))
 Object.assign(items.find(i=>i.code==='python'),{file:'embedded-123.zip',format:'ZIP'})
 const inv={items,stage:'',installed:{},packageIssues:{},groups:{[key]:codes,whisper:['whisper','whisper-tiny']}}
 const receipt=meta=>({meta,id:meta.id,state:'done',size:meta.bytes,done:meta.bytes,updated:now})
 const cached=['whisper','python','numpy','omnivision']
 const state={
  project,chat,settings:{model:'',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:8000,backend:'auto',
   temperature:.55,preset:'Bilanciato',instructions:''},
  profile:{id:id(102),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',zoom:100,
   density:'normal',start:'home',offline:false,energy:'balanced',theme:'dark',motion:false},
  paused:false,stopped:false,intro:false,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
  projects:[{id:project,name:'Fixture',space:'s',data:{},modified:now,archived:0,favorite:0}],
  spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
  chats:[{id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}],usage:0,
  messages:[],models:[],catalog:[],connection:null,objects:[],notes:[],assets:[],favorites:null,recent:null,
  jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:items.filter(i=>cached.includes(i.code)).map(receipt),portable:false,
 }
 const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:2e9,diskTotal:500e9,
  threadProfiles:{eco:1,balanced:2,performance:2},at:now,engine:null,engineAvailable:true,adapters:[]}
 let counter=0,permit='',queue=[],failure=false
 let manifest,visionEngine,local,releaseProfile
 let checks=0,componentReads=0,pendingTurbo,voiceBefore,voiceMode=''
 function refresh(){
  for(const [handler,event] of events)if(event==='carbon')
   callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
 }
 function command(name){
  if(name==='pause-personal'||name==='resume-personal'){
   check(permit==='profiles.open'&&!!releaseProfile&&state.paused===(name==='resume-personal'),
    'unexpected pause during profile lookup')
   state.paused=name==='pause-personal'
   refresh()
   return
  }
  if(name==='discard-personal'){
   // Keep the mock willing to open the profile until the UI has settled.
   // An incorrect late open would already have consumed this permission.
   check(permit==='profiles.open'&&!releaseProfile&&!state.paused&&calls.at(-1)==='profiles.list',
    'stale profile lookup not discarded')
   permit=''
   return
  }
  if(name==='release-personal'){
   check(permit==='profiles.open'&&!!releaseProfile&&!state.paused,'no pending profile check')
   releaseProfile()
   releaseProfile=undefined
   return
  }
  check(!permit&&!queue.length,'overlapping approvals')
  if(name==='turbo-only'){
   check(!voiceBefore&&!local&&!inv.whisperRepair&&inv.installed[key],'unexpected partial speech setup')
   voiceBefore={profile:state.profile,transfers:state.transfers,runtime:inv.installed[key]}
   state.profile={...state.profile,offline:true}
   state.transfers=state.transfers.filter(t=>['whisper','whisper-turbo'].includes(t.meta.code))
    .map(t=>({...t,updated:t.updated+1}))
   delete inv.installed[key]
  }else if(name==='defer-turbo'){
   check(voiceBefore&&!voiceMode&&!pendingTurbo,'unexpected voice lookup')
   voiceMode='defer'
   state.transfers.find(t=>t.meta.code==='whisper-turbo').updated++
  }else if(name==='other-profile'){
   check(voiceBefore&&pendingTurbo,'voice check did not start')
   state.profile={...state.profile,id:id(106)}
   voiceMode='other'
  }else if(name==='release-turbo'){
   check(voiceMode==='other'&&pendingTurbo,'expected old voice lookup')
   pendingTurbo()
   pendingTurbo=undefined
   return
  }else if(name==='reset-turbo'){
   check(voiceMode==='other'&&voiceBefore&&!pendingTurbo,'unexpected voice reset')
   state.profile=voiceBefore.profile
   state.transfers=voiceBefore.transfers
   inv.installed[key]=voiceBefore.runtime
   voiceBefore=undefined
   voiceMode=''
  }else if(['hidden-package-online','hidden-package-offline','hidden-package-cancelled'].includes(name)){
   const previous=state.transfers.find(t=>t.meta.code==='kokoro-if-sara')
   check(!local&&inv.installed[key]&&previous?.state==='done','missing installed voice fixture')
   const offline=name!=='hidden-package-online'
   const cancelled=name==='hidden-package-cancelled',status=cancelled?'cancelled':'error'
   const row={...previous,state:status,done:0,historyEntry:null,reason:'',updated:now+(cancelled?303:offline?302:301)}
   if(cancelled)inv.cancelledPackageChecks={[row.id]:row.updated}
   local={row,offline,status,transfers:state.transfers,wasOffline:state.profile.offline,before:calls.length}
   state.profile.offline=offline
   state.transfers=state.transfers.map(t=>t===previous?row:t)
  }else if(name==='allow-local-check'){
   check(local&&local.row.state===local.status&&calls.length===local.before,'unexpected local check approval')
   permit='download.recheck'
   return
  }else if(name==='reset-local-check'){
   check(local?.row.state==='done'&&local.row.done===local.row.size&&local.row.historyEntry===null&&
    state.profile.offline===local.offline&&calls.length===local.before+1&&calls.at(-1)==='download.recheck',
    'local check must finish once without reviving history or changing network policy')
   state.transfers=local.transfers
   state.profile.offline=local.wasOffline
   calls.length=local.before
   local=undefined
  }else if(name?.visionProfile){
   const mode=name.visionProfile
   check(['none','single','multiple','personal','restored','paused'].includes(mode),'unknown profile fixture')
   state.profile.name='Studio A'
   state.personalProfile=mode==='personal'
   state.personalCount=mode==='multiple'?2:mode==='none'?0:1
   state.restored=mode==='restored'
   state.paused=mode==='paused'
  }else if(name==='allow-picker'||name==='allow-personal'){
   check(!state.restored&&!state.paused&&!state.personalProfile&&
    state.personalCount===(name==='allow-personal'?1:2),'unexpected profile request')
   permit=name
   return
  }else if(name?.inspect){
   permit='vision.setupInfo'
   manifest={...name.inspect,profile:state.profile.id}
  }else if(name?.approve){
   permit='vision.setupQueue'
   visionEngine=name.approve
  }else if(name==='drift')state.transfers[0].updated++
  else if(name==='offline'||name==='online')state.profile.offline=name==='offline'
  else if(name==='import')permit='component.import'
  else if(name==='install'){
   check(!inv.installed[key],'already installed')
   permit='component.install'
   queue=codes.filter(code=>!cached.includes(code))
  }else if(name==='lose'){
   check(!!inv.installed[key],'missing runtime')
   // All seven original installation archives and one voice disappear.
   state.transfers=state.transfers.filter(t=>codes.slice(0,11).includes(t.meta.code)&&t.meta.code!=='kokoro-if-sara')
  }else if(name==='archive'){
   check(!state.transfers.some(t=>t.meta.code==='python'),'ZIP still cached')
   inv.installed.python={hash:'a'.repeat(64)}
   delete inv.installed[key]
   inv.voiceIssue='archive'
  }else if(name==='missing-cli'||name==='blocked-cli'){
   check(state.transfers.some(t=>t.meta.code==='whisper-turbo'),'Turbo unavailable')
   state.transfers=state.transfers.filter(t=>t.meta.code!=='whisper')
   inv.whisperRepair=name==='missing-cli'?'missing':'blocked'
  }else if(name==='restore-cli'){
   check(inv.whisperRepair==='missing'&&!state.profile.offline,'unexpected Whisper approval')
   permit='restore-cli'
   queue=['whisper']
  }else if(name==='fetch-zip'){
   check(inv.voiceIssue==='archive'&&!state.profile.offline,'unexpected ZIP approval')
   permit='fetch-zip'
   queue=['python']
  }else if(name==='restore-python'){
   check(inv.voiceIssue==='python','Python ZIP not ready')
   permit=name
  }else if(name==='blocked'||name==='script'){
   delete inv.installed[key]
   inv.voiceIssue=name
  }else if(name==='restore-script'){
   check(inv.voiceIssue==='script','wrong engine repair')
   permit='restore-script'
  }else if(['repair','reject','verify','reject-manual'].includes(name)){
   check(!!inv.installed[key],'no runtime to verify')
   permit='component.verify'
   failure=name==='reject'||name==='reject-manual'
   if(name==='repair'||name==='reject')queue=['kokoro-if-sara']
  }else reject('unknown fixture command')
  refresh()
 }
 function call(method,a){
  if(method==='snapshot')return state
  if(method==='system')return {...system,at:Date.now()}
  if(method==='remote.signal')return {running:false,expires:null,pending:0}
  check(a.project===project&&a.chat===chat,'wrong scope')
  if(local&&method!=='component.status'){
   const {row,offline}=local
   check(method==='download.recheck'&&permit===method&&exact(a,'profile project chat id updated consent')&&
    a.profile===state.profile.id&&a.id===row.id&&a.updated===row.updated&&a.consent===true&&
    row.state===local.status&&row.done===0&&row.historyEntry===null&&state.profile.offline===offline&&
    !state.stopped&&!state.paused&&!queue.length,'unapproved action during local package check')
   permit=''
   calls.push(method)
   delete inv.cancelledPackageChecks
   Object.assign(row,{state:'done',done:row.size,updated:row.updated+1,reason:'Copia verificata'})
   return {id:row.id}
  }
  if(method==='profile'){
   check(!state.intro&&a.value?.id===state.profile.id&&a.value.locale==='en'&&a.value.offline===false,'unexpected profile write')
   state.profile={...a.value}
   return null
  }
  if(method==='preferences'){
   check(!state.intro&&a.key==='intro'&&a.value===true,'unexpected preference')
   state.intro=true
   return null
  }
  if(method==='component.status'){
   check(exact(a,'project chat'),'unexpected inventory parameters')
   componentReads++
   return inv
  }
  if(method==='voice.inventory'){
   check(exact(a,'project chat'),'unexpected speech inventory parameters')
   checks++
   const installed=code=>state.transfers.some(t=>t.meta.code===code&&t.state==='done')
   const turbo={id:'whisper-turbo:en',name:'Whisper Turbo',lang:'en',mode:'dictation',recommended:true}
   const usable=installed('whisper')&&installed('whisper-turbo')&&!inv.whisperRepair
   // The other profile has the same receipts, but no matching recognizer.
   const engines=voiceMode==='other'?[{...turbo,mode:'voice'},{...turbo,id:'whisper-turbo:it',lang:'it'}]:usable?[turbo]:[]
   if (usable && inv.installed[key] && voiceMode==='') {
    engines.push({id:'kokoro:af_heart',name:'Kokoro fixture',lang:'en',mode:'voice',recommended:true})
   }
   const result={engines,whisper:voiceMode==='other',whisperRepair:inv.whisperRepair}
   if(voiceMode==='defer'){
    check(usable&&!pendingTurbo,'duplicate or premature Turbo check')
    return new Promise(resolve=>{pendingTurbo=()=>resolve(result)})
   }
   return result
  }
  if(method==='profiles.list'){
   check(exact(a,'project chat')&&!state.restored&&!state.paused&&!state.stopped&&
    (permit==='allow-picker'||permit==='allow-personal'),'unexpected profile lookup')
   const direct=permit==='allow-personal'
   permit=direct?'profiles.open':''
   calls.push(method)
   const choices=[{current:true,personal:false,key:id(201,64),startup:true},
    {current:false,personal:true,key:id(202,64)}]
   if(!direct)return [...choices,{current:false,personal:true,key:id(203,64)}]
   // Keep the list pending until the scenario inspects both buttons.
   return new Promise(resolve=>{releaseProfile=()=>resolve(choices)})
  }
  if(method==='profiles.open'){
   check(permit===method&&!releaseProfile&&exact(a,'project chat key consent')&&a.consent===true&&
    a.key===id(202,64)&&state.personalCount===1&&!state.restored&&!state.paused&&!state.stopped,
    'unapproved profile change')
   permit=''
   calls.push(method)
   // Simulate a separate window. The current snapshot must remain unchanged.
   return null
  }
  if(method==='vision.setupInfo'){
   check(exact(a,'project chat')&&permit===method,'automatic or unscoped vision check')
   permit=''
   calls.push(method)
   return manifest
  }
  if(method==='vision.setupQueue'){
   check(exact(a,'project chat profile engine revision ticket files bytes consent accepted')&&
    permit===method&&a.profile===state.profile.id&&a.engine===visionEngine&&a.accepted===true&&
    a.consent===true&&!state.profile.offline&&!state.paused&&!state.stopped,'vision approval scope')
   const group=manifest.groups.find(row=>row.engine===a.engine)
   const listed=group.files.filter(item=>item.state==='missing')
   check(listed.length&&group.ticket&&a.ticket===group.ticket&&a.revision===group.revision&&
    JSON.stringify(a.files)===JSON.stringify(listed.map(item=>item.id))&&
    a.bytes===listed.reduce((sum,item)=>sum+item.bytes,0)&&a.bytes+32*1024**2<=system.diskFree,'vision approval content')
   permit=''
   calls.push(method+':'+a.engine+':'+a.bytes)
   manifest=undefined
   return {queued:listed.length}
  }
  if(method==='download.start'){
   const pin=items.find(i=>i.id===a.id)
   check(exact(a,'project chat id consent')&&a.consent===true&&!state.profile.offline&&pin&&
    queue.length&&pin.code===queue[0]&&!state.transfers.some(t=>t.id===pin.id),'unapproved download')
   if(pin.code==='whisper'){
    check(permit==='restore-cli'&&inv.whisperRepair==='missing'&&queue.length===1,'unexpected Whisper download')
    delete inv.whisperRepair
    permit=''
   }
   if(pin.code==='python'){
    check(permit==='fetch-zip'&&inv.voiceIssue==='archive'&&queue.length===1,'unexpected Python download')
    inv.voiceIssue='python'
    permit=''
   }
   calls.push(queue.shift())
   state.transfers.push(receipt(pin))
   return {id:pin.id}
  }
  if(method==='component.install'&&a.repair){
   check(exact(a,'project chat code consent repair')&&a.consent===true&&a.code===key&&
    ['python','script'].includes(a.repair)&&inv.voiceIssue===a.repair&&permit==='restore-'+a.repair&&
    state.profile.offline&&!queue.length,'unapproved engine repair')
   calls.push(permit)
   permit=''
   delete inv.voiceIssue
   inv.installed[key]={version:items[0].revision,hash:'f'.repeat(64)}
   return 'File del motore vocale ripristinato.'
  }
  if(method==='component.import'||method==='component.install'||method==='component.verify'){
   check(exact(a,'project chat code consent')&&a.consent===true&&a.code===key&&permit===method&&!queue.length,'unapproved component action')
   permit=''
   calls.push(method)
   if(method==='component.import')return null
   const expected=method==='component.install'?codes:codes.slice(0,11)
   check(expected.every(code=>state.transfers.some(t=>t.meta.code===code)),'missing audio files')
   if(method==='component.install'){
    inv.installed[key]={version:items[0].revision,hash:'f'.repeat(64)}
    return inv.installed[key]
   }
   return failure?'invalid receipt':'CarbonVoice-1 verificato. Nessun modello avviato.'
  }
  reject('unexpected method '+method)
 }
 addEventListener('securitypolicyviolation',event=>faults.push('CSP '+event.violatedDirective))
 const blocked=()=>reject('media access')
 Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:blocked,getDisplayMedia:blocked,enumerateDevices:blocked}})
 window.isTauri=true
 window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:(_,handler)=>callbacks.delete(handler)}
 window.__TAURI_INTERNALS__={
  metadata:{currentWindow:{label:'main'},currentWebview:{windowLabel:'main',label:'main'}},
  callbacks,
  transformCallback(fn,once=false){
   const handler=++counter
   callbacks.set(handler,value=>{if(once)callbacks.delete(handler);fn?.(value)})
   return handler
  },
  unregisterCallback:handler=>callbacks.delete(handler),
  runCallback:(handler,value)=>callbacks.get(handler)?.(value),
  async invoke(op,payload={}){
   switch(op){
    case 'plugin:event|listen':events.set(payload.handler,payload.event);return payload.handler
    case 'plugin:event|unlisten':events.delete(payload.eventId);return null
    case 'plugin:webview|set_webview_zoom':return null
    case 'plugin:window|is_maximized':
    case 'plugin:window|is_fullscreen':return false
    case 'plugin:window|inner_size':return {width:innerWidth,height:innerHeight}
    case 'plugin:window|scale_factor':return 1
    case 'call':{
     const value=call(payload.method,payload.args||{})
     return structuredClone(value instanceof Promise?await value:value)
    }
    default:reject('unexpected platform command '+op)
   }
  },
 }
 Object.defineProperty(window,'__voiceKitCommand',{value:command})
 Object.defineProperty(window,'__voiceKitChecks',{value:()=>({checks,componentReads,pending:!!pendingTurbo})})
 Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,calls,permit,queue})})
}

// In-memory fixture for the isolated --engineguide scenario. No local endpoints,
// installed software, files, service discovery, credentials or hardware are used.
export function engineguideBridge({origin,fixture:f}) {
  if(location.origin!==origin || window!==window.top)return
  const faults=[],changes=[],events=new Map(),callbacks=new Map()
  const reject=reason=>{faults.push(reason);throw Error('Rejected mock operation')}
  const check=(ok,message)=>{if(!ok)reject(message)}
  const exact=(obj,keys)=>Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(101),chat=id(102),now=1735689600000
  const model={id:'a'.repeat(64),repo:'test/internal',name:'Internal GGUF',file:'local.gguf',revision:'a'.repeat(40),
    format:'Q4',context:8192,license:'Fixture',bytes:1000,verified:false}
  const pin=(engine,key,format)=>({id:key.repeat(64),repo:'test/app',origin:'vendor',code:engine.toLowerCase(),
    name:engine+' fixture',file:'app.'+format.toLowerCase(),format,revision:engine==='Basalt'?'v0.12.0':'fixture-1',bytes:1234,
    source:'https://example.invalid/app',url:'https://example.invalid/license',license:'Fixture',component:'package'})
  const support=['python','numpy','psutil','pyyaml','pillow','jinja2','markupsafe','colorama','pypdf','regex',
    'tqdm','attrs','jsonschema','jsonschema-specifications','referencing','rpds-py','basalt-cuda','basalt-ffmpeg'].map((code,i)=>({
    ...pin('Support '+i,'e','ZIP'),id:(i+2000).toString(16).padStart(64,'0'),file:'dependency-'+i+'.zip',
    code,component:code==='basalt-cuda'?'cuda':'package',name:code==='basalt-cuda'?'CUDA libraries':i<11?'Library '+i:code,
  }))
  const items=[pin('Basalt','b','ZIP'),{...pin('Strata','c','EXE'),file:'Strata-fixture-windows-x64-setup.exe'},...support]
  const bundle=[items[0],...support]
  const inventory={items,groups:{basalt:bundle.map(m=>m.code),strata:['strata']},stage:'',installed:{}}
  const optional=['ubuntu','noca','cosign','ffmpeg'].map((code,i)=>({...pin(code,'f','ZIP'),
    id:(3000+i).toString(16).padStart(64,'0'),file:code+'.zip'}))
  const torch=['python','filelock','typing-extensions','setuptools','sympy','networkx',
    'jinja2','fsspec','mpmath','markupsafe','torch-cpu'].map((code,i)=>support.find(p=>p.code===code)||
      {...pin(code,'f','WHL'),id:(5000+i).toString(16).padStart(64,'0'),file:code+'.whl'})
  const neededTorch=[torch[1],torch.at(-1)]
  const visionFiles=['omnivision','flatbuffers','protobuf','packaging'].map((code,i)=>({...pin(code,'f','WHL'),
    id:(4000+i).toString(16).padStart(64,'0'),file:code+'.whl',revision:i?'fixture':'1.32.0'}))
  const vision=[visionFiles[0],support[0],support[1],...visionFiles.slice(1)]
  const visionReads=new Set()
  const memory={...pin('recall-e5','f','GGUF'),id:'1'.repeat(64),name:'Memory fixture'}
  const windowsLinks={
    'copy-vc':'https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist',
    'copy-webview':'https://developer.microsoft.com/microsoft-edge/webview2/',
  }
  const linux={host:{file:true,wsl:true,compute:true,hypervisor:true,ready:false,pending:true},
    record:{},registered:false,owned:false,session:false,live:{phase:'idle'},image:'e'.repeat(12),version:'test'}
  const transfer=(meta,state='done')=>({id:meta.id,state,done:state==='done'?meta.bytes:2,
    size:meta.bytes,updated:now,reason:'',meta})
  const data=f.files.map(([name,container,file,status],i)=>transfer({
    ...model,id:(i+200).toString(16).padStart(64,'0'),name,repo:'test/weights',container,
    file,format:container,origin:'hf',external:true},status))
  const registered={...model,origin:'hf',container:'GGUF',external:false,blocked:''}
  const orphan={...registered,id:'e'.repeat(64),name:'Unregistered GGUF',file:'stale.gguf'}
  const state={
    project,chat,profile:{id:id(103),name:'Fixture',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'hub',offline:true,energy:'balanced',theme:'dark',motion:false},
    settings:{model:'',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Test project',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[{id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}],
    usage:0,models:[{...model,source:'Fixture',installed:now,tested:0,architecture:'test'}],catalog:[model],connection:null,objects:[],notes:[],assets:[],messages:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],portable:false,
    transfers:[...data,transfer(items[0]),transfer(registered),transfer(orphan)],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:0,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const session={id:id(301),cloud:false,engine:'Strata',model:f.alias,port:f.port,
    tested:now,authenticated:false,active:false,pending:false,latency:12}
  let counter=0,permit='',locationState='primary',expectedFiles=[],runtimeModel=false,pendingCheck,startup
  let inventoryReads=0
  // Only --basalt-progress holds a launch open. Measurements are returned
  // by the ordinary system sampler, never pushed via a refresh event.
  const phases={
    'sample-runtime':{phase:'runtime',elapsedMs:2400},
    'sample-model':{phase:'model',elapsedMs:65001,done:19.5e9,total:59e9},
    'sample-loading':{phase:'loading',elapsedMs:72000},
    'sample-connecting':{phase:'connecting',elapsedMs:81000},
  }
  function sample(){
    if(startup)startup.samples++
    return {...system,at:Date.now()}
  }
  function refresh(){
    check(events.size>0,'missing refresh listener')
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  const installerErrors=new Map([
    ['allow-installer-error','Il file non corrisponde all’installer ufficiale. Non eseguirlo. Controlla il pacchetto in Componenti.'],
    ['allow-installer-missing','Download assente'],
    ['allow-installer-explorer','Esplora file non disponibile'],
    ['allow-installer-stop','Importazione interrotta'],
  ])
  function command(name){
    if(startup&&Object.hasOwn(phases,name)){
      check(startup.state==='starting','no start in progress')
      system.managedStartup=phases[name]
      startup.stalled=false
      for(const resolve of startup.waiting.splice(0))resolve(sample())
      return
    }
    if(installerErrors.has(name)){
      check(!permit,'unused approval')
      permit=name
      return
    }
    switch(name){
      case 'startup-fixture':
        check(!startup&&!state.managedInstalled&&!permit,'unexpected startup fixture')
        startup={samples:0,reads:0,state:'idle',waiting:[]}
        state.managedInstalled=true
        runtimeModel=true
        system.managedStartup={phase:'model',elapsedMs:90000,done:58e9,total:59e9}
        break
      case 'allow-startup-start':case 'allow-startup-stop':
        check(startup&&!permit,'unexpected startup approval')
        if(name==='allow-startup-start')delete system.managedStartup
        permit=name
        return
      case 'stall-samples':
        check(startup?.state==='starting','not starting')
        startup.stalled=true
        return
      case 'release-startup-stop':
        check(startup?.state==='stopping'&&startup.stop&&startup.start&&!permit,'missing stop or start')
        // Both replies arrive before the child exits. Even a refresh at
        // this point still sees managedBusy and must keep Start disabled.
        check(state.managedBusy,'worker must still be busy')
        startup.stop({...startup.status,state:'stopping'})
        startup.start({...startup.status,state:'starting'})
        startup.stop=startup.start=undefined
        return
      case 'startup-worker-exited':case 'startup-worker-cancelled':
        check(startup?.state==='stopping'&&!startup.stop&&!startup.start&&state.managedBusy,'not stopping')
        startup.state=name==='startup-worker-exited'?'idle':'error'
        state.managedBusy=false
        // No event. Only the next managed.status can observe the exit.
        return
      case 'torch-fixture':
        check(!permit&&!inventory.groups['torch-cpu'],'unexpected group initialization')
        inventory.groups['torch-cpu']=torch.map(p=>p.code)
        for(const pin of torch){
          if(!inventory.items.includes(pin))inventory.items.push(pin)
          delete inventory.packageIssues[pin.id]
          if(!neededTorch.includes(pin)&&!state.transfers.some(t=>t.id===pin.id))state.transfers.push(transfer(pin))
        }
        break
      case 'allow-torch':case 'allow-torch-retry':
        check(!permit&&!expectedFiles.length,'unconsumed group approval')
        permit=name
        expectedFiles=name==='allow-torch'?[...neededTorch]:neededTorch.slice(1)
        return
      case 'show-torch':
        check(permit==='pause-first','unexpected partial group')
        break
      case 'allow-torch-file':
        check(!permit,'unused file approval')
        permit=name
        return
      case 'optional-components':
        check(!permit&&!inventory.groups.noca,'unexpected component initialization')
        system.diskFree=90e9
        state.profile.offline=false
        inventory.items.push(...optional,memory,...visionFiles)
        inventory.groups.noca=['ubuntu','noca','cosign']
        inventory.groups.ffmpeg=['ffmpeg']
        inventory.groups['recall-e5']=['recall-e5']
        inventory.groups.omnivision=vision.map(m=>m.code)
        // Python and NumPy are available again. Keep their existing receipts,
        // including the case where a user has cleared the visible history.
        for(const pin of support.slice(0,2))delete inventory.packageIssues[pin.id]
        state.transfers.push(transfer(optional[0]),transfer(memory))
        break
      case 'allow-vision':case 'allow-vision-verify':case 'allow-vision-open':
        check(!permit&&!expectedFiles.length,'unconsumed vision approval')
        permit=name
        if(name==='allow-vision')expectedFiles=[...visionFiles]
        return
      case 'legacy-vision':
        check(!permit&&inventory.installed.omnivision?.version==='1.32.0','unexpected vision receipt')
        inventory.installed.omnivision={hash:'9'.repeat(64)}
        break
      case 'copy-vc':case 'copy-webview':case 'recall.status':
        check(!permit,'unused approval')
        permit=name
        return
      case 'active-note':
        check(!permit&&!state.notes.length&&!state.connection,'unexpected project or connection')
        state.notes=[{id:id(701),title:'Fixture note',kind:'note',modified:now,rev:1,excluded:0,archived:0,excerpt:'Synthetic'}]
        state.chats[0].draft='Test question'
        state.settings.model=registered.id
        break
      case 'windows-ready':linux.host.pending=false;linux.host.ready=true;break
      case 'open-desktops':case 'check-desktops':
        check(!permit&&linux.live.agent===true&&!linux.live.desktops,'unexpected desktop check')
        permit=name
        return
      case 'live-desktop':
        check(!permit&&linux.live.agent===true,'unexpected desktop simulation')
        linux.live.desktops=true
        break
      case 'borrowed-profile':
        check(!permit&&linux.live.desktops===true,'missing desktop simulation')
        linux.live.desktops=false
        linux.live.basalt={connected:true,model:'fixture',port:8000,borrow:true}
        Object.assign(linux.record,{port:8090,planning:'fixture',general:'fixture'})
        break
      case 'allow-tool':case 'allow-tool-cancel':case 'allow-noca-setup':case 'allow-noca-start':case 'allow-noca-both':
        check(!permit&&!expectedFiles.length,'unconsumed setup approval')
        permit=name
        expectedFiles=name==='allow-noca-setup'?optional.slice(1,3):name.startsWith('allow-noca-')?[]:[optional[3]]
        return
      case 'finish-tool':{
        const index=state.transfers.findIndex(t=>t.id===optional[3].id)
        check(permit==='install-tool'&&index>=0&&state.transfers[index].state==='queued','unexpected completion')
        state.transfers[index]=transfer(optional[3])
        break
      }
      case 'sleep-noca':
        check(!permit&&linux.live.phase==='open'&&linux.record.gateway,'NOCA is not installed')
        linux.owned=false;linux.session=false;linux.live.phase='idle'
        state.transfers=state.transfers.filter(t=>!optional.some(p=>p.id===t.id))
        break
      case 'reset-basalt':
        check(!permit&&!state.managedInstalled,'unexpected Basalt state')
        system.diskFree=90e9
        state.transfers=state.transfers.filter(t=>!bundle.some(m=>m.id===t.id))
        break
      case 'restore-runtime-folder':
        check(!startup&&!state.managedInstalled&&!permit&&!inventory.installed.basalt,'unexpected manual restore')
        inventory.installed.basalt={version:'0.12.0',name:'Basalt',hash:'d'.repeat(64),at:now}
        inventory.packageIssues=Object.fromEntries(bundle.map(m=>[m.id,{kind:'missing',updated:now}]))
        state.managedInstalled=true
        runtimeModel=true
        // The user returned the folder while Components was open. No event.
        return
      case 'runtime-failed':
        check(!permit&&state.managedInstalled&&!state.connection,'unexpected Basalt failure')
        runtimeModel=true
        state.settings.model=registered.id
        inventory.basaltIssue='damaged'
        break
      case 'runtime-restored':
        check(!permit&&!inventory.basaltIssue&&!state.connection&&state.settings.model===registered.id,
          'repair must preserve the project GGUF and never start the service')
        state.settings.model=''
        runtimeModel=false
        break
      case 'runtime-incomplete':
        check(!permit&&state.managedInstalled&&!inventory.basaltIssue,'missing verified runtime')
        // A manual file move does not emit a snapshot event. The UI will
        // first learn about the change from an inventory refresh.
        state.managedInstalled=false
        delete inventory.installed.basalt
        inventory.basaltIssue='incomplete'
        return
      case 'runtime-removed':
        check(!permit&&inventory.basaltIssue==='incomplete','expected an incomplete runtime')
        delete inventory.basaltIssue
        return
      case 'delay-inventory':
        check(!permit&&!pendingCheck,'inventory already pending')
        permit='slow-postcheck'
        return
      case 'inventory-working':case 'inventory-done':
        check(!permit&&!pendingCheck,'unexpected operation')
        inventory.stage=name==='inventory-working'?'Fixture extraction':''
        return
      case 'release-runtime-check':
        check(pendingCheck&&!permit,'missing pending inventory check')
        pendingCheck()
        pendingCheck=undefined
        return
      case 'shared-cuda':case 'wrong-cuda':{
        const cuda={...support.find(p=>p.code==='basalt-cuda')}
        delete cuda.code
        if(name==='wrong-cuda')cuda.revision='other-version'
        state.transfers=state.transfers.filter(t=>t.id!==cuda.id)
        state.transfers.push({...transfer(cuda),historyEntry:null})
        break
      }
      case 'shared-library':
        state.transfers.push({...transfer(support[1]),historyEntry:null})
        break
      case 'delay-runtime-check':case 'allow-runtime-error':case 'allow-runtime-repair':
      case 'allow-runtime-deferred-repair':
      case 'allow-runtime-changed':case 'allow-runtime-unresolved':
      case 'allow-runtime-paused-check':case 'allow-runtime-paused-repair':
      case 'allow-runtime-slow':case 'allow-runtime-offline-read':case 'allow-runtime-incomplete':
      case 'allow-components-folder':
      case 'allow-zip-import':case 'allow-runtime-install':case 'allow-runtime-verify':case 'allow-runtime-folder':
        check(!permit,'unused approval')
        permit=name
        return
      case 'allow-archive':case 'allow-dependencies':
        check(!permit&&!expectedFiles.length,'unconsumed selection')
        permit=name
        expectedFiles=name==='allow-archive'?[items[0]]:support.filter(p=>p.component!=='cuda'&&p!==support[1])
        return
      case 'offline':state.profile.offline=true;break
      case 'strata-archive':
        check(!state.transfers.some(t=>t.id===items[1].id),'duplicate Strata installer')
        state.transfers.push({...transfer(items[1]),historyEntry:33})
        break
      case 'allow-installer':
        check(!permit,'unused approval')
        permit=name
        return
      case 'allow-file':case 'allow-original':
        check(!permit,'unused folder approval')
        permit=name==='allow-file'?'download.folder':'open.folder'
        return
      case 'moved':case 'missing':
        locationState=name
        break
      case 'allow-test':case 'allow-use':case 'allow-disable':
        check(!permit,'unused approval')
        permit='connection.'+name.slice(6)
        return
      case 'dual':case 'intel':case 'no-compute':
        system.adapters=f[name].map(([vendor,label,compute],index)=>({vendor,name:label,compute,index,
          dedicated:8e9,shared:2e9}))
        break
      case 'online':state.profile.offline=false;break
      case 'pause':state.paused=true;break
      case 'stop':state.stopped=true;state.paused=false;break
      case 'resume':state.paused=false;state.stopped=false;break
      case 'other-session':
        check(state.connection?.active,'no active session to replace')
        state.connection={...state.connection,id:id(302)}
        break
      case 'cloud':
        check(!state.connection,'unexpected old service')
        state.connection={...session,id:id(303),cloud:true,host:'https://example.invalid',port:0,active:true,
          engine:'Anthropic',model:'fixture-api',models:['fixture-api']}
        break
      case 'it':case 'fr':case 'en':case 'de':case 'es':
        state.profile.locale=name
        state.profile.theme=name==='en'?'dark':'light'
        break
      default:reject('invalid simulation')
    }
    refresh()
  }
  function call(method,a){
    if(method==='snapshot')return state
    if(method==='system')return startup?.stalled?new Promise(resolve=>startup.waiting.push(resolve)):sample()
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(a.project===project&&a.chat===chat,'wrong scope')
    if(method==='component.status'){
      check(exact(a,'project chat'),'unexpected inventory parameters')
      inventoryReads++
      if(permit==='lost-postcheck'){
        permit=''
        throw Error('Synthetic inventory unavailable')
      }
      if(permit==='delay-runtime-check'||permit==='slow-postcheck'){
        check((permit==='slow-postcheck'||inventory.basaltIssue==='cache')&&!pendingCheck,'unexpected delayed check')
        const held=structuredClone(inventory)
        permit=''
        return new Promise(resolve=>{pendingCheck=()=>resolve(held)})
      }
      if(permit==='allow-runtime-changed'){
        check(inventory.basaltIssue==='cache','expected a reviewed repair')
        inventory.basaltIssue='damaged'
        permit=''
      }
      return inventory
    }
    if(method==='desktop.inventory'||method==='vision.inventory'){
      check(permit==='allow-vision-open'&&inventory.installed.omnivision&&exact(a,'project chat')&&
        !visionReads.has(method),'unexpected desktop or vision access')
      visionReads.add(method)
      if(visionReads.size===2){permit='';changes.push('vision-open')}
      if(method==='desktop.inventory')return {edge:160,pixels:12800,languages:['en-US']}
      return {engines:['qwen','omni'].map(id=>({id,ready:true,edge:160,pixels:12800}))}
    }
    if(method==='recall.status'){
      check(permit===method&&exact(a,'project chat')&&!state.connection&&state.notes.length===1,
        'unexpected memory access or duplicate request')
      permit=''
      changes.push(method)
      return {ready:true,item:memory,index:{eligible:1,complete:0,passages:0,covered:0,bytes:480,
        revision:'2'.repeat(64),expires:null}}
    }
    if(method==='noca.status'){
      check(inventory.groups.noca&&exact(a,'project chat'),'unexpected NOCA check')
      return linux
    }
    if(method==='noca.setup'||method==='noca.start'){
      const setup=method==='noca.setup'
      const both=permit==='allow-noca-both'&&!setup
      check((both||permit===(setup?'install-noca':'allow-noca-start'))&&exact(a,'project chat consent')&&a.consent===true&&
        linux.host.ready&&!linux.host.pending&&!linux.owned&&!state.profile.offline&&!state.stopped&&!state.paused&&
        !expectedFiles.length,'unexpected NOCA start, host or consent')
      if(setup)check(!linux.registered&&optional.slice(0,3).every(m=>state.transfers.some(t=>
        t.id===m.id&&t.state==='done')),'missing NOCA dependency')
      else check(linux.registered&&linux.record.gateway&&!state.transfers.some(t=>t.id===optional[0].id),
        'NOCA must start without reinstalling its source archives')
      linux.owned=true;linux.session=true;linux.registered=true;linux.live.phase='open';linux.record.gateway=now
      permit=both?'before-desktops':'';changes.push(method)
      return linux.record
    }
    if(method==='noca.screens.status'||method==='noca.screens.prepare'||method==='noca.agent'){
      check(linux.owned&&linux.session&&linux.live.phase==='open'&&linux.record.gateway===now&&
        !state.paused&&!state.stopped&&!state.profile.offline,'invalid NOCA session')
      if(permit==='open-desktops'||permit==='check-desktops'){
        check(method==='noca.screens.status'&&exact(a,'project chat'),'unexpected desktop write')
        changes.push(permit)
        permit=''
        return {available:true,installed:true,busy:false,running:[]}
      }
      if(method==='noca.agent'){
        check(permit==='verify-agent'&&exact(a,'project chat consent imageConsent')&&
          a.consent===true&&a.imageConsent===true,'unapproved agent or missing image consent')
        permit=''
        linux.record.agent=now+1
        linux.live.agent=true
        changes.push(method)
        return linux.record
      }
      const prepare=method==='noca.screens.prepare'
      const before=permit==='before-desktops'
      if(prepare)check(permit==='prepare'&&exact(a,'project chat consent')&&a.consent===true,'unapproved desktop preparation')
      else check((before||permit==='verify-desktops')&&exact(a,'project chat'),'unexpected desktop status')
      permit=before?'prepare':prepare?'verify-desktops':'verify-agent'
      changes.push(method)
      return {available:true,installed:!before,busy:false,running:[]}
    }
    if(method==='download.start'&&['allow-torch','allow-torch-retry'].includes(permit)){
      const file=expectedFiles.shift(),retry=permit==='allow-torch-retry'
      const old=state.transfers.find(t=>t.id===a.id)
      check(file&&file.id===a.id&&exact(a,'project chat id consent')&&a.consent===true&&!state.profile.offline&&
        !state.paused&&!state.stopped&&(retry?old?.state==='paused'&&old.done===2:!old),
        'unexpected group file or replay of an old approval')
      if(retry)Object.assign(old,transfer(file),{updated:now+8})
      else state.transfers.push(transfer(file,'queued'))
      if(!expectedFiles.length){
        changes.push(permit)
        permit=retry?'install-torch':'pause-first'
      }
      return {id:file.id}
    }
    if(method==='download.pause'&&['pause-first','pause-rest'].includes(permit)){
      const first=permit==='pause-first'
      const t=state.transfers.find(row=>row.id===a.id)
      check(t?.state==='queued'&&a.id===neededTorch[first?0:1].id&&exact(a,'project chat id'),
        'a pause may affect only the two queued files')
      t.state='paused';t.updated=now+1
      changes.push(permit)
      permit=first?'pause-rest':''
      return null
    }
    if(method==='download.resume'&&permit==='allow-torch-file'){
      const t=state.transfers.find(row=>row.id===a.id)
      check(t?.state==='paused'&&a.id===neededTorch[0].id&&exact(a,'project chat id consent')&&a.consent===true,
        'only the requested file may resume')
      Object.assign(t,transfer(neededTorch[0]),{updated:now+5,historyEntry:91})
      changes.push(permit);permit=''
      return {id:t.id}
    }
    if(method==='component.install'&&a.code==='torch-cpu'){
      check(permit==='install-torch'&&exact(a,'project chat code consent')&&a.consent===true&&
        !state.stopped&&!state.paused&&torch.every(p=>state.transfers.some(t=>t.id===p.id&&t.state==='done')),
        'automatic group install without repeat consent or a missing dependency')
      inventory.installed['torch-cpu']={result:'PyTorch test',hash:'7'.repeat(64),at:now+9}
      changes.push(permit);permit=''
      return inventory.installed['torch-cpu']
    }
    if(method==='download.pause'){
      const t=state.transfers.find(t=>t.id===a.id)
      check(permit==='stop-tool'&&a.id===optional[3].id&&t?.state==='queued'&&exact(a,'project chat id'),
        'only the owned package can be paused')
      t.state='paused';t.updated=now+1
      permit='';changes.push('stop-tool')
      return null
    }
    if(method==='component.install'&&a.code==='ffmpeg'){
      check(permit==='install-tool'&&exact(a,'project chat code consent')&&a.consent===true&&
        state.transfers.some(t=>t.id===optional[3].id&&t.state==='done')&&!state.paused&&!state.stopped,
        'tool installed before its verified download')
      inventory.installed.ffmpeg={result:'ffmpeg test',hash:'5'.repeat(64),at:now}
      permit='';changes.push('install-tool')
      return inventory.installed.ffmpeg
    }
    if(method==='component.import'){
      check(permit==='allow-zip-import'&&exact(a,'project chat code consent onlyArchive')&&a.code==='basalt'&&
        a.onlyArchive===true&&a.consent===true&&state.profile.offline,'expected a local Basalt ZIP import only')
      permit=''
      changes.push('cancel ZIP import')
      return null
    }
    if(method==='download.start'){
      const file=expectedFiles.shift()
      if(['allow-tool','allow-tool-cancel','allow-noca-setup'].includes(permit)){
        const noca=permit==='allow-noca-setup'
        const old=state.transfers.find(t=>t.id===a.id)
        check(file&&file.id===a.id&&exact(a,'project chat id consent')&&a.consent===true&&!state.profile.offline&&
          !state.paused&&!state.stopped&&(permit==='allow-tool'?old?.state==='paused':!old),
          'unexpected setup dependency, approval, duplicate or wrong order')
        state.transfers=state.transfers.filter(t=>t.id!==a.id)
        state.transfers.push(transfer(file,noca?'done':'queued'))
        if(!expectedFiles.length)permit=noca?'install-noca':permit==='allow-tool'?'install-tool':'stop-tool'
        return {id:file.id}
      }
      check(['allow-archive','allow-dependencies','allow-vision'].includes(permit)&&file&&a.id===file.id&&
        exact(a,'project chat id consent')&&a.consent===true&&!state.profile.offline&&!state.paused&&!state.stopped&&
        !state.transfers.some(t=>t.id===file.id),'unexpected dependency, order or repeated file')
      state.transfers.push(transfer(file))
      if(!expectedFiles.length){
        // A global pause at the last receipt revokes the install stage.
        if(permit==='allow-dependencies')state.paused=true
        changes.push(permit);permit=permit==='allow-vision'?'install-vision':''
      }
      return {id:file.id}
    }
    if(method==='component.folder'){
      const folder=permit==='allow-runtime-folder'&&state.managedInstalled&&inventory.installed.basalt||
        permit==='allow-components-folder'&&inventory.basaltIssue==='incomplete'
      check(folder&&
        exact(a,'project chat code consent')&&a.code==='basalt'&&a.consent===true&&!state.paused&&!state.stopped,
        'expected an explicit request for the installed Basalt folder without a path')
      changes.push(permit)
      permit=''
      return null
    }
    if(method==='component.install'||method==='component.verify'){
      const install=method==='component.install'
      if(a.code==='omnivision'){
        check(permit===(install?'install-vision':'allow-vision-verify')&&exact(a,'project chat code consent')&&
          a.consent===true&&!state.paused&&!state.stopped,'incorrect OmniVision action or scope')
        changes.push(permit)
        permit=''
        if(install){
          check(!inventory.installed.omnivision&&vision.every(m=>!inventory.packageIssues[m.id]&&
            state.transfers.some(t=>t.id===m.id&&t.state==='done'&&t.meta.revision===m.revision)),
            'missing OmniVision dependency or repeated install')
          inventory.installed.omnivision={version:'1.32.0',hash:'8'.repeat(64)}
          for(const pin of vision)inventory.packageIssues[pin.id]={kind:'missing',updated:now}
          return inventory.installed.omnivision
        }
        check(state.profile.offline&&inventory.installed.omnivision&&vision.every(m=>inventory.packageIssues[m.id]?.kind==='missing'),
          'expected offline verification after cleanup')
        return inventory.installed.omnivision
      }
      const interrupted=permit===(install?'allow-runtime-paused-repair':'allow-runtime-paused-check')
      if(install&&(interrupted||permit==='allow-runtime-repair'||permit==='allow-runtime-unresolved'||permit==='allow-runtime-deferred-repair')){
        check(install&&a.code==='basalt'&&a.repair==='cache'&&a.consent===true&&
          exact(a,'project chat code consent repair')&&inventory.basaltIssue==='cache'&&
          !state.paused&&!state.stopped&&state.profile.offline,'unexpected cache repair')
        const deferred=permit==='allow-runtime-deferred-repair'
        if(permit==='allow-runtime-repair')delete inventory.basaltIssue
        changes.push(permit)
        permit=''
        if(deferred){
          check(!pendingCheck,'verification already pending')
          return new Promise(resolve=>{pendingCheck=()=>{
            delete inventory.basaltIssue
            resolve('Basalt 0.12.0 verificato. Nessun programma avviato.')
          }})
        }
        if(interrupted){
          state.paused=true
          refresh()
          throw Error('Verifica interrotta')
        }
        return 'Basalt 0.12.0 verificato. Nessun programma avviato.'
      }
      const operation=permit
      const verification=['allow-runtime-error','allow-runtime-verify','allow-runtime-slow',
        'allow-runtime-offline-read','allow-runtime-incomplete','allow-runtime-paused-check']
      check((install?permit==='allow-runtime-install':verification.includes(permit))&&a.code==='basalt'&&
        exact(a,'project chat code consent')&&a.consent===true&&!state.paused&&!state.stopped&&
        state.profile.offline,'expected explicit offline consent for Basalt only')
      changes.push(permit)
      permit=''
      if(install){
        check(!state.managedInstalled&&bundle.every(m=>state.transfers.some(t=>
          t.id===m.id&&t.state==='done'&&t.meta.revision===m.revision)),'missing dependency or duplicate install')
        inventory.installed.basalt={version:'0.12.0',name:'Basalt',hash:'d'.repeat(64),at:now}
        state.managedInstalled=true
        // Simulate cleaning up all original archives after a successful install.
        inventory.packageIssues=Object.fromEntries(bundle.map(m=>[m.id,{kind:'missing',updated:now}]))
        system.diskFree=0
        return inventory.installed.basalt
      }
      if(operation==='allow-runtime-incomplete'){
        check(!state.managedInstalled&&inventory.basaltIssue==='incomplete','unexpected verification')
        throw Error('Synthetic incomplete install')
      }
      check(state.managedInstalled&&inventory.packageIssues[items[0].id].kind==='missing',
        'verification must work after archive cleanup')
      if(interrupted){
        state.paused=true
        refresh()
        throw Error('Verifica interrotta')
      }
      if(operation==='allow-runtime-error'){
        inventory.basaltIssue='cache'
        throw Error('Synthetic verification failure')
      }
      if(operation==='allow-runtime-slow')permit='slow-postcheck'
      if(operation==='allow-runtime-offline-read')permit='lost-postcheck'
      delete inventory.basaltIssue
      return 'Basalt 0.12.0'
    }
    if(startup&&method==='managed.start'){
      check(permit==='allow-startup-start'&&startup.state==='idle'&&startup.status&&
        exact(a,'project chat id context parallel reasoning consent')&&a.id===data[0].id&&
        a.context===16384&&a.parallel===2&&a.reasoning==='medium'&&a.consent===true,'invalid launch')
      permit=''
      changes.push(method)
      startup.state='starting'
      state.managedBusy=true
      refresh()
      return new Promise(resolve=>{startup.start=resolve})
    }
    if(startup&&method==='managed.stop'){
      check(permit==='allow-startup-stop'&&startup.state==='starting'&&exact(a,'project chat'),'invalid stop')
      permit=''
      changes.push(method)
      startup.state='stopping'
      return new Promise(resolve=>{startup.stop=resolve})
    }
    if(method==='managed.status'){
      check(state.managedInstalled&&exact(a,'project chat'),'unexpected Basalt status check')
      const previous={id:'9'.repeat(64),name:'Previous Basalt model',bytes:12e9}
      const choice={id:data[0].id,name:'Sample-95B-A7B-MXFP4',bytes:59e9}
      const status={installed:true,ready:false,attached:false,choices:runtimeModel?[previous,choice]:[],
        context:16384,parallel:2,reasoning:'medium',autoStart:runtimeModel,autoStartDifferent:runtimeModel,
        selected:runtimeModel?choice.id:undefined,state:inventory.basaltIssue?'error':'idle',
        reason:inventory.basaltIssue?'Verifica del runtime Basalt non riuscita':undefined}
      if(!startup)return status
      startup.reads++
      startup.status=status
      return {...status,state:startup.state,reason:startup.state==='error'?'Avvio annullato':undefined}
    }
    if(method==='download.folder'&&a.id===items[1].id){
      check((permit==='allow-installer'||installerErrors.has(permit))&&exact(a,'project chat id')&&
        state.transfers.some(t=>t.id===a.id&&t.state==='done')&&!state.stopped&&!state.paused,
        'unexpected Strata installer reveal')
      const failed=installerErrors.get(permit)
      changes.push(failed?permit:'installer verified')
      permit=''
      if(failed)throw Error(failed)
      return null
    }
    check(permit===method,'unexpected IPC '+method)
    permit=''
    if(method==='download.folder'){
      check(exact(a,'project chat id')&&a.id===registered.id,'invalid file selection')
      changes.push('file '+locationState)
      if(locationState==='missing')throw Error('Synthetic missing location')
      return null
    }
    if(method==='open.folder'){
      check(exact(a,'project chat area')&&a.area==='models','invalid folder selection')
      changes.push('folder original')
      return null
    }
    if(method==='connection.disable'){
      check(exact(a,'project chat id')&&a.id===state.connection?.id,'unscoped disconnect')
      changes.push('disable '+state.connection.engine)
      state.connection=null
      return null
    }
    check(!state.profile.offline&&!state.stopped&&!state.paused&&a.consent===true,'blocked operation')
    if(method==='connection.test'){
      check(exact(a,'project chat engine port model key consent')&&!state.connection&&a.key===''&&
        a.engine===session.engine&&a.port===session.port&&a.model===session.model,'invalid probe')
      changes.push('test '+session.engine)
      state.connection={...session}
      return state.connection
    }
    if(method==='connection.use'){
      check(exact(a,'project chat id consent')&&state.connection?.id===a.id&&
        a.id===session.id&&!state.connection.active,'invalid activation')
      changes.push('use '+session.engine)
      state.connection.active=true
      return state.connection
    }
    reject('unexpected command')
  }
  addEventListener('securitypolicyviolation',e=>faults.push('CSP '+e.violatedDirective))
  Object.defineProperty(navigator,'mediaDevices',{value:{
    getDisplayMedia(){reject('unexpected screen capture')},
    getUserMedia(){reject('unexpected media access')},
  }})
  Object.defineProperty(navigator,'clipboard',{value:{
    writeText(text){
      check(Object.hasOwn(windowsLinks,permit)&&text===windowsLinks[permit],'unapproved link or clipboard write')
      changes.push(permit)
      permit=''
      return Promise.resolve()
    },
    readText(){reject('unexpected clipboard read')},
  }})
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
  Object.defineProperty(window,'__engineguideCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({faults,changes,permit,inventoryReads,holding:!!pendingCheck,
    startup:startup&&{samples:startup.samples,reads:startup.reads},
    active:state.connection?.active?state.connection.engine:null})})
}

// Synthetic Basalt service. No endpoint, executable, model, key, GPU,
// filesystem selection, network request or actual chat submission.
export function managedBridge({origin}) {
  if(location.origin!==origin || window!==window.top)return
  const faults=[],changes=[],events=new Map(),callbacks=new Map()
  const reject=reason=>{faults.push(reason);throw Error('Rejected mock operation')}
  const check=(ok,message)=>{if(!ok)reject(message)}
  const exact=(obj,keys)=>Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(101),chat=id(102),now=1735689600000
  const thread={id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}
  const prompt='Show available EDEN tools.'
  const state={
    project,chat,managedInstalled:false,
    profile:{id:id(103),name:'Fixture',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'home',offline:true,energy:'balanced',theme:'dark',motion:false},
    settings:{model:'',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Test project',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:0,models:[],catalog:[],connection:null,objects:[],notes:[],assets:[],messages:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],portable:false,transfers:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:0,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,performance:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const first={id:'a'.repeat(64),name:'Sample A',bytes:8e9,requiredMiB:12288,reserveMiB:2048}
  const second={id:'b'.repeat(64),name:'Sample B',bytes:11e9,requiredMiB:18432,reserveMiB:2048}
  const hybrid={id:'c'.repeat(64),name:'Mistral-5-Nano-95B-Unbound-MXFP4',bytes:59e9,
    requiredMiB:24576,reserveMiB:4096,hostRequiredMiB:39936,hybrid:true,contextLimit:1048576,
    modelContext:1048576,contextMiB:[23858,23922,24050,24306,24576,24818,25842,27890,31986],parallelLimit:1,spec:4}
  const local={id:'7'.repeat(64),name:'Available local sample',bytes:16777216,context:8192,
    source:'fixture',installed:now,tested:0,architecture:'sample'}
  const weight=({id,name,bytes})=>({
    id,state:'done',done:bytes,size:bytes,updated:now,reason:'',
    meta:{id,name,bytes,container:'Basalt',file:name.replace(' ','-')+'.basalt',origin:'hf',
      external:true,repo:'sample/basalt',revision:'a'.repeat(40),license:'Fixture',format:'Basalt',blocked:''}
  })
  const status={installed:true,ready:false,state:'idle',context:8192,parallel:1,reasoning:'none',
    kv:'INT8',spec:2,freeMiB:16384,attached:false,selected:first.id,choices:[first,second]}
  // A fresh document has no remembered chat connection. Only this fixture's
  // first snapshot can restore the decision left by a previous process.
  const reopened=history.state?.edenChoiceFixture===true
  const other='8'.repeat(64)
  if(reopened){
    history.replaceState(null,'')
    const glimmer={...first,name:'Muse-Glimmer-1.5-NVFP4'}
    state.personalProfile=true
    state.personalCount=1
    state.managedInstalled=true
    state.previousManaged={ticket:id(901),model:glimmer.id}
    state.settings.model=local.id
    state.models=[{...local,name:'Qwen3-VL'},{...local,id:other,name:'Second GGUF'}]
    state.transfers=[weight(glimmer),weight(second)]
    // A different project's last Basalt default must not replace Glimmer.
    Object.assign(status,{choices:[second,glimmer],selected:second.id})
    state.messages=['Existing question','Existing answer'].map((text,seq)=>({
      id:id(151+seq),seq,text,role:seq?'assistant':'user',status:'done',meta:{},created:now+seq
    }))
    const devices=new EventTarget()
    devices.getUserMedia=devices.enumerateDevices=()=>reject('unexpected microphone request')
    Object.defineProperty(navigator,'mediaDevices',{value:devices})
    for(const name of ['Audio','AudioContext','AudioWorkletNode'])
      Object.defineProperty(window,name,{value:class{constructor(){reject('unexpected audio')}}})
  }
  let nanoStart=0
  let counter=0,revision=1000,reads=0,approval='',hold='',pending=null,occupied=false
  let prepared,failSend=false,invalidPreview=false
  const sentHistory=[]
  let removalBlock=null
  function refresh(){
    check(events.size>0,'missing refresh listener')
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function delay(kind,value){
    const copy=structuredClone(value)
    if(kind!==hold)return copy
    hold=''
    check(!pending,'concurrent delayed operations')
    return new Promise(resolve=>{pending={kind,done:()=>resolve(copy)}})
  }
  function command(name){
    if(name.startsWith('allow-')){
      check(!approval,'unused approval')
      approval=name.slice(6)
      return
    }
    switch(name){
      case 'released-only':case 'released-missing':case 'released-with-gguf':
        check(reopened&&state.previousManaged?.model===first.id&&!state.connection,'unexpected released model')
        state.settings.model=name==='released-with-gguf'?local.id:''
        state.transfers=status.choices.filter(item=>name!=='released-missing'||item.id!==first.id).map(weight)
        break
      case 'remove-bound-preset':
        check(!state.objects.length&&state.models[0]?.id===local.id,'unexpected preset setup')
        state.objects=[{kind:'preset',id:id(519),name:'Work',rev:2,modified:now,data:{...state.settings,model:local.id,preset:'Work'}}]
        removalBlock='preset'
        break
      case 'remove-busy-other':case 'remove-busy-job':case 'remove-busy-drive':case 'remove-busy-agent':case 'remove-busy-flow':
      case 'remove-busy-preset':case 'remove-busy-transfer':case 'remove-busy-malformed':case 'remove-busy-clear':
        removalBlock=name==='remove-busy-clear'?null:name.slice('remove-busy-'.length)
        break
      case 'generating-gguf':case 'generating-basalt':
        check(system.engine&&status.live&&state.connection?.managed,'missing resident models')
        state.jobs=[{id:id(301),kind:'chat',status:name==='generating-gguf'?'running':'paused',
          created:now, modified:now, title:'Example generation',priority:3,attempt:1,
          spec:{settings:{...state.settings},connection:name==='generating-gguf'?undefined:state.connection.id},result:{}}]
        break
      case 'generation-complete':state.jobs=[];break
      case 'restored':state.restored=true;break
      case 'standard':state.restored=false;break
      case 'recoverable':
        check(!state.models.length&&!state.connection&&!state.transfers.length,'unexpected recoverable file')
        state.transfers=[{id:local.id,state:'done',done:local.bytes,size:local.bytes,updated:now,reason:'',
          meta:{id:local.id,name:'Qwen3-VL sample',file:'sample-vision.gguf',container:'GGUF',bytes:local.bytes,
            origin:'hf',external:false,repo:'sample/vision',revision:'a'.repeat(40),license:'Fixture',format:'Q4',blocked:''}}]
        break
      case 'elsewhere':state.transfers=[];state.personalCount=1;break
      case 'managed-occupied':
      case 'managed-freed':
        check(reopened&&!state.previousManaged&&!state.connection,'unexpected managed lifetime')
        state.managedBusy=name==='managed-occupied'
        status.state=state.managedBusy?'starting':'idle'
        break
      case 'available-local':
        check(!state.managedInstalled&&!state.settings.model&&!state.connection,'unexpected local model setup')
        delete state.personalCount
        state.models=[local]
        break
      case 'previous-gguf':
        check(state.connection?.managed&&state.connection.active&&status.context===32768,'expected managed chat')
        state.models=[local]
        state.settings.model=local.id
        break
      case 'history-pair':
        check(state.connection?.managed && !state.messages.length,'managed history fixture needs a live chat')
        state.messages=['Remember ORANGE.','Understood.'].map((text,seq)=>({
          id:id(154+seq),seq,text,role:seq?'assistant':'user',status:'done',meta:{},created:now+seq
        }))
        break
      case 'clear-local':state.models=[];state.settings.model='';state.messages=[];break
      case 'gguf-already-live':
        check(status.state==='idle'&&!status.live&&!state.connection&&!system.engine&&
          !state.models.length&&!state.settings.model,'expected an empty GGUF slot and idle Basalt')
        state.models=[local,{...local,id:other,name:'Selected spare GGUF'}]
        state.settings.model=other
        system.engine={model:local.id,generation:id(++revision),backend:'CPU',pid:88,threads:2,context:4096,idle:0}
        break
      case 'resident-local':
        check(status.ready&&state.connection?.managed&&!system.engine,'expected just the managed process')
        state.models=[local]
        state.settings.model=local.id
        system.engine={model:local.id,generation:id(++revision),backend:'CPU',pid:89,threads:2,context:4096,idle:0}
        break
      case 'fallback':
        check(!state.connection&&!status.ready&&!state.models.length,'unexpected fallback transition')
        state.models=[local]
        state.settings.model=local.id
        state.messages=['Existing question','Existing answer'].map((text,seq)=>({
          id:id(151+seq),seq,text,role:seq?'assistant':'user',status:'done',meta:{},created:now+seq
        }))
        break
      case 'busy-basalt':
        check(status.live&&state.connection?.managed&&!occupied,'missing managed process')
        occupied=true
        return
      case 'long-label':case 'short-label':{
        check(state.connection?.managed && status.selected===second.id, 'expected attached Sample B')
        const label=name==='long-label'?'Sample-B-'+ 'LongAlias-'.repeat(9)+'fp4':'Sample B'
        status.model=second.name=label
        state.connection={...state.connection,id:id(++revision),model:label}
        break
      }
      case 'search-glimmer':{
        check(!state.managedInstalled&&!state.models.length&&!state.connection,'unexpected search setup')
        const glimmer={...first,name:'Muse-Glimmer-1.5-NVFP4'}
        state.managedInstalled=true
        state.models=Array.from({length:6},(_,n)=>({...local,id:String(n+1).repeat(64),name:'Local sample '+(n+1)}))
        state.transfers=[weight(glimmer)]
        Object.assign(status,{choices:[glimmer],selected:glimmer.id})
        break
      }
      case 'empty-basalt':
        state.managedInstalled=true
        state.models=[]
        state.transfers=[]
        Object.assign(status,{choices:[],selected:undefined})
        break
      case 'in-progress':
        state.profile.locale='it'
        state.transfers=[{...weight(first),state:'running',done:1024}]
        break
      case 'remove-second':
        check(pending?.kind==='start','expected a pending start')
        state.profile.locale='it'
        state.transfers=[weight(first)]
        status.choices=[first]
        break
      case 'parameters-large':
        check(!state.connection&&status.state==='error'&&!state.settings.model,'unexpected earlier project limits')
        state.settings.context=32768
        break
      case 'parameters-missing':
        check(!state.connection&&status.state==='error'&&state.models[0]?.id===local.id,'unexpected missing selection')
        state.settings.context=4096
        state.settings.model=other
        break
      case 'parameters-failed':case 'parameters-ready':{
        const model={...hybrid,name:'Sample-95B-A7B-MXFP4'}
        state.profile.motion=true
        state.profile.motionOverride=true
        state.managedInstalled=true
        state.settings.model=''
        state.models=[{...local,context:32768}]
        state.transfers=[weight(model)]
        state.connection=null
        Object.assign(status,{choices:[model],selected:model.id,state:'error',context:8192,parallel:1,
          freeMiB:29000,hostFreeMiB:48000,reasoning:'high',reason:'Temperatura della GPU troppo alta'})
        if(name==='parameters-ready'){delete status.reason;attach()}
        break
      }
      case 'enable':
        state.managedInstalled=true
        state.profile.locale='en'
        state.transfers=[weight(first),weight(second)]
        Object.assign(status,{choices:[first,second],selected:first.id})
        break
      case 'hybrid':
        check(!status.ready&&!state.connection&&status.selected===second.id&&status.context===32768&&status.parallel===3,
          'expected a previous large context and parallel settings')
        state.transfers=[weight(first),weight(second),weight(hybrid)]
        Object.assign(status,{choices:[first,second,hybrid],hostFreeMiB:32000,freeMiB:28500,spec:16})
        break
      case 'more-ram':
        check(status.hostFreeMiB===32000,'expected constrained host')
        status.hostFreeMiB=48000
        return
      case 'absent':status.installed=false;return
      case 'present':status.installed=true;return
      case 'hold-start':case 'hold-status':case 'hold-preview':hold=name.slice(5);return
      case 'fail-send':failSend=true;return
      case 'invalid-preview':invalidPreview=true;return
      case 'release':check(!!pending,'no late action');pending.done();pending=null;return
      case 'other':
        check(!state.connection&&!status.ready,'conflicting fake service')
        state.profile.offline=false
        state.connection={id:id(++revision),engine:'Basalt',model:'Manual sample',cloud:false,active:true,
          authenticated:false,tested:now,port:8081,latency:1,pending:false}
        break
      case 'restore':
        check(!state.connection?.managed,'cannot clear managed state in the fixture')
        state.connection=null;state.profile.offline=true;break
      case 'pause':state.paused=true;break
      case 'global':state.paused=true;state.stopped=true;break
      case 'resume':state.paused=false;state.stopped=false;break
      case 'advanced':state.profile.mode='advanced';break
      case 'simple':state.profile.mode='simple';break
      case 'other-project':
        check(!state.connection,'unexpected project change')
        state.project=id(201);state.chat=id(202)
        state.managedInstalled=false
        state.projects=[{...state.projects[0],id:state.project,name:'Second project'}]
        state.chats=[{...thread,id:state.chat,draft:'',title:'Second thread'}]
        break
      case 'it':case 'en':case 'es':case 'fr':case 'de':
        state.profile.locale=name;state.profile.theme=name==='en'?'dark':'light'
        break
      default: reject('unexpected scenario operation')
    }
    refresh()
  }
  function attach(){
    status.attached=true;status.ready=true;status.state='ready';status.port=3456
    status.live??={id:status.selected,generation:id(++revision)}
    status.model=status.choices.find(item=>item.id===status.selected).name
    state.connection={id:id(++revision),managed:true,cloud:false,engine:'Basalt',model:status.model,
      reasoning:status.reasoning,hybrid:status.selected===hybrid.id,
      residentContext:status.context,active:true,authenticated:false,tested:now,port:status.port,latency:1,pending:false}
    if(status.selected===hybrid.id)state.connection.requestLimits={context:status.context,limit:4096}
  }
  function call(method,a){
    if(method==='snapshot')return state
    if(method==='system')return {...system,at:Date.now()}
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    const base='project chat'
    check(a.project===state.project && a.chat===state.chat,'wrong project or chat')
    if(method==='draft'){
      check(exact(a,base+' text refs') && Array.isArray(a.refs) && !a.refs.length && a.text===prompt,'unexpected draft')
      thread.draft=a.text
      return null
    }
    if(method==='managed.status'){
      check(state.managedInstalled && exact(a,base),'status without package or unexpected arguments')
      ++reads
      return delay('status',status.installed?status:{installed:false,ready:false,state:'absent'})
    }
    if(method==='model.removalCheck'){
      check(exact(a,base+' profile id installed bytes')&&a.profile===state.profile.id&&
        a.id===local.id&&a.bytes===local.bytes&&a.installed===local.installed,'unexpected registration review')
      return {blocked:removalBlock}
    }
    check(approval===method,'unexpected IPC '+method)
    approval=''
    changes.push(method)
    if(reopened){
      const previous=state.previousManaged
      check(previous?.model===first.id&&!state.connection&&!status.ready&&!system.engine&&
        state.personalProfile&&state.profile.offline&&!state.paused&&!state.stopped,'wrong service choice scope')
      if(method==='voice.inventory'){
        check(exact(a,base)&&!thread.draft&&state.settings.model===local.id,'unexpected voice review')
        return {whisper:true,engines:[
          {id:'windows',name:'Windows',lang:'en',mode:'voice'},
          {id:'whisper-turbo:en',name:'Whisper Turbo',lang:'en',mode:'dictation',recommended:true},
        ]}
      }
      if(method==='model.use'){
        check(exact(a,base+' id')&&a.id===other&&state.settings.model===local.id,'unexpected GGUF selection')
        state.settings.model=a.id
        approval='chat.acceptLocal'
        return null
      }
      if(method==='chat.acceptLocal'){
        check(exact(a,base+' model ticket')&&a.ticket===previous.ticket&&(a.model===other||a.model===local.id)&&
          state.settings.model===a.model,'no explicit local selection to accept')
      }else if(method==='chat.send'){
        check(a.confirmedManagedTicket===previous.ticket&&a.model===state.settings.model&&a.model===local.id,
          'submission was not confirmed for this ticket and GGUF')
        if(a.regenerate===true){
          check(exact(a,base+' regenerate confirmedManagedTicket model')&&!thread.draft,'unexpected regeneration')
        }else{
          check(exact(a,base+' text refs confirmedManagedTicket model edenTools')&&a.edenTools===true&&a.text===thread.draft&&a.text===prompt&&
            Array.isArray(a.refs)&&!a.refs.length,'unexpected confirmed draft')
          thread.draft=''
        }
      }else reject('unexpected operation after reopening')
      delete state.previousManaged
      return null
    }
    if(method==='preferences'){
      check(exact(a,base+' key value')&&a.key==='recent'&&a.value.length===1&&a.value[0]==='libera',
        'unexpected local command')
      return null
    }
    if(method==='options'){
      const link=state.connection
      const effort=a.value?.limit===1024
      check(exact(a,base+' value connection'+(effort?' reasoning':''))&&link?.managed&&link.active&&!link.pending&&
        (!effort||a.reasoning==='medium')&&!('reasoning' in a.value)&&a.value.budget===state.settings.budget&&
        link.id===a.connection&&a.value.model===local.id&&state.settings.model===local.id&&
        state.settings.context===4096&&state.settings.limit===512&&
        link.residentContext===32768&&[16384,32768].includes(a.value.context)&&
        [512,1024].includes(a.value.limit)&&a.value.limit+128<=a.value.context,
        'unexpected service request limits or changed GGUF')
      link.requestLimits={context:a.value.context,limit:a.value.limit}
      if(effort)link.reasoning=a.reasoning
      return {}
    }
    if(method==='model.unpinPreset'){
      const preset=state.objects[0]
      check(exact(a,base+' profile id installed bytes consent preset rev')&&a.consent===true&&
        a.preset===preset.id&&a.rev===preset.rev&&a.id===local.id&&a.profile===state.profile.id&&
        a.bytes===local.bytes&&a.installed===local.installed&&removalBlock==='preset'&&preset.data.model===a.id,
        'not the approved model or preset')
      delete preset.data.model
      preset.rev+=1
      removalBlock=null
      return null
    }
    if(method==='model.remove'){
      check(exact(a,base+' profile id installed bytes consent')&&a.consent===true&&a.id===local.id&&!system.engine&&
        !removalBlock&&a.profile===state.profile.id&&a.bytes===local.bytes&&a.installed===local.installed&&
        state.models.length===1&&state.models[0].id===a.id,'unreviewed model deletion')
      state.models=[]
      return null
    }
    if(method==='engine.unload'){
      check(exact(a,base+' model generation')&&system.engine&&a.model===system.engine.model&&
        a.generation===system.engine.generation,'wrong GGUF process')
      system.engine=null
      return null
    }
    if(method==='connection.preview'&&!state.connection?.managed){
      check(state.connection?.model==='Manual sample'&&!state.profile.offline&&
        exact(a,base+' text refs connection history edenTools')&&a.edenTools===true&&
        a.history===false&&a.connection===state.connection.id&&a.text===thread.draft&&a.text===prompt&&
        Array.isArray(a.refs)&&!a.refs.length,'unexpected manual service preview')
      return {text:a.text,bytes:a.text.length,digest:'d'.repeat(64),edenTools:false}
    }
    if(method==='chat.send'&&state.connection?.managed){
      check(prepared&&exact(a,base+' text refs connection history edenTools digest directManaged')&&
        a.directManaged===true&&a.digest===prepared.digest&&a.history===prepared.history&&
        a.connection===prepared.connection&&a.connection===state.connection.id&&a.edenTools===true&&
        a.text===thread.draft&&a.text===prompt&&Array.isArray(a.refs)&&!a.refs.length&&
        state.connection.active&&!state.connection.cloud&&!state.paused&&!state.stopped,'unprepared managed send')
      prepared=undefined
      if(failSend){failSend=false;throw Error('Synthetic send failure')}
      sentHistory.push(a.history)
      thread.draft=''
      return {id:id(++revision),message:id(++revision)}
    }
    if(method==='chat.send'){
      check(exact(a,base+' text refs edenTools')&&a.edenTools===true&&!state.connection&&!status.ready&&!system.engine&&
        state.settings.model===local.id&&state.models[0]?.id===local.id&&a.text===thread.draft&&a.text===prompt&&
        Array.isArray(a.refs)&&!a.refs.length&&!state.paused&&!state.stopped,'unexpected fallback submission')
      thread.draft=''
      return null
    }
    if(method==='managed.unload'){
      check(exact(a,base+' id generation consent')&&a.consent===true&&status.ready&&status.live&&
        a.id===status.live.id&&a.generation===status.live.generation&&state.connection?.managed,
        'wrong Basalt process')
      if(occupied){
        occupied=false
        throw Error('Attendi la fine delle richieste a Basalt, comprese quelle in pausa o in coda.')
      }
      state.connection=null
      delete status.live
      Object.assign(status,{ready:false,state:'idle',attached:false})
      return {unloaded:true}
    }
    if(method==='profiles.list'){
      check(exact(a,base)&&!state.restored&&!state.managedInstalled,'unexpected profile lookup')
      return [{key:'fixture',current:true,personal:false}]
    }
    if(method==='managed.autostart'){
      check(exact(a,base+' enabled consent')&&a.consent===true&&typeof a.enabled==='boolean'&&
        (!a.enabled||state.connection?.managed&&status.ready&&status.attached&&!state.paused&&!state.stopped),
        'unexpected automatic startup preference')
      status.autoStart=a.enabled
      return status
    }
    if(method==='managed.stop'){
      check(exact(a,base)&&(!state.connection||state.connection.managed),'stop targeted another process')
      state.connection=null
      delete status.live
      Object.assign(status,{ready:false,state:'idle',attached:false})
      return status
    }
    check(state.managedInstalled && status.installed && !state.paused && !state.stopped &&
      state.profile.offline,'expected a local-only operation')
    if(method==='managed.start'){
      check(exact(a,base+' consent id context parallel reasoning')&&a.consent===true &&
        !state.connection&&status.state==='idle','invalid start')
      check(a.id===first.id && a.context===8192 && a.parallel===1 && a.reasoning==='none' ||
        a.id===second.id && a.context===32768 && a.parallel===3 && a.reasoning==='high' ||
        a.id===hybrid.id && status.choices.includes(hybrid) && status.hostFreeMiB===48000 &&
        a.context===[100000,32768,32768][nanoStart] && a.parallel===1 && a.reasoning==='none','unreviewed model settings')
      if(a.id===hybrid.id){
        nanoStart++
        status.spec=4
        hybrid.last={id:a.id,context:a.context,parallel:a.parallel,reasoning:a.reasoning}
      }
      Object.assign(status,{selected:a.id,context:a.context,parallel:a.parallel,reasoning:a.reasoning})
      if(hold==='start'){
        status.state='starting'
        return delay('start',{...status,ready:true,attached:true,state:'ready',name:'Late reply'})
      }
      attach()
      return status
    }
    if(method==='managed.attach'){
      check(exact(a,base+' consent') && a.consent && status.ready && !status.attached && !state.connection,
        'unexpected reconnect')
      attach()
      return status
    }
    if(method==='connection.disable'){
      check(exact(a,base+' id') && state.connection?.managed && a.id===state.connection.id,'unscoped disconnect')
      state.connection=null
      status.attached=false
      return null
    }
    if(method==='connection.preview'){
      check(exact(a,base+' text refs connection history edenTools') && a.edenTools===true && state.connection?.managed &&
        a.connection===state.connection.id && a.text===thread.draft && a.text===prompt &&
        Array.isArray(a.refs) && !a.refs.length && typeof a.history==='boolean' && (a.history||!!state.messages.length),'unreviewed text')
      if(invalidPreview){invalidPreview=false;return {text:a.text,bytes:a.text.length,digest:'',edenTools:true}}
      const digest=(++revision).toString(16).padStart(64,'0')
      if(hold!=='preview'){
        check(!prepared,'second preview before managed send')
        prepared={digest,history:a.history,connection:a.connection}
        approval='chat.send'
      }
      return delay('preview',{text:a.text,bytes:a.text.length,digest,edenTools:true})
    }
    reject('unknown method')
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
  Object.defineProperty(window,'__managedCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,changes,approval,reads,pending:pending?.kind,offline:state.profile.offline,sentHistory,
    active:state.connection?.active===true,managed:state.connection?.managed===true,
    chatReasoning:state.connection?.reasoning,
    localContext:state.settings.context,localLimit:state.settings.limit,requestLimits:state.connection?.requestLimits||null,
    state:status.state,hasDraft:thread.draft===prompt,autoStart:status.autoStart,
    ggufLoaded:!!system.engine,modelCount:state.models.length,packageCount:state.transfers.length,
    ...(reopened?{choicePending:!!state.previousManaged,selectedLocal:state.settings.model}:{}),
  })})
}

// Synthetic NOCA routing and Windows status for the isolated UI runner.
// This bridge accepts only the operations approved by the browser scenario.
export function nocachecksBridge({origin}) {
  if(location.origin!==origin || window!==window.top)return
  const faults=[],changes=[],events=new Map(),callbacks=new Map()
  const reject=reason=>{faults.push(reason);throw Error('Rejected mock operation')}
  const check=(ok,message)=>{if(!ok)reject(message)}
  const exact=(obj,keys)=>Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(101),chat=id(102),now=1735689600000
  const thread={id:chat,title:'Synthetic discussion',draft:'',refs:[],created:now,modified:now}
  const state={
    project,chat,managedInstalled:false,
    profile:{id:id(103),name:'Fixture',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'noca',offline:false,energy:'balanced',theme:'dark',motion:false},
    settings:{model:'',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Test project',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],usage:0,models:[],catalog:[],connection:null,objects:[],notes:[],assets:[],messages:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],portable:false,transfers:[],
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:64e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,performance:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  const host={file:true,wsl:true,pending:false,compute:true,hypervisor:true,ready:true}
  const codes=['ubuntu','noca','cosign']
  const inventory={items:codes.map((code,i)=>({code,id:String(i+1).repeat(64),bytes:100,name:code,file:code+'.zip',
    component:'package',revision:'1',repo:'example/'+code,license:'MIT',url:'https://example.invalid/',
    source:'https://example.invalid/'+code})),groups:{noca:codes},stage:'',installed:{}}
  const windows={installed:true,ready:true,state:'ready',port:8082,model:'fixture/shared:1',attached:false}
  const manual={port:8081,planning:'fixture/plan:1',general:'fixture/vision:2'}
  const managed={port:8090,planning:windows.model,general:windows.model}
  const link={port:windows.port,model:windows.model,borrow:true}
  const receipt={gateway:now,agent:now,models:now,probe:now,routes:now}
  const status={host,image:'a'.repeat(12),version:'fixture',registered:true,session:true,owned:true,
    record:{...receipt,...manual},live:{phase:'open',models:true,routes:true,agent:false,probe:false}}
  let counter=0,serial=300,permit='',review,pending,failedTicket
  const allowed=['preview','stale','run','hold','link','own','wrong-borrow','incomplete','missing','connect','connect-own','stop',
    'plan-review','plan-invalid','plan-hold','plan-cut','plan-ok','resume-local','windows-features','windows-install']
  function refresh(){
    check(events.size>0,'missing refresh listener')
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }
  function command(name){
    if(allowed.includes(name)){
      check(!permit,'unused approval')
      permit=name
      return
    }
    switch(name){
      case 'fresh':
        check(!status.owned&&!review&&!pending&&!permit,'cannot replace a live session')
        state.profile.id=id(105)
        state.managedInstalled=false
        status.registered=false
        status.record={}
        break
      case 'managed-installed':
        check(!status.owned&&!status.registered&&!state.managedInstalled,'unexpected managed install')
        state.managedInstalled=true
        break
      case 'after-setup':
        check(!status.owned&&status.registered&&!review&&!pending&&!permit,'unexpected setup state')
        status.session=status.owned=true
        status.record={gateway:now}
        status.live={phase:'open',models:false,routes:false,agent:false,probe:false}
        break
      case 'features-visible':
        check(!status.owned&&!host.file&&!host.wsl&&!host.ready,'unexpected Windows change')
        host.file=true
        return
      case 'restart-required':
        check(!status.owned&&host.file&&!host.wsl&&!host.ready,'unexpected WSL installation')
        host.pending=true
        return
      case 'no-wsl':case 'standard':case 'restored':case 'dedicated':case 'isolated':
        host.pending=false
        check(!status.owned&&!review&&!pending&&!permit&&!failedTicket,'lost prior session')
        state.profile.id=id({isolated:104,standard:106,restored:107,'no-wsl':108,dedicated:109}[name])
        state.personalProfile=name==='isolated'||name==='restored'||name==='no-wsl'
        state.restored=name==='restored'
        state.managedInstalled=true
        host.ready=host.wsl=host.file=name!=='no-wsl'
        status.registered=name==='dedicated'
        status.record=status.registered?{...receipt,...manual}:{}
        break
      case 'owner-with-agent':
        check(status.registered&&!status.owned&&!review&&!pending&&!permit,'unexpected owner history')
        status.record={...receipt,...manual}
        state.profile.id=id(110)
        break
      case 'desktops-running':case 'desktops-stopped':
        check(status.owned&&!status.live.basalt?.borrow&&status.live.agentTicket,'unexpected desktop simulation')
        status.live.desktops=name==='desktops-running'
        break
      case 'pause':state.paused=true;break
      case 'offline':state.profile.offline=true;break
      case 'resume':state.paused=false;break
      case 'en':case 'it':case 'es':case 'fr':case 'de':state.profile.locale=name;break
      default:reject('unknown simulation')
    }
    refresh()
  }
  function consume(...actions){
    check(actions.includes(permit),'unexpected or duplicate operation')
    const action=permit
    permit=''
    changes.push(action)
    return action
  }
  function call(method,a){
    if(method==='snapshot')return state
    if(method==='system')return {...system,at:Date.now()}
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(a.project===state.project&&a.chat===state.chat,'wrong project or chat')
    if(method==='noca.status'||method==='component.status'||method==='managed.status'){
      check(exact(a,'project chat'),'unexpected status fields')
      if(method==='managed.status')check(state.managedInstalled,'read unavailable Windows status')
      return method==='noca.status'?status:method==='component.status'?inventory:windows
    }
    if(method==='noca.windows'){
      check(!status.owned&&!state.paused&&!host.pending&&!host.ready&&!host.wsl,
        'unexpected Windows feature request')
      check(a.consent===true&&exact(a,'project chat consent feature'),'unexpected Windows arguments')
      if(a.feature==='features'&&!host.file)consume('windows-features')
      else if(a.feature==='wsl'&&host.file)consume('windows-install')
      else reject('unreviewed system change')
      return {requested:true}
    }
    if(method==='noca.agent'){
      check(status.owned&&status.session&&!status.live.agent&&!status.live.desktops&&
        !status.live.basalt?.borrow&&status.live.agentTicket&&a.ticket===status.live.agentTicket&&
        a.consent===true&&a.resumeOnly===true&&exact(a,'project chat ticket consent resumeOnly'),
        'agent start without an owner-scoped local confirmation')
      consume('resume-local')
      status.live.agent=true
      delete status.live.agentTicket
      return {resumed:true}
    }
    if(method==='noca.stop'){
      consume('stop')
      check(status.owned&&!review&&!pending&&a.consent===true&&exact(a,'project chat consent'),'unexpected stop')
      if(status.live.basalt){
        status.registered=!status.live.basalt.borrow
        status.record=status.registered?{gateway:now}:{}
      }
      status.owned=status.session=false
      status.live={phase:'idle',models:false,routes:false,agent:false,probe:false}
      return {forced:false}
    }
    const match=/^noca\.(basalt|capabilities|plan)\.(preview|run|connect|cancel)$/.exec(method)
    check(match,'unknown operation '+method)
    const [,kind,action]=match
    if(action==='cancel'){
      check(exact(a,'project chat ticket'),'extra cancellation fields')
      if(kind==='basalt'&&failedTicket&&failedTicket===a.ticket){
        failedTicket=null
        return {cancelled:false}
      }
      if(pending?.kind==='plan'){
        check(kind==='plan'&&pending.ticket===a.ticket,'wrong planning ticket')
        const {finish,answer}=pending
        pending=null
        changes.push('cancel-plan')
        // Simulate a valid but late answer racing the cancellation.
        finish(answer)
      }else if(pending){
        check(kind==='capabilities'&&pending.ticket===a.ticket,'wrong running ticket')
        const {finish}=pending
        pending=null
        status.live.testing=false
        status.live.capabilities={status:'cancelled',planningTool:'pass',generalTool:'cancelled',generalVision:'skipped'}
        changes.push('cancel-run')
        finish(status.live.capabilities)
      }else{
        check(review?.kind===kind&&review.ticket===a.ticket,'wrong pending ticket')
        changes.push('discard-'+kind)
        review=null
      }
      return {cancelled:true}
    }
    check(!pending&&!state.paused&&!state.stopped&&!state.profile.offline,'blocked operation')
    if(kind==='plan'){
      check(status.owned&&status.live.basalt?.connected&&!status.live.testing,'no verified managed route')
      if(action==='preview'){
        const mode=consume('plan-review','plan-invalid')
        check(!review&&exact(a,'project chat goal locale')&&a.goal==='Check setup readability.'&&
          a.locale===state.profile.locale,'unreviewed goal or hidden context')
        const ticket=id(++serial)
        review={kind,ticket}
        return {ticket,expires:Date.now()+120000,...link,borrow:status.live.basalt.borrow,
          alias:'noca/planning',maxTokens:768,timeoutSeconds:30,
          goal:mode==='plan-invalid'?'different':a.goal,locale:a.locale,instructions:'Only suggest a plan.'}
      }
      check(review?.ticket===a.ticket&&review.kind===kind&&action==='run'&&a.consent===true&&
        exact(a,'project chat ticket consent'),'plan reuse or payload injection')
      review=null
      const mode=consume('plan-hold','plan-cut','plan-ok')
      const answer={text:'1. Check <em>Title</em>.',alias:'noca/planning',model:link.model,port:link.port,
        elapsedMs:120,truncated:mode==='plan-cut'}
      if(mode==='plan-hold')return new Promise(finish=>{pending={kind,ticket:a.ticket,finish,answer}})
      return answer
    }
    const basalt=kind==='basalt'
    if(action==='preview'){
      check(!review&&exact(a,'project chat'),'extra preview fields or double request')
      const mode=basalt?consume('link','own','wrong-borrow','incomplete'):consume('preview','stale')
      const ticket=id(++serial),expires=Date.now()+120000
      if(basalt){
        check(!status.owned&&host.ready&&state.managedInstalled,'unexpected setup')
        if(mode==='own'||mode==='wrong-borrow')check(status.registered&&!state.personalProfile,'no own instance')
        else check(!status.registered&&state.personalProfile&&!state.restored,'unexpected profile borrowing')
        if(mode==='incomplete')throw Error('Installa prima l’ambiente NOCA dedicato.')
        review={kind,ticket,borrow:mode!=='own'}
        return {ticket,expires,...link,borrow:mode!=='own'}
      }
      review={kind,ticket}
      check(status.owned&&status.live.models&&status.live.routes,'unverified model request')
      const route=status.live.basalt?managed:manual
      const maxTokens=status.live.basalt?576:136
      return {ticket,expires,...route,requests:3,maxTokens:mode==='stale'?(maxTokens===576?136:576):maxTokens,timeoutSeconds:90}
    }
    check(review?.ticket===a.ticket&&review.kind===kind&&a.consent===true,'unreviewed or stale ticket')
    const reviewedBorrow=review.borrow
    review=null
    if(basalt){
      const mode=consume('connect','connect-own','missing')
      const borrow=mode!=='connect-own'
      check(action==='connect'&&a.borrow===borrow&&reviewedBorrow===borrow&&
        exact(a,'project chat ticket borrow consent'),'unapproved borrowing')
      if(mode==='missing'){
        failedTicket=a.ticket
        throw Error('Installa prima l’ambiente NOCA dedicato.')
      }
      if(!borrow)check(status.registered&&status.record.gateway,'expected an installed gateway')
      const installed=!!status.record.agent
      status.registered=status.session=status.owned=true
      status.record={...(borrow||installed?receipt:{gateway:now,models:now,routes:now}),...managed}
      status.live={phase:'open',models:true,routes:true,agent:false,probe:false,basalt:{...link,borrow,connected:true}}
      if(!borrow&&installed)status.live.agentTicket=id(++serial)
      return {...link,borrow}
    }
    check(action==='run'&&exact(a,'project chat ticket consent'),'unexpected inference parameters')
    if(consume('run','hold')==='hold'){
      status.live.testing=true
      status.live.capabilities=null
      return new Promise(finish=>{pending={ticket:a.ticket,finish}})
    }
    status.live.capabilities=status.live.basalt?
      {status:'complete',planningTool:'pass',generalTool:'pass',generalVision:'pass'}:
      {status:'partial',planningTool:'pass',generalTool:'mismatch',generalVision:'rejected'}
    return status.live.capabilities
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
  Object.defineProperty(window,'__nocachecksCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,changes,permit,review:review?.kind??null,running:!!pending||!!failedTicket,connected:!!status.live.basalt,
  })})
}

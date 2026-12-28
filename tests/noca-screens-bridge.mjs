// Isolated desktops. No monitor, Docker, WSL, shared clipboard or network.
export function nocaScreensBridge({origin}) {
  if(location.origin!==origin||window!==window.top)return
  const faults=[],changes=[],events=new Map(),callbacks=new Map(),tickets=new Map()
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
  const pin={id:'a'.repeat(64),code:'noca',bytes:100,name:'NOCA',file:'fixture',source:'Fixture'}
  const inventory={items:[pin],groups:{noca:['noca']},stage:'',installed:{}}
  const status={host,image:'a'.repeat(12),version:'fixture',registered:true,session:true,owned:true,
    record:{gateway:now},live:{phase:'open',models:false,routes:false,agent:false,probe:false}}
  const desktops={available:true,installed:false,running:[],busy:false}
  const inputs=[],frames=[],permits=[],pictures=new Map(),controls=new Map(),released=[]
  let counter=0,serial=300,reading=false,starting=false,hold='',release,failSlot=0,full=false
  let busyNext=false,busySeen=false,detector=false,visionChecks=0
  function command({allow=[],stall='',unblock=false,fail=0,locale,theme,busyPoll=false,room,vision}) {
    if(busyPoll){busyNext=true;return}
    if(unblock){
      check(!!release,'unexpected release')
      release()
      release=undefined
      return
    }
    if(room){
      check(['open','closed'].includes(room)&&!desktops.running.length&&!tickets.size&&!controls.size&&
        !permits.length&&!hold&&!release&&!starting&&!reading,'unsafe test reset')
      const active=room==='open'
      status.live.phase=active?'open':'idle'
      status.session=status.owned=desktops.available=active
      desktops.installed=false
      return
    }
    if(vision){
      check(!detector&&!tickets.size&&!controls.size&&!desktops.running.length&&!permits.length,'unexpected detector')
      detector=true
      // Receipt metadata only. The runtime below is deliberately missing.
      const meta={id:'cd605c0633d50be46dba060a763840a065b00bcf9d7ab47e8753e91428109357',
        repo:'hjc4869/OmniParser-v2.0-ONNX',file:'icon_detect/model.onnx',origin:'hf',container:'ONNX',
        format:'ONNX',external:true,name:'Detector',revision:'a'.repeat(40),license:'other',bytes:116430055}
      state.transfers=[{id:meta.id,meta,state:'done',size:meta.bytes,done:meta.bytes,reason:'',updated:now,historyEntry:null}]
    }
    if(locale||theme||vision){
      if(locale)state.profile.locale=locale
      if(theme)state.profile.theme=theme
      for(const [handler,event] of events)if(event==='carbon'){
        callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
      }
      return
    }
    check(!permits.length&&!hold&&!release,'unused approval')
    permits.push(...allow)
    hold=stall
    failSlot=fail
  }
  async function wait(name){
    if(name!==hold)return
    hold=''
    await new Promise(resolve=>{release=resolve})
  }
  function consume(name) {
    check(permits.shift()===name,'unexpected or duplicate '+name)
    changes.push(name)
  }
  function picture(n,small){
    const key=n+':'+small
    if(!pictures.has(key)){
      const canvas=document.createElement('canvas')
      canvas.width=small?320:1024
      canvas.height=small?200:640
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='#252525'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.fillStyle='#ffffff'
      ctx.font=(small?'16px':'30px')+' sans-serif'
      ctx.fillText('Synthetic desktop '+n,18,42)
      pictures.set(key,canvas.toDataURL('image/jpeg').split(',')[1])
    }
    return pictures.get(key)
  }
  async function call(method,a) {
    if(method==='snapshot')return state
    if(method==='system')return {...system,at:Date.now()}
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    check(a.project===state.project&&a.chat===state.chat,'wrong project or chat')
    if(method==='noca.status'||method==='component.status'||method==='noca.screens.status'){
      check(exact(a,'project chat'),'unexpected status fields')
      if(method==='noca.screens.status'&&busyNext){
        busySeen=true
        busyNext=false
        return {...desktops,busy:true}
      }
      return method==='noca.status'?status:method==='component.status'?inventory:desktops
    }
    if(method==='noca.start'){
      check(exact(a,'project chat consent')&&a.consent===true&&status.registered&&!status.owned&&
        !status.session&&!desktops.available&&!desktops.running.length,'unexpected gateway start')
      consume(method)
      status.session=status.owned=desktops.available=true
      status.live.phase='open'
      return status.record
    }
    if(method==='desktop.inventory'||method==='vision.inventory'){
      check(detector&&exact(a,'project chat')&&!tickets.size&&!controls.size,'unexpected vision probe')
      if(method==='desktop.inventory')return {edge:4096,pixels:8388608,languages:['en-US']}
      visionChecks++
      return {engines:['qwen','omni'].map(id=>({id,ready:false,edge:160,pixels:12800}))}
    }
    check(method.startsWith('noca.screens.'),'unexpected API '+method)
    const action=method.slice('noca.screens.'.length)
    if(action==='prepare'||action==='stopAll'){
      check(exact(a,'project chat consent')&&a.consent===true&&!tickets.size,'missing confirmation or stale view')
      consume(action)
      if(action==='prepare'){
        check(desktops.available&&!desktops.installed&&!desktops.running.length,'duplicate desktop setup')
        await wait(action)
        desktops.installed=true
      }
      else desktops.running=[]
      return desktops
    }
    if(['start','stop','open'].includes(action)){
      const n=a.slot
      check(desktops.installed&&exact(a,'project chat consent slot')&&a.consent===true&&
        Number.isInteger(n)&&n>=1&&n<=8&&desktops.running.includes(n)===(action!=='start'),'invalid slot or consent')
      check(!starting,'parallel start')
      consume(action+'-'+n)
      if(action==='open'){
        const ticket=id(++serial)
        tickets.set(ticket,n)
        await wait(action)
        return {ticket,width:1024,height:640}
      }
      check(!tickets.size,'stale view')
      if(action==='start'){
        starting=true
        await new Promise(done=>setTimeout(done,15))
        starting=false
        if(failSlot===n){failSlot=0;throw Error('No capacity')}
        desktops.running.push(n)
        desktops.running.sort((x,y)=>x-y)
      }else desktops.running=desktops.running.filter(x=>x!==n)
      return desktops
    }
    if(action==='disarm'){
      const saved=controls.get(a.control)
      check(exact(a,'project chat ticket control')&&saved?.ticket===a.ticket,'wrong control release')
      controls.delete(a.control)
      released.push(saved.n)
      return null
    }
    const n=tickets.get(a.ticket)
    check(n&&desktops.running.includes(n),'invalid or expired ticket')
    if(action==='close'){
      check(exact(a,'project chat ticket'),'unexpected close fields')
      check(![...controls.values()].some(g=>g.ticket===a.ticket&&!g.pending),'closed before disarming')
      tickets.delete(a.ticket)
      return null
    }
    if(action==='frame'){
      check(exact(a,'project chat ticket small')&&typeof a.small==='boolean'&&!reading,'overlapping or invalid frame')
      const at=performance.now()
      const prev=frames.findLast(f=>f.small===a.small&&(!a.small||f.n===n))
      check(!prev||at-prev.at>=(a.small?8000:666),'excessive frame rate')
      frames.push({n,small:a.small,at})
      reading=true
      await wait(action)
      reading=false
      return {jpeg:picture(n,a.small)}
    }
    if(action==='arm'){
      const target=document.activeElement
      check(exact(a,'project chat ticket consent')&&a.consent===true&&tickets.size===1&&controls.size===0&&
        document.hasFocus()&&!document.hidden&&target?.matches('[data-virtual=surface]')&&
        Number(target.closest('[data-slot]').dataset.slot)===n&&frames.some(f=>!f.small&&f.n===n),
        'unexpected control request')
      consume('arm-'+n)
      const control=id(++serial)
      controls.set(control,{ticket:a.ticket,n,pending:true})
      await wait(action)
      controls.get(control).pending=false
      return {control}
    }
    if(action==='input'){
      const control=document.activeElement
      const saved=controls.get(a.control)
      check(exact(a,'project chat ticket control event')&&saved?.ticket===a.ticket&&!saved.pending&&
        tickets.size===1&&document.hasFocus()&&!document.hidden&&
        control?.matches('[data-control=on] [data-virtual=surface]')&&
        Number(control.closest('[data-slot]').dataset.slot)===n,'input without focus or wrong desktop')
      await wait(action)
      if(!controls.has(a.control))throw Error('Control released while waiting')
      inputs.push({n,event:structuredClone(a.event)})
      return null
    }
    reject('unexpected desktop action')
  }
  for(const name of ['getDisplayMedia','getUserMedia']){
    if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,name,{value:()=>reject('physical media access')})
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
        case 'plugin:window|is_minimized':
        case 'plugin:window|is_maximized':return false
        case 'plugin:window|is_fullscreen':return full
        case 'plugin:window|set_fullscreen':
          check(payload.label==='main'&&payload.value===!full,'invalid fullscreen change')
          consume(payload.value?'fullscreen-on':'fullscreen-off')
          full=payload.value
          return null
        case 'plugin:window|inner_size':return {width:innerWidth,height:innerHeight}
        case 'plugin:window|scale_factor':return 1
        case 'call':return structuredClone(await call(payload.method,payload.args || {}))
        default:reject('unexpected platform command '+op)
      }
    },
  }
  Object.defineProperty(window,'__nocaScreensCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,changes,permits,visionChecks,running:desktops.running,inputs,frames,viewing:[...tickets.values()],
    held:!!release,reading,starting,released,busySeen,controls:[...controls.values()].map(g=>g.n),
    subscriptions:[...events.values()].filter(e=>e==='tauri://resize').length,
  })})
}

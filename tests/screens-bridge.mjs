// Installed by isolated-ui with page.addInitScript before any application code.
// The only pixels available to this fixture are drawn below on a detached canvas.
export function screensBridge({origin}){
  if(location.origin!==origin||window!==window.top)return
  const faults=[],calls=[],grants=[],choices=[],tracks=[],released=[]
  const callbacks=new Map(),events=new Map(),layouts=[]
  const moveListeners=()=>[...events].filter(([handler,event])=>event==='tauri://move'&&callbacks.has(handler))
  const resizeListeners=()=>[...events].filter(([handler,event])=>event==='tauri://resize'&&callbacks.has(handler))
  const reject=reason=>{faults.push(reason);throw Error('Rejected screen fixture operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj&&Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=(n,length=32)=>n.toString(16).padStart(length,'0')
  const now=1735689600000,project=id(401),chat=id(402),other=id(403)
  const first=id(1001,64),second=id(1002,64)
  const displays=[
    {id:first,number:1,x:0,y:0,width:1920,height:1080,primary:true,current:true,moveRestricted:false},
    {id:second,number:2,x:-1080,y:-340,width:1080,height:1920,primary:false,current:false,moveRestricted:false},
  ]
  const draft='Private draft stays unchanged.'
  const state={
    project,chat,managedInstalled:false,
    profile:{id:id(400),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'en',timezone:'UTC',
      zoom:100,density:'normal',start:'home',offline:true,energy:'balanced',theme:'graphite',motion:false},
    settings:{model:'',mode:'Diretta',task:'Chat',context:4096,limit:512,budget:80000,
      preset:'Bilanciato',temperature:.55,instructions:''},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Screen workshop',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[chat,other].map((id,i)=>({id,title:'Workshop '+(i+1),draft:i?'':draft,refs:[],created:now,modified:now})),
    messages:[],models:[],catalog:[],connection:null,objects:[],usage:0,notes:[],favorites:[],recent:[],
    jobs:[],downloads:{active:[],waiting:[]},assets:[],tags:[],transfers:[],portable:false,
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:false,adapters:[]}
  let permit=null,picker='',pending=null,lease=null,serial=500,counter=0,active=null,halt=null,reopening=false
  let deferred=null,visionCheck='',windowReview=null,switchReply=null
  const windowRecords=[]
  let minimized=false,allowMinimize=false,minimizes=0,minimizeReads=0
  const sessions=new Set()
  const alive=()=>tracks.filter(track=>track.readyState==='live').length
  const source=(kind)=>{
    check(!alive(),'a second source was opened before stopping the first')
    const canvas=document.createElement('canvas')
    canvas.width=640
    canvas.height=360
    const ctx=canvas.getContext('2d',{alpha:false})
    const paint=()=>{
      ctx.fillStyle='#141414'
      ctx.fillRect(0,0,640,360)
      ctx.fillStyle='#282828'
      ctx.fillRect(0,0,640,48)
      ctx.fillStyle='#b8b8b8'
      ctx.font='bold 14px Arial'
      ctx.fillText('WORKSHOP    /    SAMPLE '+(kind==='window'?'WINDOW':'DISPLAY'),30,30)
      ctx.fillStyle='#eeeeee'
      ctx.font='bold 32px Arial'
      ctx.fillText('Sprint overview',30,108)
      const tasks=['Review navigation','Check screen sizes','Collect feedback']
      for(let i=0;i<tasks.length;i++){
        const y=151+i*55
        ctx.fillStyle=i===0?'#e7e7e7':'#353535'
        ctx.fillRect(30,y,18,18)
        ctx.font='18px Arial'
        ctx.fillStyle='#dddddd'
        ctx.fillText(tasks[i],67,y+15)
        ctx.fillStyle='#393939'
        ctx.fillRect(30,y+34,560,1)
      }
      // Stable visual markers for confirming the final frame's origin and scale.
      ctx.fillStyle='#fafafa'
      ctx.fillRect(550,85,40,40)
      ctx.fillStyle='#070707'
      ctx.fillRect(550,145,40,40)
    }
    paint()
    const stream=canvas.captureStream(8)
    const track=stream.getVideoTracks()[0]
    const settings=track.getSettings.bind(track)
    const surface=kind==='tab'?'browser':kind==='unknown'?undefined:kind==='window'?'window':'monitor'
    const data={track,surface,stream}
    Object.defineProperty(track,'getSettings',{value:()=>({...settings(),displaySurface:data.surface})})
    tracks.push(track)
    active=data
    if(kind==='audio'){
      // An inert descriptor tests rejection without creating any audio device.
      const extra={kind:'audio',readyState:'live',stop(){this.readyState='ended'}}
      tracks.push(extra)
      Object.defineProperties(stream,{
        getAudioTracks:{value:()=>[extra]},getTracks:{value:()=>[track,extra]},
      })
    }
    if(kind==='multiple'){
      const extra=track.clone()
      tracks.push(extra)
      stream.addTrack(extra)
    }
    const tick=()=>{
      if(track.readyState!=='live'){canvas.width=canvas.height=0;return}
      paint()
      setTimeout(tick,180)
    }
    setTimeout(tick,50)
    return stream
  }
  async function fakePicker(hints){
    check(picker&&!pending&&!state.paused&&!state.stopped,'unapproved picker')
    check(hints?.audio===false&&hints.video?.displaySurface==='monitor'&&
      hints.video.frameRate?.max<=15&&hints.video.frameRate.ideal<=hints.video.frameRate.max&&
      hints.selfBrowserSurface==='exclude'&&hints.systemAudio==='exclude'&&
      hints.windowAudio==='exclude'&&hints.surfaceSwitching==='exclude','unsafe preview constraints')
    const kind=picker
    picker=''
    choices.push(kind)
    if(kind==='denied')throw new DOMException('No shared source','NotAllowedError')
    if(kind==='late')return new Promise(resolve=>{pending=()=>resolve(source('monitor'))})
    return source(kind)
  }
  const forbidden=()=>reject('attempted device, clipboard, file or native chooser access')
  const media=Object.freeze({getDisplayMedia:fakePicker,getUserMedia:forbidden,enumerateDevices:forbidden})
  Object.defineProperty(navigator,'mediaDevices',{value:media})
  Object.defineProperty(navigator,'clipboard',{value:Object.freeze({read:forbidden,readText:forbidden,write:forbidden,writeText:forbidden})})
  for(const name of ['showOpenFilePicker','showSaveFilePicker','showDirectoryPicker'])Object.defineProperty(window,name,{value:forbidden})
  Object.defineProperty(HTMLInputElement.prototype,'showPicker',{value:forbidden})
  addEventListener('click',event=>{
    if(event.target instanceof HTMLInputElement&&event.target.type==='file'){
      event.preventDefault()
      event.stopImmediatePropagation()
      forbidden()
    }
  },true)
  addEventListener('securitypolicyviolation',e=>faults.push('CSP '+e.violatedDirective))
  function refresh(){
    let seen=false
    for(const [handler,event] of events)if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
      seen=true
    }
    check(seen,'missing fixture refresh subscription')
  }
  function command(input){
    if(typeof input==='object'){
      check(['place','list','focus','window','audit'].includes(input.action)&&[1,2].includes(input.display)&&!permit,'bad explicit permission')
      permit=input
      return
    }
    switch(input){
      case 'pc-switch-resolve':
        check(!!switchReply&&!lease&&!windowReview&&!alive(),'expected a direct switch without native review')
        switchReply(null)
        switchReply=null
        return
      case 'pc-list-blur':
        check(lease?.organize&&!document.hidden&&!minimized&&!windowReview&&!alive()&&!pending,
          'expected a managed list and a visible main window')
        lease=null // Native focus loss has already invalidated the list.
        window.dispatchEvent(new Event('blur'))
        return
      case 'pc-blur':
        check(!!windowReview&&!minimized&&!alive(),'expected a simulated system confirmation')
        window.dispatchEvent(new Event('blur'))
        return
      case 'pc-command':
        check(!permit&&!lease&&!pending&&!alive()&&!windowReview,'unexpected shortcut')
        permit={action:'restore-draft'}
        return
      case 'pc-minimize':
        check(!!windowReview&&!minimized&&!pending&&!alive(),'unexpected app action minimize')
        minimized=true
        return
      case 'pc-resolve':
      case 'pc-applied-before-cancel':
        check(windowReview?.revoked&&!lease,'late reply without prior revocation')
        windowReview.finish(input==='pc-resolve'?'revoked':'applied')
        windowReview=null
        return
      case 'blur-only':
        check(!minimized&&(pending||alive()),'unexpected blur')
        window.dispatchEvent(new Event('blur'))
        return
      case 'permit-minimize':
        check(!minimized&&!allowMinimize&&(pending||alive()),'unexpected title-bar action')
        allowMinimize=true
        return
      case 'silent-frame-minimize':
        check(!minimized&&!allowMinimize&&!pending&&!alive()&&!document.hidden&&resizeListeners().length===1&&
          document.querySelector('[data-screen="review"]')&&document.querySelector('.desk-image canvas')?.width>1,
          'expected a reviewed still and one minimize observer')
        // Change only the host state. No resize, blur, visibility or title-bar event.
        minimized=true
        return
      case 'system-minimize':case 'silent-minimize':{
        check(!minimized&&!allowMinimize&&(pending||alive()),'unexpected system action')
        minimized=true
        // The document stays visible. Some WebView2 hosts do not emit a
        // DOM resize, and a picker can already have taken window focus.
        if(input==='system-minimize'){
          const listeners=resizeListeners()
          check(listeners.length===1,'expected a single active window observer')
          for(const [handler,event] of listeners){
            callbacks.get(handler)({event,id:handler,payload:{width:0,height:0}})
          }
        }
        return
      }
      case 'restore-window':
        check(minimized&&!alive()&&!pending&&!allowMinimize,'preview leaked on restore')
        minimized=false
        return
      case 'drag-1':case 'drag-2':case 'preview-drag-1':{
        // Simulate moving Carbon in the title bar. The only notification
        // is the Tauri event, which the hidden map may not be listening for.
        const listeners=moveListeners()
        const target=displays[input==='drag-2'?1:0]
        const preview=input==='preview-drag-1'
        check(preview?alive()===1&&active?.track.readyState==='live':listeners.length&&!alive(),'unexpected move source')
        check(!target.current&&!lease&&!permit&&!pending&&!picker,'invalid simulated move')
        displays.forEach(display=>{display.current=display===target})
        for(const [handler,event] of listeners){
          callbacks.get(handler)({event,id:handler,payload:{x:target.x+30,y:target.y+48}})
        }
        return
      }
      case 'secondary-only':{
        // Fresh native layout fixture for the next visit to Screens.
        check(!document.querySelector('.screen-desk')&&!alive()&&!pending&&!lease&&!permit&&!picker,'busy layout')
        displays.forEach(display=>{
          display.current=!display.primary
          display.moveRestricted=display.primary
        })
        return
      }
      case 'reopen':
        check(!reopening&&alive()===1,'unexpected command palette approval')
        reopening=true
        return
      case 'monitor':case 'window':case 'audio':case 'tab':case 'unknown':case 'multiple':case 'denied':case 'late':
        check(!picker&&!pending&&!alive(),'overlapping synthetic source')
        picker=input
        return
      case 'resolve':
        check(!!pending,'missing picker response')
        pending()
        pending=null
        return
      case 'vision-ready':case 'vision-missing':
        check(!visionCheck&&alive()===1&&!pending&&!lease,'unauthorized inventory request')
        visionCheck=input
        return
      case 'lose-before-switch':case 'lose-before-frame':{
        const button=document.querySelector(input==='lose-before-switch'?'[data-screen="switch"]':'[data-screen="ask"]')
        check(button&&active?.track.readyState==='live','missing action or track')
        // Lose the source before the UI receives a timeupdate or ended event.
        active.track.stop()
        button.click()
        return
      }
      case 'hold-layout':
        check(!deferred&&alive()===1&&!lease&&!pending,'unexpected deferred map')
        deferred='hold'
        return
      case 'release-layout':
        check(typeof deferred==='function','missing deferred map')
        deferred()
        deferred=null
        return
      case 'detach':
        check(active?.track.readyState==='live','no track to detach')
        active.stream.removeTrack(active.track)
        active.stream.dispatchEvent(new MediaStreamTrackEvent('removetrack',{track:active.track}))
        return
      case 'ended':
        check(active?.track.readyState==='live','no track to end')
        active.track.stop()
        active.track.dispatchEvent(new Event('ended'))
        return
      case 'changed':
        check(active?.track.readyState==='live','no track to change')
        active.surface='browser'
        document.querySelector('[data-screen="view"]')?.dispatchEvent(new Event('timeupdate'))
        return
      case 'rejectHalt':
        check(!!halt,'missing global stop')
        halt(Error('Simulated stop failure'))
        halt=null
        return
      case 'pause':state.paused=true;break
      case 'halted':state.paused=true;state.stopped=true;break
      case 'resume':state.paused=false;state.stopped=false;break
      case 'other':state.chat=other;break
      case 'original':state.chat=chat;break
      case 'it':case 'en':state.profile.locale=input;break
      case 'light':case 'dark':case 'graphite':state.profile.theme=input;break
      default:reject('unknown simulation')
    }
    refresh()
  }
  function call(method,a){
    calls.push(method)
    if(['snapshot','system','remote.signal'].includes(method)){
      check(Object.keys(a).every(k=>k==='project'||k==='chat')&&
        (a.project===undefined||a.project===project)&&
        (a.chat===undefined||a.chat===chat||a.chat===other),'unexpected data on a background read')
    }
    if(method==='snapshot')return state
    if(method==='system')return {...system,at:Date.now()}
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    if(method==='global'){
      check(a.action==='stop'&&!halt&&!alive(),'capture must be stopped before global IPC')
      return new Promise((_,reject)=>{halt=reject})
    }
    const fields=extra=>check(exact(a,'project chat'+(extra?' '+extra:''))&&a.project===project&&a.chat===state.chat,
      'unexpected fields or scope in '+method)
    if(method==='draft'){
      fields('text refs')
      check(permit?.action==='restore-draft'&&a.chat===chat&&a.text===draft&&
        Array.isArray(a.refs)&&!a.refs.length,'only the prior synthetic chat draft can be restored')
      permit=null
      return null
    }
    if(method==='preferences'){
      fields('key value')
      check(reopening&&a.key==='recent'&&Array.isArray(a.value)&&a.value.length===1&&a.value[0]==='schermi',
        'only the approved screen command id may be recorded')
      reopening=false
      state.recent=[...a.value]
      return null
    }
    if(method==='desktop.screens.release'){
      check(exact(a,'project chat session')&&a.project===project&&sessions.has(a.session)&&!released.includes(a.session),
        'invalid window-list release')
      released.push(a.session)
      if(windowReview?.session===a.session)windowReview.revoked=true
      if(lease?.session===a.session)lease=null
      return null
    }
    check(!state.paused&&!state.stopped,'operation while paused')
    if(method==='desktop.inventory'){
      fields()
      check(!alive()&&!pending&&!lease,'video active during OCR inventory')
      return {edge:4096,pixels:8388608,languages:['en-US','it-IT']}
    }
    if(method==='vision.inventory'){
      fields()
      check(visionCheck&&!alive()&&!pending&&!lease&&!document.querySelector('[data-screen="view"]')?.srcObject,
        'vision inventory before an explicit request and full teardown')
      const missing=visionCheck==='vision-missing'
      visionCheck=''
      return {engines:['qwen','omni'].map(id=>({id,ready:!(missing&&id==='omni'),edge:640,pixels:230400}))}
    }
    if(method==='desktop.screens.layout'){
      fields()
      layouts.push(a.chat===chat?'original':'other')
      if(deferred==='hold'){
        check(!alive()&&!lease&&!document.querySelector('[data-screen="view"]')?.srcObject,
          'preview must be detached before requesting the map')
        const result=structuredClone(displays)
        return new Promise(resolve=>{deferred=()=>resolve(result)})
      }
      return displays
    }
    if(method==='desktop.screens.audit'){
      fields()
      check(permit?.action==='audit'&&!lease&&!windowReview&&!pending&&!alive(),'unexpected audit')
      permit=null
      grants.push('audit')
      return windowRecords.slice(0,16)
    }
    const action=method.match(/^desktop\.screens\.(place|list|focus|window)$/)?.[1]
    check(action&&permit?.action===action,'unapproved IPC '+method)
    fields(action==='window'?'display session target action consent':
      action==='focus'?'display session target consent':
      action==='list'&&permit.organize?'display consent manage':'display consent')
    const display=displays.find(d=>d.number===permit.display)
    check(display?.id===a.display&&a.consent===true,'wrong display or missing consent')
    const approval=permit
    permit=null
    grants.push(action+':'+display.number)
    if(action==='place'){
      check(!display.current&&!display.moveRestricted,'move to current or restricted screen')
      lease=null
      displays.forEach(d=>{d.current=d===display})
      return null
    }
    if(action==='list'){
      check(!windowReview&&!pending&&!alive(),'cannot list during another review or capture')
      check(approval.organize?a.manage===true:!('manage' in a),'unexpected request for window controls')
      const windows=[
        {key:id(++serial),name:'Sample Notes',actions:['focus','maximize','left','right']},
        {key:id(++serial),name:'Workshop Tasks',actions:['focus','restore']},
      ]
      // The first window also supports right, but must be excluded from a
      // second step even though all target keys have changed since step one.
      if(approval.pair){
        check(approval.organize,'layout requested from the basic app switcher')
        windows[1].actions.push('right')
      }
      if(approval.organize)windows.push({key:id(++serial),name:'Unavailable app',actions:[]})
      else windows.forEach(w=>{delete w.actions})
      if(approval.excludedOnly){
        check(approval.organize&&!approval.pair,'unexpected filtered review')
        for(const entry of windows){entry.name='Ambiguous app';entry.actions=[]}
      }
      const session=id(++serial)
      sessions.add(session)
      lease={session,windows,display:display.id,chat:a.chat,organize:!!approval.organize}
      if(approval.blurBeforeReply)command('pc-list-blur')
      return {session,windows}
    }
    check(lease&&lease.session===a.session&&lease.display===a.display&&lease.chat===a.chat&&
      lease.windows.some(w=>w.key===a.target&&w.name===approval.name),'wrong application, stale session or unapproved target')
    check(lease.organize===(action==='window'),'permission unexpectedly crossed app modes')
    if(action==='window'){
      check(!windowReview&&!pending&&!alive()&&a.action===approval.verb&&
        lease.windows.find(w=>w.key===a.target).actions.includes(a.action),'wrong or unavailable window action')
      const result=status=>{
        windowRecords.unshift({at:now+windowRecords.length,action:a.action,status})
        return {action:a.action,status}
      }
      if(approval.status==='hold'){
        return new Promise(resolve=>{
          windowReview={session:a.session,revoked:false,finish:status=>resolve(result(status))}
        })
      }
      lease=null
      return result(approval.status)
    }
    if(approval.refuse)throw Error('Focus denied')
    lease=null
    if(approval.status==='hold'){
      check(!switchReply&&!windowReview,'one direct switch at a time')
      return new Promise(resolve=>{switchReply=resolve})
    }
    return null
  }
  window.isTauri=true
  window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:(_,handler)=>callbacks.delete(handler)}
  window.__TAURI_INTERNALS__={
    metadata:{currentWindow:{label:'main'},currentWebview:{windowLabel:'main',label:'main'}},
    callbacks,
    transformCallback(fn,once=false){
      const id=++counter
      callbacks.set(id,value=>{if(once)callbacks.delete(id);fn?.(value)})
      return id
    },
    unregisterCallback:id=>callbacks.delete(id),
    runCallback:(id,value)=>callbacks.get(id)?.(value),
    async invoke(op,payload={}){
      switch(op){
        case 'plugin:event|listen':events.set(payload.handler,payload.event);return payload.handler
        case 'plugin:event|unlisten':events.delete(payload.eventId);return null
        case 'plugin:webview|set_webview_zoom':return null
        case 'plugin:window|is_minimized':
          check(payload.label==='main','wrong window read')
          minimizeReads++
          return minimized
        case 'plugin:window|minimize':
          check(payload.label==='main'&&allowMinimize&&!minimized&&!alive()&&
            !document.querySelector('[data-screen="view"]')?.srcObject,
            'preview must be stopped synchronously before minimize IPC')
          allowMinimize=false
          minimized=true
          minimizes++
          return null
        case 'plugin:window|is_maximized':
        case 'plugin:window|is_fullscreen':return false
        case 'plugin:window|inner_size':return {width:innerWidth,height:innerHeight}
        case 'plugin:window|scale_factor':return 1
        case 'call':return structuredClone(await call(payload.method,payload.args||{}))
        default:reject('unexpected platform command '+op)
      }
    },
  }
  Object.defineProperty(window,'__screensCommand',{value:command})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    armed:navigator.mediaDevices===media&&media.getDisplayMedia===fakePicker,
    minimized,minimizes,minimizeReads,resizeObservers:resizeListeners().length,
    faults,calls,grants,choices,live:alive(),created:tracks.length,pending:!!pending,
    pcWaiting:!!windowReview,pcRevoked:!!windowReview?.revoked,pcEvents:windowRecords.length,
    leased:!!lease,releaseCount:released.length,awaiting:permit?.action||picker||(reopening?'reopen':''),
    moveReady:moveListeners().length>0,layouts,recent:state.recent,delayed:typeof deferred==='function',
    display:displays.find(d=>d.current)?.number,offline:state.profile.offline,
    messages:state.messages.length,draft:state.chats[0].draft,
  })})
}

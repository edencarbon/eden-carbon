// Serialized only in tests/isolated-ui.mjs. Every API below is a non-media fake.
// Neither the app nor the scenario may fall through to a real device or Tauri.
export function voiceBridge({origin}){
  if (location.origin!==origin || window!==window.top) return
  const faults=[],calls=[],events=new Map(),callbacks=new Map()
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(100),chat=id(101),GiB=1024**3
  const model={id:'a'.repeat(64),name:'Fixture model',context:8192,format:'Q4',tags:[],bytes:5*GiB}
  const settings={model:model.id,mode:'Diretta',task:'Chat',context:4096,limit:512,budget:8000,backend:'auto',
    temperature:.55,preset:'Bilanciato',instructions:'Test'}
  const state={
    project,chat,settings,profile:{id:id(102),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'en',
      timezone:'UTC',zoom:100,density:'normal',start:'voice',offline:true,energy:'balanced',theme:'dark',motion:false},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Esempio locale',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[{id:chat,title:'Bozza',draft:'',refs:[],created:now,modified:now}],usage:0,
    messages:[],models:[model],catalog:[model],connection:null,objects:[],notes:[],assets:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
  }
  let counter=0, issued=0, session, sequence=0, rights
  const pending=new Map(), delayed=new Set(), expected=new Set()
  const counts={enumerations:0,captures:0,tracks:0,contexts:0,connections:0,reads:0,plays:0,
    recognitions:0,revocations:0,live:0,speaking:0,blobs:0}
  const connected={input:true,output:true}
  let source,player,mic='',sink='',deny=false,failList=false
  const define=(obj,name,value)=>Object.defineProperty(obj,name,{value,configurable:true})
  const blocked=()=>reject('real audio, permission or credential API')
  const requireAction=name=>check(expected.delete(name),'unexpected '+name)
  async function gate(name){
    if(delayed.delete(name))await new Promise(resolve=>pending.set(name,resolve))
  }
  function refresh() {
    check(events.size>0,'missing refresh listener')
    for (const [handler,event] of events) if(event==='carbon'){
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
    }
  }

  const devices=new EventTarget()
  devices.getDisplayMedia=devices.selectAudioOutput=blocked
  devices.enumerateDevices=async()=>{
    check(!!session,'enumeration without consent')
    counts.enumerations++
    if(failList)throw Error('unavailable')
    const list=[
      {kind:'videoinput',deviceId:'unused',label:'Never show this camera'},
      {kind:'audioinput',deviceId:'default',label:'System input'},
      {kind:'audiooutput',deviceId:'default',label:'System output'},
    ]
    if(connected.input)list.push({kind:'audioinput',deviceId:'in',label:'Studio microphone'})
    if(connected.output)list.push({kind:'audiooutput',deviceId:'out',label:'Private headphones'})
    await gate('list')
    return list
  }
  devices.getUserMedia=async constraints=>{
    requireAction('capture')
    check(!!session&&rights.input&&constraints.video===false&&constraints.audio.deviceId?.exact==='in','input route')
    mic='in'
    counts.captures++
    if(deny){deny=false;throw new DOMException('Denied','NotAllowedError')}
    await gate('capture')
    check(connected.input,'unknown microphone')
    counts.live++
    counts.tracks++
    const track={
      readyState:'live',onended:null,
      stop(){if(this.readyState==='live'){this.readyState='ended';counts.live--}},
    }
    return {getTracks:()=>[track],getAudioTracks:()=>[track]}
  }

  class FakeInputContext{
    constructor({sampleRate}){
      check(expected.has('capture')&&sampleRate===16000,'unrequested input context')
      counts.contexts++
      this.sampleRate=sampleRate
      this.audioWorklet={addModule:async()=>{}}
    }
    createMediaStreamSource(stream){
      check(stream.getTracks()[0]?.readyState==='live','dead track connected')
      return {connect:node=>{source=node;counts.connections++}}
    }
    async resume(){}
    async close(){counts.contexts--}
  }
  class FakeProcessor{
    constructor(context,name,options){
      check(context instanceof FakeInputContext&&name==='eden-voice-capture'&&options.numberOfOutputs===0,'real worklet')
      this.port={onmessage:null,close(){}}
    }
    disconnect(){if(this===source)source=undefined}
  }
  class FakeOutput{
    async setSinkId(id){
      check(id==='out'&&connected.output&&!!rights?.output,'output route')
      sink=id
      await gate('sink')
    }
    async play(){
      requireAction('play')
      check(!!session&&rights.output&&this.src==='blob:fixture'&&connected.output&&sink==='out','playback route')
      check(!player,'two players')
      counts.plays++
      counts.speaking++
      player=this
    }
    pause(){if(this===player){counts.speaking--;player=undefined}}
    removeAttribute(){this.src=''}
    load(){}
  }

  define(navigator,'mediaDevices',devices)
  define(navigator,'credentials',{get:blocked,create:blocked,store:blocked})
  define(navigator,'permissions',{query:blocked,request:blocked})
  for(const name of ['getUserMedia','webkitGetUserMedia','mozGetUserMedia'])define(navigator,name,blocked)
  define(window,'AudioContext',FakeInputContext)
  define(window,'AudioWorkletNode',FakeProcessor)
  define(window,'Audio',FakeOutput)
  for(const name of ['webkitAudioContext','SpeechRecognition','webkitSpeechRecognition','MediaRecorder']){
    define(window,name,class{constructor(){blocked()}})
  }
  define(window,'speechSynthesis',{speak:blocked,getVoices:blocked})
  for(const name of ['play','load','setSinkId'])define(HTMLMediaElement.prototype,name,blocked)
  define(URL,'createObjectURL',blob=>{
    check(blob.type==='audio/wav'&&blob.size===3,'unknown blob')
    counts.blobs++
    return 'blob:fixture'
  })
  define(URL,'revokeObjectURL',url=>{
    check(url==='blob:fixture','unexpected blob release')
    counts.blobs--
  })

  async function call(method,a){
    calls.push(method)
    if(method==='snapshot')return state
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    if(method==='system')return {gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,
      diskFree:200e9,diskTotal:500e9,threadProfiles:{eco:1,balanced:2,performance:2},at:now,engine:null,
      engineAvailable:true,adapters:[]}
    check(a.project===project&&a.chat===chat,'wrong project or chat')
    if(method==='voice.inventory'){
      check(exact(a,'project chat'),'unexpected inventory fields')
      return {engines:[{id:'reader',name:'Sample',lang:'en',mode:'voice'}],whisper:true}
    }
    if(method==='voice.begin'){
      requireAction('grant')
      check(!session&&exact(a,'project chat consent input output')&&a.consent===true&&
        (a.input||a.output)&&!state.stopped&&!state.paused,'invalid grant')
      rights={input:a.input,output:a.output}
      session=id(400+(++issued))
      sequence=0
      const result={session,seconds:1200}
      await gate('grant')
      return result
    }
    if(method==='connection.preview'||method==='chat.send'){
      const preview=method==='connection.preview'
      requireAction(preview?'preview':'send')
      const fields='project chat text refs connection history'
      check(!!session&&state.connection?.managed&&!state.connection.cloud&&state.connection.active&&
        state.connection.id===a.connection&&exact(a,preview?fields:fields+' digest consent')&&
        a.history===false&&Array.isArray(a.refs)&&!a.refs.length&&a.text==='Sample text','unexpected voice route')
      if(preview){
        await gate('preview')
        return {text:a.text,digest:'c'.repeat(64),bytes:11,reserve:100}
      }
      check(a.consent===true&&a.digest==='c'.repeat(64),'missing reviewed digest')
      const receipt={id:id(811),message:id(812)}
      state.jobs=[{id:receipt.id,kind:'chat',status:'done',spec:{message:receipt.message,settings},created:now,modified:now}]
      state.messages=[{id:receipt.message,role:'assistant',text:'Local fixture response',status:'done',meta:{},created:now}]
      return receipt
    }
    check(!!session&&a.session===session,'missing session')
    if(method==='voice.revoke'){
      check(exact(a,'project chat session'),'unexpected revoke fields')
      counts.revocations++
      session=rights=undefined
      return null
    }
    check(Number.isSafeInteger(a.sequence)&&a.sequence>sequence,'sequence')
    sequence=a.sequence
    if(method==='voice.stop'){
      check(exact(a,'project chat session sequence'),'unexpected stop fields')
      return null
    }
    check(a.consent===true,'missing per-call consent')
    if(method==='voice.recognize'){
      requireAction('recognize')
      check(rights.input&&exact(a,'project chat session sequence consent pcm engine language')&&
        a.engine==='whisper'&&a.language==='en'&&atob(a.pcm).length===4800,'unexpected transcript')
      counts.recognitions++
      await gate('recognize')
      return {text:'Synthetic transcript',elapsed:13,duration:150}
    }
    if(method==='voice.synthesize'){
      requireAction('synthesize')
      check(rights.output&&exact(a,'project chat session sequence consent text rate engine')&&
        a.engine==='reader'&&a.rate===0&&a.text==='Sample text','unexpected read')
      counts.reads++
      sink=''
      return {wav:'AAAA',duration:1,elapsed:12}
    }
    reject('unexpected IPC '+method)
  }

  function command([op,arg]){
    switch(op){
      case 'arm':expected.add(arg);return
      case 'defer':delayed.add(arg);return
      case 'release':
        check(pending.has(arg),'missing pending fixture')
        pending.get(arg)()
        pending.delete(arg)
        return
      case 'frames':
        check(counts.live===1&&!!source?.port.onmessage,'mock input not connected')
        for(let i=0;i<3;i++)source.port.onmessage({data:new Int16Array(800).fill(2000)})
        return
      case 'blur':window.dispatchEvent(new Event('blur'));return
      case 'hide':
        define(document,'hidden',true)
        document.dispatchEvent(new Event('visibilitychange'))
        define(document,'hidden',false)
        document.dispatchEvent(new Event('visibilitychange'))
        return
      case 'input':case 'output':
        connected[op]=arg
        devices.dispatchEvent(new Event('devicechange'))
        return
      case 'fail-list':failList=arg;return
      case 'deny':deny=true;return
      case 'end':check(!!player,'expected playback');player.onended();return
      case 'unsupported':delete HTMLMediaElement.prototype.setSinkId;return
      case 'connection':
        state.connection=arg ? {active:true,id:id(arg==='renewed'?902:901),cloud:arg==='cloud',
          managed:arg!=='manual',pending:false,engine:'Basalt',model:'Voice fixture',port:12345} : null
        break
      case 'paused':case 'stopped':state[op]=arg;break
      case 'locale':state.profile.locale=arg;break
      case 'light':state.profile.mode='advanced';state.profile.theme='light';break
      default:reject('invalid simulation')
    }
    refresh()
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
  define(window,'__voice',command)
  define(window,'__isolatedReport',()=>structuredClone({faults,calls,counts,mic,sink,rights,issued,
    session:!!session,pending:[...pending.keys()],expected:[...expected],delayed:[...delayed],
    protected:navigator.mediaDevices===devices&&window.Audio===FakeOutput&&window.AudioContext===FakeInputContext&&
      window.AudioWorkletNode===FakeProcessor&&HTMLMediaElement.prototype.play===blocked}))
}

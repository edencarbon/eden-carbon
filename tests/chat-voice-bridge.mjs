// Serialized only in tests/isolated-ui.mjs. Every API below is a non-media fake.
// Neither the app nor the scenario may fall through to a real device or Tauri.
export function chatVoiceBridge({origin}){
  if (location.origin!==origin || window!==window.top) return
  const faults=[],calls=[],events=new Map(),callbacks=new Map()
  let fullscreen=false, nextFullscreen
  const reject=code=>{faults.push(code);throw Error('Rejected mock operation')}
  const check=(ok,code)=>{if(!ok)reject(code)}
  const exact=(obj,keys)=>obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
  const now=1735689600000
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(100),chat=id(101),GiB=1024**3
  // Three speech chunks. The first two deliberately repeat, so locating
  // a caption from the beginning of the reply would rewind too far.
  const repeated='Repeated '+'intro '.repeat(21)+'phrase.'
  const savedPhrases=[repeated,repeated,'Final '+'detail '.repeat(20)+'phrase.']
  const turnSpeech=[]
  const beforeSymbols='Read this complete sentence before the trailing symbols. It should reach the end.'
  const callReplies={
    symbols:beforeSymbols+' '+'…'.repeat(220),
    ellipsis:'…',
    emoji:'👍',
    link:'**Completed** [answer](https://example.invalid/never-speak-this-url)',
    code:'```js\nconst neverSpeakThisCode = 42\n```',
  }
  const model={id:'a'.repeat(64),name:'Fixture model',context:8192,format:'Q4',tags:[],bytes:5*GiB}
  const settings={model:model.id,mode:'Diretta',task:'Chat',context:4096,limit:512,budget:8000,backend:'auto',
    temperature:.55,preset:'Bilanciato',instructions:'Test'}
  const state={
    project,chat,settings,profile:{id:id(102),name:'Utente',greeting:'Bentornato',mode:'simple',locale:'en',
      timezone:'UTC',zoom:100,density:'normal',start:'chat',offline:true,energy:'balanced',theme:'dark',motion:false},
    stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    spaces:[{id:'s',name:'Studio e compiti',icon:'folder',private:0}],
    projects:[{id:project,name:'Esempio locale',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[{id:chat,title:'Bozza',draft:'',refs:[],created:now,modified:now}],usage:0,
    messages:[],models:[model],catalog:[model],connection:null,objects:[],notes:[],assets:[],
    favorites:null,recent:null,jobs:[],downloads:{active:[],waiting:[]},tags:[],transfers:[],portable:false,
  }
  let counter=0, issued=0, session, sequence=0, rights, source, player, textReady=false
  let pending, delayed='', controls=true, deny=false, seconds=1200
  let missOnce=false, missedReads=0
  const counts={captures:0,tracks:0,contexts:0,plays:0,submissions:0,reads:0,recognitions:0,revocations:0,cancellations:0,blobs:0}
  const define=(obj,name,value)=>Object.defineProperty(obj,name,{value,configurable:true})
  const blocked=()=>reject('real audio, permission or credential API')
  function refresh(){
    for(const [handler,event] of events)if(event==='carbon')
      callbacks.get(handler)?.({event,id:handler,payload:{kind:'refresh'}})
  }
  async function gate(name){
    if(delayed===name){
      delayed=''
      await new Promise(resolve=>{pending=resolve})
    }
  }
  const devices=new EventTarget()
  devices.getDisplayMedia=devices.selectAudioOutput=devices.enumerateDevices=blocked
  devices.getUserMedia=async constraints=>{
    check(session && rights.input && !player && !counts.tracks && constraints.video===false && constraints.audio.channelCount===1,'invalid capture')
    counts.captures++
    if(deny){deny=false;throw new DOMException('Denied','NotAllowedError')}
    await gate('capture')
    const track={readyState:'live',onended:null,stop(){if(this.readyState==='live'){this.readyState='ended';counts.tracks--}}}
    counts.tracks++
    return {getTracks:()=>[track],getAudioTracks:()=>[track]}
  }
  class FakeInputContext{
    constructor({sampleRate}){
      check(session && rights.input && sampleRate===16000 && !counts.contexts,'unrequested input context')
      counts.contexts++
      this.sampleRate=sampleRate
      this.audioWorklet={addModule:async()=>{}}
    }
    createMediaStreamSource(stream){
      check(stream.getTracks()[0]?.readyState==='live','dead track connected')
      return {connect:node=>{source=node}}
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
    async play(){
      check(session && rights.output && this.src==='blob:fixture' && !player && counts.tracks===0,'playback overlaps capture')
      player=this;counts.plays++
    }
    pause(){if(this===player)player=undefined}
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
    if(method==='snapshot'){
      if(missOnce){
        missOnce=false
        missedReads++
        throw Error('Temporary local read failure')
      }
      return state
    }
    if(method==='remote.signal')return {running:false,expires:null,pending:0}
    if(method==='system')return {gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,
      diskFree:200e9,diskTotal:500e9,active:true,threadProfiles:{eco:1,balanced:2,performance:2},at:now,engine:null,
      engineAvailable:true,adapters:[]}
    check(a.project===project&&a.chat===chat,'wrong project or chat')
    if(method==='managed.status'){
      check(exact(a,'project chat') && !session,'unexpected engine lookup')
      if(state.managedBusy) {
        const weight={id:'d'.repeat(64),name:'Detached Basalt fixture',bytes:8*GiB}
        return {installed:true,state:'ready',ready:true,attached:false,model:weight.name,selected:weight.id,
          choices:[weight],live:{id:weight.id,generation:id(808)}}
      }
      return {installed:false}
    }
    if(method==='asset.add'){
      check(!session && exact(a,'project chat name text') && a.name==='fixture.txt' &&
        a.text==='synthetic file','unexpected file')
      await gate('asset')
      return {id:id(360),type:'file',name:'fixture.txt'}
    }
    if(method==='draft'){
      check(!a.refs.length||a.refs.length===1&&a.refs[0]?.id===id(360),'unexpected attachments')
      if (a.text==='Reviewed'||a.text==='Before device change') await gate('draft')
      state.chats[0].draft=a.text
      state.chats[0].refs=a.refs
      return null
    }
    if(method==='voice.inventory'){
      check(exact(a,'project chat'),'unexpected inventory fields')
      if(controls==='turbo-repair')return {whisper:false,whisperRepair:'missing',engines:[
        {id:'windows',name:'Windows',lang:'en',mode:'voice'},
      ]}
      if(controls==='windows-only')return {whisper:false,engines:[
        {id:'windows',name:'Windows',lang:'en',mode:'voice'},
      ]}
      return !controls?{engines:[],whisper:false}:{whisper:true,engines:[
        {id:'windows',name:'Windows',lang:'en',mode:'voice'},
        {id:'kokoro:fixture',name:'Kokoro',lang:'en',mode:'voice',recommended:true},
        {id:'whisper-turbo:en',name:'Whisper Turbo',lang:'en',mode:'dictation',recommended:true},
      ]}
    }
    if(method==='voice.begin'){
      check(!session && a.consent===true && !state.stopped&&!state.paused,'invalid grant')
      if(a.call){
        check(exact(a,'project chat input output consent call model connection autoSend')&&a.input===true&&a.output===true&&a.autoSend,'invalid call')
        check(!state.chats[0].draft&&!state.chats[0].refs.length&&a.model===(state.connection?.model||model.id)&&a.connection===(state.connection?.id??null),'incorrect model')
        check(!state.connection||state.connection.managed&&!state.connection.cloud,'provider not local')
      }else if(a.input===false)check(exact(a,'project chat input output consent')&&a.output===true,'invalid read-only grant')
      else check(exact(a,'project chat input output consent')&&a.input===true&&a.output===false,'invalid dictation')
      rights=a
      session=id(400+(++issued));sequence=0;textReady=false
      const result={session,seconds}
      await gate('grant')
      return result
    }
    if(method==='job.action'){
      check(a.id===state.jobs.at(-1)?.id && a.action==='cancel','incorrect cancel')
      state.jobs.at(-1).status='cancelled';counts.cancellations++;return null
    }
    check(!!session&&a.session===session,'missing session for '+method)
    if(method==='voice.revoke'){
      check(exact(a,'project chat session'),'unexpected revoke fields')
      session=rights=undefined;textReady=false;counts.revocations++;return null
    }
    check(Number.isSafeInteger(a.sequence)&&a.sequence>sequence,'sequence')
    sequence=a.sequence
    if(method==='voice.stop'){textReady=false;await gate('stop');return null}
    check(a.consent===true,'missing per-call consent')
    if(method==='voice.recognize'){
      check(!counts.tracks && rights.input && exact(a,'project chat session sequence consent pcm engine language') &&
        a.engine==='whisper-turbo:en'&&a.language==='en'&&atob(a.pcm).length>=6400,'unexpected transcript')
      counts.recognitions++
      await gate('recognize')
      textReady=a.session===session
      return {text:'Synthetic phrase',elapsed:13,duration:1500}
    }
    if(method==='voice.call.send'){
      check(exact(a,'project chat session sequence consent model connection')&&rights.autoSend&&textReady&&
        a.model===rights.model&&a.connection===rights.connection,'wrong turn')
      textReady=false
      counts.submissions++
      const n=counts.submissions,receipt={id:id(811+n),message:id(960+n)}
      state.jobs.push({id:receipt.id,kind:'chat',status:'running',spec:{message:receipt.message,settings,voiceCall:true},created:now,modified:now})
      state.messages.push({id:id(3000+n),role:'user',text:'Synthetic phrase',seq:n*2,status:'done',meta:{},created:now},
        {id:receipt.message,role:'assistant',text:'Partial',seq:n*2+1,status:'streaming',meta:{},created:now})
      await gate('send')
      return receipt
    }
    if(method==='voice.synthesize'){
      if(rights.call){
        const message=state.messages.at(-1)
        const job=state.jobs.at(-1)
        check(message?.role==='assistant'&&message.status==='done'&&job?.status==='done'&&
          job.spec.message===message.id,'speech before turn completed')
        turnSpeech.push(a.text)
      }
      const saved=!rights.input && state.messages.at(-1)?.text===savedPhrases.join(' ')
      const source=state.messages.at(-1)?.text
      const expected=rights.call && source===callReplies.code?'The reply contains code. You can read it in the chat.':
        source===callReplies.emoji || source===callReplies.ellipsis?'You can read the reply in the chat.':
        source===callReplies.symbols?beforeSymbols:'Completed answer'
      check(!counts.tracks && rights.output&&a.engine==='kokoro:fixture'&&
        (saved?savedPhrases.includes(a.text):a.text===expected),'wrong speech or partial response')
      counts.reads++
      await gate('read')
      return {wav:'AAAA',duration:1,elapsed:12}
    }
    reject('unexpected IPC '+method)
  }
  function command([op,value]){
    switch(op){
      case 'fullscreen':
        check(nextFullscreen===undefined && value===!fullscreen,'unexpected fullscreen request')
        nextFullscreen=value
        return
      case 'defer':delayed=value;return
      case 'release':check(!!pending,'missing delay');pending();pending=undefined;return
      case 'deny':deny=true;return
      case 'setup':controls=value;return
      case 'voice-receipt': {
        controls=value
        const tiny={id:'b'.repeat(64),repo:'fixture',revision:'c'.repeat(40),
          file:'tiny.bin',format:'GGML',name:'Whisper Tiny',bytes:128,
          component:'package',code:'whisper-tiny',license:'MIT'}
        state.transfers=[{id:tiny.id,meta:tiny,size:128,done:128,state:'done',updated:value===true?1001:1000}]
        break
      }
      case 'voice-only':
        state.models=value?[]:[model]
        state.settings.model=value?'':model.id
        break
      case 'voice-profile':
        check(!session&&['new','registered','offline'].includes(value),'unexpected voice profile')
        state.profile.offline=value==='offline'
        state.personalCount=value==='registered'?1:0
        break
      case 'expiry':seconds=value;return
      case 'cancelJob':
        state.messages.at(-1).status=state.jobs.at(-1).status='cancelled'
        break
      case 'ordinary-job':
        if(value){
          check(!session,'reading should be inactive')
          state.messages.push({id:id(7888),role:'assistant',text:'Continuing',seq:888,status:'streaming',meta:{},created:now})
          state.jobs.push({id:id(7889),kind:'chat',status:'running',spec:{message:id(7888),settings},created:now,modified:now})
        }else{
          check(state.jobs.at(-1)?.id===id(7889)&&state.jobs.at(-1)?.status==='running','reading stopped another job')
          state.messages.pop()
          state.jobs.pop()
        }
        break
      case 'reader-example':
        check(!session&&state.messages.at(-1)?.status==='done','idle reader and finished reply required')
        state.messages.at(-1).text=savedPhrases.join(' ')
        break
      case 'markup':
        check(state.messages.at(-1)?.status==='done','finished reply required')
        state.messages.at(-1).text='**Completed** [answer](https://example.invalid/never-speak-this-url)'
        break
      case 'miss-completion':
        check(state.jobs.at(-1)?.status==='running'&&!missOnce,'expected a running turn')
        state.messages.at(-1).text='Completed answer'
        state.messages.at(-1).status=state.jobs.at(-1).status='done'
        // The worker completed, but its final notification never arrived.
        // The first follow-up read also fails. No other event delivers it.
        missOnce=true
        return
      case 'complete':
        check(value==null||Object.hasOwn(callReplies,value),'unknown call reply')
        state.messages.at(-1).text=value==null?'Completed answer':callReplies[value]
        state.messages.at(-1).status=state.jobs.at(-1).status='done'
        break
      case 'speak':
      case 'silence':{
        check(counts.tracks===1&&!!source?.port.onmessage,'missing mock track')
        const frames=op==='speak'?31:600
        for(let i=0;i<frames;i++)source?.port.onmessage({data:new Int16Array(800).fill(op==='speak'&&i<5?2400:0)})
        return
      }
      case 'ended':check(!!player,'expected playback');player.onended();return
      case 'blur':window.dispatchEvent(new Event('blur'));return
      case 'device':devices.dispatchEvent(new Event('devicechange'));return
      case 'hide':
        define(document,'hidden',true)
        document.dispatchEvent(new Event('visibilitychange'))
        define(document,'hidden',false)
        return
      case 'replaceDraft':state.chats[0].draft=value;break
      case 'locale':state.profile.locale=value;break
      case 'mode':check(!session&&['simple','advanced'].includes(value),'mode while speaking');state.profile.mode=value;break
      case 'light':state.profile.theme='light';state.profile.accent='ocean';break
      case 'paused':state.paused=value;break
      case 'busy':state.managedBusy=value;state.managedInstalled=value;break
      case 'binding':
        state.connection=value?{active:true,engine:'Basalt',managed:value!=='manual',pending:false,cloud:value==='cloud',
          model:'Managed fixture',id:id(value==='changed'?700:701),port:11220}:null
        break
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
        case 'plugin:window|is_maximized':return false
        case 'plugin:window|is_fullscreen':return fullscreen
        case 'plugin:window|set_fullscreen':
          check(payload.label==='main' && payload.value===!fullscreen && payload.value===nextFullscreen,
            'unrequested fullscreen change')
          fullscreen=payload.value
          nextFullscreen=undefined
          return null
        case 'plugin:window|inner_size':return {width:innerWidth,height:innerHeight}
        case 'plugin:window|scale_factor':return 1
        case 'call':return structuredClone(await call(payload.method,payload.args || {}))
        default:reject('unexpected platform command '+op)
      }
    },
  }
  define(window,'__chatVoice',command)
  define(window,'__isolatedReport',()=>structuredClone({faults,calls,counts,turnSpeech,issued,missedReads,pending:!!pending,session:!!session,
    playing:!!player,draft:state.chats[0].draft,protected:navigator.mediaDevices===devices&&window.Audio===FakeOutput&&
      window.AudioContext===FakeInputContext&&window.AudioWorkletNode===FakeProcessor&&HTMLMediaElement.prototype.play===blocked}))
}

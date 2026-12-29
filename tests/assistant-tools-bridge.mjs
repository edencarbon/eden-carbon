// Static inputs only. The model, old conversation, receipts and snapshots never
// leave this isolated browser context. Nothing reads a file or invokes a tool.
export const assistantToolsFixture={
  natural:'Show me my models',
  windows:{computer:'Controlla il mio computer',list:'Mostrami le finestre aperte',
    maximize:'Massimizza una finestra',notepad:'Apri il blocco note',quote:'«Apri il blocco note»'},
  model:'Fixture local GGUF',
  draft:'Keep my notes open for now.',
  turns:[
    {text:'Which EDEN tools help me organize a project?',tool:'shell'},
    {text:'How does EDEN keep my chats separate?',tool:'constructor'},
    {text:'What does a NOCA action look like in EDEN?',markdown:'EDEN:noca_start'},
    {text:'Where can I adjust the text size in EDEN?',tool:'settings'},
    {text:'Where do I change the EDEN color theme?',tool:'settings'},
    {text:'Which local models are available in EDEN on this device?',tool:'models'},
    {text:'I am done with the NOCA desktops. How can I free up resources in EDEN?',tool:'noca_stop'},
  ],
}

export function assistantToolsBridge({origin,fixture}) {
  if(location.origin!==origin||window!==window.top)return
  const faults=[],calls=[],sent=[],shown=new Set(),recent=[],events=new Map(),callbacks=new Map()
  const reject=why=>{faults.push(why);throw Error('Rejected fixture request')}
  const check=(ok,why)=>{if(!ok)reject(why)}
  const exact=(value,keys)=>value&&Object.keys(value).sort().join(' ')===keys.split(' ').sort().join(' ')
  const id=i=>i.toString(16).padStart(32,'0')
  const project=id(100),chat=id(101),now=Date.now()-60000
  const model={id:'a'.repeat(64),name:fixture.model,context:8192,format:'Q4',tags:[],
    source:'Fixture',architecture:'synthetic',installed:now,tested:0,bytes:1000000000}
  const thread={id:chat,title:'Reading suggestions',draft:'',refs:[],created:now,modified:now}
  const state={
    project,chat,settings:{model:'',mode:'Diretta',task:'Chat',context:4096,limit:512,
      budget:80000,preset:'Bilanciato',temperature:.55,instructions:''},
    profile:{id:id(102),name:'Fixture',greeting:'Welcome',mode:'advanced',locale:'en',
      timezone:'UTC',zoom:100,density:'normal',start:'chat',offline:true,energy:'balanced',theme:'dark',motion:false},
    spaces:[{id:'s',name:'Collection',icon:'folder',private:0}],
    projects:[{id:project,name:'Fixture project',space:'s',data:{},modified:now,archived:0,favorite:0}],
    chats:[thread],stopped:false,paused:false,intro:true,update:{auto:false,available:false,dismissed:false,version:'0.0.0'},
    usage:0,models:[],catalog:[],connection:null,objects:[],assets:[],notes:[],messages:[],jobs:[],
    downloads:{active:[],waiting:[]},favorites:[],recent:[],tags:[],transfers:[],portable:false,managedInstalled:false,
  }
  const system={gpu:null,cpu:1,threads:2,cores:2,total:8e9,used:2e9,available:6e9,diskFree:200e9,diskTotal:500e9,
    threadProfiles:{eco:1,balanced:2,fast:2,available:2},at:now,engine:null,engineAvailable:true,adapters:[]}
  let counter=0,snapshots=0,served=0,gesture,navigation,pending,waiting=false,protectFocus=false
  let pc=false,permit='',lease,pcSeq=1000,noteReview,pcReply='cancelled'
  const pcEvents=[],display='1'.repeat(64),otherDisplay='2'.repeat(64)
  // Only a trusted click on the inner review can arm a host operation.
  // A local text request, list, keyboard focus or arbitrary reply cannot.
  addEventListener('click',event=>{
    if(!pc||!event.isTrusted)return
    const button=event.target.closest?.('button')
    if(!button)return
    if(button.matches('[data-chat-tool="open"]')){
      check(!permit&&!lease&&!pending&&!sent.length,'unexpected tools menu')
      permit='tools'
    }
    if(button.matches('dialog[data-front] button[type=submit]')&&document.querySelector('[data-pc-chat]')){
      const text=button.textContent.trim()
      if(text==='Show windows')permit='list'
      else if(text==='Show available apps')permit='manage'
      else reject('unrecognised Windows list approval')
    }
    if(button.matches('[data-screen="pc-choice"][data-window-action="maximize"]'))permit='maximize'
    if(button.matches('[data-pc-note-yes]'))permit='notepad'
  },true)
  function pcCall(method,a){
    check(pc&&!sent.length&&!pending,'unexpected host request')
    const only=keys=>check(exact(a,'project chat'+(keys?' '+keys:'')),'unexpected PC fields')
    if(method==='desktop.screens.release'){
      only('session')
      check(lease&&a.session===lease.session,'unknown PC release')
      pcEvents.push('release')
      lease=null
      if(noteReview){noteReview('revoked');noteReview=undefined}
      return null
    }
    if(method==='desktop.screens.layout'){
      only('')
      check(!!document.querySelector('dialog [data-pc-chat]'),'unexpected layout')
      return [display,otherDisplay].map((id,i)=>({
        id,number:i+1,x:i*1920,y:0,width:1920,height:1080,primary:!i,current:!i,moveRestricted:false,
      }))
    }
    check(!!document.querySelector('dialog[open] [data-pc-chat]'),'background host request')
    if(method==='desktop.screens.list'){
      const action=a.manage===true?'manage':'list'
      check(!lease&&a.consent===true&&permit===action&&a.display===otherDisplay,'unreviewed window list')
      only(action==='manage'?'display consent manage':'display consent namesOnly')
      if(action==='list')check(a.namesOnly===true,'read-only list attempted to request switching')
      permit=''
      pcEvents.push(action)
      const key=id(++pcSeq),session=id(++pcSeq)
      lease={session,key,action}
      return {session,windows:[{name:'Sample Notes',key,...(a.manage?{actions:['focus','maximize']}:{})}]}
    }
    if(method==='desktop.screens.window'){
      only('display session target action consent')
      check(permit==='maximize'&&lease?.action==='manage'&&lease.key===a.target&&a.consent===true&&
        a.action===permit&&a.display===otherDisplay&&lease.session===a.session,'unreviewed Windows action')
      permit=''
      lease=null
      pcEvents.push('maximize')
      return {action:'maximize',status:'applied'}
    }
    if(method==='desktop.screens.notepad.prepare'){
      only('')
      check(!lease&&permit==='notepad','missing explicit Notepad approval')
      lease={session:id(++pcSeq),action:'notepad'}
      permit=''
      pcEvents.push('prepare')
      return lease.session
    }
    if(method==='desktop.screens.notepad'){
      only('consent session')
      check(!noteReview&&lease?.action==='notepad'&&lease.session===a.session&&a.consent===true,'invalid Notepad ticket')
      pcEvents.push(pcReply)
      if(pcReply==='hold')return new Promise(resolve=>{noteReview=resolve})
      lease=null
      return pcReply
    }
    reject('unexpected Windows operation '+method)
  }

  function turn({text,tool,markdown}) {
    const seq=state.messages.length+1,created=now+seq*1000
    const user={id:id(200+seq),seq,role:'user',text,status:'done',created,meta:{refs:[]}}
    const answer={id:id(201+seq),seq:seq+1,role:'assistant',status:'done',created:created+1,
      text:markdown??('Suggested tool · '+tool),meta:tool?{finish:'stop',edenTool:tool}:{finish:'stop'}}
    const job={id:id(300+seq),kind:'chat',title:'Fixture response',status:'done',finish:'stop',priority:5,attempt:1,
      created,modified:created+1,spec:{settings:{...state.settings,model:model.id},user:user.id,message:answer.id,
        refs:[],edenTools:true},result:{chat,text:answer.text,finish:'stop'}}
    return {user,answer,job}
  }
  function publish({user,answer,job}) {
    state.messages.push(user,answer)
    state.jobs.unshift(job)
    thread.modified=job.modified
    thread.draft=''
    thread.refs=[]
  }
  // Realistic older rows, including a complete valid job for the last message,
  // have no in-memory invitation from an explicit send in this page.
  publish(turn({text:'Show an old example.',markdown:'EDEN:noca_start'}))
  publish(turn({text:'Suggest one useful tool.',tool:'noca_start'}))

  // Catch even brief cards that disappear before a Playwright assertion.
  const record=element=>{
    if(element.hasAttribute('data-noca-command')&&
       (fixture.turns[served-1]?.tool!=='noca_stop'||element.getAttribute('data-noca-command')!=='stop'))
      faults.push('unexpected NOCA controls')
    const action=element.getAttribute('data-eden-proposal')
    if(action!==null)shown.add(served+'/'+action)
  }
  new MutationObserver(records=>{
    for(const entry of records) {
      if(entry.type==='attributes')record(entry.target)
      for(const node of entry.addedNodes)if(node.nodeType===1){
        record(node)
        node.querySelectorAll('[data-eden-proposal], [data-noca-command]').forEach(record)
      }
    }
  }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['data-eden-proposal','data-noca-command']})

  // Arm each send from a real Enter in this composer. No, Yes, a refresh or
  // a repeated invocation can never accidentally authorize another turn.
  addEventListener('keydown',event=>{
    if(!event.isTrusted||event.key!=='Enter'||event.repeat||event.shiftKey||
       !event.target.matches?.('.composer textarea'))return
    const value=event.target.value
    if(pc){
      check(Object.values(fixture.windows).includes(value)&&value!==fixture.windows.quote,'unexpected PC input')
      return
    }
    if(value===fixture.natural){
      check(!state.models.length&&!sent.length,'direct request must use an empty library')
      navigation='installati'
      return
    }
    check(!pending&&!gesture&&fixture.turns[sent.length]?.text===value,'unexpected composer input')
    gesture=value
  },true)
  addEventListener('click',event=>{
    if(!event.isTrusted||!event.target.closest?.('[data-eden-yes]'))return
    const action=event.target.closest('[data-eden-proposal]')?.getAttribute('data-eden-proposal')
    check((action==='settings'&&served===5)||(action==='models'&&served===6),'unexpected acceptance')
    navigation=action==='settings'?'impostazioni':'installati'
  },true)
  // Detect even a transient focus grab by a newly mounted proposal. A real
  // click on No is allowed to focus that button while dismissing the card.
  addEventListener('focusin',event=>{
    if(protectFocus&&event.target.closest?.('[data-eden-proposal]'))faults.push('unsolicited proposal focus')
  },true)
  addEventListener('pointerdown',event=>{
    if(event.isTrusted&&event.target.closest?.('[data-noca-decline="stop"]'))protectFocus=false
  },true)

  function call(method,a) {
    calls.push(method)
    const scoped=a.project===project&&a.chat===chat
    if(['snapshot','system'].includes(method)){
      check(exact(a,'project chat')&&(scoped||(!a.project&&!a.chat)),'unexpected read arguments')
      if(method==='system')return {...system,at:Date.now()}
      snapshots++
      if(pending&&!waiting){
        const draft=thread.draft
        publish(pending)
        if(protectFocus)thread.draft=draft
        pending=undefined
        served++
      }
      return state
    }
    check(scoped,'project or chat changed')
    if(method.startsWith('desktop.'))return pcCall(method,a)
    if(method==='extension.list'){
      check(pc&&permit==='tools'&&document.querySelector('dialog[open][data-front] [data-chat-pc]')&&
        exact(a,'project chat kind activeOnly')&&a.kind==='skill'&&a.activeOnly===true,'unexpected skill lookup')
      permit=''
      return []
    }
    if(method==='noca.status'){
      check(exact(a,'project chat')&&!pending&&fixture.turns[served-1]?.tool==='noca_stop',
        'unexpected NOCA status read')
      return {host:{file:true,wsl:true,pending:false,compute:true,hypervisor:true,ready:true},
        image:'a'.repeat(12),version:'fixture',registered:true,session:true,owned:true,record:{gateway:now},
        live:{phase:'open',models:false,routes:false,agent:false,probe:false}}
    }
    if(method==='draft'){
      check(exact(a,'project chat text refs')&&Array.isArray(a.refs)&&!a.refs.length&&
        (a.text===''||a.text===fixture.natural||a.text===fixture.draft||fixture.turns.some(t=>t.text===a.text)||
         pc&&Object.values(fixture.windows).includes(a.text)),'unexpected draft')
      thread.draft=a.text
      return null
    }
    if(method==='preferences'){
      check(exact(a,'project chat key value')&&a.key==='recent'&&Array.isArray(a.value)&&
        navigation&&a.value[0]===navigation&&a.value.every(id=>['installati','impostazioni'].includes(id)),
        'unexpected command history')
      recent.push(navigation)
      state.recent=[...a.value]
      navigation=undefined
      return null
    }
    check(method==='chat.send','unexpected IPC '+method)
    const next=fixture.turns[sent.length]
    check(next&&gesture===next.text&&!pending&&state.settings.model===model.id&&state.models.length===1&&
      exact(a,'project chat text refs edenTools')&&a.text===gesture&&a.edenTools===true&&
      Array.isArray(a.refs)&&!a.refs.length,'missing, repeated or altered model request')
    gesture=undefined
    sent.push(a.text)
    pending=turn(next)
    if(next.tool==='noca_stop'){
      // The reply only arrives while the user is composing another message.
      thread.draft=''
      waiting=true
    }
    return {id:pending.job.id,message:pending.answer.id}
  }
  function fixtureCommand(name){
    if(name==='pc-on'||name==='pc-off'){
      check(!pending&&!sent.length&&!lease&&!permit&&!noteReview&&!thread.draft,'unsafe PC fixture transition')
      pc=name==='pc-on'
      state.settings.task=pc?'Codice':'Chat'
    }else if(name==='pc-opened'||name==='pc-hold'){
      check(pc&&!lease&&!noteReview,'unexpected Notepad review')
      pcReply=name==='pc-opened'?'opened':'hold'
      return
    }else if(name==='select'){
      check(!state.models.length&&!sent.length&&!pending,'unexpected model selection')
      state.models=[model]
      state.settings.model=model.id
    } else if(name==='reply'){
      check(waiting&&pending&&thread.draft===fixture.draft&&
        document.activeElement?.matches('.composer textarea'),'expected a focused draft before the reply')
      waiting=false
      protectFocus=true
    } else check(name==='refresh'&&!pending,'unexpected fixture command')
    const listeners=[...events].filter(([handler,event])=>event==='carbon'&&callbacks.has(handler))
    check(listeners.length===1,'missing or duplicate refresh listener')
    for(const [handler,event] of listeners)callbacks.get(handler)({event,id:handler,payload:{kind:'refresh'}})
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
        case 'plugin:window|is_maximized':
        case 'plugin:window|is_fullscreen':return false
        case 'plugin:window|inner_size':return {width:innerWidth,height:innerHeight}
        case 'plugin:window|scale_factor':return 1
        case 'call':return structuredClone(await call(payload.method,payload.args || {}))
        default:reject('unexpected platform command '+op)
      }
    },
  }
  Object.defineProperty(window,'__assistantToolsFixture',{value:fixtureCommand})
  Object.defineProperty(window,'__isolatedReport',{value:()=>structuredClone({
    faults,calls,sent,served,recent,snapshots,shown:[...shown],model:!!state.models.length,
    pending:!!pending,armed:!!gesture,draft:thread.draft,pcEvents,
  })})
}

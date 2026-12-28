import {busyStates,changed,completed,desktopSession,expired,interrupted,invalid,nocaMethod,optionSpace,pending,planSetup,requireSetup,reviewScope,
 type SetupFile,type SetupInput,type SetupMethod,type SetupPlan} from './plan.ts'

import {voiceKit,voiceVerified} from './voice-kit.ts'

export type Phase='review'|'download'|'install'|'verify'|'desktops'|'agent'|'launch'
export type Work={phase:Phase;ready:number;total:number;remaining:number;doing?:string}
export type SetupDriver={
 check:()=>void
 now:()=>number
 read:(poll:boolean)=>Promise<SetupInput>
 enqueue:(id:string)=>Promise<{id:string}>
 install:(method:Exclude<SetupMethod,'files'|'noca.desktop'>|'noca.screens.prepare'|'component.verify')=>Promise<unknown>
 startDesktop:(slot:number)=>Promise<unknown>
 desktopStatus:()=>Promise<unknown>
 delay:()=>Promise<void>
 show:(work:Work)=>void
}
export const deadlineMs=2*60*60*1000
export const idleMs=10*60*1000
const receiptKey=({ready,receipt:t}:SetupFile)=>JSON.stringify([ready,t?.state,t?.updated,t?.done])

// Setup never adopts another operation or a running desktop. A standard
// Components click can only prepare the image, never start a desktop.
function desktopsInstalled(reply:unknown){
 const result=reply as Record<string,unknown>
 requireSetup(result&&Object.keys(result).length===4&&result.available===true&&result.busy===false&&
  Array.isArray(result.running)&&result.running.length===0&&typeof result.installed==='boolean',changed)
 return result.installed
}

// Each click owns a finite, immutable list. No setup is reconstructed from
// download history after restart or adopted from another feature's queue.
export async function runSetup(plan:SetupPlan,driver:SetupDriver){
 const initial=driver.now()
 const accepted=new Set<string>()
 const ready=new Map(plan.files.filter(f=>f.ready).map(f=>[f.pin.id,receiptKey(f)]))
 const last=new Map<string,number>()
 let progress=initial
 const check=()=>{
  driver.check()
  const now=driver.now()
  requireSetup(now>=initial&&now-initial<deadlineMs,expired)
 }
 const read=async(poll:boolean)=>{
  check()
  const data=await driver.read(poll)
  check()
  reviewScope(data.s,plan)
  return data
 }
 const show=(phase:Phase,remaining=0,doing?:string)=>driver.show({phase,total:plan.files.length,ready:ready.size,remaining,doing})
 async function inspect(poll:boolean){
  const next=planSetup(plan.code,await read(poll),plan.extras)
  requireSetup(plan.signature===next.signature,changed)
  requireSetup(!next.lowSpace,'Spazio insufficiente')
  for(const [i,file] of next.files.entries()){
   const id=file.pin.id,t=file.receipt
   if(ready.has(id)){
    requireSetup(ready.get(id)===receiptKey(file),changed)
   }else if(!accepted.has(id)){
    requireSetup(!t||!busyStates.includes(t.state),pending)
    requireSetup(receiptKey(plan.files[i])===receiptKey(file),changed)
   }else{
    requireSetup(t)
    requireSetup(file.ready||busyStates.includes(t.state),interrupted)
    if(file.ready)ready.set(id,receiptKey(file))
    if(file.ready||t.done>(last.get(id)??0))progress=driver.now()
    last.set(id,t.done)
   }
  }
  requireSetup(driver.now()-progress<idleMs,expired)
  return next
 }
 show('review',plan.bytes)
 let current=await inspect(false)
 for(const {pin,ready:exists} of plan.files){
  if(exists)continue
  show('download',current.bytes,pin.name)
  check()
  const reply=await driver.enqueue(pin.id)
  requireSetup(reply?.id===pin.id,invalid)
  accepted.add(pin.id)
  current=await inspect(true)
 }
 while(ready.size<plan.files.length){
  show('download',current.bytes)
  await driver.delay()
  current=await inspect(true)
 }
 // Read host, pinned inventory and receipts again immediately before the
 // native operation. A changed host must not turn a start into a repair.
 await inspect(false)
 check()
 if(plan.method==='files'){
  if(plan.code===voiceKit){
   show('verify')
   check()
   requireSetup(await driver.install('component.verify')===voiceVerified,invalid)
   await inspect(false)
  }
  return
 }
 show('install')
 check()
 const result=plan.method==='noca.desktop'?plan.existing:await driver.install(plan.method)
 requireSetup(plan.method==='cuda.install'?result===true:!!result&&typeof result==='object',invalid)
 show('verify')
 const verified=await read(false)
 requireSetup(completed(plan,verified),changed)
 const options=plan.extras
 if(!options)return
 // Bind optional writes to this exact gateway. Chat may use an existing
 // bridge to prepare its selected desktop, never to alter the agent.
 const receipt=result as {gateway?:number;agent?:number}
 const gateway=receipt.gateway,agent=receipt.agent,{version,image}=options
 function session(data:SetupInput,remaining:number,afterAgent=false){
  const n=data.noca
  requireSetup(n&&data.inv.stage===''&&n.version===version&&n.image===image&&
   typeof gateway==='number'&&Number.isSafeInteger(gateway)&&gateway>0&&n.record.gateway===gateway&&
   (afterAgent||n.record.agent===agent),changed)
  if(plan.method==='noca.desktop'){
   desktopSession(n)
   requireSetup(JSON.stringify(n.live?.basalt)===plan.existing?.bridge,changed)
  }else nocaMethod('noca-agent',n)
  requireSetup(!remaining||typeof data.diskFree==='number'&&Number.isFinite(data.diskFree)&&data.diskFree>=remaining,'Spazio insufficiente')
 }
 session(verified,optionSpace(options))
 if(options.desktops){
  show('desktops')
  check()
  await driver.delay()
  session(await read(false),optionSpace(options))
  check()
  const installed=desktopsInstalled(await driver.desktopStatus())
  check()
  if(!installed){
   session(await read(false),optionSpace(options))
   check()
   requireSetup(desktopsInstalled(await driver.install('noca.screens.prepare')),changed)
  }
  session(await read(false),optionSpace({desktops:false,agent:options.agent}))
  if(options.launch!==undefined){
   const slot=options.launch
   requireSetup(!options.agent&&Number.isInteger(slot)&&slot>=1&&slot<=8)
   show('launch')
   check()
   requireSetup(desktopsInstalled(await driver.desktopStatus()),changed)
   session(await read(false),0)
   check()
   const reply=await driver.startDesktop(slot) as Record<string,unknown>
   requireSetup(reply&&Object.keys(reply).length===4&&reply.available===true&&reply.installed===true&&
     reply.busy===false&&Array.isArray(reply.running)&&reply.running.length===1&&reply.running[0]===slot,changed)
  }
 }
 if(options.agent){
  show('agent')
  check()
  await driver.delay()
  check()
  if(options.desktops)requireSetup(desktopsInstalled(await driver.desktopStatus()),changed)
  session(await read(false),optionSpace({desktops:false,agent:true}))
  check()
  const issued=await driver.install('noca.agent') as {gateway?:number;agent?:number}
  requireSetup(issued?.gateway===gateway&&typeof issued?.agent==='number'&&Number.isSafeInteger(issued.agent)&&issued.agent>0,invalid)
  const done=await read(false)
  session(done,0,true)
  requireSetup(done.noca?.record.agent===issued.agent&&done.noca?.live?.agent===true,changed)
 }
}

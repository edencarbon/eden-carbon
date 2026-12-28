import {nocaControls,type NocaStatus} from '../noca-state.ts'
import {packageProblem,type CudaInventory,type Inventory,type PackageIssues} from '../package-state.ts'
import type {Catalog,State,Transfer} from '../types'
import {voiceAssets,voiceBlocked,voiceKit,voiceParts,voiceRuntime,voiceTitle} from './voice-kit.ts'

export type {CudaInventory}
export type SetupInput={s:State;inv:Inventory;cuda?:CudaInventory;noca?:NocaStatus;diskFree?:number}
export type SetupMethod='component.install'|'cuda.install'|'noca.setup'|'noca.start'|'noca.agent'|'noca.desktop'|'files'
export type NocaOptions=Readonly<{desktops:boolean;agent:boolean;launch?:number}>
type NocaExtras=NocaOptions&Readonly<{image:string;version:string}>
export type SetupFile={pin:Catalog;receipt?:Transfer;ready:boolean;remaining:number}
export type SetupPlan={
 code:string;method:SetupMethod;signature:string;files:SetupFile[];bytes:number
 scope:{profile:string;project:string;chat:string};online:boolean;name:string;lowSpace:boolean;extras?:NocaExtras
 existing?:Readonly<{gateway?:number;agent?:number;bridge?:string}>
}
export const changed='La configurazione è cambiata. Controlla i componenti e riprova.'
export const invalid='Pacchetto o trasferimento non valido. Controlla i file in Download.'
export const interrupted='Configurazione interrotta. I file già scaricati restano disponibili.'
export const expired='Tempo di configurazione scaduto. Controlla i file e riprova.'
export const visionBlocked='Controlla OmniVision-2 nella cartella Componenti.'
export function visionRecovery(inv:Inventory):Inventory['visionIssue']{
 if(inv.visionIssue===undefined)return
 // Never let an ambiguous receipt authorize repair or a fresh download.
 if(inv.installed.omnivision!==undefined)return 'blocked'
 if(inv.visionIssue==='script'||inv.visionIssue==='damaged')return inv.visionIssue
 return 'blocked'
}
export const pending='Un file è già in coda. Controlla il trasferimento in Download.'
export const windows='WSL2 non pronto. Controlla la virtualizzazione e il riavvio di Windows'
const stopFirst='Ferma la sessione NOCA prima di riavviare.'
export const stopDesktops='Termina prima il lavoro sui desktop Linux e fermali per continuare.'
const installed='Componente già installato'
const hash=/^[a-f0-9]{64}$/
export const runtimes=['python','torch-cpu','torch-cu130','ffmpeg','basalt','omnivision',voiceKit]
const torch=['python','filelock','typing-extensions','setuptools','sympy','networkx','jinja2','fsspec','mpmath','markupsafe']
const parts:Record<string,string[]>={
 'basalt':['basalt','python','numpy','psutil','pyyaml','pillow','jinja2','markupsafe','colorama','pypdf','regex','tqdm','basalt-cuda','basalt-ffmpeg'],
 'omnivision':['omnivision','python','numpy','flatbuffers','protobuf','packaging'],
 [voiceKit]:voiceParts,
 'torch-cpu':[...torch,'torch-cpu'],'torch-cu130':[...torch,'torch-cu130'],
 'whisper':['whisper','whisper-tiny'],'noca':['ubuntu','noca','cosign'],
}
// util::space_ok adds a 32 MiB safety margin even for a fully cached install.
// The first four allowances mirror components.rs. Basalt 0.11.0 checks the full
// uncompressed size of the 14 pinned archives before extracting. For
// OmniVision-2, round 117,467,548 bytes plus script, manifest and margin up.
const diskMargin=32*1024**2
export const extraction:Readonly<Record<string,number>>={
 python:65e6+diskMargin,'torch-cpu':850e6+diskMargin,'torch-cu130':9e9+diskMargin,ffmpeg:480e6+diskMargin,
 basalt:1_197_128_580+diskMargin,omnivision:150*1024**2,[voiceKit]:200*1024**2+diskMargin,
}
// A repair reuses the installed runtime, but each download still needs
// util::space_ok's margin. Pure verification needs no extra disk space.
export function voiceSpace(bytes:number,installed:boolean,missing:boolean){
 return bytes+(installed?(missing?diskMargin:0):extraction[voiceKit])
}
const reserve:Record<string,number>={
 cuda:800e6+diskMargin,...extraction,
 noca:4*1024**3,'noca-agent':4*1024**3,'noca-repair':4*1024**3,
}
export const optionSpace=({desktops,agent}:NocaOptions)=>((desktops?3:0)+(agent?4:0))*1024**3
export const busyStates=['queued','running','checking']
export function requireSetup(ok:unknown,reason=invalid):asserts ok{
 if(!ok)throw Error(reason)
}
export function sameScope(s:State|undefined|null,scope:SetupPlan['scope']){
 return !!s&&s.profile.id===scope.profile&&s.project===scope.project&&s.chat===scope.chat
}
export function reviewScope(s:State|null,plan:SetupPlan){
 requireSetup(s&&sameScope(s,plan.scope),changed)
 requireSetup(!s.stopped&&!s.paused&&(!plan.online||!s.profile.offline),interrupted)
 requireSetup(!plan.lowSpace,'Spazio insufficiente')
}
export function nocaMethod(code:string,n:NocaStatus):SetupMethod{
 const c=nocaControls(n,'','','')
 requireSetup(n.host.ready===true&&!n.host.pending&&n.host.compute&&n.host.hypervisor&&n.host.wsl,windows)
 if(code==='noca-agent')requireSetup(!n.live?.desktops,stopDesktops)
 requireSetup(!c.moving&&!c.needsStop&&!c.managed&&!n.live?.testing,stopFirst)
 if(code==='noca-agent'){
  requireSetup(c.ready&&n.record.gateway&&n.image,stopFirst)
  return 'noca.agent'
 }
 if(code==='noca-repair'){
  requireSetup(c.canStart,stopFirst)
  return 'noca.setup'
 }
 if(c.canStart)return 'noca.start'
 requireSetup(!n.owned&&!n.session&&!n.record.gateway,stopFirst)
 return 'noca.setup'
}
// A chat command can prepare one named desktop on an already-open gateway.
// It must never reconnect, repair or change the agent on that session.
export function desktopSession(n:NocaStatus){
 const c=nocaControls(n,'','','')
 requireSetup(n.host.ready&&!n.host.pending&&c.ready&&!c.needsStop&&!n.live?.testing&&n.record.gateway,changed)
 requireSetup(!n.live?.desktops,stopDesktops)
}

// Keep the receipts, staging group, and source covered by this one click
// separate from search results, local models and unrelated downloads.
function fileFor(pin:Catalog,s:State,issues?:PackageIssues):SetupFile{
 requireSetup(typeof pin?.id==='string'&&hash.test(pin.id)&&Number.isSafeInteger(pin.bytes)&&pin.bytes>0&&
  !!pin.file&&!!pin.revision&&!!pin.repo&&!!pin.license&&!!pin.url&&!pin.external&&!pin.weightkit&&
  (pin.component==='cuda'||pin.component==='package'&&!!pin.code&&!!pin.source))
 const matches=s.transfers.filter(t=>t.id===pin.id)
 requireSetup(matches.length<2)
 const t:Transfer|undefined=matches[0]
 if(!t)return {pin,ready:false,remaining:pin.bytes}
 const m=t.meta
 requireSetup(m?.id===pin.id&&m.component===pin.component&&m.revision===pin.revision&&m.bytes===pin.bytes&&
   m.repo===pin.repo&&m.file===pin.file&&m.license===pin.license&&m.url===pin.url&&
   (pin.component==='cuda'||m.source===pin.source)&&!m.external&&!m.weightkit&&
   (m.code===pin.code||pin.component==='cuda'&&pin.code==='basalt-cuda'&&m.code===undefined)&&
   t.size===pin.bytes&&Number.isSafeInteger(t.done)&&t.done>=0&&t.done<=pin.bytes&&Number.isSafeInteger(t.updated)&&
   [...busyStates,'paused','error','cancelled','removed','done'].includes(t.state))
 const problem=packageProblem(pin,t,issues)
 requireSetup(problem!=='blocked')
 const ready=t.state==='done'&&!problem
 const partial=busyStates.includes(t.state)||t.state==='paused'||t.state==='error'
 return {pin,receipt:t,ready,remaining:ready?0:partial?pin.bytes-t.done:pin.bytes}
}

// These links only choose a card. Never reconstruct a group from history
// or pass any part of the old approval to the next setup.
type SetupVisit={plan:SetupPlan;work:{phase:string};finished?:'failed'|'success'}
function groupedInstall(s:State,task?:SetupVisit){
 if(!task||task.finished==='success'||!sameScope(s,task.plan.scope))return
 const plan=task.plan
 if(plan.method==='component.install'&&['basalt','torch-cpu','torch-cu130'].includes(plan.code)&&
    plan.files.length>1&&!plan.extras)return plan
}
export function interruptedGroup(s:State,task?:SetupVisit){
 if(task?.finished==='failed'&&task.work.phase==='download')return groupedInstall(s,task)?.code
}
export function groupForTransfer(s:State,task:SetupVisit|undefined,row:Transfer){
 const plan=groupedInstall(s,task)
 if(!plan||row.state==='removed')return
 const pin=plan.files.find(file=>file.pin.id===row.id)?.pin
 if(!pin)return
 try{
  // The shared CUDA runtime can have a code-less receipt from System.
  // Apply the same complete pin checks as a fresh setup, including revision.
  if(fileFor(pin,s).receipt===row)return plan.code
 }catch{
  // A stale or ambiguous receipt must not redirect a different file.
 }
}

type CheckablePackage = {pin: Inventory['items'][number]; updated:number; scope:SetupPlan['scope']}

// Windows may have renamed a complete file before the receipt was committed.
// A cleared history row and zero recorded progress do not prove file absence.
// Resolve the trusted pin again at click time. Only native code reads the file.
export function localPackageChecks(s:State, inv:Inventory):CheckablePackage[] {
 const result:CheckablePackage[]=[]
 const scope={profile:s.profile.id,project:s.project,chat:s.chat}
 for(const transfer of s.transfers){
  // Cancellation normally leaves no file. Show a check only when the native
  // inventory found the final name for this exact receipt and no .part.
  const published=transfer.state==='cancelled'&&transfer.done===0&&
   inv.cancelledPackageChecks?.[transfer.id]===transfer.updated
  if(transfer.state!=='error'&&transfer.state!=='paused'&&!published)continue
  const meta=transfer.meta
  if(transfer.updated<=0||meta?.component!=='package'||meta.origin!=='vendor'||meta.ticket||meta.blocked)continue
  const pins=inv.items.filter(p=>p.id===transfer.id)
  const pin=pins[0]
  if(pins.length!==1||pin.component!=='package'||pin.origin!=='vendor'||pin.ticket||pin.blocked)continue
  try{
   if(fileFor(pin,s,inv.packageIssues).receipt===transfer)
    result.push({pin,updated:transfer.updated,scope})
  }catch{
   // A bad or duplicate receipt must not hide a different, valid component.
  }
 }
 return result
}

export function localPackageRequest(s:State|null,inv:Inventory,item:CheckablePackage){
 if(!s||!sameScope(s,item.scope)||s.stopped||s.paused||inv.stage)return
 const {pin:{id},updated,scope}=item
 if(!localPackageChecks(s,inv).some(x=>x.pin.id===id&&x.updated===updated))return
 return {...scope,id,updated,consent:true}
}

export function planSetup(code:string,{s,inv,cuda,noca,diskFree}:SetupInput,options?:NocaOptions):SetupPlan{
 requireSetup(!!s.profile.id&&!!s.project&&!!s.chat&&inv?.stage==='', 'Operazione in corso')
 if(code===voiceKit)requireSetup(inv.voiceIssue===undefined,voiceBlocked)
 if(code==='omnivision')requireSetup(inv.visionIssue===undefined,visionBlocked)
 const scope={profile:s.profile.id,project:s.project,chat:s.chat}
 const engineOnly=code==='whisper-engine'
 if(engineOnly)requireSetup(inv.whisperRepair==='missing',changed)
 const group=code==='noca-repair'?'noca':code==='basalt-zip'?'basalt':engineOnly?'whisper':code
 const linux=['noca','noca-agent','noca-repair'].includes(code)
 let method:SetupMethod='files',pins:Catalog[]=[],issues=inv.packageIssues
 if(linux){
  requireSetup(noca,windows)
  if(options?.launch!==undefined&&nocaControls(noca,'','','').ready){
   desktopSession(noca)
   method='noca.desktop'
  }else method=nocaMethod(code,noca)
 }else if(code==='cuda'){
  requireSetup(cuda&&cuda.packages.length===2&&cuda.packages.every(p=>p.component==='cuda'&&!p.code))
  requireSetup(cuda.cuda===false,installed)
  pins=cuda.packages
  issues=cuda.packageIssues
  method='cuda.install'
 }else if(code===voiceKit&&inv.installed[voiceKit]!==undefined){
  requireSetup(voiceRuntime(inv)==='installed',changed)
  method='files'
 }else if(runtimes.includes(code)){
  requireSetup(!inv.installed[code]&&!(code==='basalt'&&s.managedInstalled),installed)
  method='component.install'
 }else requireSetup(['whisper','whisper-engine','recall-e5','basalt-zip','strata'].includes(code))
 if(method==='files'||method==='noca.setup'||method==='component.install'){
  const keys=code==='basalt-zip'?[group]:inv.groups[group]
  const expected=code==='basalt-zip'?[group]:parts[group]||[group]
  requireSetup(keys&&keys.length===expected.length&&expected.every(key=>keys.includes(key)))
  // Validate the full group before narrowing a repair to the external files.
  const selected=engineOnly?['whisper']:code===voiceKit?(method==='files'?voiceAssets:voiceParts):keys
  pins=selected.map(key=>{
   const matches=inv.items.filter(item=>item.code===key)
   requireSetup(matches.length===1&&matches[0].component===(key==='basalt-cuda'?'cuda':'package'))
   return matches[0]
  })
 }
 requireSetup(new Set(pins.map(p=>p.id)).size===pins.length)
 const files=pins.map(pin=>fileFor(pin,s,issues))
 const bytes=files.reduce((sum,f)=>sum+f.remaining,0)
 const online=linux||files.some(f=>!f.ready)
 let extras:NocaExtras|undefined
 if(options){
  requireSetup(code==='noca'&&noca&&typeof options.desktops==='boolean'&&typeof options.agent==='boolean')
  const {launch}=options
  if(launch!==undefined)requireSetup(options.desktops&&!options.agent&&Number.isInteger(launch)&&launch>=1&&launch<=8)
  if(options.desktops||options.agent){
   requireSetup(typeof noca.version==='string'&&noca.version&&typeof noca.image==='string'&&/^[a-f0-9]{12}$/.test(noca.image))
   extras=Object.freeze({desktops:options.desktops,agent:options.agent,image:noca.image,version:noca.version,launch})
  }
 }
 const unpack=method==='noca.start'||method==='noca.desktop'||method==='files'?0:reserve[code]||0
 const required=code===voiceKit?voiceSpace(bytes,method==='files',online):bytes+unpack+(extras?optionSpace(extras):0)
 const lowSpace=!!required&&(diskFree===undefined||!Number.isFinite(diskFree)||diskFree<required)
 const existing=method==='noca.desktop'?Object.freeze({gateway:noca!.record.gateway,agent:noca!.record.agent,
  bridge:JSON.stringify(noca!.live?.basalt)}):undefined
 const signature=JSON.stringify([scope,code,method,pins.map(p=>[p.code,p.id,p.component,p.bytes,p.revision,p.file,p.repo,p.source,p.license,p.url]),
   linux&&[noca!.registered,noca!.record.gateway,noca!.record.agent,noca!.version,noca!.image,noca!.live?.phase],
   existing,extras,code===voiceKit&&method==='files'&&inv.installed[voiceKit].hash])
 const name=linux?'NVIDIA NOCA':code==='cuda'?'CUDA':group==='basalt'?'Basalt':group==='omnivision'?'OmniVision-2':group===voiceKit?voiceTitle:pins.find(p=>p.code===group)?.name||code
 return {scope,signature,method,code,name,files,bytes,online,lowSpace,extras,existing}
}

export function completed(plan:SetupPlan,{inv,s,cuda,noca}:SetupInput){
 if(plan.method==='cuda.install')return cuda?.cuda===true
 if(plan.method==='component.install'){
  const result=inv.installed[plan.code]
  if(!result?.hash||!hash.test(result.hash))return false
  // Legacy OmniVision copies are still usable, but an unversioned receipt
  // cannot confirm a new installation of the pinned ONNX runtime.
  if(plan.code==='omnivision')return inv.visionIssue===undefined&&result.version===plan.files.find(f=>f.pin.code==='omnivision')?.pin.revision
  if(plan.code===voiceKit){
   if(result.version!==plan.files.find(f=>f.pin.code===voiceKit)?.pin.revision)return false
   try{
    const assets=planSetup(voiceKit,{s,inv})
    return assets.method==='files'&&!assets.online&&assets.files.every(({pin})=>
     plan.files.some(original=>original.pin.id===pin.id&&original.pin.code===pin.code))
   }catch{return false}
  }
  return plan.code!=='basalt'||s.managedInstalled===true
 }
 if(plan.method==='files')return true
 if(!noca?.record.gateway||!noca.host.ready||noca.host.pending)return false
 const c=nocaControls(noca,'','','')
 if(plan.method==='noca.desktop')return c.ready&&!c.needsStop&&!noca.live?.testing&&!noca.live?.desktops
 return c.ready&&!c.managed&&(plan.method!=='noca.agent'||c.agent&&!!noca.record.agent)
}

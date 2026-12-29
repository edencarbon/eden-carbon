import type {Catalog,DeviceList,Transfer} from './types'

interface Pin extends Catalog {code:string;source:string;url:string}
type Issue='missing'|'blocked'
export type PackageIssues=Record<string,{kind:Issue;updated:number}>
export type CudaInventory=Pick<DeviceList,'cuda'|'cudaIncomplete'|'packages'> & {packageIssues?:PackageIssues}
export type CudaProbe=Pick<DeviceList,'cuda'|'items'|'issues'>
export interface Inventory {
  items:Pin[]
  groups:Record<string,string[]>
  stage:string
  installed:Record<string,{result?:string;at?:number;name?:string;version?:string;hash?:string}>
  whisperRepair?:Issue
  voiceIssue?:'script'|'path'|'python'|'archive'|'blocked'
  visionIssue?:'script'|'damaged'|'blocked'
  basaltIssue?:'cache'|'damaged'|'incomplete'
  cancelledPackageChecks?:Record<string,number>
  packageIssues?:PackageIssues
  cuda?:CudaInventory
}

// Directory presence is only a library inventory. Only an explicit llama.cpp
// probe can report a usable CUDA backend, regardless of the adapter's name.
export function cudaAvailability(present:boolean,probe?:CudaProbe){
  if(!present)return {state:'absent'} as const
  if(!probe||!probe.cuda)return {state:'untested'} as const
  const issue=probe.issues.find(s=>s.startsWith('CUDA · '))
  const devices=probe.items.filter(d=>d.kind==='CUDA'&&/^CUDA\d+$/.test(d.id))
  if(issue||!devices.length)return {state:'unavailable',issue} as const
  return {state:'ready',devices} as const
}

// History is optional. Only a matching receipt from the current profile
// and the latest local file check can describe a completed package.
export function packageProblem(pin:Catalog,t?:Transfer,issues?:PackageIssues):Issue|undefined{
  if(t?.state!=='done')return
  if(t.id!==pin.id||!t.meta||t.meta.component!==pin.component||t.meta.id!==pin.id
      ||t.done!==pin.bytes||t.size!==pin.bytes)return 'blocked'
  // The shared CUDA archive may already have a receipt from System without a
  // package code. Do not apply this exception to another file or revision.
  if(pin.code==='basalt-cuda'&&pin.component==='cuda'){
    if((t.meta.code!==undefined&&t.meta.code!==pin.code)||!pin.revision||t.meta.revision!==pin.revision||
        t.meta.bytes!==pin.bytes)return 'blocked'
  }else if(t.meta.code!==pin.code)return 'blocked'
  const issue=issues?.[pin.id]
  if(issue&&issue.updated===t.updated)return issue.kind
}

export const busyStates=['queued','running','checking']
const transferStates=[...busyStates,'paused','error','cancelled','removed','done']
export const isPackageHash=(value:string)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)

// The list and the setup plan must agree before showing a file as ready.
// In particular, receiving the last byte does not complete verification.
export function packageReceipt(pin:Catalog,transfers:Transfer[],issues?:PackageIssues){
  const [receipt,duplicate]:Array<Transfer|undefined>=transfers.filter(t=>t.id===pin.id)
  const m=receipt?.meta
  const validPin=isPackageHash(pin.id)&&Number.isSafeInteger(pin.bytes)&&pin.bytes>0&&
    !!pin.file&&!!pin.revision&&!!pin.repo&&!!pin.license&&!!pin.url&&!pin.external&&!pin.weightkit&&
    (pin.component==='cuda'||pin.component==='package'&&!!pin.code&&!!pin.source)
  const matches=!receipt||!!m&&m.id===pin.id&&m.component===pin.component&&m.revision===pin.revision&&m.bytes===pin.bytes&&
    m.repo===pin.repo&&m.file===pin.file&&m.license===pin.license&&m.url===pin.url&&
    (pin.component==='cuda'||m.source===pin.source)&&!m.external&&!m.weightkit&&
    (m.code===pin.code||pin.component==='cuda'&&pin.code==='basalt-cuda'&&m.code===undefined)&&
    receipt.size===pin.bytes&&Number.isSafeInteger(receipt.done)&&receipt.done>=0&&receipt.done<=pin.bytes&&
    Number.isSafeInteger(receipt.updated)&&transferStates.includes(receipt.state)
  const problem:Issue|undefined=validPin&&matches&&!duplicate?packageProblem(pin,receipt,issues):'blocked'
  const ready=receipt?.state==='done'&&!problem
  const running=!!receipt&&!problem&&busyStates.includes(receipt.state)
  const partial=receipt&&!problem&&(running||receipt.state==='paused'||receipt.state==='error')?receipt.done:0
  const remaining=ready?0:pin.bytes-partial
  return {receipt,problem,ready,running,remaining}
}

export function packageState(inv:Inventory,code:string,transfers:Transfer[],mode:'group'|'archive'='group'){
  // An external server needs just the published ZIP. Its receipt must not
  // imply that the managed runtime or any shared dependency is installed.
  const group=mode==='archive'&&(code==='basalt'||code==='whisper') ? [code] : inv.groups[code]
  if(!group?.length)return
  const files=[]
  for(const key of group){
    const pin=inv.items.find(item=>item.code===key)
    if(!pin)return
    const {problem,ready,running,remaining}=packageReceipt(pin,transfers,inv.packageIssues)
    files.push({pin,problem,ready,running,done:pin.bytes-remaining})
  }
  const missing=files.filter(f=>!f.ready).map(f=>f.pin)
  return {
    files,missing,complete:!missing.length,
    blocked:files.some(f=>f.problem==='blocked'),
    retry:files.some(f=>f.problem==='missing'),
    running:files.some(f=>f.running),
    size:files.reduce((sum,f)=>sum+f.pin.bytes,0),
    done:files.reduce((sum,f)=>sum+f.done,0),
  }
}

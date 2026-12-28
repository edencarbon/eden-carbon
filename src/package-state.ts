import type {Catalog,DeviceList,Transfer} from './types'

interface Pin extends Catalog {code:string;source:string;url:string}
type Issue='missing'|'blocked'
export type PackageIssues=Record<string,{kind:Issue;updated:number}>
export type CudaInventory=Pick<DeviceList,'cuda'|'packages'> & {packageIssues?:PackageIssues}
export type CudaProbe=Pick<DeviceList,'cuda'|'items'|'issues'>
export interface Inventory {
  items:Pin[]
  groups:Record<string,string[]>
  stage:string
  installed:Record<string,{result?:string;at?:number;name?:string;version?:string;hash?:string}>
  whisperRepair?:Issue
  voiceIssue?:'script'|'path'|'python'|'archive'|'blocked'
  visionIssue?:'script'|'damaged'|'blocked'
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

export function packageState(inv:Inventory,code:string,transfers:Transfer[],mode:'group'|'archive'='group'){
  // An external server needs just the published ZIP. Its receipt must not
  // imply that the managed runtime or any shared dependency is installed.
  const group=mode==='archive'&&(code==='basalt'||code==='whisper') ? [code] : inv.groups[code]
  if(!group?.length)return
  const files=[]
  for(const key of group){
    const pin=inv.items.find(item=>item.code===key)
    if(!pin)return
    const t=transfers.find(x=>x.id===pin.id)
    const problem=packageProblem(pin,t,inv.packageIssues)
    const ready=t?.state==='done'&&!problem
    const running=!!t&&['queued','running','checking'].includes(t.state)
    const partial=t&&(running||t.state==='paused'||t.state==='error')?Math.min(pin.bytes,t.done):0
    files.push({pin,problem,ready,running,done:ready?pin.bytes:partial})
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

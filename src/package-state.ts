import type {Catalog,Transfer} from './types'

interface Pin extends Catalog {code:string;source:string;url:string}
type Issue='missing'|'blocked'
export type PackageIssues=Record<string,{kind:Issue;updated:number}>
export interface Inventory {
  items:Pin[]
  groups:Record<string,string[]>
  stage:string
  installed:Record<string,{result:string;at:number}>
  packageIssues?:PackageIssues
}

// History is optional. Only a matching receipt from the current profile
// and the latest local file check can describe a completed package.
export function packageProblem(pin:Catalog,t?:Transfer,issues?:PackageIssues):Issue|undefined{
  if(t?.state!=='done')return
  if(t.id!==pin.id||!t.meta||t.meta.component!==pin.component||t.meta.code!==pin.code||t.meta.id!==pin.id
      ||t.done!==pin.bytes||t.size!==pin.bytes)return 'blocked'
  const issue=issues?.[pin.id]
  if(issue&&issue.updated===t.updated)return issue.kind
}

export function packageState(inv:Inventory,code:string,transfers:Transfer[]){
  const group=inv.groups[code]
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

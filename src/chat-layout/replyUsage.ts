import type {Metrics} from '../types'

// Only report a subset of a known total. A missing measurement in an older
// turn does not say whether any of its prompt was reused.
function subset(value:number|null|undefined,total:number|undefined){
  if(typeof total!=='number'||!Number.isSafeInteger(total)||total<=0||total>10_000_000)return
  if(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=total)return value
}

export function basaltUsage(meta:Metrics){
  if(meta.managed!==true||meta.external!==true||meta.cloud!==false||meta.backend!=='Basalt'||
     meta.estimated||meta.partialUsage)return
  const cached=subset(meta.cachedPrompt,meta.prompt)
  const reasoning=subset(meta.reasoning,meta.output)
  if(cached!==undefined||reasoning!==undefined)return {cached,reasoning}
}

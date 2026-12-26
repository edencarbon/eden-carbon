import type {System,Transfer} from '../types'

export type Engine='Basalt'|'Strata'

export function engineName(name?:string):Engine|undefined {
  return name==='Basalt'||name==='Strata'?name:undefined
}
export function engineForPackage(code?:string):Engine|undefined {
  return code==='basalt'?'Basalt':code==='strata'?'Strata':undefined
}

// A search shortcut never marks any GGUF as compatible or selects an adapter.
export const strataExample={target:'strata-gguf',query:'Muse-Glimmer-1.5-30B'} as const
export function catalogPreset(target?:string) {
  if(target===strataExample.target)return {format:'gguf',query:strataExample.query}
  const engine=engineName(target)
  return engine?{format:engine.toLowerCase(),query:''}:undefined
}

// Use the same completed data transfer in Downloads, Model Hub and Connections.
// The package download, file extension and server alias are three distinct things.
export function weightEngine(t:Transfer):Engine|undefined {
  const m=t.meta, engine=engineName(m.container)
  if(!engine || t.state!=='done' || m.origin!=='hf' || !m.external || m.component || m.blocked ||
     m.id!==t.id || typeof m.file!=='string' || !m.file.toLowerCase().endsWith('.'+engine.toLowerCase()))return
  return engine
}

export function engineFiles(engine:Engine,transfers:Transfer[]) {
  let weights=0,latest:Transfer|undefined
  for(const t of transfers) {
    if(weightEngine(t)===engine)weights++
    if(t.state==='done' && t.meta.component==='package' && t.meta.origin==='vendor' &&
       engineForPackage(t.meta.code)===engine && t.id===t.meta.id &&
       (!latest||t.updated>latest.updated))latest=t
  }
  // An old transfer is not proof of installation or of a matching current release.
  return {weights,revision:latest?.meta.revision}
}

type Adapter=System['adapters'][number]
function strataCandidate({vendor,name}:Adapter) {
  if(vendor==='NVIDIA')return /\b(?:RTX\s*(?:20|30|40|50)\d\d|GTX\s*10\d\d|Tesla\s*(?:P40|V100))(?!\d)/i.test(name)
  if(vendor==='AMD')return /\b(?:RX\s*(?:67|68|69|76|77|78|79|90)\d\d|R9700|Ryzen\s+AI\s+Max)(?!\d)/i.test(name)
  return vendor==='Intel' && /\bArc\b.*\bB\d{2,3}(?!\d)/i.test(name)
}

// These are hardware clues only. A matching name cannot prove CUDA capability,
// memory fit, service identity or the device selected in a third-party program.
export function gpuHint(engine:Engine,adapters:System['adapters']) {
  return engine==='Basalt'
    ?adapters.find(d=>d.vendor==='NVIDIA'&&d.compute==='12.0')
    :adapters.find(strataCandidate)
}

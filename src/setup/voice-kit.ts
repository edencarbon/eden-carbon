import type {Inventory} from '../package-state.ts'

export const voiceKit='voice-kit'
export const voiceTitle='Whisper Large v3 Turbo + Kokoro 82M'
export const voiceVerified='CarbonVoice-1 verificato. Nessun modello avviato.'
export const voiceRestored='File del motore vocale ripristinato.'
export const voiceBlocked='Controlla il motore vocale nella cartella Componenti.'

// Whisper's executable and these weights remain separate from CarbonVoice.
// Tiny is a smaller, independent download. Never add it to this approval.
export const voiceAssets=[
 voiceKit,'whisper','whisper-turbo','kokoro-lexicon',
 'kokoro-if-sara','kokoro-im-nicola','kokoro-af-heart','kokoro-am-michael',
 'kokoro-ef-dora','kokoro-em-alex','kokoro-ff-siwis',
]
export const voiceParts=[...voiceAssets,'espeak-ng','python','numpy','omnivision','flatbuffers','protobuf','packaging']

export function voiceRuntime(inv:Inventory){
 if(inv.voiceIssue!==undefined)return 'invalid'
 const receipt=inv.installed[voiceKit]
 if(receipt===undefined)return 'absent'
 const revision=inv.items.find(item=>item.code===voiceKit)?.revision
 return revision&&receipt?.version===revision&&typeof receipt.hash==='string'&&/^[a-f0-9]{64}$/.test(receipt.hash)
   ? 'installed' : 'invalid'
}

export type VoiceRecovery=
 | {kind:'file';repair:'script'|'path'|'python';file:string}
 | {kind:'archive';file:string}
 | {kind:'blocked'}

// Only the host chooses a missing file. Never convert an unknown response,
// a mixed inventory or a reported problem into a first-time installation.
export function voiceRecovery(inv:Inventory):VoiceRecovery|undefined{
 const repair=inv.voiceIssue
 if(repair===undefined)return
 if(inv.installed[voiceKit]!==undefined)return {kind:'blocked'}
 if(repair==='script'||repair==='path'||repair==='python'){
  return {kind:'file',repair,file:repair==='script'?'speak.py':repair==='path'?'python313._pth':'python.exe'}
 }
 if(repair==='archive'){
  const [pin,extra]=inv.items.filter(item=>item.code==='python')
  if(pin&&!extra&&pin.component==='package'&&!pin.external&&!pin.weightkit&&pin.file&&
   inv.packageIssues?.[pin.id]?.kind!=='blocked')return {kind:'archive',file:pin.file}
 }
 return {kind:'blocked'}
}

// Keep the original inventory for plan validation. After installation the
// source archives are optional and must not affect repair progress or size.
export function voiceFiles(inv:Inventory){
 return voiceRuntime(inv)==='installed' ? {...inv,groups:{...inv.groups,[voiceKit]:voiceAssets}} : inv
}

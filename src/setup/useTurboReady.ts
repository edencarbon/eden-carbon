import {useEffect,useState} from 'react'
import {api,current,useStateData} from '../client'
import {language} from '../i18n'
import {componentFile} from '../model-library/component-files'
import {packageState,type Inventory} from '../package-state'
import type {State} from '../types'
import type {Inventory as Voices} from '../voice/signal'
import type {SetupState} from './service'
import {voiceKit} from './voice-kit'
import {needsVoiceCheck} from './voice-recheck'

// Receipts narrow down the cases worth checking. They cannot establish that
// Turbo can dictate, nor can a Windows voice, a Tiny engine or a Kokoro voice.
function candidate(s:State,inv:Inventory|undefined,task:SetupState|undefined){
 if(!inv||inv.stage||inv.whisperRepair||!s.profile.id||!s.project||!s.chat||
   s.stopped||s.paused||needsVoiceCheck(s.profile.id))return
 if(task?.plan.scope.profile===s.profile.id&&task.plan.code===voiceKit&&
   (!task.finished||task.finished==='failed'&&task.work.phase==='verify'))return
 const pair=packageState(inv,'whisper',s.transfers)
 if(!pair||pair.running||pair.blocked||pair.retry||pair.missing.length!==1||pair.missing[0].code!=='whisper-tiny')return
 // Preserve an unfinished Tiny download, its progress and any repair guidance.
 const tiny=s.transfers.find(t=>t.id===pair.missing[0].id)
 if(tiny&&tiny.state!=='removed'&&tiny.state!=='cancelled')return
 const cli=pair.files.find(file=>file.pin.code==='whisper'&&file.ready)
 const [turbo,other]=inv.items.filter(item=>item.code==='whisper-turbo')
 if(!cli||!turbo||other||componentFile(turbo)!=='whisper-turbo'||inv.packageIssues?.[turbo.id])return
 const engine=s.transfers.find(t=>t.id===cli.pin.id),weight=s.transfers.find(t=>t.id===turbo.id)
 if(weight&&weight.state!=='done')return
 // One stable key across component.status polls. Turbo can be present without
 // an entry in the download list after restoring just the shared executable.
 return JSON.stringify([s.profile.id,s.personalProfile,s.restored,s.project,s.chat,s.profile.locale,
   cli.pin.id,engine?.updated,turbo.id,weight?.updated])
}

export function useTurboReady(inv:Inventory|undefined,task:SetupState|undefined){
 const s=useStateData(),key=candidate(s,inv,task),locale=language()
 const {project,chat}=s,profile=s.profile.id
 const [verified,setVerified]=useState<string>()
 useEffect(()=>{
  setVerified(undefined)
  if(!key)return
  let live=true
  void api<Voices>('voice.inventory',{project,chat}).then(result=>{
   const now=current()
   if(!live||now?.profile.id!==profile||now.project!==project||now.chat!==chat||language()!==locale||
     result.whisperRepair||!Array.isArray(result.engines))return
   if(result.engines.some(engine=>engine.mode==='dictation'&&engine.lang===locale&&
     engine.id==='whisper-turbo:'+locale))setVerified(key)
  }).catch(()=>{}) // A transient failure leaves the ordinary Tiny options available.
  return ()=>{live=false}
 },[key,profile,project,chat,locale])
 return !!key&&verified===key
}

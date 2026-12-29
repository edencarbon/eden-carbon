import {useId,useState} from 'react'
import {fail} from '../client'
import {tr} from '../i18n'
import type {Profile} from '../types'
import {Button} from '../ui'
import {useMotion} from './motion'
import './motion-choice.css'

const choices=[['system','Come Windows'],['on','Attive'],['off','Disattivate']] as const
type Choice=typeof choices[number][0]

export function MotionChoice({profile,save}:{profile:Profile;save:(patch:Partial<Profile>)=>Promise<unknown>}){
  const selected=profile.motion===false?'off':profile.motionOverride===true?'on':'system'
  const {enabled,reduced,forced}=useMotion(profile)
  const hintId=useId()
  const [pending,setPending]=useState(0)
  const hint=forced?'Il contrasto elevato di Windows sospende le animazioni. EDEN conserva la tua scelta.':
    enabled&&reduced?'Le animazioni sono attive in EDEN. In Windows restano disattivate.':
    enabled?'Le animazioni sono attive in EDEN.':
    reduced?'Windows ha disattivato le animazioni. Scegli «{on}» per attivarle solo in EDEN.':
    'Le animazioni sono disattivate in EDEN.'

  async function choose(next:Choice){
    // Let a second click undo a queued change before the profile refreshes.
    if(!pending&&next===selected)return
    setPending(count=>count+1)
    try{await save({motion:next!=='off',motionOverride:next==='on'})}
    catch(error){fail(error)}
    finally{setPending(count=>count-1)}
  }
  return <section className="motion-choice">
    <h3>{tr('Animazioni')}</h3>
    <div role="group" aria-label={tr('Animazioni')} aria-describedby={hintId} aria-busy={pending>0||undefined}>
      {choices.map(([id,name])=><Button key={id} className="small plain" data-motion-choice={id}
        aria-pressed={selected===id} onClick={()=>{void choose(id)}}>{tr(name)}</Button>)}
    </div>
    <small id={hintId} data-motion-status="" role="status">{tr(hint,{on:tr('Attive')})}</small>
  </section>
}

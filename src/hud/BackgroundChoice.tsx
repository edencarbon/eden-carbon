import {useMotion} from './motion'
import {CircleOff,ScatterChart,Sparkles} from 'lucide-react'
import type {Profile} from '../types'
import {Button} from '../ui'
import {tr} from '../i18n'
import {ParticleField} from './ParticleField'

const choices=[['interactive','Interattivo',Sparkles],['still','Statico',ScatterChart],['off','Spento',CircleOff]] as const

export function BackgroundChoice({profile,save}:{profile:Profile;save:(value:NonNullable<Profile['backdrop']>)=>Promise<unknown>}){
  const {wave,forced:forcedColors}=useMotion(profile)
  const value=profile.backdrop??'interactive'
  const showField=value!=='off'&&!forcedColors
  return <section className="backdrop-choice">
    <div>
      <h3>{tr('Sfondo EDEN')}</h3>
      <div role="group" aria-label={tr('Sfondo EDEN')}>
        {choices.map(([id,key,Icon])=><Button key={id} className="small plain" data-backdrop-choice={id}
          aria-pressed={id===value} onClick={()=>{if(value!==id)return save(id)}}>
          <Icon size={15} aria-hidden/>{tr(key)}
        </Button>)}
      </div>
      <small role="status">{tr(!showField?'Solo il colore del tema.':value==='still'||profile.wavePaused?'Il logo e i punti restano fermi.':
        wave?'Muovi il puntatore sui punti per spostarli.':'I punti restano fermi finché le animazioni sono disattivate.')}</small>
    </div>
    <div className="backdrop-sample" aria-hidden="true">
      {showField&&<ParticleField profile={profile}/>}
    </div>
  </section>
}

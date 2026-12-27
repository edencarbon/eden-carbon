import { useState } from 'react'
import {
  ArrowUpRight, BadgeCheck, Braces, Copy, FileText, FolderTree, Layers,
  ListChecks, Monitor, Pencil, Search, UserRound, Users, Workflow, type LucideIcon
} from 'lucide-react'
import { go, open, useStateData } from '../client'
import { tr } from '../i18n'
import { Button } from '../ui'
import { ConfigBar } from '../controls'
import { agentLabel, description, type Agent } from './profiles'
import { localModel, managedSession, offerBasalt, type AgentEngine } from './routing'
import { BasaltSetup, ModelPicker } from './ModelPicker'
import { ResumeAssignment } from './ResumeAssignment'
import './guide.css'

const icons:Record<string,LucideIcon> = {
  A01:FolderTree, A02:Search, A03:Braces, A04:FileText, A05:BadgeCheck, A06:ListChecks
}

function Role({agent,engine,disabled}:{agent:Agent;engine:AgentEngine;disabled:boolean}){
  const s=useStateData(), label=agentLabel(agent), details=description(agent)
  const Icon=icons[agent.id]??UserRound
  const pinned=agent.model&&localModel(s,agent.model)
  return <li className="agent-role" data-agent-role={agent.id}>
    <Icon size={20} aria-hidden/>
    <div>
      <strong><bdi>{label}</bdi></strong>
      <small dir="auto" title={details}>{details}</small>
      {agent.model&&<small>{pinned?<bdi>GGUF · {pinned.name}</bdi>:tr('Il modello di questo agente non è più disponibile.')}</small>}
    </div>
    <div className="agent-actions">
      {agent.rev&&<Button className="plain icon" label={tr('Modifica agente')} disabled={disabled}
        onClick={()=>open('editAgent',agent)}><Pencil size={16}/></Button>}
      <Button className="plain icon" label={tr('Clona agente')} disabled={disabled}
        onClick={()=>open('editAgent',{...agent,name:tr('{name} · copia',{name:label}),instructions:details,rev:undefined})}>
        <Copy size={16}/>
      </Button>
      <Button className="small" disabled={disabled} data-agent="assign"
        hint={tr('Assegna a {name}',{name:label})}
        onClick={()=>open('delegate',{agent:agent.id,engine})}>{tr('Assegna')}</Button>
    </div>
  </li>
}

function Shortcut({icon:Icon,label,detail,action}:{icon:LucideIcon;label:string;detail:string;action:()=>void}){
  return <Button className="plain agent-shortcut" label={label} onClick={action}>
    <Icon aria-hidden size={19}/><span><strong>{label}</strong><small>{detail}</small></span><ArrowUpRight aria-hidden size={16}/>
  </Button>
}

type Props = {all:Agent[];tab:(t:string)=>void;engine:AgentEngine;choose:(e:AgentEngine)=>void;busy:boolean;setBusy:(busy:boolean)=>void}

export function Guide({all,tab,engine,choose,busy,setBusy}:Props){
  const s=useStateData()
  const linked=managedSession(s)
  const first=offerBasalt(s)
  const selected=engine==='basalt'&&linked?'basalt':'gguf'
  const model=localModel(s)
  return <div className="agent-guide" data-agent="profiles">
    <section className="panel agent-main">
      <ResumeAssignment/>
      <div className="agent-setup">
        <div>
          <h2>{tr('Modello locale')}</h2>
          <small>{tr(selected==='basalt'?'Basalt è collegato a questo progetto.':
            first?'Basalt è installato. Puoi collegarlo anche dopo aver scelto l’agente.':
            s.connection&&!linked?'La connessione della chat non viene usata dagli agenti locali.':
            'Usa un GGUF o collega Basalt per lavorare su questo PC.')}</small>
        </div>
        {first&&<BasaltSetup disabled={busy}/>}
        <ModelPicker engine={selected} choose={choose} busy={busy} setBusy={setBusy}/>
        {!first&&<BasaltSetup disabled={busy}/>}
      </div>
      {s.profile.mode==='advanced'&&!s.connection&&model&&<details className="agent-advanced">
        <summary>{tr('Parametri GGUF del progetto')}</summary>
        <ConfigBar expanded/>
      </details>}
      <div className="agent-section-title">
        <h2>{tr('Scegli un agente')}</h2>
        <small>{tr('Premi Assegna e scrivi l’obiettivo. Puoi provare un esempio prima di avviare.')}</small>
      </div>
      <ul className="agent-roles">
        {all.map(a=><Role key={a.id} agent={a} engine={selected} disabled={busy}/>)}
      </ul>
    </section>
    <aside className="panel agent-tools">
      <h2>{tr('Risultati')}</h2>
      <Shortcut icon={ListChecks} label={tr('Lavori')} detail={tr('Bozze e risposte dei lavori GGUF.')} action={()=>tab('Lavori')}/>
      {s.managedInstalled&&<Shortcut icon={Layers} label={tr('Risposte Basalt')}
        detail={tr('Apri Esecuzioni recenti in Squadra parallela.')} action={()=>go('agents','parallel:history')}/>}
      <h2>{tr('Altri strumenti')}</h2>
      <Shortcut icon={FolderTree} label={tr('Squadra')} detail={tr('Pianifica i passaggi. Avviali uno alla volta con GGUF.')} action={()=>tab('Squadra')}/>
      <Shortcut icon={Users} label={tr('Squadra parallela')}
        detail={tr(linked?'Chiedi più pareri sullo stesso obiettivo con Basalt.':
          s.managedInstalled?'Collega Basalt per usare più ruoli insieme.':'Installa Basalt per usare più ruoli insieme.')}
        action={()=>s.managedInstalled?tab('Squadra parallela'):go('components','basalt')}/>
      <Shortcut icon={Workflow} label={tr('Automazioni')} detail={tr('Prepara una sequenza di azioni da riutilizzare.')} action={()=>go('automations')}/>
      <Shortcut icon={Layers} label="NVIDIA NOCA" detail={tr('Configura l’agente NVIDIA nel suo ambiente isolato.')} action={()=>go('noca')}/>
      <Shortcut icon={Monitor} label={tr('Accesso al desktop')}
        detail={tr('Scegli uno schermo e controlla i permessi.')} action={()=>go('desktop','screens')}/>
    </aside>
  </div>
}

export function TeamModel(){
  const [busy,setBusy]=useState(false)
  return <section className="panel agent-setup agent-team-model">
    <div>
      <h2>{tr('Piano di lavoro')}</h2>
      <small>{tr('Puoi salvare il piano subito. Per ogni incarico scegli un GGUF e conferma l’avvio.')}</small>
    </div>
    <ModelPicker engine="gguf" sequential busy={busy} setBusy={setBusy} choose={()=>{}}/>
  </section>
}

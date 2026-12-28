import { useId } from 'react'
import { modelNames } from '../model-library/labels'
import {
  ArrowUpRight, BadgeCheck, Braces, Copy, FileText, FolderTree, Layers,
  Link2, ListChecks, Monitor, Pencil, Plus, Search, UserRound, Users, Workflow, type LucideIcon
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
  const roleId=useId()
  const Icon=icons[agent.id]??UserRound
  const pinned=agent.model&&localModel(s,agent.model)
  return <li className="agent-role" data-agent-role={agent.id}>
    <Icon size={20} aria-hidden/>
    <div>
      <strong id={roleId}><bdi>{label}</bdi></strong>
      <small dir="auto" title={details}>{details}</small>
      {agent.model&&<small>{pinned?<bdi>GGUF · {modelNames(s.models).get(pinned.id) ?? pinned.name}</bdi>:tr('Il modello di questo agente non è più disponibile.')}</small>}
    </div>
    <div className="agent-actions">
      {agent.rev&&<Button className="plain icon" label={tr('Modifica agente')} aria-describedby={roleId} disabled={disabled}
        onClick={()=>open('editAgent',agent)}><Pencil size={16}/></Button>}
      <Button className="plain icon" label={tr('Clona agente')} aria-describedby={roleId} disabled={disabled}
        onClick={()=>open('editAgent',{...agent,name:tr('{name} · copia',{name:label}),instructions:details,rev:undefined})}>
        <Copy size={16}/>
      </Button>
      <Button className="small" disabled={disabled} data-agent="assign" aria-describedby={roleId}
        hint={tr('Assegna a {name}',{name:label})}
        onClick={()=>open('delegate',{agent:agent.id,engine})}>{tr('Assegna')}</Button>
    </div>
  </li>
}

function Shortcut({icon:Icon,label,detail,action}:{icon:LucideIcon;label:string;detail:string;action:()=>void}){
  const detailId=useId()
  return <Button className="plain agent-shortcut" label={label} aria-describedby={detailId} onClick={action}>
    <Icon aria-hidden size={19}/><span><strong>{label}</strong><small id={detailId}>{detail}</small></span><ArrowUpRight aria-hidden size={16}/>
  </Button>
}

type Props = {all:Agent[];tab:(t:string)=>void;engine:AgentEngine;choose:(e:AgentEngine)=>void;busy:boolean;setBusy:(busy:boolean)=>void}

function StartTask({engine,choose,busy,setBusy}:Omit<Props,'all'|'tab'>){
  const s=useStateData()
  const first=offerBasalt(s)
  const ready=engine==='basalt'||!!localModel(s)
  const available=s.models.length>0||!!managedSession(s)
  const step=s.stopped||s.paused?'paused':first?'connect':ready?'task':available?'choose':'hub'
  const title=step==='paused'?'Riprendi la coda prima di iniziare':step==='connect'?'Collega il modello locale':
    step==='task'?'Inizia con il Coordinatore':'Scegli un modello'
  const help=step==='paused'?'Riabilita le richieste dalla barra in alto':
    step==='connect'?'Basalt è installato. Scegli il modello prima di assegnare il lavoro.':
    step==='hub'?'Scarica o importa un GGUF per iniziare.':
    step==='choose'?(managedSession(s)?'Basalt è collegato a questo progetto.':'Scegli il GGUF da usare nel progetto.'):
    engine==='basalt'?'Basalt è collegato a questo progetto.':'La scelta del GGUF vale per questo progetto.'
  return <div className="agent-next" data-agent-step={step}>
    <div>
      <h2>{tr(title)}</h2>
      <small role="status">{tr(help)}{step==='task'&&' '+tr(engine==='basalt'?
        'Trovi il risultato in Risposte Basalt.':'Ritrovi bozze e risposte in Lavori.')}</small>
    </div>
    {step!=='paused'&&<div className="agent-start-actions">
      {first&&<BasaltSetup disabled={busy}/>}
      <ModelPicker guided engine={engine} choose={choose} busy={busy} setBusy={setBusy}/>
      {ready&&<Button primary disabled={busy} onClick={()=>open('delegate',{engine})}>
        <Plus size={17} aria-hidden/>{tr('Nuovo lavoro')}
      </Button>}
      {!first&&<BasaltSetup disabled={busy}/>}
    </div>}
  </div>
}

export function Guide({all,tab,engine,choose,busy,setBusy}:Props){
  const s=useStateData()
  const linked=managedSession(s)
  const selected=engine==='basalt'&&linked?'basalt':'gguf'
  const advanced=s.profile.mode==='advanced'
  const chat=s.connection&&!s.connection.managed?s.connection:undefined
  return <div className="agent-guide" data-agent="profiles">
    <section className="panel agent-start">
      <ResumeAssignment busy={busy}>
        <StartTask engine={selected} choose={choose} busy={busy} setBusy={setBusy}/>
      </ResumeAssignment>
      {chat&&<div className="agent-chat-service">
        <small>{tr('{service} è associato alla chat. Gli agenti usano un modello locale.',{service:tr(chat.engine)})}</small>
        <Button className="plain small" disabled={busy} onClick={()=>go('connections',chat.cloud?'api':'local')}>
          {tr('Gestisci connessione')}
        </Button>
      </div>}
      {advanced&&!s.connection&&localModel(s)&&<details className="agent-advanced">
        <summary>{tr('Parametri GGUF del progetto')}</summary>
        <ConfigBar expanded/>
      </details>}
    </section>
    <aside className="panel agent-tools agent-links" aria-label={tr('Collegamenti')}>
      <Shortcut icon={Layers} label="NVIDIA NOCA" detail={tr(s.profile.offline?'NOCA è disabilitato in modalità solo locale.':
        'Configura l’ambiente isolato e chiedi un piano di testo.')} action={()=>go('noca')}/>
      <Shortcut icon={Monitor} label={tr('Accesso al desktop')}
        detail={tr('Scegli uno schermo e controlla i permessi.')} action={()=>go('desktop','screens')}/>
    </aside>
    <section className="panel agent-main">
      <div className="agent-section-title">
        <div>
          <h2>{tr('Scegli un agente')}</h2>
          <small>{tr('Premi Assegna e scrivi l’obiettivo. Puoi provare un esempio prima di avviare.')}</small>
        </div>
        <Button className="small" disabled={busy} onClick={()=>open('editAgent')}>
          <Plus size={16} aria-hidden/>{tr('Nuovo agente')}
        </Button>
      </div>
      <ul className="agent-roles">
        {all.map(a=><Role key={a.id} agent={a} engine={selected} disabled={busy}/>)}
      </ul>
    </section>
    <aside className="panel agent-tools agent-more">
      <h2>{tr('Risultati')}</h2>
      <Shortcut icon={ListChecks} label={tr('Lavori')} detail={tr('Bozze e risposte dei lavori GGUF.')} action={()=>tab('Lavori')}/>
      {s.managedInstalled&&<Shortcut icon={Layers} label={tr('Risposte Basalt')}
        detail={tr('Apri Esecuzioni recenti in Squadra parallela.')} action={()=>go('agents','parallel:history')}/>}
      <h2>{tr('Altri strumenti')}</h2>
      {!chat&&<Shortcut icon={Link2} label={tr('Connessioni')} detail={tr('Collega Basalt, Strata, Ollama o un altro servizio sul PC.')}
        action={()=>go('connections','local')}/>}
      {advanced&&<Shortcut icon={FolderTree} label={tr('Squadra')} detail={tr('Pianifica i passaggi. Avviali uno alla volta con GGUF.')} action={()=>tab('Squadra')}/>}
      {advanced&&<Shortcut icon={Users} label={tr('Squadra parallela')}
        detail={tr(linked?'Chiedi più pareri sullo stesso obiettivo con Basalt.':
          s.managedInstalled?'Collega Basalt per usare più ruoli insieme.':'Installa Basalt per usare più ruoli insieme.')}
        action={()=>s.managedInstalled?tab('Squadra parallela'):go('components','basalt')}/>}
      <Shortcut icon={Workflow} label={tr('Automazioni')} detail={tr('Prepara una sequenza di azioni da riutilizzare.')} action={()=>go('automations')}/>
    </aside>
  </div>
}

export function TeamModel({busy,setBusy}:Pick<Props,'busy'|'setBusy'>){
  return <section className="panel agent-setup agent-team-model">
    <div>
      <h2>{tr('Piano di lavoro')}</h2>
      <small>{tr('Puoi salvare il piano subito. Per ogni incarico scegli un GGUF e conferma l’avvio.')}</small>
    </div>
    <ModelPicker engine="gguf" sequential busy={busy} setBusy={setBusy} choose={()=>{}}/>
  </section>
}

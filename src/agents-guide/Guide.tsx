import { useId, useLayoutEffect, useRef, useState } from 'react'
import { modelNames } from '../model-library/labels'
import {
  ArrowUpRight, BadgeCheck, Braces, ChevronRight, Copy, Eye, EyeOff, FileText, FolderTree, Layers,
  Link2, ListChecks, MessagesSquare, Monitor, Pencil, Plus, Search, Trash2, UserRound, Users, Workflow, type LucideIcon
} from 'lucide-react'
import { change, confirmAction, current, getProject, go, modal, notify, open, route, useStateData } from '../client'
import { localTitle, tr } from '../i18n'
import { Button, SearchBox, Select } from '../ui'
import { ConfigBar } from '../controls'
import { agentLabel, description, roleHint, type Agent } from './profiles'
import { localModel, managedSession, offerBasalt, type AgentEngine } from './routing'
import { BasaltSetup, ModelPicker } from './ModelPicker'
import { ResumeAssignment } from './ResumeAssignment'
import './guide.css'

// Native validation sees the full queue and all saved plans. These are
// navigation links for its three known blockers, never a second deletion.
const removalHelp = [
  ['Termina i lavori attivi dell’agente prima di eliminarlo.','Apri lavori','agents','jobs'],
  ['Sostituisci l’agente nelle automazioni salvate prima di eliminarlo.','Apri i piani salvati','automations','saved'],
  ['Sostituisci l’agente negli incarichi della squadra ancora da assegnare.','Apri la squadra','agents','team'],
] as const

const icons:Record<string,LucideIcon> = {
  A01:FolderTree, A02:Search, A03:Braces, A04:FileText, A05:BadgeCheck, A06:ListChecks
}

// This preference affects only the list in Profiles. Teams and existing
// assignments continue to resolve their original built-in IDs.
const builtIn=(a:Agent)=>a.rev===undefined&&Object.hasOwn(icons,a.id)
function readHidden(key:string){
  try{
    const saved:unknown=JSON.parse(localStorage.getItem(key)??'[]')
    if(Array.isArray(saved))return Object.keys(icons).filter(id=>saved.includes(id))
  }catch{ /* Storage can be unavailable in the webview. */ }
  return []
}

function Role({agent,engine,disabled,edit,remove}:{
  agent:Agent;engine:AgentEngine;disabled:boolean;edit:(agent:Agent)=>void;remove:(agent:Agent)=>void
}){
  const s=useStateData(), label=agentLabel(agent), details=description(agent)
  const roleId=useId()
  const standard=builtIn(agent), Icon=standard?icons[agent.id]:UserRound
  const pinned=agent.model&&localModel(s,agent.model)
  return <li className="agent-role" data-agent-role={agent.id}>
    <Icon size={18} aria-hidden/>
    <div>
      <strong id={roleId}><bdi>{label}</bdi></strong>
      <small dir="auto" title={details}>{roleHint(agent)}</small>
      {agent.model&&<small>{pinned?<bdi>GGUF · {modelNames(s.models).get(pinned.id) ?? pinned.name}</bdi>:tr('Il modello di questo agente non è più disponibile.')}</small>}
    </div>
    <div className="agent-actions">
      {!!agent.rev&&<Button className="plain icon" data-agent="edit" label={tr('Modifica agente')} aria-describedby={roleId} disabled={disabled}
        onClick={()=>edit(agent)}><Pencil size={16} aria-hidden/></Button>}
      <Button className="plain icon" label={tr('Clona agente')} aria-describedby={roleId} disabled={disabled}
        onClick={()=>open('editAgent',{...agent,name:tr('{name} · copia',{name:label}),instructions:details,rev:undefined})}>
        <Copy size={16} aria-hidden/>
      </Button>
      <Button className="plain small agent-remove" data-agent={standard?'hide':'delete'}
        aria-haspopup={standard?undefined:'dialog'} disabled={disabled||(!standard&&!agent.rev)}
        aria-describedby={roleId} label={tr(standard?'Nascondi agente':'Elimina agente')}
        hint={standard?tr('Nascondi solo in questo elenco'):undefined}
        onClick={()=>remove(agent)}>
        {standard?<EyeOff size={15} aria-hidden/>:<Trash2 size={15} aria-hidden/>}
        {tr(standard?'Nascondi':'Elimina')}
      </Button>
      <Button className="small" disabled={disabled} data-agent="assign" aria-describedby={roleId}
        hint={tr('Assegna a {name}',{name:label})}
        onClick={()=>open('delegate',{agent:agent.id,engine})}>{tr('Assegna')}</Button>
    </div>
  </li>
}

function AgentList({all,engine,busy}:Pick<Props,'all'|'engine'|'busy'>){
  const s=useStateData(), project=s.project, profile=s.profile.id
  const storageKey='eden.agents.hidden.v1:'+JSON.stringify([profile,project])
  const [hidden,setHidden]=useState(()=>readHidden(storageKey))
  // Once used, keep the input mounted even when the last personal agent
  // is removed. Clearing its text must leave keyboard focus in the field.
  const [query,search]=useState<string>()
  const [category,chooseCategory]=useState('all')
  const panel=useRef<HTMLElement>(null),dialogs=modal.use(),hiddenId=useId()
  const focus=useRef<{page:ReturnType<typeof route.get>;id?:string;editedRev?:number}|undefined>(undefined)
  const fold=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  const terms=fold(query??'').trim().split(/\s+/).filter(Boolean)
  const matches=(a:Agent)=>{
    if(!terms.length)return true
    const name=fold(agentLabel(a))
    return terms.every(term=>name.includes(term))
  }
  const personal=all.filter(a=>!builtIn(a))
  const previousCount=useRef(personal.length)
  const defaults=all.filter(builtIn)
  const available=defaults.filter(a=>!hidden.includes(a.id))
  const tucked=defaults.filter(a=>hidden.includes(a.id))
  // Keep the switch stable while typing, even when a group has no matches.
  const grouped=personal.length>=defaults.length&&available.length>0
  const filter=grouped?category:'all'
  const projectMatches=personal.filter(matches)
  const standardMatches=available.filter(matches)
  const mine=filter==='standard'?[]:projectMatches
  const visible=filter==='project'?[]:standardMatches
  const rows=[...mine,...visible]
  const elsewhere=!rows.length&&(projectMatches.length+standardMatches.length)>0
  // Hiding affects the directory only. Never assign or reveal a hidden agent
  // on a match, and keep the other restore actions available during search.
  const hiddenMatches=terms.length?tucked.filter(matches):[]
  const hiddenRows=hiddenMatches.length?[...hiddenMatches,...tucked.filter(a=>!hiddenMatches.includes(a))]:tucked
  const here=()=>panel.current?.isConnected&&current()?.profile.id===profile&&current()?.project===project

  // Project objects arrive newest first. A filter should not hide a newly
  // created or cloned agent, but cancelling the editor keeps the filter.
  useLayoutEffect(()=>{
    if(personal.length>previousCount.current){
      if(!matches(personal[0]))search('')
      if(filter==='standard')chooseCategory('all')
    }
    if(!grouped&&category!=='all')chooseCategory('all')
    previousCount.current=personal.length
  })

  // The dialog returns focus to its opener on cancel. After removal that
  // button no longer exists, so prefer a surviving, non-destructive action.
  useLayoutEffect(()=>{
    const next=focus.current,root=panel.current
    if(!next||!root||dialogs.length)return
    focus.current=undefined
    if(!here()||route.get()!==next.page)return
    if(next.editedRev!==undefined){
      const saved=personal.find(a=>a.id===next.id)
      if(!saved||saved.rev===next.editedRev)return
      // Re-render the renamed row before restoring its edit button.
      if(!matches(saved)){
        focus.current=next
        search('')
        return
      }
    }
    if(document.hidden||!document.hasFocus())return
    const row=Array.from(root.querySelectorAll<HTMLElement>('[data-agent-role]'))
      .find(node=>node.dataset.agentRole===next.id)
    const target=row?.querySelector<HTMLButtonElement>(next.editedRev?'[data-agent="edit"]':'[data-agent="assign"]')??
      root.querySelector<HTMLElement>('.searchbox input, .agent-hidden summary')??
      root.querySelector<HTMLButtonElement>('[data-agent="new"]')
    target?.focus()
  })

  function adjacent(agent:Agent){
    const index=rows.indexOf(agent)
    return (rows[index+1]??rows[index-1])?.id
  }
  function edit(agent:Agent){
    if(!here()||busy||!agent.rev)return
    focus.current={page:route.get(),id:agent.id,editedRev:agent.rev}
    open('editAgent',agent)
  }
  function visibility(agent:Agent,hide:boolean){
    if(!here()||busy||!builtIn(agent))return
    const next=hide?[...hidden,agent.id]:hidden.filter(id=>id!==agent.id)
    focus.current={page:route.get(),id:hide?adjacent(agent):agent.id}
    if(!hide){
      if(!matches(agent))search('')
      if(filter==='project')chooseCategory('all')
    }
    setHidden(next)
    try{
      if(next.length)localStorage.setItem(storageKey,JSON.stringify(next))
      else localStorage.removeItem(storageKey)
    }catch{
      notify('Impossibile salvare la visibilità degli agenti. La scelta vale finché resti qui.',true)
      return
    }
    notify(tr(hide?'«{name}» nascosto solo in questo elenco.':'«{name}» di nuovo in elenco.',{name:agentLabel(agent)}))
  }
  function remove(agent:Agent){
    if(!here()||busy)return
    if(builtIn(agent))return visibility(agent,true)
    const {id,rev,name}=agent
    if(!rev||Object.hasOwn(icons,id))return
    const page=route.get(),target=adjacent(agent)
    confirmAction(tr('Eliminare l’agente «{name}»?',{name}),
      tr('Il profilo e le sue versioni verranno eliminati dal progetto «{project}». I lavori e le risposte resteranno nella cronologia.',
        {project:localTitle(getProject(s).name)}),
      tr('Elimina agente'),async()=>{
        if(!here()||route.get()!==page||modal.get().at(-1)!==confirmation)throw Error('Il progetto è cambiato.')
        const row=current().objects.find(o=>o.kind==='agent'&&o.id===id)
        if(!row||row.rev!==rev||row.name!==name)throw Error('Elemento assente o aggiornato. Riapri e riprova.')
        await change('object.delete',{project,kind:'agent',id,rev,consent:true})
        if(!here()||route.get()!==page||modal.get().at(-1)!==confirmation)return
        focus.current={page,id:target}
        notify('Agente eliminato')
      },message=>{
        if(!here()||route.get()!==page||modal.get().at(-1)!==confirmation)return
        const link=removalHelp.find(([reason])=>message===reason)
        if(!link)return
        const [reason,label,view,target]=link
        return {
          title:tr('L’agente «{name}» è ancora in uso',{name}),
          details:tr(reason),ok:tr(label),
          onAccept:()=>{
            if(!here()||route.get()!==page||modal.get().at(-1)!==confirmation)throw Error('Il progetto è cambiato.')
            // Take the user straight to the assignment that prevents removal,
            // even if it is older than the recent history or part of a plan.
            const blocker=target==='jobs' && current().jobs.find(j=>
              (j.kind==='agent'||j.kind==='routine')&&j.spec.agent===id&&
              ['queued','starting','running','writing','paused'].includes(j.status))
            go(view,blocker?blocker.id:target)
          },
        }
      })
    const confirmation=modal.get().at(-1)
  }
  function group(title:string,agents:Agent[],id:string){
    if(!agents.length)return null
    return <section className="agent-group" aria-labelledby={id}>
      <h3 id={id}>{tr(title)} <span>{agents.length}</span></h3>
      <ul className="agent-roles">
        {agents.map(a=><Role key={a.id} agent={a} engine={engine} disabled={busy} edit={edit} remove={remove}/>)}
      </ul>
    </section>
  }
  const find=<SearchBox placeholder={tr('Cerca agenti per nome')} value={query??''} onChange={search}/>
  function emptyMessage(){
    if(elsewhere)return tr('Nessun risultato in questo gruppo.')
    if(hiddenMatches.length)return ''
    if(terms.length)return tr('Nessun risultato. Prova con un altro nome.')
    return tr(tucked.length?'Tutti gli agenti integrati sono nascosti.':'Nessun agente visibile.')
  }
  return <section className="panel agent-main agent-directory" ref={panel}>
    <div className="agent-section-title">
      <h2 title={tr('Premi Assegna, scrivi l’obiettivo e controlla il modello.')}>{tr('Scegli un agente')}</h2>
      {!grouped&&(!!personal.length||!!tucked.length||query!==undefined)&&find}
      <Button className="small" data-agent="new" disabled={busy} onClick={()=>open('editAgent')}>
        <Plus size={16} aria-hidden/>{tr('Nuovo agente')}
      </Button>
      {grouped&&<div className="agent-list-filters">
        {find}
        <Select label={tr('Gruppo di agenti')} value={filter} onChange={chooseCategory}
          items={[['all',tr('Tutti gli agenti')],['project',tr('Agenti del progetto')],['standard',tr('Agenti integrati')]]}/>
      </div>}
    </div>
    <div className="agent-match-status" role="status" aria-atomic="true" data-empty={!rows.length||undefined}>
      {!rows.length&&emptyMessage()}
      {!!rows.length&&(terms.length>0||filter!=='all')&&<span>{tr('Agenti visibili · {count}',{count:rows.length})}</span>}
      {!!hiddenMatches.length&&<strong id={hiddenId+'-matches'}>{tr('Corrispondenze tra i nascosti · {count}',{count:hiddenMatches.length})}</strong>}
    </div>
    {elsewhere&&<Button className="small agent-all-groups" onClick={()=>{
      chooseCategory('all')
      panel.current?.querySelector<HTMLInputElement>('.searchbox input')?.focus()
    }}>{tr('Cerca in tutti i gruppi')}</Button>}
    {!!tucked.length&&<details className="agent-hidden" data-match={hiddenMatches.length>0||undefined}>
      <summary aria-describedby={hiddenMatches.length?hiddenId+'-matches':undefined}>
        <ChevronRight size={16} aria-hidden/>{tr('Mostra nascosti')} <span>{tucked.length}</span>
      </summary>
      <small>{tr('Gli agenti nascosti restano disponibili nelle squadre e nei flussi.')}</small>
      <ul className="agent-roles">
        {hiddenRows.map(a=><li key={a.id} data-hidden-agent={a.id} data-match={hiddenMatches.includes(a)||undefined}>
          <bdi id={hiddenId+a.id}>{agentLabel(a)}</bdi>
          <Button className="plain small" data-agent="restore" disabled={busy}
            aria-describedby={hiddenId+a.id} onClick={()=>visibility(a,false)}>
            <Eye size={15} aria-hidden/>{tr('Mostra in elenco')}
          </Button>
        </li>)}
      </ul>
    </details>}
    {group('Agenti del progetto',mine,hiddenId+'-project')}
    {group('Agenti integrati',visible,hiddenId+'-standard')}
  </section>
}

function Shortcut({icon:Icon,label,detail,action}:{icon:LucideIcon;label:string;detail:string;action:()=>void}){
  const detailId=useId()
  return <Button className="plain agent-shortcut" label={label} aria-describedby={detailId} onClick={action}>
    <Icon aria-hidden size={17}/><span><strong>{label}</strong><small id={detailId}>{detail}</small></span><ArrowUpRight aria-hidden size={15}/>
  </Button>
}

type Props = {all:Agent[];tab:(t:string)=>void;engine:AgentEngine;choose:(e:AgentEngine)=>void;busy:boolean;setBusy:(busy:boolean)=>void}

function StartTask({engine,choose,busy,setBusy}:Omit<Props,'all'|'tab'>){
  const s=useStateData()
  const first=offerBasalt(s)
  const ready=engine==='basalt'||!!localModel(s)
  const linked=managedSession(s)
  const available=s.models.length>0||!!linked
  const step=s.stopped||s.paused?'paused':first?'connect':ready?'task':available?'choose':'hub'
  const title=step==='paused'?'Riprendi la coda prima di iniziare':step==='connect'?'Collega il modello locale':
    step==='task'?'Inizia con il Coordinatore':step==='hub'?'Aggiungi un modello locale':'Scegli un modello'
  const help=step==='paused'?'Riabilita le richieste dalla barra in alto':
    step==='connect'?'Basalt è installato. Scegli il modello prima di assegnare il lavoro.':
    step==='hub'?'Scarica o importa un GGUF per iniziare.':
    step==='choose'?(linked?'Basalt è collegato a questo progetto.':'Scegli il GGUF da usare nel progetto.'):
    engine==='basalt'?'Basalt è collegato a questo progetto.':'Scrivi un obiettivo e il Coordinatore ti propone un piano.'
  return <div className="agent-next" data-agent-step={step}>
    <div className="agent-next-copy">
      <h2>{tr(title)}</h2>
      <small role="status">{tr(help)}{step==='task'&&' '+tr(engine==='basalt'?
        'Trovi il risultato in Risposte Basalt.':'Ritrovi bozze e risposte in Lavori.')}</small>
    </div>
    {step!=='paused'&&<div className="agent-start-actions">
      {first&&<BasaltSetup disabled={busy}/>}
      <ModelPicker guided engine={engine} choose={choose} busy={busy} setBusy={setBusy}/>
      {!first&&!linked&&(!ready||s.managedInstalled)&&<BasaltSetup disabled={busy}/>}
      {ready&&<Button primary disabled={busy} onClick={()=>open('delegate',{engine})}>
        <Plus size={17} aria-hidden/>{tr('Nuovo lavoro')}
      </Button>}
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
    <AgentList key={JSON.stringify([s.profile.id,s.project])} all={all} engine={selected} busy={busy}/>
    <aside className="agent-tools agent-more" aria-label={tr('Collegamenti')}>
      <section>
        <h2>{tr('Dove trovo le risposte?')}</h2>
        <Shortcut icon={ListChecks} label={tr('Lavori')} detail={tr('Bozze e risposte dei lavori GGUF.')} action={()=>go('agents','jobs:agents')}/>
        {s.managedInstalled&&<Shortcut icon={MessagesSquare} label={tr('Risposte Basalt')}
          detail={tr('Risposte dei singoli agenti e delle squadre Basalt.')} action={()=>go('agents','parallel:history')}/>}
      </section>
      <section className="agent-links">
        <h2>{tr('Schermi e ambienti')}</h2>
        <Shortcut icon={Layers} label="NVIDIA NOCA" detail={tr(s.profile.offline?'NOCA è disabilitato in modalità solo locale.':
          'Configura l’agente NVIDIA nel suo ambiente isolato.')} action={()=>go('noca')}/>
        <Shortcut icon={Monitor} label={tr('Accesso al desktop')}
          detail={tr('Scegli uno schermo e controlla i permessi.')} action={()=>go('desktop','screens')}/>
      </section>
      <details className="agent-extras">
        <summary><ChevronRight size={15} aria-hidden/>{tr('Altri strumenti')}</summary>
        {(linked||!s.managedInstalled&&localModel(s))&&<BasaltSetup disabled={busy}/>}
        {!chat&&<Shortcut icon={Link2} label={tr('Connessioni')} detail={tr('Collega Basalt, Strata, Ollama o un altro servizio sul PC.')}
          action={()=>go('connections','local')}/>}
        {advanced&&<Shortcut icon={FolderTree} label={tr('Squadra')} detail={tr('Pianifica i passaggi. Avviali uno alla volta con GGUF.')} action={()=>tab('Squadra')}/>}
        {advanced&&<Shortcut icon={Users} label={tr('Squadra parallela')}
          detail={tr(linked?'Chiedi più pareri sullo stesso obiettivo con Basalt.':
            s.managedInstalled?'Collega Basalt per usare più ruoli insieme.':'Installa Basalt per usare più ruoli insieme.')}
          action={()=>s.managedInstalled?tab('Squadra parallela'):go('components','basalt')}/>}
        <Shortcut icon={Workflow} label={tr('Automazioni')} detail={tr('Prepara una sequenza di azioni da riutilizzare.')} action={()=>go('automations')}/>
      </details>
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

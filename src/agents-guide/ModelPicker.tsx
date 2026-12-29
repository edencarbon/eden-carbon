import { labeledModels, modelNames } from '../model-library/labels'
import { ArrowRight } from 'lucide-react'
import { change, current, go, open, useStateData } from '../client'
import { tr } from '../i18n'
import { Button, Select } from '../ui'
import { localModel, managedSession, offerBasalt, type AgentEngine } from './routing'
import { chooseAgentModel } from './modelVisit'
import type { Agent } from './profiles'

export function BasaltSetup({disabled=false}:{disabled?:boolean}){
  const s = useStateData()
  const first=offerBasalt(s)
  if(s.managedInstalled&&!managedSession(s))return <Button primary={first} className={first?'':'plain small'} disabled={disabled}
    onClick={()=>open('delegate',{engine:'basalt',setupBasalt:true})}>
    {tr('Collega Basalt')}<ArrowRight size={16} aria-hidden/>
  </Button>
  return <Button className="plain small" disabled={disabled}
    hint={s.managedInstalled?undefined:tr('Basalt gestito da EDEN per chat, agenti e NOCA. Richiede NVIDIA Blackwell.')}
    onClick={()=>s.managedInstalled?go('connections','managed'):go('components','basalt')}>
    {tr(s.managedInstalled?'Gestisci Basalt':'Installa Basalt')}
  </Button>
}

type Props = {
  engine: AgentEngine
  choose: (value:AgentEngine)=>void
  busy: boolean
  setBusy: (value:boolean)=>void
  agent?: Agent
  references?: number
  sequential?: boolean
  guided?: boolean
  openHubForTask?: ()=>void
}

export function ModelPicker({engine,choose,busy,setBusy,agent,references=0,sequential=false,guided=false,openHubForTask}:Props){
  const s=useStateData(), linked=managedSession(s)
  const model=localModel(s,agent?.model), pinned=!!agent?.model
  if(pinned)return <div className="agent-model-pin">
    <small>{tr('Modello agente')}</small>
    {model?<bdi>GGUF · {modelNames(s.models).get(model.id) ?? model.name}</bdi>:<>
      <small role="status">{tr('Il modello di questo agente non è più disponibile.')}</small>
      <Button className="small" disabled={busy} onClick={()=>open('editAgent',agent)}>{tr('Modifica agente')}</Button>
    </>}
  </div>
  if(offerBasalt(s,agent?.model,references,sequential))return <div className="agent-model-picker">
    {openHubForTask?<><strong>Basalt</strong><small>{tr('Collega il modello senza chiudere questo incarico.')}</small></>:
      <Button className="plain small" disabled={busy||s.stopped} onClick={()=>chooseAgentModel(s)}>{tr('Scegli un modello GGUF')}<ArrowRight size={16}/></Button>}
  </div>
  const canUseBasalt=!!linked&&!references&&!sequential
  const items:[string,string][]=[]
  if(!model && (!canUseBasalt || engine==='gguf'))items.push(['',tr('Scegli un modello')])
  if(linked&&canUseBasalt)items.push(['basalt','Basalt · '+linked.model])
  for(const entry of labeledModels(s.models))items.push([entry.id,'GGUF · '+entry.name])
  const selected=engine==='basalt'&&canUseBasalt?'basalt':model?.id||''
  async function pick(id:string){
    if(busy||!id||id===selected)return
    if(id==='basalt'&&canUseBasalt){choose('basalt');return}
    if(!s.models.some(m=>m.id===id))return
    if(id!==model?.id){
      setBusy(true)
      try{
        // The project-only scope keeps the chat connection and the global default.
        await change('model.use',{id,project:s.project,scope:'routine'})
        if(current()?.project!==s.project||current()?.chat!==s.chat)return
      }finally{setBusy(false)}
    }
    choose('gguf')
  }
  return <div className="agent-model-picker" title={selected?items.find(([id])=>id===selected)?.[1]:undefined}
    data-needs-selection={guided&&!selected&&(canUseBasalt||s.models.length>0)||undefined}>
    {canUseBasalt||s.models.length>0?<Select label={tr('Modello agente')}
      disabled={busy} value={selected} items={items} onChange={pick}/>:
      <Button primary={guided} className={guided?'':'small'} disabled={busy||s.stopped}
        onClick={openHubForTask??(()=>chooseAgentModel(s,sequential))}>{tr('Apri Model Hub')}<ArrowRight size={16} aria-hidden/></Button>}
    {guided?null:references>0&&s.managedInstalled?<small>{tr('I riferimenti richiedono un GGUF. Deselezionali per usare Basalt con il solo testo.')}</small>:
      !selected?<small>{tr(canUseBasalt?'Scegli un modello':s.models.length?'Scegli il GGUF da usare nel progetto.':'Scarica o importa un GGUF per iniziare.')}</small>:
      selected==='basalt'?<small>{tr('Solo testo. Controlla la richiesta prima di avviarla.')}</small>:
      <small>{tr('La scelta del GGUF vale per questo progetto.')}</small>}
  </div>
}

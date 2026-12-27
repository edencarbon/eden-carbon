import { ArrowRight } from 'lucide-react'
import { change, current, go, open, useStateData } from '../client'
import { tr } from '../i18n'
import { Button, Select } from '../ui'
import { localModel, managedSession, offerBasalt, type AgentEngine } from './routing'
import type { Agent } from './profiles'

export function BasaltSetup({disabled=false}:{disabled?:boolean}){
  const s = useStateData()
  const first=offerBasalt(s)
  return <Button className="small" disabled={disabled} primary={first}
    onClick={()=>s.managedInstalled?go('connections','managed'):go('components','basalt')}>
    {tr(first?'Collega Basalt':s.managedInstalled?'Gestisci Basalt':'Installa Basalt')}<ArrowRight size={16}/>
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
  openHubForTask?: ()=>void
}

export function ModelPicker({engine,choose,busy,setBusy,agent,references=0,sequential=false,openHubForTask}:Props){
  const s=useStateData(), linked=managedSession(s)
  const model=localModel(s,agent?.model), pinned=!!agent?.model
  if(pinned)return <div className="agent-model-pin">
    <small>{tr('Modello agente')}</small>
    {model?<bdi>GGUF · {model.name}</bdi>:<>
      <small role="status">{tr('Il modello di questo agente non è più disponibile.')}</small>
      <Button className="small" disabled={busy} onClick={()=>open('editAgent',agent)}>{tr('Modifica agente')}</Button>
    </>}
  </div>
  if(offerBasalt(s,agent?.model,references,sequential))return <div className="agent-model-picker">
    {openHubForTask?<><strong>Basalt</strong><small>{tr('Collega il modello senza chiudere questo incarico.')}</small></>:
      <Button className="plain small" disabled={busy} onClick={()=>go('hub')}>{tr('Scegli un modello GGUF')}<ArrowRight size={16}/></Button>}
  </div>
  const canUseBasalt=!!linked&&!references&&!sequential
  const items:[string,string][]=[]
  if(!model && (!canUseBasalt || engine==='gguf'))items.push(['',tr('Scegli un modello')])
  if(linked&&canUseBasalt)items.push(['basalt','Basalt · '+linked.model])
  for(const entry of s.models)items.push([entry.id,'GGUF · '+entry.name])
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
  return <div className="agent-model-picker">
    {canUseBasalt||s.models.length>0?<Select label={tr('Modello agente')}
      disabled={busy} value={selected} items={items} onChange={pick}/>:
      <Button className="small" disabled={busy||!!openHubForTask&&s.stopped} onClick={openHubForTask??(()=>go('hub'))}>{tr('Apri Model Hub')}<ArrowRight size={16}/></Button>}
    {references>0&&s.managedInstalled?<small>{tr('I riferimenti richiedono un GGUF. Deselezionali per usare Basalt con il solo testo.')}</small>:
      !selected?<small>{tr(s.models.length?'Scegli il GGUF da usare nel progetto.':'Scarica o importa un GGUF per iniziare.')}</small>:
      selected==='basalt'?<small>{tr('Solo testo. Controlla la richiesta prima di avviarla.')}</small>:
      <small>{tr('La scelta del GGUF vale per questo progetto.')}</small>}
  </div>
}

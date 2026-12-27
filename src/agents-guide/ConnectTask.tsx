import { useStateData } from '../client'
import { tr } from '../i18n'
import { ManagedPanel } from '../managed'
import { useManaged } from '../managed/useManaged'
import { Button, Dialog } from '../ui'
import { setupElsewhere } from './ResumeAssignment'

type Props={back:()=>void;agent:string;prompt:string;priority:string}

// Keep the assignment mounted. Use the same model selection, resource checks,
// explicit start and stop controls as Connections. Starting sends no task.
export function ConnectTask({back,agent,prompt,priority}:Props){
  const s=useStateData()
  const occupied=!!s.connection&&!s.connection.managed
  const owner=useManaged(!occupied)
  const status=owner.status
  const empty=status&&!owner.stale&&!owner.reading&&!owner.action&&!status.choices.length&&
    (status.state==='idle'||status.state==='error')
  function leave(where:'models'|'connection'|'gguf'){
    setupElsewhere(s,agent,prompt,priority,where)
  }
  return <Dialog wide title={tr('Collega Basalt')} onClose={back}
    footer={<Button onClick={back}>{tr('Torna all’incarico')}</Button>}>
    <div data-agent="connect" className="agent-connect">
      <p>{tr('Collega Basalt alla chat del progetto. Potrai rileggere l’obiettivo prima di avviare l’agente.')}</p>
      {occupied?<div className="callout">
        <p>{tr('La chat usa già {service}. Scollega il servizio attuale prima di collegare Basalt.',
          {service:tr(s.connection!.engine)})}</p>
        <Button data-agent="service" disabled={s.stopped} onClick={()=>leave('connection')}>{tr('Gestisci connessione')}</Button>
      </div>:empty?<div className="callout">
        <p>{tr('Nessun modello Basalt verificato in questo profilo.')}</p>
        <Button data-agent="models" disabled={s.stopped} onClick={()=>leave('models')}>{tr('Cerca modelli Basalt')}</Button>
      </div>:<ManagedPanel owner={owner}/>}
      {!owner.action&&<div className="agent-away">
        {prompt.trim()&&<small>{tr('Se apri un’altra sezione, torna in Agenti e scegli Riprendi incarico nella stessa chat.')}</small>}
        {!s.models.length&&<Button className="plain small" disabled={s.stopped} onClick={()=>leave('gguf')}>{tr('Scegli un modello GGUF')}</Button>}
      </div>}
    </div>
  </Dialog>
}

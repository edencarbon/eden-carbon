import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Play } from 'lucide-react'
import { api, current, getModel, kilo, measure, notify, route, setSettings, stopping, telemetry, useStateData } from '../client'
import { regional, tr } from '../i18n'
import { basaltState, noGguf } from '../managed/engineSwitch'
import type { Managed } from '../managed/useManaged'
import { changedTarget, chatSettings, contextCeiling, contextSteps, responseMaximum, settingsTarget, targetReady } from '../serviceLimits'
import type { Model, State } from '../types'
import { Button, Dialog } from '../ui'
import '../managed/launch-split.css'
import './gguf-load.css'

type Limits = {context:number; limit:number}
type Draft = {context:string; limit:string; original:Limits}

// Until a linked service has its own limits it inherits the project's.
// A local options write must not indirectly reconfigure that service.
function affectsService(s:State, limits:Limits) {
  if (!s.connection?.active) return false
  const before = chatSettings(s)
  const after = chatSettings({settings:{...s.settings,...limits},connection:s.connection})
  return before.context !== after.context || before.limit !== after.limit
}

const tokens = (n:number) => tr('{count} token',{count:n.toLocaleString(regional())})
const occupied = (s:State) => s.paused || s.stopped || !!s.connection?.pending ||
  s.jobs.some(job => job.status==='running' || job.status==='starting')

export default function GgufLoad({model,manager,review,label}:{
  model:Model; manager:Managed; review:()=>Promise<void>; label:string
}) {
  const s=useStateData(), page=route.use(), target=settingsTarget(s,true)
  const halting=stopping.use(), blocked=!!halting || occupied(s)
  const [draft,edit]=useState<Draft>()
  const [saving,lock]=useState(false)
  const active=useRef(false), epoch=useRef(0), issueId=useId()
  const saved={context:s.settings.context,limit:s.settings.limit}
  const context=draft?Number(draft.context):saved.context
  const limit=draft?Number(draft.limit):saved.limit
  const maximum=Number.isSafeInteger(model.context)&&model.context>=512?Math.min(model.context,contextCeiling):contextCeiling
  const maxReply=responseMaximum(context)
  const badContext=!Number.isSafeInteger(context)||context<512||context>maximum
  const badLimit=!Number.isSafeInteger(limit)||limit<1||limit>maxReply
  const invalid=badContext||badLimit
  const changed=!!draft&&(draft.original.context!==saved.context||draft.original.limit!==saved.limit)
  const problem=changed?tr(changedTarget):badContext&&maximum===contextCeiling?
    tr(context>maximum?'Contesto superiore alla finestra del modello collegato.':'Il contesto deve essere di almeno 512 token.'):invalid?
    tr('Inserisci un numero intero da {min} a {max} token.',{
      min:badContext?512:1,max:(badContext?maximum:maxReply).toLocaleString(regional())
    }):affectsService(s,{context,limit})?
    tr('Il servizio collegato usa i limiti del progetto. Imposta prima i suoi limiti o scollegalo.'):''
  const steps=[...new Set([1024,...contextSteps,maximum])].filter(n=>n>=512&&n<=maximum&&n<contextCeiling)

  useLayoutEffect(()=>{
    edit(undefined)
    return ()=>{epoch.current++}
  },[page,target.key,model.id,model.context,model.installed,blocked])

  async function apply(launch:boolean) {
    if(active.current||blocked||problem)return
    const request=epoch.current
    const sameTarget=()=>{
      const now=current(), selected=getModel(now)
      return epoch.current===request&&route.get()===page&&targetReady(now,target)&&
        selected?.id===model.id&&selected.installed===model.installed&&selected.context===model.context&&
        !stopping.get()&&!occupied(now)&&!affectsService(now,{context,limit})
    }
    if(!sameTarget()||current().settings.context!==saved.context||current().settings.limit!==saved.limit)
      throw Error(changedTarget)
    active.current=true
    lock(true)
    try {
      // engine.load reads the project's committed values. Never include a
      // service target or dispatch a load on selection or implicit form submit.
      if(context!==saved.context||limit!==saved.limit)await setSettings({context,limit},target)
      if(!sameTarget())return
      const now=current()
      if(now.settings.context!==context||now.settings.limit!==limit)throw Error(changedTarget)
      edit(undefined)
      if(!launch)return
      if(!noGguf(telemetry.get().at(-1))||basaltState(now,manager).kind!=='clear')return review()
      await api('engine.load',{project:s.project,chat:s.chat})
      await measure()
      if(route.get()===page&&targetReady(current(),target)&&current().settings.model===model.id)notify('Modello pronto')
    } finally {active.current=false;lock(false)}
  }
  return <>
    <div className="launch-split gguf-load">
      <div className="launch-split-actions">
        <Button primary data-gguf-action="load" label={label} aria-description={tokens(saved.context)}
          disabled={blocked||saving||!!draft||invalid}
          hint={blocked?tr('Attendi la fine del lavoro'):tr('Avvia il motore locale')+' · '+tokens(saved.context)}
          onClick={()=>apply(true)}>
          <Play size={16} aria-hidden/><span>{label}</span>
          <span className="launch-split-count" aria-hidden>{kilo(saved.context)}</span>
        </Button>
        <Button primary data-gguf-action="limits" aria-haspopup="dialog" aria-expanded={!!draft}
          disabled={blocked||saving} label={tr('Modifica i token del GGUF')}
          onClick={()=>edit({context:String(saved.context),limit:String(saved.limit),original:saved})}>
          <ChevronDown size={17} aria-hidden/>
        </Button>
      </div>
    </div>
    {draft&&<Dialog title={tr('Contesto GGUF')} newNoticesOnly
      onClose={()=>{if(!active.current)edit(undefined)}} submit={()=>apply(false)}
      footer={<>
        <Button className="plain" disabled={saving} onClick={()=>edit(undefined)}>{tr('Annulla')}</Button>
        <Button type="submit" disabled={!!problem||saving}>{tr('Applica')}</Button>
        <Button primary disabled={!!problem||saving} onClick={()=>apply(true)}>{tr('Salva e carica')}</Button>
      </>}>
      <div className="gguf-limits" inert={saving}>
        <div><strong><bdi>{model.name}</bdi></strong>{maximum<contextCeiling&&<small>{tr('Massimo')} · {tokens(maximum)}</small>}</div>
        <div className="gguf-steps" role="group" aria-label={tr('Contesto rapido')}>
          {steps.map(n=><Button key={n} className="small plain" data-gguf-context={n} aria-pressed={n===context}
            label={tokens(n)} onClick={()=>edit({...draft,context:String(n)})}>{kilo(n)}</Button>)}
        </div>
        <div className="launch-split-fields">
          <label>{tr('Contesto GGUF')}
            <input data-focus type="number" inputMode="numeric" min={512} max={maximum} step={1} required
              value={draft.context} onChange={e=>edit({...draft,context:e.currentTarget.value})}
              aria-invalid={badContext} aria-describedby={problem?issueId:undefined}/>
          </label>
          <label>{tr('Limite risposta')}
            <input type="number" inputMode="numeric" min={1} max={maxReply} step={1} required
              value={draft.limit} onChange={e=>edit({...draft,limit:e.currentTarget.value})}
              aria-invalid={badLimit} aria-describedby={problem?issueId:undefined}/>
          </label>
        </div>
        {problem?<small id={issueId} role="alert">{problem}</small>:
          <small>{tr('Scegli «Applica» per salvare i limiti del progetto senza caricare il modello.')}</small>}
      </div>
    </Dialog>}
  </>
}

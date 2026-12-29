import {useId, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {ArrowRight, ChevronDown, Folder, RotateCcw, Waypoints} from 'lucide-react'
import {close, current, getModel, getProject, go, modal, newChat, open, route, stopping, useStateData} from '../client'
import {localTitle, tr} from '../i18n'
import {Button, Dialog} from '../ui'
import {pages, runCommand, serviceAction} from '../registry'
import {cardRoute} from '../noca/command'
import {openNocaPanel} from '../noca/SetupReturn'
import type {View} from '../types'
import {managedSession} from '../agents-guide/routing'
import {useInventory} from '../model-library/checks'
import {fileIssue} from '../model-library/logic'
import {canCoordinate, openCoordinatedTeam, openCoordinatedMedia, openPlan} from '../launch/open'
import {roles} from '../routines/plan'
import {Activity} from './Activity'
import {recommend, type Destination} from './plan'
import {book} from './session'
import {draftIssue, pickRoute, scopeKey, type Choice, type Draft} from './state'
import './coordinator.css'

const names:Record<Choice,string>={
  auto:'Suggerisci in base al testo', a01:'Chiedi un piano ad A01',
  plan:'Piano in sequenza con GGUF', delegate:'Assegna a un agente', team:'Squadra parallela',
  chat:'Nuova chat', image:'Genera immagine', video:'Genera video',
  'noca-plan':'Piano NOCA','noca-screens':'Schermi virtuali NOCA',
  noca:'NVIDIA NOCA',models:'Model Hub',components:'Componenti',library:'Biblioteca'
}
const actions:Record<Destination,string>={
  plan:'Modifica il piano',delegate:'Rivedi incarico',team:'Scegli i ruoli',chat:'Crea bozza in chat',
  'noca-plan':'Rivedi piano NOCA','noca-screens':'Apri gli schermi',
  image:'Prepara immagine',video:'Prepara video',noca:'Apri NOCA',models:'Apri Model Hub',
  components:'Apri Componenti',library:'Apri Biblioteca'
}
const sections:Partial<Record<Destination,View>>={
  noca:'noca','noca-screens':'noca',models:'hub',components:'components',library:'library'
}
const example='Analizza questi dati e scrivi un report. Gli ordini sono passati da 80 a 100 e i resi da 4 a 3. Confronta i due tassi di reso.'
function roleName(agent:string){
  return tr(roles.find(row=>row[0]===agent)?.[1]||'Coordinatore')
}

export function Coordinator({initial}:{initial?:string}){
  const s=useStateData(), id=useId(), stoppingNow=stopping.use()
  const [owner]=useState(()=>({key:scopeKey(s),epoch:book.epoch(),page:route.get(),dialog:modal.get().at(-1)}))
  const [previous,resolve]=useState(()=>{
    const saved=book.read(owner.key)
    return initial&&saved&&initial!==saved.goal?saved:undefined
  })
  const [draft,setDraft]=useState<Draft>(()=>initial&&book.read(owner.key)?.goal!==initial?{goal:initial,choice:'auto'}:
    book.read(owner.key)??{goal:'',choice:'auto'})
  const [allowExit,approveExit]=useState(false)
  const [view,setView]=useState<View>()
  const [notice,warn]=useState('')
  const [busy,lock]=useState(false)
  const input=useRef<HTMLTextAreaElement>(null)
  const {goal,choice}=draft
  const prompt=goal.trim()
  const locale=s.profile.locale
  const suggestion=useMemo(()=>recommend(prompt,tr),[prompt,locale])
  const project=getProject(s)
  const next=project?.data?.next?.trim()||project?.data?.goal?.trim()
  const linked=managedSession(s), selected=getModel(s)
  const inventory=useInventory(s)
  const fileProblem=selected ? fileIssue(inventory,selected.id) : ''
  const model=fileProblem ? undefined : selected
  const {destination,agent}=pickRoute(suggestion,choice,!!linked,!!model)
  const page=view||sections[destination]
  const showFileProblem=!!fileProblem&&!page&&(
    destination==='plan'||(choice==='auto'&&suggestion.destination==='plan')||
    (destination==='delegate'&&!linked)||(destination==='chat'&&!s.connection?.active)
  )
  const setup=!page&&destination==='team'&&!linked
  const active=book.epoch()===owner.epoch && scopeKey(s)===owner.key && !!project && !project.archived
  // Opening a section keeps this goal in the chat notebook. Don't claim
  // that it will be available on return if the notebook cannot retain it.
  const issue=page?draftIssue('chat',prompt,false):draftIssue(destination,prompt,!!linked)
  const checkExit=owner.page.target===cardRoute && destination==='noca-plan' && !page ||
    page!==owner.page.view && ['canvas','nodes','research','library','studio'].includes(owner.page.view)
  const sameEditor=destination==='plan'&&owner.page.view==='automations'||
    (destination==='image'||destination==='video')&&owner.page.view==='studio'
  const reason=issue||(!page&&sameEditor?'Per preparare una nuova bozza, riapri Coordina dalla Home o dalla chat. L’obiettivo resta in memoria.':'')||(!page && (destination==='plan'||destination==='team') && (s.paused||s.stopped)
    ?'Riattiva coda':'')
  const launch=page&&view?'Apri sezione':setup?(s.managedInstalled?'Collega Basalt':'Apri Componenti'):actions[destination]
  const fieldLabel=page&&view?tr(pages[page][0]):tr(names[destination])
  const extraViews=(Object.keys(pages) as View[]).filter(key=>!Object.values(sections).includes(key))
    .sort((a,b)=>tr(pages[a][0]).localeCompare(tr(pages[b][0]),locale))

  useLayoutEffect(()=>{
    if(active&&!previous)book.save(owner.key,draft,owner.epoch)
  },[draft,owner,active,previous])

  function edit(goal:string){
    warn('')
    setDraft(old=>({...old,goal}))
  }
  function insert(value:string){
    edit(value)
    const field=input.current
    if(field)requestAnimationFrame(()=>{
      if(input.current!==field||modal.get().at(-1)!==owner.dialog||field.value!==value)return
      field.focus()
      field.setSelectionRange(value.length,value.length)
    })
  }
  function choose(key:string){
    warn('')
    approveExit(false)
    const extra=extraViews.find(item=>'page/'+item===key)
    setView(extra)
    const choice=(Object.keys(names) as Choice[]).find(item=>item===key)
    if(choice)setDraft(old=>({...old,choice}))
  }
  function reset(){
    warn('')
    resolve(undefined)
    approveExit(false)
    setView(undefined)
    setDraft({goal:'',choice:'auto'})
    input.current?.focus()
  }
  async function review(){
    const now=current()
    if(previous||checkExit&&!allowExit||owner.epoch!==book.epoch())return
    if(busy||!active||!now||scopeKey(now)!==owner.key||modal.get().at(-1)!==owner.dialog||
      route.get()!==owner.page||stopping.get()||reason||(!page&&!prompt))return
    const blocked=()=>warn('Concludi la modifica in corso prima di cambiare pagina. Il tuo obiettivo resta qui.')
    if(!canCoordinate(s))return blocked()
    if(page){
      if(!view&&destination==='noca-screens')return openNocaPanel('screens')
      if(page===owner.page.view){close();return}
      if(page==='noca')return openNocaPanel()
      return go(page,page==='hub'?'installed':undefined)
    }
    if(setup)return s.managedInstalled?go('connections','managed'):go('components','basalt')
    switch(destination){
      case 'noca-plan':{
        // Reuse the local command card, including its separate one-time review.
        const request=serviceAction('/noca plan '+prompt)
        if(!request||request.extra||request.command.control?.action!=='plan')return blocked()
        runCommand(request.command)
        break
      }
      case 'plan':
        if(!openPlan(s,prompt,suggestion.steps))blocked()
        break
      case 'team':
        if(!openCoordinatedTeam(s,prompt))blocked()
        break
      case 'delegate':
        open('delegate',{agent,prompt,engine:linked?'basalt':'gguf'})
        break
      case 'image':case 'video':
        if(!openCoordinatedMedia(s,destination,prompt))blocked()
        break
      case 'chat':
        lock(true)
        try{await newChat(prompt)}finally{lock(false)}
        break
    }
  }

  if(!active)return <Dialog title={tr('Coordinatore')}><p role="alert">{tr('Riapri il lavoro nel progetto e nella chat di partenza.')}</p></Dialog>
  const locked=busy||!!stoppingNow
  const hint=page?'Apri la sezione senza trasferire il testo. L’obiettivo resta qui in questa chat.':
    destination==='noca-plan'?'Rivedi il piano in Chat. NOCA riceverà il testo solo dopo la tua conferma.':
    destination==='plan'?model?'Rivedi i passaggi in Automazioni. Puoi cambiarli prima di approvare il piano.':
      'Puoi preparare il piano ora. Per eseguirlo in sequenza scegli un modello GGUF.':
    destination==='team'?setup?'Collega Basalt al progetto prima di continuare.':
      'Basalt è collegato. Scegli i ruoli e controlla le richieste prima di avviare la squadra.':
    destination==='delegate'?'Controlla il ruolo e il modello. Verrà trasferito solo il testo dell’obiettivo.':
    destination==='chat'?'Potrai rileggere il testo prima di inviarlo.':
      'Controlla il testo e i requisiti in Studio creativo prima di generare.'
  return <Dialog wide title={tr('Coordinatore')} submit={review} footer={<>
    <Button className="plain" data-coord-reset disabled={locked||(!goal&&!view&&choice==='auto')} onClick={reset}>
      <RotateCcw size={15}/>{tr('Ricomincia')}
    </Button>
    <Button primary data-coord-continue aria-describedby={id+'-summary'} type="submit"
      disabled={locked||!!previous||checkExit&&!allowExit||!!reason||(!page&&!prompt)}>
      {tr(launch)}<ArrowRight size={16}/>
    </Button>
  </>}>
    <div className="coordinator" inert={busy}>
      <div className="coord-project"><Folder size={16}/><bdi>{localTitle(project.name)}</bdi>
        <span>{tr('Solo anteprima')}</span></div>
      <label className="coord-goal">{tr('Obiettivo')}
        <textarea data-focus data-coord-goal rows={3} ref={input} value={goal} readOnly={locked}
          autoComplete="off" autoCorrect="off" spellCheck={false}
          placeholder={tr('Descrivi cosa vuoi ottenere…')} aria-describedby={id+'-summary'}
          aria-invalid={!!issue} onChange={e=>edit(e.currentTarget.value)}/>
      </label>
      {previous&&<div className="coord-conflict" data-coord-conflict>
        <strong>{tr('Hai già una bozza in questa chat.')}</strong>
        <p dir="auto">{previous.goal}</p>
        <div className="coord-starters">
          <Button className="small" data-coord-resume onClick={()=>{
            setDraft(previous);setView(undefined);resolve(undefined);input.current?.focus()
          }}>{tr('Riprendi la bozza')}</Button>
          <Button className="small" data-coord-replace disabled={!prompt||!!draftIssue('chat',prompt,false)}
            onClick={()=>{resolve(undefined);input.current?.focus()}}>{tr('Usa il nuovo testo')}</Button>
        </div>
      </div>}
      {!previous&&!prompt&&<div className="coord-starters">
        {next&&<Button className="small" disabled={locked} onClick={()=>insert(next)}>{tr(project.data?.next?.trim()?'Usa il prossimo passo del progetto':'Usa l’obiettivo del progetto')}</Button>}
        <Button className="small plain" disabled={locked} onClick={()=>insert(tr(example))}>{tr('Inserisci esempio')}</Button>
      </div>}
      <label className="coord-select">{tr('Scegli come procedere')}
        <span className="select">
          <select data-coord-choice disabled={locked} value={view?'page/'+view:choice} onChange={e=>choose(e.currentTarget.value)}>
            <option value="auto">{tr(names.auto)}</option>
            <optgroup label={tr('Azioni')}>
              {(Object.keys(names) as Choice[]).filter(key=>key!=='auto'&&key!=='noca-plan'&&!(key in sections)).map(key=>
                <option key={key} value={key}>{tr(names[key])}</option>)}
            </optgroup>
            <optgroup label="NVIDIA NOCA">
              {(['noca','noca-screens','noca-plan'] as const).map(key=>
                <option key={key} value={key}>{tr(names[key])}</option>)}
            </optgroup>
            <optgroup label={tr('Sezioni')}>
              {(Object.keys(sections) as Destination[]).filter(key=>sections[key]!=='noca').map(key=><option key={key} value={key}>{tr(names[key])}</option>)}
              {extraViews.map(key=><option key={key} value={'page/'+key}>{tr(pages[key][0])}</option>)}
            </optgroup>
          </select><ChevronDown size={16}/>
        </span>
      </label>
      <div id={id+'-summary'} className="coord-summary" aria-live="polite" aria-atomic="true">
        {(prompt||page)&&<div className="coord-route" data-coord-route={page||destination}>
          <Waypoints size={18}/><strong>{fieldLabel}</strong>
          {!page&&destination==='delegate'&&<bdi>{agent} · {roleName(agent)}</bdi>}
          {!page&&destination==='plan'&&model&&<bdi>GGUF · {model.name}</bdi>}
          {!page&&(destination==='team'||destination==='delegate')&&linked&&<bdi>Basalt · {linked.model}</bdi>}
        </div>}
        {prompt&&!page&&!issue&&destination==='plan'&&<ol className="coord-plan">
          {suggestion.steps.map((step,i)=><li key={i}>
            <span>{i+1}</span><strong>{roleName(step.agent)}</strong><span>{step.task}</span>
          </li>)}
        </ol>}
        {!issue&&<p>{tr(!prompt&&!page?'La proposta viene preparata sul PC. Nessun lavoro parte da qui.':hint)}</p>}
        {prompt && showFileProblem && selected && <small>
          GGUF · <bdi>{selected.name}</bdi> · {tr(fileProblem)}. {tr('Controlla il file in Model Hub → Installati.')}
        </small>}
        {(notice||reason)&&<strong className="coord-warning" role="alert">{tr(notice||reason)}</strong>}
      </div>
      {checkExit&&<label className="check coord-leave">
        <input type="checkbox" checked={allowExit} onChange={e=>approveExit(e.currentTarget.checked)}/>
        {tr('Posso lasciare questa pagina. Le modifiche non salvate potrebbero andare perse.')}
      </label>}
      {!previous&&<Activity s={s}/>}
    </div>
  </Dialog>
}

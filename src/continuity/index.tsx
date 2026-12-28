import {useLayoutEffect, useSyncExternalStore} from 'react'
import {ArrowLeft, ArrowRight} from 'lucide-react'
import {change, discardPreparation, go, route, snapshot, useStateData} from '../client'
import {agentVisit, returnToAgents, useAgentVisit} from '../agents-guide/modelVisit'
import {tr} from '../i18n'
import {Button} from '../ui'
import {chooseChatModel} from '../model-memory/chatChoice'
import {NocaReturn} from '../noca/SetupReturn'
import {continuity, homeOf, modelChoice, type Card, type StudioExit} from './session'
import './continuity.css'

export function useSetupSource(kind:Card['kind'], capture:()=>Card|null, studioExit?:()=>StudioExit|undefined) {
  const page = route.use()
  const {project} = useStateData()
  useLayoutEffect(()=>continuity.bind({page,project,kind,capture,studioExit}),[page,project,kind,capture,studioExit])
}

export function usePreparation() {
  const card = useSyncExternalStore(continuity.subscribe,continuity.current,continuity.current)
  const {project} = useStateData()
  const {view} = route.use()
  if (view!=='hub' && view!=='downloads' && view!=='components') return
  return card?.project===project ? card : undefined
}

export function PreparationBar() {
  const card = usePreparation()
  const agent = useAgentVisit()
  if (agent && !card) return <aside className="prep-return" aria-label={tr('Torna agli agenti')} data-setup-return="agent">
    <Button className="small" onClick={()=>returnToAgents(agent)}><ArrowLeft size={16} aria-hidden/>{tr('Torna agli agenti')}</Button>
    <small role="status">{tr('Scegli un GGUF per gli agenti del progetto. Il servizio della chat resta collegato.')}</small>
  </aside>
  if (!card) return <NocaReturn/>
  const label = card.kind==='routine' ? tr('Torna al piano') :
    card.kind==='video' ? tr('Torna al video') : tr('Torna all’immagine')
  function back() {
    if (!card || card!==continuity.current() || snapshot.get()?.project!==card.project) return
    const page = homeOf(card)
    go(page.view,page.target)
  }
  return <aside className="prep-return" aria-label={label} data-setup-return={card.kind}>
    <Button className="small" onClick={back}><ArrowLeft size={16} aria-hidden/>{label}</Button>
    <small role="status">{tr(card.kind==='routine'
      ? 'Piano in memoria fino alla chiusura. La scelta del modello mantiene la connessione della chat.'
      : 'Bozza in memoria fino alla chiusura. Al ritorno dovrai verificare di nuovo ComfyUI.')}</small>
    <Button className="small plain" onClick={()=>discardPreparation()}>{tr('Scarta bozza')}</Button>
  </aside>
}

// Hold the expected destination across native I/O, including an import.
// A late completion must neither switch projects nor silently select chat.
export function useModelChoice() {
  const card = usePreparation()
  const agent = useAgentVisit()
  const page = route.use()
  const {project,chat,profile} = useStateData()
  function valid() {
    const now = snapshot.get()
    return !!now && now.profile.id===profile.id && now.project===project && now.chat===chat &&
      route.get()===page && continuity.current()===card && agentVisit()===agent && !(agent && card)
  }
  function resolve(id:string) {
    if (!valid()) return
    const choice = modelChoice(project,page,card,snapshot.get()?.project ?? '',route.get(),continuity.current(),id)
    return choice && agent ? {project,id,scope:'routine'} as const : choice
  }
  async function choose(id:string) {
    const args = resolve(id)
    if (!args) throw Error(tr('La selezione è cambiata. Scegli di nuovo il modello.'))
    await change('model.use',args)
    if (!resolve(id)) return false
    if (agent) returnToAgents(agent,true)
    else go(card ? 'automations' : 'chat')
    return true
  }
  return {choose, valid, agent:!!agent, routine:card?.kind==='routine', media:!!card && card.kind!=='routine'}
}

export function UseModel({id, current=false, detail=false}:{id:string;current?:boolean;detail?:boolean}) {
  const {choose,agent,routine,media} = useModelChoice()
  const s = useStateData()
  if (media) return null
  function activate() {
    if (agent || routine) return choose(id)
    // An already-selected GGUF is a link to the conversation. Reapplying it
    // would discard the pending switch after releasing a managed model.
    if (current && !s.connection && id === s.settings.model) return go('chat')
    return chooseChatModel(s,id,()=>choose(id))
  }
  return <Button primary className={detail ? 'push' : ''} onClick={activate}>
    {agent ? tr('Usa per gli agenti') : routine ? tr('Usa nel piano') : current ? tr('Apri chat') : tr('Usa nella chat')}
    {detail && <ArrowRight/>}
  </Button>
}

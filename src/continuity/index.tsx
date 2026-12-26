import {useLayoutEffect, useSyncExternalStore} from 'react'
import {ArrowLeft, ArrowRight} from 'lucide-react'
import {change, discardPreparation, go, route, snapshot, useStateData} from '../client'
import {tr} from '../i18n'
import {Button} from '../ui'
import {continuity, homeOf, modelChoice, type Card} from './session'
import './continuity.css'

export function useSetupSource(kind:Card['kind'], capture:()=>Card|null) {
  const page = route.use()
  const {project} = useStateData()
  useLayoutEffect(()=>continuity.bind({page,project,kind,capture}),[page,project,kind,capture])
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
  if (!card) return null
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
  const page = route.use()
  const {project} = useStateData()
  function resolve(id:string) {
    return modelChoice(project,page,card,snapshot.get()?.project ?? '',route.get(),continuity.current(),id)
  }
  async function choose(id:string) {
    const args = resolve(id)
    if (!args) throw Error(tr('La selezione è cambiata. Scegli di nuovo il modello.'))
    await change('model.use',args)
    if (resolve(id)) go(card ? 'automations' : 'chat')
  }
  return {choose, routine:card?.kind==='routine', media:!!card && card.kind!=='routine'}
}

export function UseModel({id, current=false, detail=false}:{id:string;current?:boolean;detail?:boolean}) {
  const {choose,routine,media} = useModelChoice()
  if (media) return null
  return <Button primary className={detail ? 'push' : ''} onClick={()=>choose(id)}>
    {routine ? tr('Usa nel piano') : current ? tr('Apri chat') : tr('Usa nella chat')}
    {detail && <ArrowRight/>}
  </Button>
}

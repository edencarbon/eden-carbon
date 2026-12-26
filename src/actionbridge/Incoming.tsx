import {createContext, useContext, useEffect, useReducer, type ReactNode} from 'react'
import {FileText, X} from 'lucide-react'
import {route, snapshot, useStateData} from '../client'
import {tr} from '../i18n'
import {Button} from '../ui'
import {offers} from './open'
import type {Offer} from './logic'
import './incoming.css'

type Incoming = {offer:Offer; take:()=>boolean; discard:()=>void}
const context = createContext<Incoming|null>(null)
export const useIncoming = () => useContext(context)

export function IncomingText({children}:{children:ReactNode}) {
  const state = useStateData(), page = route.use()
  const [,refresh] = useReducer((tick:number)=>tick+1,0)
  const offer = offers.read(page,state)
  useEffect(()=>{
    // Remove the capability when a project, screen, or permission changes.
    // Keep an eligible offer across a React development-mode effect replay.
    if (!offer) offers.discard(page)
    return ()=>{ if (route.get()!==page || !offers.read(page,snapshot.get())) offers.discard(page) }
  },[page,offer])
  const incoming = offer ? {
    offer,
    discard() {
      offers.discard(page)
      refresh()
    },
    take() {
      if (route.get()!==page || !offers.take(page,snapshot.get(),offer)) return false
      refresh()
      return true
    },
  } : null
  return <context.Provider value={incoming}>
    {incoming && <section className="ab-offer" aria-label={tr('Bozza da inserire')} data-agent-draft="">
      <div className="ab-line">
        <strong><FileText size={17} aria-hidden />{tr('Bozza da inserire')}</strong>
        <Button className="small plain" onClick={incoming.discard}><X size={15}/>{tr('Scarta testo')}</Button>
      </div>
      <small>{incoming.offer.tab==='mcp'
        ? tr('Scegli uno strumento abilitato e un campo di testo vuoto. Potrai verificare la chiamata prima di inviarla.')
        : tr('Scegli un’estensione abilitata e inserisci il testo. Deciderai tu quando elaborarlo.')}</small>
      <details>
        <summary>{tr('Rileggi il testo')}</summary>
        <pre tabIndex={0} dir="auto">{incoming.offer.text}</pre>
      </details>
    </section>}
    {children}
  </context.Provider>
}

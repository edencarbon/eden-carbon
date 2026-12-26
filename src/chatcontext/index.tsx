import {useEffect, useId, useLayoutEffect, useRef, useState} from 'react'
import {ChevronDown, ChevronRight, ListTree} from 'lucide-react'
import {api, change, date, route, snapshot, useStateData} from '../client'
import {regional, tr} from '../i18n'
import SendDraft from '../routines/SendDraft'
import {Button, Dialog} from '../ui'
import {identity, marker, matches, position, validOriginal, validSummary} from './logic'
import type {Anchor, Excerpt, Original, Summary} from './logic'
import './context.css'

const live = (anchor:Anchor)=>route.get().view==='chat' && matches(snapshot.get(),anchor)

// Each reader is keyed by its source. A progress update or a streamed delta
// never triggers another read. Drop late replies after navigation or revocation.
function useRead<T>(source:Anchor, read:()=>Promise<T>) {
  const [load] = useState(()=>read)
  const [value,set] = useState<T>()
  const [error,fail] = useState('')
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    let mounted=true
    const active=()=>mounted && live(source)
    void Promise.resolve().then(async()=>{
      if (!active()) return
      try {
        const response=await load()
        if (active()) set(response)
      } catch (e) {
        if (active()) fail(tr(e instanceof Error ? e.message : String(e)) || tr('Riepilogo non disponibile.'))
      }
    })
    return ()=>{mounted=false}
  },[source,load,attempt])
  const waiting = error ? <div className="ctx-error" role="alert">
    <span>{error}</span>
    <Button className="small" onClick={()=>{fail('');retry(n=>n+1)}}>{tr('Riprova')}</Button>
  </div> : <small role="status">{tr('Caricamento…')}</small>
  return {value,waiting}
}

function OriginalText({anchor,digest,item}:{anchor:Anchor;digest:string;item:Excerpt}) {
  const {value,waiting}=useRead(anchor,async()=>{
    // The thread has only the last 200 messages. Always ask for the bound
    // original so the link also works for an older message outside that slice.
    const original=await api<Original>('context.source',{...position(anchor),digest,id:item.id})
    if (!validOriginal(item,original)) throw Error('Il messaggio originale non corrisponde all’estratto.')
    return original.text
  })
  return value!==undefined ? <div className="ctx-text ctx-full" dir="auto" tabIndex={0} role="region"
    aria-label={tr('Messaggio originale')}>{value || <small>{tr('Messaggio senza testo')}</small>}</div> : waiting
}

function Excerpts({anchor,summary}:{anchor:Anchor;summary:Summary}) {
  const [opened,choose] = useState('')
  const prefix=useId()
  return <ol className="ctx-list" aria-label={tr('Estratti della chat')}>
    {summary.items.map((row,i)=>{
      const expanded=opened===row.id
      const id=prefix+'-'+i
      const author=row.role==='user' ? tr('Utente') : 'EDEN Carbon'
      const action=expanded ? tr('Torna all’estratto') : tr('Apri originale')
      return <li key={row.id}>
        <div className="ctx-heading">
          <strong><span>{i+1}</span> {author}</strong>
          <small>{date(row.created)}</small>
          <Button className="small plain" aria-controls={id} aria-expanded={expanded}
            data-context-source={i+1} label={action+' · '+(i+1)+' · '+author}
            onClick={()=>choose(expanded ? '' : row.id)}>
            {action}<ChevronDown size={15} aria-hidden/>
          </Button>
        </div>
        <div id={id}>{expanded
          ? <OriginalText anchor={anchor} digest={summary.digest} item={row}/>
          : <><div className="ctx-text" dir="auto">{row.text || <small>{tr('Messaggio senza testo')}</small>}</div>
            {row.truncated && <small>{tr('Estratto')}</small>}</>}
        </div>
      </li>
    })}
  </ol>
}

function Active({value,disable}:{value:Anchor;disable:()=>Promise<void>}) {
  const [anchor] = useState(value)
  const [expanded,show]=useState(false)
  const [sharing,share]=useState(false)
  const {value:summary,waiting}=useRead(anchor,async()=>{
    const result=await api<Summary>('context.read',position(anchor))
    if (!validSummary(anchor,result)) throw Error('Riepilogo non disponibile.')
    return result
  })
  const locale=regional()
  const ratio=(Math.floor(100*anchor.used/anchor.capacity)/100).toLocaleString(locale,{style:'percent'})
  const percent=(anchor.estimated ? tr('Stima')+' · ' : '')+ratio
  const label=tr('Riepilogo locale')
  const excerpt=summary?.items.at(-1)?.text
  return <>
    <button className="ctx-toggle" type="button" aria-haspopup="dialog"
      aria-label={label+' · '+tr('Contesto')+' '+percent} data-context-toggle=""
      onClick={()=>show(true)}>
      <ListTree size={17} aria-hidden/>
      <strong>{label}</strong>
      <span className="ctx-line" dir="auto">{excerpt}</span>
      <span className="ctx-level">{anchor.estimated ? '≈ ' : ''}{ratio}</span>
      <ChevronRight size={16} aria-hidden/>
    </button>
    {expanded && <Dialog title={label} wide onClose={()=>show(false)} footer={<>
      <Button className="small plain" onClick={disable}>{tr('Disattiva per questa chat')}</Button>
      <Button primary disabled={!summary} onClick={()=>share(true)}>{tr('Apri come bozza')}</Button>
    </>}>
      <div className="ctx-stats" data-focus tabIndex={-1}>
        <span>{tr('Contesto')} · {percent}</span>
        <small>{tr('{used} di {capacity} token',{used:anchor.used.toLocaleString(locale),capacity:anchor.capacity.toLocaleString(locale)})}</small>
        <progress aria-label={tr('Contesto')} value={anchor.used} max={anchor.capacity}/>
      </div>
      {summary ? <Excerpts anchor={anchor} summary={summary}/> : waiting}
    </Dialog>}
    {expanded && sharing && summary && <SendDraft project={anchor.project} text={summary.draft}
      choices={['chat']} contextSource={{...anchor,digest:summary.digest}} untrusted
      validateSource={()=>live(anchor)} close={()=>share(false)}/>}
  </>
}

export default function ContextSummary() {
  const state=useStateData()
  const m=marker(state)
  const root=useRef<HTMLDivElement>(null)
  const [changing,setChanging]=useState(false)
  const restoreFocus=useRef(false)
  useLayoutEffect(()=>{
    if (!changing && restoreFocus.current) {
      restoreFocus.current=false
      root.current?.querySelector<HTMLElement>('[data-context-toggle]')?.focus({preventScroll:true})
    }
  },[changing])
  if (!m) return null
  const anchor:Anchor={...m,profileId:state.profile.id,locale:state.profile.locale}
  async function toggle() {
    if (changing || !live(anchor)) return
    // Drop the reader immediately, including any pending original, before
    // waiting for the local service to confirm this chat's new revision.
    setChanging(true)
    try {
      await change(anchor.revoked ? 'context.enable' : 'context.revoke',{...position(anchor),consent:true})
    } finally {
      const after=marker(snapshot.get())
      restoreFocus.current=after?.project===anchor.project && after.chat===anchor.chat && after.through===anchor.through
      setChanging(false)
    }
  }
  return <div ref={root} className="ctx-local" onKeyDown={event=>{
    // A native dialog owns Escape. Keep the underlying chat's stop shortcut out.
    if (event.key==='Escape' && event.target instanceof Element && event.target.closest('dialog')) {
      event.stopPropagation()
    }
  }}>
    {changing ? <small role="status">{tr('Caricamento…')}</small> :
    anchor.revoked ? <Button className="small plain ctx-enable" data-context-toggle="" onClick={toggle}>
      <ListTree size={16} aria-hidden/>{tr('Riattiva il riepilogo locale')}
    </Button> : <Active key={identity(m,state.profile)} value={anchor} disable={toggle}/>}
  </div>
}

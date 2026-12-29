import {useCallback,useEffect,useImperativeHandle,useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {ChevronDown,ChevronUp,History,Search,X} from 'lucide-react'
import {tr} from '../i18n'
import {Button} from '../ui'
import {findQuery} from './findText'
import {TranscriptIndex,paint,reveal,selectedPassage,type Location} from './findRanges'
import './find.css'

// True while a match is at the live edge. After the first new chunk,
// retain its scroll offset just long enough to rebind the text range.
export type LiveMatch=true|number|undefined
type Props={
  opener:RefObject<(()=>void)|null>
  viewport:RefObject<HTMLDivElement|null>
  remember:(box:HTMLDivElement)=>boolean
  reading:RefObject<LiveMatch>
  older?:()=>Promise<void>
}

export function ChatFind({opener,viewport,remember,reading,older}:Props){
  const [origin,open]=useState<{element:HTMLElement;initial:string}>()
  const field=useRef<HTMLInputElement>(null)
  const move=useRef<((step:number)=>void)|undefined>(undefined)
  const selection=useRef<Range|undefined>(undefined)
  const heldEscape=useRef(false)
  const show=useCallback(()=>{
    const passage=selectedPassage(viewport.current)
    const initial=passage?.text??''
    selection.current=passage?.range
    if(field.current){
      if(initial){
        field.current.value=initial
        move.current?.(0)
      }
      field.current.focus({preventScroll:true})
      field.current.select()
      return
    }
    const active=document.activeElement?.closest('.chat-more-list')
      ?document.querySelector('[data-chat-more]'):document.activeElement
    open({element:active instanceof HTMLElement?active:document.body,initial})
  },[viewport])
  useImperativeHandle(opener,()=>show,[show])
  const close=useCallback(()=>{
    open(undefined)
    const active=document.activeElement
    if(active!==document.body&&!active?.closest('[data-chat-find]'))return
    const target=origin?.element
    if(target?.isConnected&&target!==document.body&&!target.matches(':disabled,[aria-disabled=true]')){
      target.focus({preventScroll:true})
      if(document.activeElement===target)return
    }
    // Focus mode can remove the shelf or hide the configuration bar. Do
    // not redirect the next Enter into a draft the reader wasn't editing.
    const fallback=viewport.current?.closest('main')?.querySelector<HTMLElement>('[data-chat-focus]')??viewport.current
    fallback?.focus({preventScroll:true})
  },[origin,viewport])
  useEffect(()=>{
    // A held Escape must not act on the next layer after focus moves.
    function repeat(e:KeyboardEvent){
      if(e.key!=='Escape')return
      if(!e.repeat)heldEscape.current=!!origin
      else if(heldEscape.current){
        e.preventDefault()
        e.stopPropagation()
      }
    }
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||e.altKey||e.metaKey||document.querySelector('dialog[open]'))return
      if(e.ctrlKey&&!e.shiftKey&&e.code==='KeyF'){
        e.preventDefault()
        if(!e.repeat)show()
      }else if(e.key==='F3'&&!e.ctrlKey&&origin){
        e.preventDefault()
        move.current?.(e.shiftKey?-1:1)
      }else if(e.key==='Escape'&&origin){
        // Prevent this Escape from also cancelling the live reply.
        e.preventDefault()
        e.stopPropagation()
        if(!e.repeat)close()
      }
    }
    // Run after the focused field (suggestions, sidebar filter) but
    // before document handles fullscreen and window cancels a reply.
    window.addEventListener('keydown',repeat,true)
    document.documentElement.addEventListener('keydown',key)
    window.addEventListener('eden:find-chat',show)
    return ()=>{
      window.removeEventListener('keydown',repeat,true)
      document.documentElement.removeEventListener('keydown',key)
      window.removeEventListener('eden:find-chat',show)
    }
  },[show,close,origin])
  if(!origin)return null
  return <FindBar {...{field,viewport,remember,reading,older,close,move,selection}} initial={origin.initial}/>
}

function FindBar({field,viewport,remember,reading,older,close,move,initial,selection}:Omit<Props,'opener'>&{
  field:RefObject<HTMLInputElement|null>;close:()=>void
  selection:RefObject<Range|undefined>
  move:RefObject<((step:number)=>void)|undefined>;initial:string
}){
  const [status,setStatus]=useState({query:false,current:0,total:0})
  const [loading,setLoading]=useState(false)
  useLayoutEffect(()=>{
    const box=viewport.current,input=field.current
    if(!box||!input)return
    CSS.highlights?.delete('eden-project-hit')
    input.focus({preventScroll:true})
    const index=new TranscriptIndex()
    let last='',mark:Location|undefined,clear:(()=>void)|undefined,timer=0
    let node:Node|undefined,revealedAt:number|undefined
    const update=(step=0)=>{
      window.clearTimeout(timer)
      timer=0
      index.invalidate(watcher.takeRecords())
      const query=findQuery(input.value)
      const results=index.search(box,query)
      const initial=selection.current?results.within(selection.current):-1
      selection.current=undefined
      const prior=initial<0&&mark&&last===query?results.locate(mark):-1
      const selected=results.count?(Math.max(0,initial,prior)+step+results.count)%results.count:-1
      const hit=results.at(selected)
      clear?.()
      clear=paint(results,selected)
      const offset=reading.current
      // Showing the return control takes a row below the transcript.
      // Recenter once, unless the reader has already scrolled elsewhere.
      const rebind=typeof offset==='number'&&Math.abs(box.scrollTop-offset)<2
      const replaced=node&&!node.isConnected
      const stayed=revealedAt!==undefined&&Math.abs(box.scrollTop-revealedAt)<2
      if(hit&&(prior<0||step||rebind||replaced&&stayed)){
        reveal(box,hit.range)
        revealedAt=box.scrollTop
        reading.current=remember(box)?true:undefined
      }else{
        // A code fence may acquire its own horizontal viewport when the
        // stream turns into Markdown. Respect a manual vertical scroll.
        if(hit&&replaced)reveal(box,hit.range,true)
        if(!hit)revealedAt=undefined
        if(!hit||typeof offset==='number')reading.current=undefined
      }
      node=hit?.range.startContainer
      mark=hit?.mark
      last=query
      setStatus({query:!!query,current:selected+1,total:results.count})
    }
    // Chunks may arrive many times a second. Only index while Find is open,
    // grouping stream updates without delaying explicit keyboard navigation.
    const watcher=new MutationObserver(records=>{
      index.invalidate(records)
      if(!input.value)return
      // Replacing a whole row or converting a stream into Markdown detaches
      // the previous Range. Rebind before the next paint in that case.
      if(records.some(item=>item.type==='childList'&&item.removedNodes.length))update()
      else if(!timer)timer=window.setTimeout(update,120)
    })
    watcher.observe(box,{subtree:true,childList:true,characterData:true})
    move.current=update
    if(input.value){update();input.select()}
    return ()=>{
      move.current=undefined
      reading.current=undefined
      watcher.disconnect()
      window.clearTimeout(timer)
      clear?.()
    }
  },[field,viewport,remember,reading,move,selection])
  function advance(step:number){
    move.current?.(step)
    field.current?.focus({preventScroll:true})
  }
  async function load(){
    if(!older||loading)return
    setLoading(true)
    field.current?.focus({preventScroll:true})
    try{await older()}finally{setLoading(false)}
  }
  return <div className="chat-find" data-chat-find="" role="search" aria-label={tr('Trova nella chat')}>
    <div className="find-bar">
      <Search size={16} aria-hidden/>
      <input ref={field} type="search" defaultValue={initial} maxLength={256} spellCheck={false} autoComplete="off"
        aria-keyshortcuts="Control+F" aria-label={tr('Trova nella chat')} placeholder={tr('Trova nella chat')}
        onChange={()=>move.current?.(0)} onKeyDown={e=>{
          if(e.key!=='Enter'||e.nativeEvent.isComposing)return
          e.preventDefault()
          advance(e.shiftKey?-1:1)
        }}/>
      <span data-find-count="" role="status" aria-atomic="true">
        {status.query&&(status.total?tr('{index} di {total}',{index:status.current,total:status.total}):tr('Nessun risultato'))}
      </span>
      <Button className="icon plain" disabled={!status.total} label={tr('Risultato precedente')} aria-keyshortcuts="Shift+F3 Shift+Enter"
        hint={tr('Risultato precedente')+' · Shift + Enter'} onClick={()=>advance(-1)}><ChevronUp aria-hidden/></Button>
      <Button className="icon plain" disabled={!status.total} label={tr('Risultato successivo')} aria-keyshortcuts="F3 Enter"
        hint={tr('Risultato successivo')+' · Enter'} onClick={()=>advance(1)}><ChevronDown aria-hidden/></Button>
      <Button className="icon plain" label={tr('Chiudi ricerca')} hint={tr('Chiudi ricerca')+' · Esc'} onClick={close}>
        <X aria-hidden/>
      </Button>
    </div>
    {older&&<Button className="plain small" data-find-older="" disabled={loading} onClick={load}>
      <History size={15} aria-hidden/>{tr(loading?'Apertura…':'Cerca nei messaggi precedenti')}
    </Button>}
  </div>
}

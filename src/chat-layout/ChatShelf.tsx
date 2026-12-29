import {useLayoutEffect, useMemo, useRef, useState, type RefObject} from 'react'
import {ChevronDown, Folder, MessagesSquare, SquarePen, Search, X} from 'lucide-react'
import {getProject, getSpace, newChat, open, selectChat, useStateData} from '../client'
import {localTitle, regional, spaceName, tr} from '../i18n'
import {titleSearch} from '../titleSearch'
import {Button} from '../ui'
import {DeleteChat} from './DeleteChat'
import {chatCaption, chatPositions, isChatDraft} from './chatTitles'

type Selection = {
  start:number
  end:number
  direction:'forward'|'backward'|'none'
  anchor?:HTMLElement
}

// Only this lightweight wrapper survives a narrow window or expanded chat.
// ChatView keys it by profile and project. History receives a copy on request.
export function ChatShelf({visible}:{visible:boolean}){
  const [query,filter]=useState('')
  const selection=useRef<Selection|undefined>(undefined)
  useLayoutEffect(()=>{
    const saved=selection.current
    if(visible||!saved)return
    const anchor=document.querySelector<HTMLElement>('.chat-heading [data-chat-focus]')
    if(!anchor||!document.hasFocus()||document.activeElement!==document.body||document.querySelector('dialog[open]')){
      selection.current=undefined
      return
    }
    // The expand/restore button is safe. Moving into the message editor
    // would make the next Enter send a chat message instead of filtering.
    saved.anchor=anchor
    anchor.focus({preventScroll:true})
    const cancel=()=>{selection.current=undefined}
    anchor.addEventListener('blur',cancel)
    window.addEventListener('blur',cancel)
    return ()=>{
      anchor.removeEventListener('blur',cancel)
      window.removeEventListener('blur',cancel)
    }
  },[visible])
  return visible?<ShelfContents query={query} filter={filter} selection={selection}/>:null
}

function ShelfContents({query,filter,selection}:{
  query:string
  filter:(value:string)=>void
  selection:RefObject<Selection|undefined>
}){
  const s = useStateData()
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  useLayoutEffect(()=>{
    const field=search.current,saved=selection.current
    selection.current=undefined
    if(!field)return
    if(saved&&saved.anchor===document.activeElement&&document.hasFocus()&&!document.querySelector('dialog[open]')){
      field.focus({preventScroll:true})
      field.setSelectionRange(saved.start,saved.end,saved.direction)
    }
    // Layout cleanup still sees the focused input before React detaches it.
    return ()=>{
      if(document.activeElement===field)selection.current={
        start:field.selectionStart??0,end:field.selectionEnd??0,direction:field.selectionDirection??'none'
      }
    }
  },[selection])
  const project = localTitle(getProject(s).name)
  const space = spaceName(getSpace(s).name)
  const draftLabel=tr('Bozza')
  const locale=regional()
  const positions=useMemo(()=>chatPositions(s.chats),[s.chats,locale])
  const stamp=useMemo(()=>new Intl.DateTimeFormat(locale,{
    day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'
  }),[locale])
  const {term: needle, test} = titleSearch(query)
  const matches = needle ? s.chats.filter(c => test(localTitle(c.title))) : s.chats
  const head = matches.slice(0, 60)
  const active = matches.find(c => c.id === s.chat)
  if (active && !head.includes(active)) head.push(active)
  const summary = head.length<matches.length
    ? tr('Chat mostrate · {shown} su {total}',{shown:head.length,total:matches.length})
    : needle && head.length ? tr('Risultati')+' · '+head.length : ''
  const now = new Date()
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const week = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime()
  const groups = needle ? [['', head] as const] : [
    ['Oggi', head.filter(c => c.modified >= midnight)] as const,
    ['Ultimi 7 giorni', head.filter(c => c.modified >= week && c.modified < midnight)] as const,
    ['Chat precedenti', head.filter(c => c.modified < week)] as const,
  ]
  const lastFilter=useRef<string|undefined>(undefined)
  useLayoutEffect(() => {
    const box = list.current
    if(!box)return
    // Reset for a new search, but keep a clicked result in sight when
    // opening it changes the current chat under the same filter.
    const changed=lastFilter.current!==needle
    lastFilter.current=needle
    if(needle&&changed){box.scrollTop=0;return}
    const button = box.querySelector<HTMLButtonElement>('[aria-current=true]')
    if(!button)return
    const rect = button.getBoundingClientRect(), parent = box.getBoundingClientRect()
    if(rect.top<parent.top || rect.bottom>parent.bottom)
      box.scrollTop += rect.top - parent.top - (box.clientHeight - rect.height)/2
  }, [needle, s.chat])

  return <aside className="chat-shelf" id="chat-shelf" aria-label={tr('Chat del progetto')}>
    <Button className="shelf-project" onClick={()=>open('chooseProject')}
      hint={tr('Scegli spazio e progetto')} label={space+' / '+project}>
      <Folder size={17} aria-hidden/>
      <span><small title={space}>{space}</small><strong title={project}>{project}</strong></span>
      <ChevronDown size={15} aria-hidden/>
    </Button>
    <Button className="shelf-new" onClick={async()=>{if(await newChat())filter('')}}>
      <SquarePen size={16} aria-hidden/>{tr('Nuova chat')}
    </Button>
    <div className="shelf-search">
      <Search size={16} aria-hidden/>
      <input ref={search} type="text" autoComplete="off" spellCheck={false} aria-controls="shelf-results"
        aria-label={tr('Filtra le chat')} placeholder={tr('Filtra le chat')} value={query} onChange={e=>filter(e.target.value)}
        onKeyDown={e=>{
          if(e.key!=='Escape'||e.nativeEvent.isComposing)return
          if(!query&&document.documentElement.classList.contains('window-fullscreen'))return
          e.preventDefault();e.stopPropagation()
          if(query)filter('')
          else document.querySelector<HTMLElement>('.chat-heading [data-chat-focus]')?.focus()
        }}/>
      {query && <Button className="plain icon" label={tr('Pulisci ricerca')} onClick={()=>{filter('');search.current?.focus()}}>
        <X size={15} aria-hidden/>
      </Button>}
    </div>
    {summary&&<small role="status" className="shelf-summary">{summary}</small>}
    <div className="shelf-list" id="shelf-results" ref={list}>
      {groups.map(([heading, chats])=>chats.length>0&&<div key={heading}>
        {heading && <h2>{tr(heading)}</h2>}
        {chats.map(c=>{
          const label=localTitle(c.title)
          const selected=c.id===s.chat
          const draft=isChatDraft(c)&&label!==draftLabel
          const position=positions.get(c.id)
          const modified=position&&c.modified>0&&Number.isFinite(new Date(c.modified).getTime())?stamp.format(c.modified):''
          const displayTitle=chatCaption(c,position,label)
          const description=modified?displayTitle+' · '+modified:displayTitle
          return <div className="chat-list-item" key={c.id}>
           <Button className="shelf-chat" label={tr('Apri chat · {title}',{title:description})}
            aria-current={selected||undefined} hint={description}
            onClick={()=>{if(!selected)return selectChat(c.id)}}>
            <span className="shelf-name">
              <bdi>{label}</bdi>
              {draft&&<small>{draftLabel}</small>}
            </span>
            {position&&<small className="shelf-meta">
              {modified&&<span>{modified}</span>}<span>{position}</span>
            </small>}
           </Button>
           <DeleteChat chat={c} displayTitle={displayTitle}/>
          </div>
        })}
      </div>)}
      {!head.length&&<p role="status">{tr('Nessun titolo corrispondente.')}</p>}
    </div>
    <Button className="plain shelf-all" aria-haspopup="dialog"
      hint={needle?tr('Apri la cronologia con questo filtro'):undefined}
      onClick={()=>open('history',{profile:s.profile.id,project:s.project,query})}>
      <MessagesSquare size={16} aria-hidden/>{tr('Tutte le chat')}
    </Button>
  </aside>
}

import {useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react'
import {api,current,notify,route} from '../client'
import type {Message,State} from '../types'
import {readingPosition} from './readingPosition'

type Page={messages:Message[];hasEarlier:boolean}
type Archive=Page&{edge:Message[];gaps:number[]}
type ChatRoute=ReturnType<typeof route.get>
type SearchMatch={origin:ChatRoute;seq:number;status:'loading'|'unavailable'|'found'}

// Switching chats may refresh the snapshot before navigation publishes its
// next route. Never reuse the previous thread's search target in that gap.
const searchOwner=new WeakMap<ChatRoute,object>()

const oldest=(view:Archive)=>view.messages[0]??view.edge[0]
const start=(edge:Message[],hasEarlier:boolean):Archive=>({messages:[],hasEarlier,edge,gaps:[]})

// Remember the live edge from the very first snapshot, even if the whole
// chat still fits there. On a rollover, previously visible rows become
// read-only rows. The cursor stays at the oldest row the reader has seen.
function align(archive:Archive,live:Message[],more:boolean):Archive{
  if(archive.edge===live&&(archive.messages.length?more:archive.hasEarlier===more))return archive
  const first=live[0]
  const at=first?archive.edge.findIndex(m=>m.seq===first.seq&&m.id===first.id):-1
  const last=archive.edge.at(-1)
  if(at<0&&more&&first&&last&&first.seq>last.seq){
    // After a long suspension two snapshots can be disjoint. Keep all
    // known rows, with an explicit load control at the possible gap.
    const gaps=first.seq===last.seq+1?archive.gaps:archive.gaps.concat(first.seq)
    return {...archive,messages:archive.messages.concat(archive.edge),edge:live,gaps}
  }
  if(at<0||(!more&&at>0)||(!more&&archive.messages.length))return start(live,more)
  if(at===0){
    const hasEarlier=archive.messages.length?archive.hasEarlier:more
    // Unrelated refreshes may rebuild the snapshot with the same rows.
    // Retain finalized text when a queued/streaming reply has just ended.
    if(archive.hasEarlier===hasEarlier&&archive.edge.length===live.length&&
       archive.edge.every((m,i)=>m.id===live[i].id&&m.seq===live[i].seq&&m.status===live[i].status&&m.text===live[i].text))return archive
    return {...archive,hasEarlier,edge:live}
  }
  return {...archive,messages:archive.messages.concat(archive.edge.slice(0,at)),edge:live}
}

// A cursor identifies the row immediately after a missing page. Sequence
// numbers are global, so only an overlapping row proves two ranges meet.
function boundary(view:Archive,target:Message){
  if(!target)return -1
  const first=oldest(view)
  if(view.hasEarlier&&first?.seq===target.seq&&first.id===target.id)return 0
  if(!view.gaps.includes(target.seq))return -1
  const live=view.edge[0]
  if(live?.seq===target.seq&&live.id===target.id)return view.messages.length
  return view.messages.findIndex(row=>row.seq===target.seq&&row.id===target.id)
}

function insertPage(view:Archive,target:Message,page:Page):Archive{
  const at=boundary(view,target)
  if(at<0)return view
  if(at===0)return {...view,messages:page.messages.concat(view.messages),hasEarlier:page.hasEarlier}
  const prev=view.messages[at-1]
  const overlaps=page.messages.some(row=>row.seq===prev.seq&&row.id===prev.id)
  if(!overlaps&&(!page.hasEarlier||page.messages[0].seq<=prev.seq))return view
  const gaps=view.gaps.filter(seq=>seq!==target.seq)
  if(!overlaps&&page.messages[0].seq>prev.seq+1)gaps.push(page.messages[0].seq)
  const missing=page.messages.filter(row=>row.seq>prev.seq)
  const rows=view.messages.slice()
  rows.splice(at,0,...missing)
  return {...view,messages:rows,gaps}
}

function validPage(page:Page){
  return typeof page?.hasEarlier==='boolean'&&Array.isArray(page.messages)&&
    page.messages.length>0&&page.messages.length<=48&&page.messages.every((m,i,rows)=>
      Number.isSafeInteger(m.seq)&&m.seq>0&&(!i||m.seq>rows[i-1].seq))
}

function contains(view:Archive,seq:number){
  return view.edge.some(m=>m.seq===seq)||view.messages.some(m=>m.seq===seq)
}

// One inclusive page is sufficient to show the search hit. The manual
// control at the next known row can fill the interval in either window.
function insertMatch(view:Archive,page:Page,seq:number){
  if(contains(view,seq))return view
  const next=view.messages.find(m=>m.seq>seq)??view.edge[0]
  if(!next||next.seq<=seq)return
  const merged=insertPage(view,next,page)
  if(merged===view)return
  if(next.seq===seq+1)return merged
  return {...merged,gaps:merged.gaps.concat(next.seq)}
}

export function useEarlierMessages(s:State,viewport:RefObject<HTMLDivElement|null>,origin:ChatRoute){
  // Thread is keyed by profile, project and chat. No cache outlives it.
  const [cache,setCache]=useState(()=>start(s.messages,!!s.hasEarlier))
  const archive=useMemo(()=>align(cache,s.messages,!!s.hasEarlier),[s.hasEarlier,s.messages,cache])
  const visible=useRef(archive)
  const owner=useRef({})
  const [match,showMatch]=useState<SearchMatch>()
  const pending=useRef(false)
  const anchor=useRef<{restore:ReturnType<typeof readingPosition>;button?:HTMLButtonElement;start?:number}|undefined>(undefined)
  useLayoutEffect(()=>{
    if(cache!==archive)setCache(previous=>previous===cache?archive:align(previous,s.messages,!!s.hasEarlier))
    visible.current=archive
    const saved=anchor.current,box=viewport.current
    anchor.current=undefined
    if(!box||!saved)return
    saved.restore?.()
    // Busy buttons can lose focus. Never take it away from another control
    // selected in the meantime, even when that control also loads a page.
    if(!saved.button||document.activeElement!==document.body&&document.activeElement!==saved.button)return
    const first=saved.start&&box.querySelector<HTMLElement>(
      '[data-gap-before="'+saved.start+'"],[data-chat-seq="'+saved.start+'"]')
    if(first){
      // Continue tabbing from this interval, not from the very first turn.
      if(!first.matches('button,[tabindex]')){
        first.tabIndex=-1
        first.addEventListener('blur',()=>first.removeAttribute('tabindex'),{once:true})
      }
      first.focus({preventScroll:true})
    }else box.focus({preventScroll:true})
  },[archive,cache,s.messages,s.hasEarlier,viewport])

  const {project,chat,profile:{id:profile}}=s
  useLayoutEffect(()=>{
    const box=viewport.current
    if(!box||origin.view!=='chat'||!origin.target?.startsWith('message:')){
      showMatch(undefined)
      return
    }
    if(searchOwner.has(origin)&&searchOwner.get(origin)!==owner.current)return
    searchOwner.set(origin,owner.current)
    const seq=Number(/^message:([1-9]\d{0,15})$/.exec(origin.target)?.[1])
    let active=true
    const same=()=>{
      const now=current()
      return active&&route.get()===origin&&viewport.current===box&&box.isConnected&&
        now?.profile.id===profile&&now.project===project&&now.chat===chat
    }
    const show=(status:SearchMatch['status'])=>{
      if(same())showMatch({origin,seq,status})
    }
    if(!Number.isSafeInteger(seq)||seq<1)return show('unavailable')
    if(contains(visible.current,seq))return show('found')
    show('loading')
    void Promise.resolve().then(async()=>{
      if(!same())return
      const page=await api<Page>('chat.history',{project,chat,through:seq})
      if(!same())return
      if(!validPage(page)||page.messages.at(-1)?.seq!==seq)return show('unavailable')
      const base=visible.current,merged=insertMatch(base,page,seq)
      if(!merged)return show('unavailable')
      setCache(latest=>latest===base?merged:(insertMatch(latest,page,seq)??latest))
      show('found')
    }).catch(()=>show('unavailable'))
    return ()=>{active=false}
  },[origin,project,chat,profile,viewport])

  const more=!!oldest(archive)&&archive.hasEarlier
  async function load(target=oldest(archive),button?:HTMLButtonElement){
    const origin=route.get(),box=viewport.current
    if(!target||!box||pending.current||boundary(visible.current,target)<0)return
    const before=target.seq
    const same=()=>{
      const now=current()
      return box===viewport.current&&box.isConnected&&route.get()===origin&&
        now?.profile.id===s.profile.id&&now.project===s.project&&now.chat===s.chat&&
        boundary(visible.current,target)>=0
    }
    pending.current=true
    try{
      const page=await api<Page>('chat.history',{project:s.project,chat:s.chat,before})
      if(!same())return
      if(!validPage(page)||page.messages[page.messages.length-1].seq>=before){
        notify('Cronologia non disponibile. Riapri la chat e riprova.',true)
        return
      }
      // The window can advance while SQLite is reading this page. Merge
      // with the latest rows, never the array captured by the click.
      const base=visible.current,merged=insertPage(base,target,page)
      if(base===merged){
        notify('Cronologia non disponibile. Riapri la chat e riprova.',true)
        return
      }
      const gap=base.gaps.includes(before)
      anchor.current={
        restore:readingPosition(box),button,
        start:gap?merged.messages[boundary(base,target)]?.seq??before:undefined,
      }
      setCache(latest=>latest===base?merged:insertPage(latest,target,page))
      // The find bar already announces the new matches. A second notice
      // here would cover both its query and count in a narrow window.
      if(!button)return
      if(gap)notify('Cronologia della chat aggiornata.')
      else notify('Messaggi precedenti caricati. Scorri verso l’alto.')
    }catch{
      if(same())notify('Cronologia non disponibile. Riapri la chat e riprova.',true)
    }finally{pending.current=false}
  }
  // Fill the most recent hole first, including after a jump from project search.
  // Use the ordinary history cursor and all its ownership checks.
  function loadOlder(){
    const gap=Math.max(0,...archive.gaps)
    if(!gap)return load()
    const target=archive.edge[0]?.seq===gap?archive.edge[0]:archive.messages.find(m=>m.seq===gap)
    return target?load(target):Promise.resolve()
  }
  return {messages:archive.messages,gaps:archive.gaps,more,load,
    loadOlder:more||archive.gaps.length?loadOlder:undefined,
    match:match?.origin===origin?match:undefined,hideMatch:()=>showMatch(undefined)}
}

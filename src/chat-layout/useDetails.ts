import {useLayoutEffect,useRef,useState,type HTMLAttributes,type RefObject} from 'react'
import {change,current,fail} from '../client'
import type {Profile} from '../types'
import {queueDisplayChange} from '../ViewControls'
import {tr} from '../i18n'

const smallest=22, largest=46, standard=30

// Use the measured conversation, after subtracting the optional chat list,
// instead of the full window. Automatic reflow never changes a preference.
export function useDetails(root:RefObject<HTMLDivElement|null>,profile:Profile,visible:boolean){
 const [floor,setFloor]=useState(smallest)
 const [pending,preview]=useState<{profile:string;size:number}>()
 const drag=useRef<{pointer:number;offset:number;size:number;initial:number}|null>(null)
 const stored=profile.chatPanel??standard
 const desired=pending?.profile===profile.id?pending.size:stored
 const clamp=(n:number)=>Math.min(largest,Math.max(floor,Math.round(n)))
 const panel=clamp(desired)
 const stacked=floor>=largest

 useLayoutEffect(()=>{
  const box=root.current
  if(!box||!visible)return
  const measure=()=>{
   const width=box.getBoundingClientRect().width
   if(!width)return
   const rem=parseFloat(getComputedStyle(document.documentElement).fontSize)
   const minimum=parseFloat(getComputedStyle(box).getPropertyValue('--detail-floor-rem'))
   if(minimum>0&&rem>0)setFloor(Math.max(smallest,Math.ceil(minimum*rem*100/width)))
  }
  const sizes=new ResizeObserver(measure)
  sizes.observe(box)
  window.addEventListener('resize',measure)
  measure()
  return ()=>{
   sizes.disconnect()
   window.removeEventListener('resize',measure)
  }
 },[root,visible])
 useLayoutEffect(()=>{
  if(!drag.current)return
  drag.current=null
  preview(undefined)
 },[floor,profile.id,visible])

 function commit(size:number){
  const edit={profile:profile.id,size}
  preview(edit)
  void queueDisplayChange(async()=>{
   const latest=current().profile
   if(latest.id===edit.profile&&(latest.chatPanel??standard)!==size)
    await change('profile',{value:{...latest,chatPanel:size}})
  }).catch(fail).finally(()=>preview(last=>last===edit?undefined:last))
 }
 const separator:HTMLAttributes<HTMLDivElement>={
  role:'separator',tabIndex:0,'aria-label':tr('Ridimensiona dettagli'),'aria-orientation':'vertical',
  'aria-valuemin':floor,'aria-valuemax':largest,'aria-valuenow':panel,'aria-valuetext':panel+'%',
  onKeyDown(e){
   if(drag.current||!['Home','End','ArrowLeft','ArrowRight'].includes(e.key))return
   e.preventDefault()
   const next=clamp(e.key==='Home'?floor:e.key==='End'?largest:panel+(e.key==='ArrowLeft'?2:-2))
   if(next!==panel)commit(next)
  },
  onDoubleClick(){if(desired!==standard)commit(standard)},
  onPointerDown(e){
   if(e.button!==0||!e.isPrimary||drag.current)return
   e.preventDefault()
   e.currentTarget.focus({preventScroll:true})
   const offset=e.currentTarget.getBoundingClientRect().right-e.clientX
   e.currentTarget.setPointerCapture(e.pointerId)
   drag.current={pointer:e.pointerId,offset,size:panel,initial:panel}
  },
  onPointerMove(e){
   const held=drag.current,rect=root.current?.getBoundingClientRect()
   if(!held||held.pointer!==e.pointerId||!rect?.width)return
   const size=clamp((rect.right-e.clientX-held.offset)*100/rect.width)
   if(held.size===size)return
   held.size=size
   preview({profile:profile.id,size})
  },
  onPointerCancel(e){
   if(drag.current?.pointer!==e.pointerId)return
   drag.current=null
   preview(undefined)
  },
  onLostPointerCapture(e){
   const held=drag.current
   if(!held||held.pointer!==e.pointerId)return
   drag.current=null
   if(held.size!==held.initial)commit(held.size)
   else preview(undefined)
  }
 }
 return {panel,separator,stacked}
}

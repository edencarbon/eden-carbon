import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { MousePointer2, ShieldOff } from 'lucide-react'
import { Button } from '../../ui'
import { tr } from '../../i18n'
import { coordinates, type Input } from './protocol'

const keys=new Set(['Enter','Tab','ArrowLeft','ArrowUp','ArrowDown','ArrowRight','PageUp','PageDown',
  'Backspace','Delete','Home','End',...Array.from({length:12},(_,i)=>'F'+(i+1))])
type Point={x:number;y:number;id:number;button:1|3}
type Props={
  slot:number
  image:{url:string; readyAt:number}
  requestControl:(slot:number,signal:AbortSignal)=>Promise<boolean>
  send:(slot:number,event:Input)=>Promise<boolean>
  failed:()=>void
}

export function Console({slot,image,requestControl,send,failed}:Props) {
  const stage=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement|null>(null)
  const help=useId()
  const [mode,setMode]=useState<'off'|'pending'|'on'>('off'),[decoded,ready]=useState(false)
  const permit=useRef<AbortController|null>(null)
  const gate=useRef(false),version=useRef(0),start=useRef<Point|undefined>(undefined)
  const queue=useRef<Input[]>([]),writing=useRef(false),last=useRef(0)
  last.current=image.readyAt

  function release(unmount=false){
    version.current++
    gate.current=false
    queue.current=[]
    start.current=undefined
    const old=permit.current
    permit.current=null
    old?.abort()
    if(!unmount)setMode('off')
  }
  function focused(){
    return document.hasFocus()&&!document.hidden&&document.activeElement===stage.current&&
      performance.now()-last.current<4000
  }
  function inFocus(){return gate.current&&focused()}
  function toggleControl(){
    if(permit.current){
      release()
      toggle.current?.focus({preventScroll:true})
      return
    }
    if(!decoded)return
    stage.current?.focus({preventScroll:true})
    if(!focused())return
    const next=new AbortController()
    permit.current=next
    setMode('pending')
    void requestControl(slot,next.signal).then(ok=>{
      if(permit.current!==next)return
      if(!ok||!focused()){
        release()
        if(document.activeElement===stage.current)toggle.current?.focus({preventScroll:true})
        return
      }
      setMode('on')
    })
  }
  async function flush(){
    if(writing.current)return
    writing.current=true
    const id=version.current
    try{
      while(queue.current.length&&id===version.current&&inFocus()){
        if(!await send(slot,queue.current.shift()!)){
          if(id===version.current)release()
          return
        }
      }
    }finally{
      writing.current=false
      if(queue.current.length&&id!==version.current&&inFocus())void flush()
    }
  }
  function write(event:Input){
    if(!inFocus())return
    const tail=queue.current.at(-1)
    if(event.type==='text'&&tail?.type==='text'&&tail.text.length+event.text.length<=128)tail.text+=event.text
    else if(queue.current.length<16)queue.current.push(event)
    else {release();return}
    void flush()
  }
  function key(event:KeyboardEvent<HTMLDivElement>){
    if(event.key==='Escape'&&permit.current){
      event.preventDefault()
      event.stopPropagation()
      release()
      toggle.current?.focus({preventScroll:true})
      return
    }
    if(!inFocus())return
    if(event.ctrlKey||event.metaKey||event.altKey||event.nativeEvent.isComposing)return
    if(keys.has(event.key)||[...event.key].length===1){
      event.preventDefault()
      event.stopPropagation()
      if(event.repeat)return
      if(keys.has(event.key))write({type:'key',key:event.key})
      else if(!/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(event.key))write({type:'text',text:event.key})
    }
  }
  function down(event:PointerEvent<HTMLDivElement>){
    if(!inFocus()||!event.isPrimary||event.ctrlKey||event.altKey||event.metaKey||
      (event.button!==0&&event.button!==2))return
    const pos=coordinates(event.currentTarget,event.clientX,event.clientY)
    if(!pos)return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    start.current={...pos,id:event.pointerId,button:event.button===0?1:3}
  }
  function up(event:PointerEvent<HTMLDivElement>){
    const from=start.current
    if(!from||from.id!==event.pointerId)return
    start.current=undefined
    const pos=coordinates(event.currentTarget,event.clientX,event.clientY)
    if(!inFocus()||!pos||event.ctrlKey||event.metaKey||event.altKey)return
    const {x,y,button}=from
    if(button===1&&Math.hypot(pos.x-x,pos.y-y)>=4)
      write({type:'drag',x,y,toX:pos.x,toY:pos.y})
    else write({type:'click',x,y,button})
  }
  useLayoutEffect(()=>{
    const node=stage.current!
    const leave=()=>release()
    let wheelAt=0
    function scroll(e:WheelEvent){
      if(!inFocus()||!e.deltaY||e.ctrlKey||e.altKey||e.metaKey)return
      const xy=coordinates(node,e.clientX,e.clientY)
      if(!xy)return
      e.preventDefault()
      if(performance.now()-wheelAt<120)return
      wheelAt=performance.now()
      write({type:'scroll',...xy,direction:e.deltaY>0?1:-1})
    }
    node.addEventListener('wheel',scroll,{passive:false})
    window.addEventListener('blur',leave)
    return ()=>{
      release(true)
      node.removeEventListener('wheel',scroll)
      window.removeEventListener('blur',leave)
    }
  },[])
  useLayoutEffect(()=>{
    if(mode==='off')return
    if(!permit.current||!focused()){release();return}
    gate.current=mode==='on'
    const timer=window.setInterval(()=>{if(!focused())release()},500)
    return ()=>clearInterval(timer)
  },[mode])

  return <section className="nvs-console" data-control={mode}>
    <div className="nvs-toolbar">
      <p id={help} role="status">{tr(mode==='pending'?'Attivazione del controllo… Premi Esc per annullare.':mode==='on'?
        'Controllo attivo. Premi Esc o fai clic fuori dal desktop per uscire.':
        'Solo visione. Per usare mouse e tastiera attiva il controllo. Gli appunti restano separati.')}</p>
      <div ref={el=>{toggle.current=el?.querySelector('button')??null}}>
        <Button data-virtual="control" primary={mode==='off'} disabled={!decoded}
          onMouseDown={e=>e.preventDefault()} onClick={toggleControl}>
          {mode==='off'?<MousePointer2 size={17}/>:<ShieldOff size={17}/>}
          {tr(mode==='pending'?'Annulla':mode==='on'?'Rilascia controllo':'Attiva controllo')}
        </Button>
      </div>
    </div>
    <div className="nvs-stage" ref={stage} role="application" aria-label={tr('Desktop Linux {n}',{n:slot})}
      aria-describedby={help} data-virtual="surface" tabIndex={mode==='off'?-1:0}
      onBlur={()=>{if(permit.current)release()}} onKeyDown={key} onPointerDown={down} onPointerUp={up}
      onPointerCancel={()=>{start.current=undefined}} onContextMenu={e=>e.preventDefault()}
      onDrop={e=>e.preventDefault()} onDragOver={e=>e.preventDefault()} onPaste={e=>e.preventDefault()}>
      <img src={image.url} alt="" draggable={false} onLoad={e=>{
        const img=e.currentTarget
        if(img.naturalWidth===1024&&img.naturalHeight===640)ready(true)
        else failed()
      }} onError={failed}/>
    </div>
  </section>
}

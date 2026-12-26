import {memo,useEffect,useRef,useState} from 'react'
import {ChevronLeft,ChevronRight,Pause,Play,Scissors,Trash2,Volume2,VolumeX} from 'lucide-react'
import {Button} from '../../ui'
import {tr} from '../../i18n'
import {clock,dimensions,lengthMs,limit,outputAt,type Cut,type Edit,type Recipe} from './edit'
import type {Ready} from './session'

type Props={clip:Ready;edit:Edit;patch:(next:Partial<Recipe>)=>void;advanced:boolean}
type Trim={min:number;max:number;value:number;set:(v:number)=>void;name:string}
function NumberTime({min,max,value,set,name}:Trim){
 const [text,update]=useState<string>()
 function commit(){
   if(text!==undefined&&text.trim()&&Number.isFinite(+text))set(limit(Math.round(+text*1000),min,max))
   update(undefined)
 }
 return <label>{tr(name)}
   <input type="number" step=".001" min={min/1000} max={max/1000} value={text??(value/1000).toFixed(3)}
     onChange={e=>update(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')update(undefined)}}/>
 </label>
}
const Wave=memo(function Wave({peaks}:{peaks:number[]}){
 const max=Math.max(150,...peaks)
 return <svg viewBox="0 0 768 100" preserveAspectRatio="none" aria-hidden="true">
  <line x1="0" x2="768" y1="50" y2="50" stroke="currentColor" opacity=".45"/>
  {peaks.map((v,i)=>{const amplitude=42*v/max;return <line key={i} x1={i*2+1} x2={i*2+1} y1={50-amplitude} y2={50+amplitude} stroke="currentColor" strokeWidth="1.25"/>})}
 </svg>
})
export function Timeline({clip,edit,patch,advanced}:Props){
 const {recipe:r,cues}=edit
 const {source:m,peaks}=clip
 const media=useRef<HTMLVideoElement>(null)
 const [index,focus]=useState(0),[cursor,position]=useState(r.cuts[0][0]),[playing,showPlay]=useState(false)
 const [drag,dragTo]=useState<{index:number;cut:Cut}>()
 const [invalid,problem]=useState(false)
 const current=Math.min(index,r.cuts.length-1)
 const [from,to]=drag?.index===current?drag.cut:r.cuts[current]
 const min=r.cuts[current-1]?.[1]??0,max=r.cuts[current+1]?.[0]??m.duration
 const duration=lengthMs(r),edited=outputAt(cursor,r)
 const {width,height}=dimensions(m,r)
 const hasVideo=m.video!==null,hasSound=m.audio!==null&&r.format!=='gif'
 const subtitle=cues.find(c=>cursor>=c.from&&cursor<c.to)
 const fade=r.fade?limit(Math.min(edited,duration-edited)/r.fade,0,1):1
 const first=r.cuts[0][0],last=r.cuts[r.cuts.length-1][1]
 const percent=(ms:number)=>100*ms/m.duration+'%'
 const seek=(at:number)=>{
  const el=media.current
  if(!el)return
  position(at);el.currentTime=at/1000
 }
 const select=(at:number)=>{
   media.current?.pause()
   focus(at);seek(r.cuts[at][0])
 }
 const jump=(t:number)=>{
   media.current?.pause()
   seek(t)
   const hit=r.cuts.findIndex(([a,b])=>t>=a&&t<b)
   if(hit>=0)focus(hit)
 }
 const toggle=async()=>{
   const el=media.current
   if(!el)return
   if(!el.paused){el.pause();return}
   if(cursor<first||cursor>=last){focus(0);seek(first)}
   else{
    const next=r.cuts.findIndex(([,end])=>end>cursor)
    if(next>=0){focus(next);if(cursor<r.cuts[next][0])seek(r.cuts[next][0])}
   }
   await el.play()
 }
 useEffect(()=>{
   const el=media.current
   if(el){
    el.playbackRate=r.speed/100
    el.muted=!hasSound||r.muted
    el.volume=r.gain/100*fade
   }
 },[r.speed,r.gain,r.muted,fade,hasSound])
 useEffect(()=>{
   if(!playing)return
   let token=0
   function update(){
     const el=media.current
     if(!el||el.paused)return
     const at=Math.round(el.currentTime*1000)
     const active=r.cuts.findIndex(([,end])=>at<end)
     if(active<0){el.pause();seek(last);return}
     if(at<r.cuts[active][0])seek(r.cuts[active][0])
     else position(at)
     focus(active)
     token=requestAnimationFrame(update)
   }
   token=requestAnimationFrame(update)
   return ()=>cancelAnimationFrame(token)
 },[playing,r.cuts,last])
 const change=(pair:Cut)=>{
   dragTo(undefined)
   if(pair[0]!==r.cuts[current][0]||pair[1]!==r.cuts[current][1]){
    patch({cuts:r.cuts.map((v,i)=>i===current?pair:v)})
   }
 }
 const split=()=>{
  if(r.cuts.length>=16||cursor-from<200||to-cursor<200)return
  media.current?.pause()
  const cuts=r.cuts.slice()
  cuts.splice(current,1,[from,cursor],[cursor,to])
  patch({cuts});focus(current+1)
 }
 const remove=()=>{
  const cuts=r.cuts.filter((_,i)=>i!==current)
  if(!cuts.length)return
  media.current?.pause()
  const next=Math.min(current,cuts.length-1)
  focus(next);seek(cuts[next][0]);patch({cuts})
 }
 const start:Trim={min,max:to-200,value:from,set:n=>{change([n,to]);jump(n)},name:'Inizio in secondi'}
 const end:Trim={min:from+200,max,value:to,set:n=>{change([from,n]);jump(n-1)},name:'Fine in secondi'}
 const stageRatio=width?width/height:hasVideo?m.width/m.height:16/7
 return <section className="av-timeline" onKeyDown={e=>{
   const mediaTag=e.target as HTMLElement
   if(mediaTag.closest('input,button,select,textarea'))return
   if(e.code==='Space'){e.preventDefault();void toggle().catch(()=>problem(true))}
   if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();jump(limit(cursor+(e.key==='ArrowRight'?100:-100),0,m.duration))}
 }}>
  <div className="av-monitor" tabIndex={0} role="group" aria-label={tr('Anteprima di montaggio')}>
   <div className="av-stage" style={{aspectRatio:stageRatio,width:'min(100%, '+100*stageRatio+'cqh)',opacity:fade}}>
    <video src={clip.url} ref={media} playsInline preload="auto" style={{visibility:hasVideo?'visible':'hidden'}} aria-label={clip.name} onError={()=>problem(true)}
      onLoadedMetadata={()=>seek(first)} onPlay={()=>showPlay(true)} onPause={()=>showPlay(false)} onEnded={()=>{position(last);showPlay(false)}}/>
    {!hasVideo&&<div className="av-wave"><Wave peaks={peaks}/><b style={{left:percent(cursor)}}/></div>}
    {subtitle&&<div className="av-caption"><span>{subtitle.text}</span></div>}
   </div>
   <span className="av-tag">{tr('Anteprima')} · {hasVideo?'WebM':'Opus'}</span>
   {invalid&&<p role="alert">{tr('Anteprima non disponibile su questo PC')}</p>}
  </div>
  <div className="av-transport">
    <div className="av-strip">
     <Button className="icon plain" disabled={!current} label={tr('Segmento precedente')} onClick={()=>select(current-1)}><ChevronLeft size={18}/></Button>
     <Button className="av-play" primary disabled={invalid} label={tr(playing?'Pausa':'Riproduci montaggio')} onClick={toggle}>{playing?<Pause size={18}/>:<Play size={18}/>}</Button>
     <Button className="icon plain" disabled={current===r.cuts.length-1} label={tr('Segmento successivo')} onClick={()=>select(current+1)}><ChevronRight size={18}/></Button>
     <strong>{clock(edited)} <small>/ {clock(duration)}</small></strong>
    </div>
    <div className="av-strip">
     {hasSound&&r.format!=='wav'&&<Button className="icon plain" label={tr('Silenzia audio')} aria-pressed={r.muted} onClick={()=>patch({muted:!r.muted})}>{r.muted?<VolumeX size={18}/>:<Volume2 size={18}/>}</Button>}
     <Button className="small" disabled={cursor-from<200||to-cursor<200||r.cuts.length>=16} onClick={split}><Scissors size={16}/>{tr('Dividi')}</Button>
     <Button className="icon plain" disabled={r.cuts.length===1} label={tr('Rimuovi segmento')} onClick={remove}><Trash2 size={17}/></Button>
    </div>
  </div>
  <div className="av-clock"><span>{clock(0,0)}</span><span>{tr('Sorgente')} · {clock(cursor)}</span><span>{clock(m.duration,0)}</span></div>
  <div className="av-track">
   <Wave peaks={peaks}/>
   {r.cuts.map(([a,b],i)=>{
    const start=current===i?from:a,end=current===i?to:b
    return <span key={i} data-active={current===i} style={{left:percent(start),width:percent(end-start)}}/>
   })}
   <b style={{left:percent(cursor)}}/>
   <input aria-label={tr('Posizione nella sorgente')} type="range" min={0} max={m.duration} step={1} value={cursor} onChange={e=>jump(+e.target.value)}/>
  </div>
  <div className="av-segments">
   {r.cuts.map(([a,b],i)=><Button key={i} className="small" aria-pressed={i===current} onClick={()=>select(i)}><b>{String(i+1).padStart(2,'0')}</b>{clock(b-a)}</Button>)}
  </div>
  <div className="av-trim">
   {[start,end].map((t,i)=>{
    const pair=(v:number):Cut=>i?[from,v]:[v,to]
    return <div key={i}>
     <NumberTime {...t}/>
     <input type="range" aria-label={tr(i?'Trascina fine':'Trascina inizio')} min={t.min} max={t.max} value={t.value} step={1}
      onChange={e=>{const n=+e.target.value;dragTo({index:current,cut:pair(n)});media.current?.pause();seek(i?n-1:n)}}
      onPointerUp={e=>change(pair(+e.currentTarget.value))} onKeyUp={e=>change(pair(+e.currentTarget.value))} onPointerCancel={()=>dragTo(undefined)} onBlur={()=>{if(drag?.index===current)change(drag.cut)}}/>
    </div>
   })}
  </div>
  {advanced&&<div className="av-strip">
    <Button className="small" disabled={cursor<min||cursor>to-200} onClick={()=>start.set(cursor)}>{tr('Usa come inizio')}</Button>
    <Button className="small" disabled={cursor<from+200||cursor>max} onClick={()=>end.set(cursor)}>{tr('Usa come fine')}</Button>
    <small>{tr('Spazio per riprodurre, frecce per spostarti di 0,1 s.')}</small>
  </div>}
 </section>
}

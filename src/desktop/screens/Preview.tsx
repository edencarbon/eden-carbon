import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {AppWindow,Camera,Maximize2,MessageCircle,Minus,Plus,Scan,ScanText,Square,LockKeyhole} from 'lucide-react'
import {Button} from '../../ui'
import {regional,tr} from '../../i18n'
import {stopping} from '../../client'
import {canCapture} from '../window'
import {fromPixels,discard,type ImageFrame} from '../pixels'
import type {Engine} from '../vision/logic'
import {displayTime,hints,previewError,stopTracks,surface} from './view'
import {watchMinimize} from './minimize'

type Session = {
  source?:'monitor'|'window'
  stream?:MediaStream
  track?:MediaStreamTrack
  opened?:number
  timeout?:number
  token:AbortController
}
export type FrameHandler = (image:ImageFrame, task:'ocr'|Engine)=>void
type Props = {
  paused:boolean; current:()=>boolean; frame:FrameHandler
  engaged:(active:boolean)=>void; active:boolean; chooseDisplay:()=>void
}
const ended='Anteprima terminata.'
const denied='Nessuna sorgente condivisa. Puoi riaprire il selettore.'
const stale='L’anteprima è stata interrotta. Scegli di nuovo una sorgente.'
const scales=[1,1.5,2,3,4]

export function Preview({paused,current,frame,engaged,active,chooseDisplay}:Props){
  const usage=useId(),tasks=useId(),review=useId()
  const lease=useRef<Session|null>(null)
  const video=useRef<HTMLVideoElement>(null)
  const surfaceRef=useRef<HTMLDivElement>(null)
  const [stamp,setStamp]=useState(0),last=useRef(0)
  const [message,setMessage]=useState('')
  const [scale,zoom]=useState(0)
  const pointer=useRef<{x:number;y:number;left:number;top:number;id:number}|null>(null)

  function clean(){
    const session=lease.current
    lease.current=null
    if(session){
      clearTimeout(session.timeout)
      session.token.abort()
      stopTracks(session.stream)
      // A detached track is no longer included in getTracks().
      if(session.track?.readyState==='live')session.track.stop()
    }
    const node=video.current
    if(node){node.pause();node.srcObject=null}
    last.current=0
    pointer.current=null
  }
  function stop(reason=''){
    clean()
    engaged(false)
    setMessage(reason)
    zoom(0)
    setStamp(0)
  }
  useLayoutEffect(()=>clean,[])
  useLayoutEffect(()=>stopping.subscribe(()=>{if(stopping.get()&&lease.current)stop(stale)}),[])
  useEffect(()=>{
    if(paused && lease.current)stop(stale)
  },[paused])
  useEffect(()=>{
    function leave(){if(lease.current)stop(ended)}
    function visibility(){if(document.hidden)leave()}
    function escape(e:KeyboardEvent){
      if(e.key==='Escape' && lease.current){e.preventDefault();leave()}
    }
    window.addEventListener('keydown',escape,true)
    document.addEventListener('visibilitychange',visibility)
    window.addEventListener('pagehide',leave)
    return ()=>{
      window.removeEventListener('keydown',escape,true)
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('pagehide',leave)
    }
  },[])
  const live=(s:Session)=>lease.current===s && !s.token.signal.aborted && !document.hidden && current()
  function verify(s:Session){
    if(!live(s)||!s.stream)throw Error(stale)
    const {source,track}=surface(s.stream)
    if(track!==s.track||source!==s.source||track.muted||!track.enabled)throw Error(stale)
  }
  // Start directly in the user gesture. A late picker response is disposed
  // even when the OS picker itself cannot be dismissed by the app.
  async function begin(){
    if(paused||lease.current||!current()||!canCapture())return
    const session:Session={token:new AbortController()}
    lease.current=session
    setMessage('')
    engaged(true)
    session.timeout=window.setTimeout(()=>{if(lease.current===session)stop(denied)},90000)
    try{
      watchMinimize(session.token.signal,()=>{if(lease.current===session)stop(ended)})
      const stream=await navigator.mediaDevices.getDisplayMedia(hints())
      if(!live(session)){stopTracks(stream);if(lease.current===session)stop(ended);return}
      session.stream=stream
      const {track,source}=surface(stream)
      session.source=source
      session.track=track
      const opts={signal:session.token.signal}
      const lost=()=>{if(lease.current===session)stop(ended)}
      track.addEventListener('ended',lost,opts)
      track.addEventListener('mute',lost,opts)
      stream.addEventListener('addtrack',lost,opts)
      stream.addEventListener('removetrack',event=>{event.track.stop();lost()},opts)
      const player=video.current
      if(!player)throw Error(stale)
      player.muted=true
      player.srcObject=stream
      clearTimeout(session.timeout)
      session.timeout=window.setTimeout(()=>{if(lease.current===session)stop(stale)},12000)
      await player.play()
      if(!live(session)){if(lease.current===session)stop(stale);return}
      verify(session)
      if(!player.videoWidth||!player.videoHeight)throw Error(stale)
      session.opened=Date.now()
      setStamp(session.opened)
      clearTimeout(session.timeout)
      session.timeout=window.setTimeout(()=>{if(lease.current===session)stop(ended)},600000)
    }catch(error){
      if(lease.current===session)stop(error instanceof Error && error.message===previewError?previewError:denied)
    }
  }
  function tick(){
    const session=lease.current
    if(!session?.opened)return
    try{verify(session)}catch{stop(stale);return}
    const now=Date.now()
    if(now-last.current>=900){last.current=now;setStamp(now)}
  }
  function switchApp(){
    const session=lease.current
    if(!session?.opened||paused)return
    try{
      verify(session)
      if(video.current?.srcObject!==session.stream)throw Error(stale)
    }catch{stop(stale);return}
    // Drop the stream first. No label, device ID or pixels identify an app.
    stop()
    chooseDisplay()
  }
  function still(task:'ocr'|Engine){
    const session=lease.current,player=video.current
    if(!session?.opened||!player||paused)return
    let canvas:HTMLCanvasElement|undefined
    try{
      verify(session)
      if(player.readyState<2||player.srcObject!==session.stream)throw Error(stale)
      canvas=fromPixels(player,player.videoWidth,player.videoHeight)
      verify(session)
      const source=session.source==='window'?'window':'screen-still'
      stop()
      frame({canvas,source,covers:0},task)
    }catch{
      if(canvas)discard(canvas)
      stop(stale)
    }
  }
  function adjust(index:number,x=.5,y=.5){
    const viewport=surfaceRef.current
    if(!viewport||!stamp||index<0||index>=scales.length)return
    const left=(viewport.scrollLeft+viewport.clientWidth*x)/viewport.scrollWidth
    const top=(viewport.scrollTop+viewport.clientHeight*y)/viewport.scrollHeight
    zoom(index)
    requestAnimationFrame(()=>{
      if(surfaceRef.current!==viewport)return
      viewport.scrollLeft=viewport.scrollWidth*left-viewport.clientWidth*x
      viewport.scrollTop=viewport.scrollHeight*top-viewport.clientHeight*y
    })
  }
  return <section className="screen-preview" data-sharing={active||undefined}>
    {!active?<div className="screen-intro">
      <div>
        <h2>{tr('Anteprima dal vivo')}</h2>
        <p>{tr('La mappa serve per gestire le finestre. Per l’anteprima nascondi i dati privati, poi scegli una finestra o uno schermo in Windows.')}</p>
      </div>
      <Button primary data-screen="start" onClick={()=>{void begin()}} disabled={paused||!canCapture()}>
        <Camera size={18}/>{tr('Scegli cosa mostrare')}
      </Button>
      <small><LockKeyhole size={15}/>{tr('Solo su questo PC, senza audio. Gli agenti non vedono il video.')}</small>
      {!canCapture()&&<p role="status">{tr('Il selettore non è disponibile. Apri un’immagine nell’assistente desktop.')}</p>}
      {message&&<p role="status">{tr(message)}</p>}
    </div>:<div className="screen-toolbar">
      <strong role="status"><i aria-hidden/>{stamp?tr('Anteprima attiva'):tr('In attesa della selezione…')}</strong>
      {stamp>0&&<small>{tr(lease.current?.source==='window'?'Finestra':'Schermo')} · {displayTime(stamp,regional())}</small>}
      {!!stamp&&<Button data-screen="switch" onClick={switchApp} disabled={paused} aria-describedby={usage}>
        <AppWindow size={17} aria-hidden/>{tr('Passa a un’app…')}
      </Button>}
      <Button data-screen="stop" onClick={()=>stop(ended)}><Square size={15}/>{tr('Interrompi')} <kbd>Esc</kbd></Button>
    </div>}
    {!!stamp&&<small id={usage} data-screen="usage">
      {tr('Doppio clic per lo zoom. Passare a un’app ferma il video. Scegli poi lo schermo e premi {windows}.',
        {windows:tr('Mostra finestre')})}
    </small>}
    <div className="screen-player" hidden={!active||!stamp} ref={surfaceRef} aria-describedby={stamp?usage:undefined}
      role="region" aria-label={tr('Anteprima dal vivo')} tabIndex={stamp?0:-1} data-zoomed={scale>0||undefined}
      onDoubleClick={e=>{
        const rect=e.currentTarget.getBoundingClientRect()
        adjust(scale?0:2,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height)
      }}
      onPointerDown={e=>{
        if(!scale||e.button!==0)return
        const pane=e.currentTarget
        pointer.current={x:e.clientX,y:e.clientY,left:pane.scrollLeft,top:pane.scrollTop,id:e.pointerId}
        pane.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e=>{
        const at=pointer.current
        if(!at||at.id!==e.pointerId)return
        e.currentTarget.scrollLeft=at.left+at.x-e.clientX
        e.currentTarget.scrollTop=at.top+at.y-e.clientY
      }}
      onLostPointerCapture={()=>{pointer.current=null}}>
      <video data-screen="view" muted playsInline ref={video} disablePictureInPicture
        onTimeUpdate={tick} onError={()=>{if(lease.current)stop(stale)}}
        style={{width:scales[scale]*100+'%',height:scales[scale]*100+'%'}}/>
    </div>
    {!!stamp&&<>
      <div className="screen-toolbar screen-interact">
        <Button className="icon" label={tr('Riduci anteprima')} onClick={()=>adjust(scale-1)} disabled={!scale}><Minus/></Button>
        <span>{scales[scale]*100}%</span>
        <Button className="icon" data-screen="zoom-in" label={tr('Ingrandisci anteprima')} onClick={()=>adjust(scale+1)} disabled={scale===scales.length-1}><Plus/></Button>
        <Button className="icon" label={tr('Adatta alla vista')} onClick={()=>adjust(0)} disabled={!scale}><Maximize2/></Button>
        {!!scale&&<small>{tr('Trascina per esplorare lo zoom.')}</small>}
      </div>
      <div className="screen-frame">
        <div>
          <h3 id={tasks}>{tr('Usa un fotogramma')}</h3>
          <small id={review}>{tr('La scelta ferma il video. Puoi coprire i dati privati prima di confermare l’analisi sul PC.')}</small>
        </div>
        <div className="screen-frame-actions" role="group" aria-labelledby={tasks} aria-describedby={review}>
          <Button data-screen="still" disabled={paused} onClick={()=>still('ocr')}>
            <ScanText size={18} aria-hidden/>{tr('Leggi il testo')}
          </Button>
          <Button data-screen="ask" disabled={paused} onClick={()=>still('qwen')}>
            <MessageCircle size={18} aria-hidden/>{tr('Fai una domanda')}
          </Button>
          <Button data-screen="detect" disabled={paused} onClick={()=>still('omni')}>
            <Scan size={18} aria-hidden/>{tr('Trova pulsanti')}
          </Button>
        </div>
      </div>
    </>}
  </section>
}

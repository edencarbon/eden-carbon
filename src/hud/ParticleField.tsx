import {memo, useLayoutEffect, useRef} from 'react'
import type {Profile} from '../types'
import {useMotion} from './motion'
import {spring,step,wavePainter,type Pointer} from './wave'
import './particles.css'

type Form='mark'|'ribbon'
const point=(x:number,y:number)=>'M'+x.toFixed(1)+' '+y.toFixed(1)+'h.01'

function logo(){
  const groups=new Map<number,{size:number;opacity:number;coords:{x:number;y:number}[];path:string}>()
  function add(x:number,y:number,size:number,opacity:number){
    const alpha=Math.round(opacity*14),id=size*1000+alpha
    let row=groups.get(id)
    if(!row){row={opacity:alpha/14,size,coords:[],path:''};groups.set(id,row)}
    row.coords.push({x,y})
    row.path+=point(x,y)
  }
  // EDEN's stacked layers. The diamond is a little brighter at the lip.
  for(const [x1,y1,x2,y2] of [
    [0,-41,42,-20],[42,-20,0,1],[0,1,-42,-20],[-42,-20,0,-41],
    [-42,0,0,21],[0,21,42,0],[-42,20,0,41],[0,41,42,20]
  ]){
    for(let i=0;i<12;i++){
      const t=i/12
      add(x1+(x2-x1)*t,y1+(y2-y1)*t,3.2,.98)
    }
    add(x2,y2,3.2,.98)
  }
  for(let j=1;j<10;j++){
    const span=(j<5?j:10-j)*7
    for(let x=-span;x<=span;x+=7)add(x,j*3.5-37.5,1.9,.54-j*.03)
  }
  return [...groups.values()]
}
const bands=logo()

function paintLogo(svg:SVGSVGElement){
  const paths=Array.from(svg.querySelectorAll('path'))
  const groups=bands.map(b=>b.coords.map(({x,y})=>({x,y,...spring(),phase:Math.sin(x*17+y*39)})))
  let altered=false
  return (dt:number,cursor:Pointer|undefined,entry:number)=>{
    if(!entry&&!altered&&(!cursor||Math.abs(cursor.x)>148))return false
    let changed=false
    groups.forEach((dots,i)=>{
      let path='',moving=false
      for(const dot of dots){
        const {x,y,phase}=dot
        const shifted=step(dot,x,y,cursor,dt,105)
        moving ||= shifted
        path+=point(x+dot.dx+phase*38*entry,y+dot.dy+Math.sin(phase*11)*30*entry)
      }
      changed ||= moving
      const next=moving||entry?path:bands[i].path
      if(paths[i].getAttribute('d')!==next)paths[i].setAttribute('d',next)
    })
    altered=changed||!!entry
    return altered
  }
}

// A fixed-size drawing surface per field. No React renders or geometry
// measurements per dot. The screen-space transform also covers WebView zoom.
function mount(canvas:HTMLCanvasElement,svg:SVGSVGElement|null,active:boolean){
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  const paint=wavePainter(ctx,!svg)
  const mark=svg?paintLogo(svg):undefined
  let halfX=800,halfY=100,scale=1,visible=false,focused=document.hasFocus()
  let raf=0,last=0,clock=0,settling=false
  let pointer:Pointer|undefined,pending:Pointer|undefined
  const events=new AbortController()
  const opts={passive:true,signal:events.signal}
  function draw(dt:number){
    const scatter=active&&focused&&!document.hidden?Math.max(0,1-clock/.68)**3:0
    const moving=paint(mark?clock:0,dt,pointer,halfX,halfY)
    const logoMoving=mark?.(dt,pointer,scatter)
    settling=moving||!!logoMoving
  }
  function schedule(){
    if(!raf&&active&&focused&&visible&&!document.hidden)raf=requestAnimationFrame(frame)
  }
  function frame(now:number){
    raf=0
    if(!active||!focused||!visible||document.hidden)return
    const elapsed=last?now-last:16
    // A quicker sampling rate only during interaction; don't animate a
    // background ribbon behind a conversation unless the user touches it.
    if(last&&elapsed<(pending||settling||pointer?15:32)){schedule();return}
    if(pending){
      const box=canvas.getBoundingClientRect()
      const x=(pending.x-box.left-box.width/2)/scale
      const y=(pending.y-box.top-box.height/2)/scale
      // Leaving a resting dent must wake the return spring.
      if(pointer)settling=true
      pointer=Math.abs(x)<=halfX&&Math.abs(y)<=Math.min(halfY+16,175)
        ?{x,y,weight:pending.weight}:undefined
      pending=undefined
      if(!mark&&!pointer&&!settling)return
    }
    const dt=Math.max(.001,Math.min(elapsed/1000,.05))
    last=now
    clock+=dt
    draw(dt)
    if(mark||settling)schedule()
  }
  function pause(){
    cancelAnimationFrame(raf)
    raf=last=0
    if(pointer)settling=true
    pointer=pending=undefined
  }
  function resize(){
    pause()
    const {width,height}=canvas.getBoundingClientRect()
    if(!width||!height)return
    const ratio=Math.min(window.devicePixelRatio||1,2,2600/width,650/height)
    canvas.width=Math.round(width*ratio)
    canvas.height=Math.round(height*ratio)
    scale=Math.max(width/1600,height/200)
    halfX=width/(scale*2)
    halfY=height/(scale*2)
    ctx!.setTransform(canvas.width/(2*halfX),0,0,canvas.height/(2*halfY),canvas.width/2,canvas.height/2)
    recolor()
  }
  function recolor(){
    ctx!.fillStyle=getComputedStyle(canvas).color
    draw(0)
    if(mark||settling)schedule()
  }
  function release(){
    pending=undefined
    if(pointer){pointer=undefined;settling=true;schedule()}
  }
  function move(e:PointerEvent){
    if(!visible||!active||!focused||document.hidden)return
    if(e.target instanceof Element&&e.target.closest('dialog,.hud-rail,.hud-titlebar'))return release()
    pending={x:e.clientX,y:e.clientY,weight:e.buttons||e.pointerType==='touch'?1.28:1}
    schedule()
  }
  function focus(){focused=true;last=0;if(mark||settling)schedule()}
  function blur(){
    focused=false
    pause()
    // A window can lose focus before the opening animation completes.
    // Always leave the EDEN mark legible on a background monitor.
    if(mark&&clock<.68){clock=.68;draw(0)}
  }
  function unmount(){
    pause()
    size.disconnect()
    theme.disconnect()
    intersection?.disconnect()
    events.abort()
    if(svg)Array.from(svg.querySelectorAll('path')).forEach((path,i)=>path.setAttribute('d',bands[i].path))
  }
  const size=new ResizeObserver(resize)
  const theme=new MutationObserver(recolor)
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-accent']})
  const intersection=typeof IntersectionObserver==='undefined'?undefined:new IntersectionObserver(entries=>{
    const item=entries.at(-1)
    if(!item)return
    visible=item.isIntersecting&&item.intersectionRect.width>0&&item.intersectionRect.height>0
    if(!visible)pause()
    else if(mark||settling)schedule()
  },{threshold:[0,.001]})
  visible=!intersection
  size.observe(canvas)
  intersection?.observe(canvas)
  if(active){
    window.addEventListener('pointermove',move,opts)
    window.addEventListener('pointerdown',move,opts)
    window.addEventListener('pointerup',e=>e.pointerType==='mouse'?move(e):release(),opts)
    window.addEventListener('pointercancel',release,opts)
    document.documentElement.addEventListener('pointerleave',release,opts)
    window.addEventListener('blur',blur,opts)
    window.addEventListener('focus',focus,opts)
    window.addEventListener('scroll',release,{...opts,capture:true})
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)blur()
      else if(document.hasFocus())focus()
    },opts)
  }
  resize()
  return unmount
}

export const ParticleField=memo(function ParticleField({form='mark',profile}:
    {form?:Form;profile:Profile}){
  const svg=useRef<SVGSVGElement>(null),canvas=useRef<HTMLCanvasElement>(null)
  const {interactive,wave,forced}=useMotion(profile)
  const centered=form==='mark'
  const active=centered?wave:interactive
  useLayoutEffect(()=>{
    if(!canvas.current||forced)return
    return mount(canvas.current,svg.current,active)
  },[active,centered,forced])
  return <div className={'eden-field eden-'+form} aria-hidden="true">
    <canvas ref={canvas}/>
    {centered&&<svg ref={svg} viewBox="-800 -100 1600 200" preserveAspectRatio="xMidYMid slice"
      focusable="false" strokeLinecap="round" fill="none" stroke="currentColor">
      {bands.map((band,i)=><path key={i} d={band.path} strokeWidth={band.size} opacity={band.opacity}/>)}
    </svg>}
  </div>
})

// Coordinates are in the same 1600 × 200 space as the EDEN mark.
// The resting wave travels out from the logo. Pointer displacement is a
// separate spring per dot, so the wake trails the cursor instead of teleporting.
export type Pointer = {x:number;y:number;weight:number}
export type Spring = {dx:number;dy:number;vx:number;vy:number}
export const spring = ():Spring=>({dx:0,dy:0,vx:0,vy:0})

export function step(dot:Spring,x:number,y:number,pointer:Pointer|undefined,dt:number,radius:number,allowHold=false) {
  let targetX=0,targetY=0
  if(pointer && Math.abs(x-pointer.x)<radius){
    const dx=x-pointer.x,dy=y-pointer.y
    const square=dx*dx+dy*dy
    if(square<radius*radius){
      const length=Math.sqrt(square)
      const falloff=1-length/radius
      const push=pointer.weight*radius*.39*falloff*falloff
      // At the exact centre use an upward impulse, never divide by zero.
      targetX=length?dx*push/length:0
      targetY=length?dy*push/length:-push
    }
  }
  if(!targetX&&!targetY&&!dot.dx&&!dot.dy&&!dot.vx&&!dot.vy)return false
  // Exact damped spring over the elapsed interval. A fast attack and a
  // softer return keep sweeps responsive and allow a small settling arc.
  const wind=!!(targetX||targetY)
  const drag=wind?30:11.5,frequency=wind?21:10
  const decay=Math.exp(-drag*dt),sin=decay*Math.sin(frequency*dt)/frequency
  const cos=decay*Math.cos(frequency*dt)
  const a=cos+drag*sin,b=cos-drag*sin,c=(drag*drag+frequency*frequency)*sin
  const ox=dot.dx-targetX,oy=dot.dy-targetY
  dot.dx=targetX+ox*a+dot.vx*sin
  dot.dy=targetY+oy*a+dot.vy*sin
  dot.vx=dot.vx*b-ox*c
  dot.vy=dot.vy*b-oy*c
  // On the static ribbon, a dot can rest away from its origin. Preserve
  // that displacement while the pointer is still, with no pending frame.
  if((!wind||allowHold)&&Math.abs(dot.dx-targetX)+Math.abs(dot.dy-targetY)<.04&&Math.abs(dot.vx)+Math.abs(dot.vy)<1){
    dot.dx=targetX
    dot.dy=targetY
    dot.vx=dot.vy=0
    return false
  }
  return true
}

function buildWave(){
  const columns=[]
  for(const side of [-1,1]){
    for(let i=0;i<108;i++){
      const t=i/107
      const envelope=Math.sin(Math.PI*(.05+t*.95))**.61
      const dots=[]
      for(let j=-5;j<=5;j++){
        const s=j/5
        dots.push({...spring(),s,x:side*(66+703*t+s*6),
          radius:j===0?1.26:.93,
          light:(1-Math.abs(s)*.78)*(.26+.48*envelope)*(1-t**3),
          depth:Math.sin(s*1.65),offset:Math.cos(s*1.65)})
      }
      columns.push({phase:2*Math.PI*t+side*.17,envelope,t,dots})
    }
  }
  return columns
}

export function wavePainter(ctx:CanvasRenderingContext2D,ribbon:boolean){
  const columns=buildWave()
  // Group by brightness. Each frame has a bounded number of paint operations.
  const buckets=Array.from({length:18},()=>[] as number[])
  return (time:number,dt:number,pointer:Pointer|undefined,halfX:number,halfY:number)=>{
    let moving=false
    const gain=Math.min(1,(halfY-6)/68)
    ctx.clearRect(-halfX-1,-halfY-1,2*halfX+2,2*halfY+2)
    for(const {phase,envelope,t,dots} of columns){
      if(Math.abs(dots[0].x)>halfX+100)continue
      const wave=phase*1.13-1.42*time
      const rise=24*Math.sin(wave-.75)+11*Math.sin(1.74*phase-.91*time+.1)
      const spread=12+24*(.5+.5*Math.cos(phase*1.37-2.8-1.13*time))
      const sin=Math.sin(1.33*phase-1.62*time),cos=Math.cos(1.33*phase-1.62*time)
      const glow=.93+.19*Math.cos(wave*1.75)
      for(const d of dots){
        const y=gain*(envelope*(rise+spread*d.s+9*(sin*d.offset+cos*d.depth))+(1-t)*d.s*8)
        const inMotion=step(d,d.x,y,pointer,dt,119,ribbon)
        moving ||= inMotion
        const light=d.dx||d.dy?Math.min(1,(Math.abs(d.dx)+Math.abs(d.dy))*.036):0
        const alpha=Math.min(17,Math.round((d.light*glow+.26*light)*17))
        if(alpha)buckets[alpha].push(d.x+d.dx,y+d.dy,d.radius+light*.37)
      }
    }
    for(let i=1;i<buckets.length;i++){
      const entries=buckets[i]
      if(!entries.length)continue
      ctx.globalAlpha=i/17
      ctx.beginPath()
      for(let k=0;k<entries.length;k+=3){
        const x=entries[k],y=entries[k+1],radius=entries[k+2]
        ctx.moveTo(x+radius,y)
        ctx.arc(x,y,radius,0,Math.PI*2)
      }
      ctx.fill()
      entries.length=0
    }
    ctx.globalAlpha=1
    return moving
  }
}

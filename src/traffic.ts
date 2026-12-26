// A closed interval is immutable. Use the monotonic WebView clock at delivery,
// so clock corrections and delayed native events cannot rewrite displayed data.
export type TrafficEvent = {received?:number;flushed?:number}
export type TrafficPoint = Readonly<{slot:number;net:number;disk:number}>
export type TrafficFrame = Readonly<{
  points:readonly TrafficPoint[];total:number;average:number;peak:number
  reference:number;seconds:number;end:number
}>

const valid=(n:number|undefined)=>typeof n==='number'&&Number.isFinite(n)&&n>0?n:0
function calibration(rate:number){
  const step=10**Math.floor(Math.log10(rate))
  return ([1,2,5,10].find(n=>n*step>=rate)||10)*step
}
// Keep a stable reference and label the axis. Large bursts fit without clipping,
// recentering old points, or imposing a ceiling on transfer speed.
export function height(rate:number,reference:number){
  return rate>0&&reference>0?100*rate/(reference+rate):0
}
export class TrafficSeries {
  readonly seconds:number
  readonly count:number
  private cursor=-1
  private received=0
  private flushed=0
  private reference=0
  private slots=new Map<number,TrafficPoint>()
  private cached?:TrafficFrame

  constructor(minutes:1|5|15){
    this.count=minutes===1?60:100
    this.seconds=minutes*60/this.count
  }
  private advance(now:number){
    const slot=Math.floor(now/(1000*this.seconds))
    if(!Number.isFinite(slot)||slot<=this.cursor)return
    if(this.received||this.flushed){
      const net=this.received/this.seconds,disk=this.flushed/this.seconds
      this.reference||=calibration(Math.max(net,disk))
      this.slots.set(this.cursor,Object.freeze({slot:this.cursor,net,disk}))
    }
    const start=slot-this.count
    for(const key of this.slots.keys()){
      if(key>=start)break
      this.slots.delete(key)
    }
    if(!this.slots.size)this.reference=0
    this.cursor=slot
    this.received=this.flushed=0
    this.cached=undefined
  }
  add(event:TrafficEvent,now:number){
    this.advance(now)
    this.received+=valid(event.received)
    this.flushed+=valid(event.flushed)
  }
  frame(now:number):TrafficFrame{
    this.advance(now)
    if(this.cached)return this.cached
    const points=Array.from({length:this.count},(_,i)=>{
      const slot=this.cursor-this.count+i
      return this.slots.get(slot)||Object.freeze({slot,net:0,disk:0})
    })
    let sum=0,peak=0
    for(const p of points){sum+=p.net;peak=Math.max(peak,p.net)}
    return this.cached=Object.freeze({
      points:Object.freeze(points),total:Math.round(sum*this.seconds),average:sum/this.count,peak,
      reference:this.reference,seconds:this.seconds,end:this.cursor
    })
  }
}

// Keep history across page switches, filters and chart ranges, with bounded memory.
export const series={'1 min':new TrafficSeries(1),'5 min':new TrafficSeries(5),'15 min':new TrafficSeries(15)}
export function recordTraffic(event:TrafficEvent){
  const now=performance.now()
  for(const trace of Object.values(series))trace.add(event,now)
}

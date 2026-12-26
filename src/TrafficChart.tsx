import {useEffect,useState} from 'react'
import {series,height} from './traffic'
import {regional,tr} from './i18n'
import './traffic.css'

export function TrafficChart({range,binary,current,free,formatBytes}:{
 range:string;binary:boolean;current:number;free?:number;formatBytes:(n:number|undefined)=>string
}){
 const trace=series[range as keyof typeof series]||series['5 min']
 const [history,setHistory]=useState(()=>trace.frame(performance.now()))
 useEffect(()=>{
   let timer=0
   function roll(){
     const now=performance.now()
     const frame=trace.frame(now)
     setHistory(frame)
     timer=window.setTimeout(roll,Math.max(1,(frame.end+1)*trace.seconds*1000-now+2))
   }
   roll()
   return ()=>window.clearTimeout(timer)
 },[trace])
 const {reference,points,total,average,peak,seconds}=history
 const unit=binary?'MiB/s':'MB/s'
 const fmt=(n:number)=>Number((n/(binary?2**20:1e6)).toPrecision(3)).toLocaleString(regional(),{maximumSignificantDigits:4})
 const speed=(n:number)=>fmt(n)+' '+unit
 const at=(i:number)=>1000*(i+.5)/points.length
 const line=points.map((p,i)=>at(i)+','+(100-height(p.disk,reference))).join(' ')
 return <div className="traffic-chart">
  <div className="trafficlabels">
   <span><i/>{tr('Rete')} · <strong>{speed(current)}</strong></span>
   <span><b/>{tr('Scritture confermate')}</span>
   <small>{tr('Intervalli di {s} s',{s:seconds})}</small>
  </div>
  <div className="traffic-plot">
   <div aria-hidden className="traffic-axis">{reference>0&&[3,1,1/3].map((k,i)=><span key={k} style={{top:(i+1)*25+'%'}}>{fmt(reference*k)}</span>)}<span>{unit}</span></div>
   <div className="netgraph" role="img" aria-label={tr('Rete e scritture confermate nella finestra selezionata')} data-period={seconds}>
    {reference>0?<><svg aria-hidden viewBox="0 0 1000 100" preserveAspectRatio="none">
     {[25,50,75].map(y=><line key={y} x1={0} x2={1000} y1={y} y2={y} stroke="var(--line)" strokeWidth={1} vectorEffect="non-scaling-stroke"/>)}
     {points.map((p,i)=>{
        const h=height(p.net,reference),w=1000/points.length*.73
        return <rect key={p.slot} data-slot={p.slot} x={at(i)-w/2} y={100-h} width={w} height={h} rx={1} fill="var(--quiet)"/>
     })}
     <polyline points={line} fill="none" stroke="var(--ink)" strokeWidth={1.8} strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
    </svg>
    <div className="traffic-hits">{points.map(p=><div key={p.slot} title={tr('Rete')+' '+speed(p.net)+' · '+tr('Scritture confermate')+' '+speed(p.disk)}/>)}</div></>:<span>{tr('Nessun trasferimento nell’intervallo')}</span>}
   </div>
  </div>
  <div className="traffic-stats">
   <span>{tr('Picco')} · {speed(peak)}</span><span>{tr('Media su {range}',{range})} · {speed(average)}</span>
   <span>{tr('Ricevuti')} · {formatBytes(total)}</span><span>{tr('Spazio libero')} · {formatBytes(free)}</span>
  </div>
 </div>
}

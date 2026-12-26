import React from 'react'
 import {createRoot} from 'react-dom/client'
 import {TrafficChart} from '../src/TrafficChart'
 import {applyLanguage} from '../src/i18n'
 import {series} from '../src/traffic'
 const live=document.querySelector('.traffic-chart')
 const host=document.createElement('div')
 live.after(host)
 live.style.display='none'
 host.id='traffic-inspection'
 applyLanguage('it')
 const root=createRoot(host)
 let n=0
 const real=series['5 min'], frame=real.frame.bind(real)
 const draw=(rate)=>{
   const tick=n++
   const bytes=(v)=>Math.round(v/1000000)+' MB'
   real.add({received:rate*3e6,flushed:(rate*(1+.25*Math.sin(tick)))*3e6},tick*3000)
   const view=frame((tick+1)*3000)
   real.frame=()=>view
   root.render(React.createElement(TrafficChart,{range:'5 min',current:rate*1e6,binary:false,formatBytes:bytes,free:145e9,key:tick}))
 }
 window.trafficTest=draw
 for(let i=0;i<41;i++)draw(21+(i*3)%29)

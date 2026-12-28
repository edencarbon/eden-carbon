import {useEffect, useRef, useState} from 'react'
import {ShieldCheck} from 'lucide-react'
import {change, current, formatBytes, route, stopping, useStateData} from '../client'
import {tr} from '../i18n'
import type {Inventory} from '../package-state'
import {Button, Dialog} from '../ui'
import {changed, localPackageChecks, localPackageRequest} from './plan'
import {useSetup} from './service'

type Props = {inv:Inventory; load:()=>Promise<void>}

export function LocalPackages({inv, load}: Props) {
 const s=useStateData(), page=route.use(), task=useSetup()
 const [origin,show]=useState<typeof page>()
 const [checking,setChecking]=useState('')
 const lock=useRef(false)
 const scope=JSON.stringify([s.profile.id,s.project,s.chat])
 const items=localPackageChecks(s,inv)
 const active=!!(task&&!task.finished||inv.stage)
 const disabled=active||s.paused||s.stopped||!!checking
 const empty=!items.length
 useEffect(()=>{show(undefined)},[scope,page])
 useEffect(()=>{if(empty)show(undefined)},[empty])
 if(empty)return null

 async function verify(item:typeof items[number]){
  if(disabled||lock.current||stopping.get()||route.get()!==origin)return
  const args=localPackageRequest(current(),inv,item)
  if(!args)throw Error(changed)
  lock.current=true
  setChecking(args.id)
  try {
   // No setup, download or follow-up install is authorized by this action.
   await change('download.recheck',args,'Copia verificata')
   await load()
  } finally {
   lock.current=false
   setChecking('')
  }
 }

 return <>
   <Button data-local-packages="" onClick={()=>show(page)} aria-haspopup="dialog">
    <ShieldCheck size={17} aria-hidden/>{tr('Verifica pacchetti')}
   </Button>
   {origin===page&&<Dialog title={tr('Verifica pacchetti')} newNoticesOnly onClose={()=>show(undefined)}>
    <p>{tr('Se il download si è interrotto alla fine, verifica se il pacchetto completo è già sul PC. La verifica non scarica o installa file.')}</p>
    {disabled&&<p role="status">{tr(checking?'Verifica in corso':s.stopped?'Arresto globale attivo':
      s.paused?'Coda in pausa. Riprendi manualmente i lavori interrotti.':'Operazione in corso')}</p>}
    <ul className="local-package-checks">{items.map(item=>
     <li className="inline wrap" key={item.pin.id}>
      <div className="grow">
       <strong><bdi>{item.pin.name}</bdi></strong>
       <small><bdi>{item.pin.file}</bdi> · {formatBytes(item.pin.bytes)}</small>
      </div>
      <Button data-local-check={item.pin.code} disabled={disabled} onClick={()=>verify(item)}
        aria-label={tr('Verifica copia locale')+' · '+item.pin.file}>
        {tr('Verifica copia locale')}
      </Button>
     </li>)}
    </ul>
   </Dialog>}
 </>
}

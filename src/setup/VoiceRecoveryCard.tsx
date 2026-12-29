import {useEffect,useRef,useState} from 'react'
import {ArrowRight,Download,FolderOpen,RefreshCw,Wrench} from 'lucide-react'
import {api,change,current,formatBytes,go,notify,route,stopping,telemetry,useStateData} from '../client'
import {tr} from '../i18n'
import type {Inventory} from '../package-state'
import {Button,Dialog} from '../ui'
import {changed,invalid,localPackageChecks,sameScope} from './plan'
import {setupError} from './service'
import {voiceKit,voiceRecovery,voiceRestored,type VoiceRecovery} from './voice-kit'
import {canFetchVoiceArchive,voiceArchive} from './voice-recheck'
import {PackageFiles} from './PackageFiles'

type Props={recovery:VoiceRecovery;inv:Inventory;locked:boolean;load:()=>Promise<void>}

export function VoiceRecoveryCard({recovery,inv,locked,load}:Props){
 const s=useStateData()
 const free=telemetry.use().at(-1)?.diskFree
 const archive=recovery.kind==='archive'?voiceArchive(inv,s):undefined
 const resume=archive?.remaining===0
 const canCheckLocal=resume&&localPackageChecks(s,inv).some(({pin})=>pin.id===archive.pin.id)
 const canFetch=canFetchVoiceArchive(archive,s,free)
 const unavailable=tr(s.profile.offline?'Solo locale attivo':free==null?'Verifica in corso':'Spazio insufficiente')
 const scope={profile:s.profile.id,project:s.project,chat:s.chat}
 const [review,show]=useState(false)
 const [approval,approve]=useState<string>()
 const [busy,wait]=useState(false)
 const request=useRef(0)
 useEffect(()=>()=>{request.current++},[])
 useEffect(()=>{if(approval&&archive?.key!==approval)approve(undefined)},[approval,archive?.key])
 const disabled=busy||locked
 const details=recovery.kind==='blocked'?tr('Il motore non è verificabile. Controlla CarbonVoice-1 e CarbonVoice-1.manifest.json. Conserva una copia prima di spostarli, poi aggiorna.'):
  archive?.busy?tr('Download in corso'):
  archive?tr('Per ripristinare python.exe serve {file}. Importa la cartella che lo contiene o scarica solo questo ZIP.',{file:archive.pin.file}):
  recovery.kind==='archive'?tr('Per ripristinare python.exe, importa la cartella che contiene {file}.',{file:recovery.file}):
  tr('Manca {file}. EDEN può ripristinarlo dai file locali dopo aver controllato il motore.',{file:recovery.file})
 const title=tr('Ripara il motore vocale')
 const archiveTitle=resume?tr('Riprendi')+' · Python (ZIP)':tr('Scarica ZIP di Python')
 async function download(){
  if(disabled||!canFetch||!archive||approval!==archive.key||!sameScope(current(),scope))return
  const serial=++request.current
  const page=route.get()
  wait(true)
  try{
   const fresh=await api<Inventory>('component.status')
   const state=current()
   if(serial!==request.current||!sameScope(state,scope)||page!==route.get()||document.hidden||stopping.get())return
   const next=voiceArchive(fresh,state)
   if(!next||next.key!==approval||!canFetchVoiceArchive(next,state,telemetry.get().at(-1)?.diskFree))throw Error(changed)
   const reply=await change<{id:string}>('download.start',{id:next.pin.id,consent:true})
   if(reply?.id!==next.pin.id)throw Error(invalid)
   if(sameScope(current(),scope))notify('Download in coda')
  }catch(error){throw Error(setupError(error))}
  finally{
   if(serial===request.current){approve(undefined);wait(false);await load()}
  }
 }
 async function proceed(){
  if(disabled||recovery.kind==='blocked'||!sameScope(current(),scope))return
  const serial=++request.current
  wait(true)
  try{
   const inv=await api<Inventory>('component.status')
   if(serial!==request.current)return
   const state=current()
   if(!sameScope(state,scope)||state.stopped||state.paused||stopping.get()||inv.stage||
      JSON.stringify(voiceRecovery(inv))!==JSON.stringify(recovery))throw Error(changed)
   if(recovery.kind==='archive'){
    await change('component.import',{code:'python',consent:true})
   }else{
    const reply=await change('component.install',{code:voiceKit,repair:recovery.repair,consent:true})
    if(reply!==voiceRestored)throw Error(invalid)
    if(sameScope(current(),scope))notify(voiceRestored)
   }
  }catch(error){throw Error(setupError(error))}
  finally{
   if(serial===request.current){show(false);wait(false);await load()}
  }
 }
 return <article className="pkg panel column" data-group={voiceKit} data-voice-state="check" data-voice-recovery={recovery.kind}>
  <div className="inline spread wrap"><h3>{tr('Dettatura e lettura')}</h3>
   <span className="pkg-size">{tr(archive?.busy?'In corso':'Da verificare')}</span>
  </div>
  <strong>CarbonVoice-1</strong>
  <p role="status">{details}</p>
  {canCheckLocal&&<small><strong>{tr('Verifica pacchetti')}</strong> · {tr('Controlla il file sul PC e recupera un trasferimento completo senza scaricarlo di nuovo.')}</small>}
  {archive&&!archive.busy&&!canFetch&&!locked&&
   <small role="status">{unavailable}</small>}
  <div className="pkg-actions inline wrap">
   {recovery.kind==='file'&&<Button primary disabled={disabled} onClick={()=>show(true)}><Wrench size={17}/>{title}</Button>}
   {archive?.busy?<Button onClick={()=>go('downloads')}>{tr('Vedi download')}<ArrowRight size={17}/></Button>:
    recovery.kind==='archive'&&<>
     {archive&&<Button primary data-voice-archive="" disabled={disabled||!canFetch} onClick={()=>approve(archive.key)}>
      <Download size={17}/>{archiveTitle}{!resume&&' · '+formatBytes(archive.remaining)}
     </Button>}
     <Button primary={!canFetch} disabled={disabled} onClick={proceed}><FolderOpen size={17}/>{tr('Importa cartella')}</Button>
    </>}
   <Button disabled={disabled} onClick={()=>api('component.folder',{code:voiceKit,consent:true})}>
    <FolderOpen size={17}/>{tr('Apri cartella')}
   </Button>
   <Button disabled={disabled} onClick={load}><RefreshCw size={17}/>{tr('Aggiorna')}</Button>
  </div>
  {archive&&approval===archive.key&&<Dialog title={archiveTitle}
   onClose={()=>{request.current++;approve(undefined);wait(false)}} footer={<>
    <Button disabled={busy} onClick={()=>approve(undefined)}>{tr('Annulla')}</Button>
    <Button primary data-voice-archive-confirm="" disabled={disabled||!canFetch} onClick={download}>{tr(resume?'Riprendi':'Scarica')}</Button>
   </>}>
   <p>{tr('EDEN scarica solo lo ZIP. Al termine scegli «Ripara il motore vocale» per recuperare python.exe.')}</p>
   <div className="pkg-receipt">
    <code>{archive.pin.file}</code>
    <small>{archive.pin.repo} · {archive.pin.license}</small>
    <small>{tr('Spazio libero richiesto')} · {formatBytes(Math.ceil(archive.required/1000)*1000,3)}</small>
    <small>{tr('Include fino a 1 MiB per python.exe e 32 MiB di riserva.')}</small>
   </div>
   {!canFetch&&!locked&&<small role="alert">{unavailable}</small>}
   <PackageFiles files={[{pin:archive.pin,ready:false,problem:undefined,running:false,done:archive.pin.bytes-archive.remaining}]}/>
  </Dialog>}
  {review&&recovery.kind==='file'&&<Dialog title={title} onClose={()=>{request.current++;show(false);wait(false)}} footer={<>
   <Button disabled={busy} onClick={()=>show(false)}>{tr('Annulla')}</Button>
   <Button primary disabled={disabled} onClick={proceed}>{tr('Ripristina il file mancante')}</Button>
  </>}>
   <p>{details}</p>
   <code>CarbonVoice-1/{recovery.file}</code>
   <p>{tr('EDEN aggiunge solo questo file se tutto il resto è integro. Nessun download o sovrascrittura. Servono fino a 33 MiB liberi, inclusi 32 MiB di riserva.')}</p>
  </Dialog>}
 </article>
}

import {useEffect,useState,type ReactNode} from 'react'
import {ArrowRight,Check,Download,FolderOpen,RefreshCw,ShieldCheck} from 'lucide-react'
import {change,current,formatBytes,go,notify,stopping,telemetry,useStateData} from '../client'
import {tr} from '../i18n'
import {packageState,type Inventory} from '../package-state'
import {Button,Dialog} from '../ui'
import {PackageFiles} from './PackageFiles'
import {invalid,planSetup,sameScope,voiceSpace,type SetupPlan} from './plan'
import {SetupAction} from './SetupAction'
import {clearSetupFailure,setupError,useSetup} from './service'
import {voiceFiles,voiceKit,voiceRecovery,voiceRuntime,voiceTitle,voiceVerified} from './voice-kit'
import {VoiceRecoveryCard} from './VoiceRecoveryCard'
import {needsVoiceCheck,recordVoiceCheck} from './voice-recheck'
import {partialSpeech,partialSpeechHint} from '../model-library/component-files'

export const voiceSummary='Detta messaggi e ascolta le risposte sul PC. Per il tedesco, scegli una voce di Windows.'
const blocked='Controlla i file indicati nei dettagli. EDEN non sovrascrive i file diversi o non accessibili.'
const filesChanged='I file da scaricare sono cambiati. Aggiorna la selezione prima di confermare.'

export function VoiceKit({inv,load,turbo,overview}:{inv:Inventory;load:()=>Promise<void>;turbo?:boolean;overview?:(state:string,progress?:number)=>ReactNode}){
 const s=useStateData(),task=useSetup(),halt=stopping.use()>0
 const diskFree=telemetry.use().at(-1)?.diskFree
 const [review,setReview]=useState<string>()
 const [busy,setBusy]=useState(false)
 const failed=needsVoiceCheck(s.profile.id)
 const failedNow=task?.plan.code===voiceKit&&task.finished==='failed'&&task.work.phase==='verify'&&task.plan.scope.profile===s.profile.id
 useEffect(()=>{if(inv.voiceIssue!==undefined)setReview(undefined)},[inv.voiceIssue])
 if(!inv.groups[voiceKit])return overview?null:<p role="status">{tr('Dati del componente incompleti. Aggiorna l’elenco per riprovare.')}</p>
 const active=!!task&&!task.finished
 const locked=!!inv.stage||busy||halt||s.paused||s.stopped||active
 const recovery=voiceRecovery(inv)
 if(recovery&&overview)return overview(tr(recovery.kind==='blocked'?'Da verificare':'Da ripristinare'))
 if(recovery)return <VoiceRecoveryCard key={JSON.stringify([s.profile.id,s.project,s.chat,recovery])}
   recovery={recovery} inv={inv} locked={locked} load={load}/>
 const runtime=voiceRuntime(inv),repair=runtime==='installed'
 const group=packageState(voiceFiles(inv),voiceKit,s.transfers)
 if(!group)return <article className="pkg panel column" data-group={voiceKit}>
  <h3>{tr('Dettatura e lettura')}</h3><p role="status">{tr(invalid)}</p>
  <Button onClick={load}><RefreshCw size={17}/>{tr('Aggiorna')}</Button>
 </article>
 const {files,missing,running,done,size}=group
 let plan:SetupPlan|undefined,problem=''
 try{plan=planSetup(voiceKit,{s,inv,diskFree})}
 catch(error){problem=error instanceof Error?error.message:String(error)}
 const selection=JSON.stringify([s.profile.id,s.project,s.chat,runtime,plan?.signature,
  files.map(f=>[f.pin.id,f.problem,f.ready,f.done]),plan?.files.map(f=>[f.receipt?.state,f.receipt?.updated])])
 const changed=review!==undefined&&review!==selection
 const inspect=()=>setReview(selection)
 const complete=repair&&plan?.method==='files'&&!plan.online
 const ready=complete&&!failed&&!failedNow
 const partial=repair&&!!plan&&!complete&&!failed&&!failedNow&&!running&&!group.blocked&&
  missing.every(pin=>pin.code.startsWith('kokoro-')&&pin.code!=='kokoro-lexicon')&&partialSpeech(inv,s.transfers)
 const dictate=turbo&&!ready&&!partial
 const state=ready?'Installato':running?'In corso':partial?'Installazione parziale':
   complete||problem||group.blocked?'Da verificare':repair?'Da ripristinare':'Consigliato'
 if(overview){
  const activeHere=active&&task.plan.code===voiceKit&&sameScope(s,task.plan.scope)
  return overview(activeHere?tr('Configurazione in corso'):state!=='Consigliato'?tr(state):
    !missing.length?tr('File verificati · da installare'):done>=size?tr('Da verificare'):
    tr('Da scaricare · {size}',{size:formatBytes(size-done)}),
    missing.length&&size>done&&(running||done>0)?done/size:undefined)
 }
 const required=voiceSpace(size-done,repair,!!missing.length)
 const warning=group.blocked?blocked:problem||(
  complete&&!ready?'Verifica i file audio prima di usare la voce.':
  partial?partialSpeechHint:repair&&missing.length?'Il motore è installato. Ripristina solo i file audio mancanti.':
  group.retry?'Mancano file già scaricati. Scarica solo quelli mancanti oppure importa la cartella.':'')
 const canReview=!!plan&&!complete&&!running&&!group.blocked
 const canImport=canReview&&!!missing.length
 const step=required>=1e9?1e6:1000
 const sizeLabel=formatBytes(Math.ceil(required/step)*step,3)
 const reserve=tr(repair?'Include 32 MiB di riserva.':'Include 200 MiB per installare il motore e 32 MiB di riserva.')
 async function run(method:'verify'|'import'){
  if(!plan||locked||!sameScope(current(),plan.scope)||method==='verify'&&!complete||method==='import'&&!canImport)return
  setBusy(true)
  try{
   const result=await change('component.'+method,{code:voiceKit,consent:true})
   if(method==='verify'){
    if(result!==voiceVerified)throw Error(invalid)
    recordVoiceCheck(plan.scope.profile,true)
   }
   if(!sameScope(current(),plan.scope)||result===null&&method==='import')return
   if(method==='verify'){
    if(failedNow)clearSetupFailure(task)
    notify('Componente verificato')
   }else notify(Array.isArray(result)&&result.length<files.length?
    'Importazione parziale. Mancano ancora alcuni file.':'Pacchetti importati')
  }catch(error){
   if(method==='verify')recordVoiceCheck(plan.scope.profile,false)
   throw Error(setupError(error))
  }finally{setBusy(false);await load()}
 }
 return <article className="pkg panel column" data-group={voiceKit}
  data-voice-state={ready?'ready':partial?'partial':complete||problem?'check':repair?'repair':'setup'}>
  <div className="inline spread wrap"><h3>{tr('Dettatura e lettura')}</h3>
   <span className="pkg-size">{ready?<><Check size={17}/>{tr('Installato')}</>:
    tr(state)}</span>
  </div>
  <strong>{voiceTitle}</strong>
  <p className="muted">{tr(voiceSummary)}</p>
  {dictate&&<small role="status">{tr('Per dettare basta Whisper Turbo, già disponibile. In chat scegli «Detta».')}</small>}
  {!complete&&<div className="inline spread wrap pkg-basalt-space">
   <small>{tr('File pronti')} · {files.length-missing.length} / {files.length}</small>
   <small data-voice-space={required}>{tr('Spazio libero richiesto')} · {sizeLabel} · {reserve}</small>
  </div>}
  {plan?.lowSpace&&diskFree!=null&&!active&&<small role="alert">{tr('Spazio insufficiente')}</small>}
  {warning&&!active&&!running&&<small role="status">{tr(warning)}</small>}
  {!!done&&!!missing.length&&<progress aria-label={tr('Download')} value={done} max={size}/>}
  <div className="pkg-actions inline wrap">
   {dictate&&<Button primary data-turbo-chat="" disabled={locked} onClick={()=>go('chat')}>{tr('Apri chat')}<ArrowRight size={17}/></Button>}
   {(ready||partial)&&<>
    <Button primary data-voice-next="" disabled={locked} onClick={()=>go('voice')}>{tr('Voce locale')}<ArrowRight size={17}/></Button>
    <Button data-voice-chat="" disabled={locked} onClick={()=>go('chat')}>{tr('Apri chat')}</Button>
   </>}
   {complete&&<Button disabled={locked} onClick={()=>run('verify')}><ShieldCheck size={17}/>{tr('Verifica')}</Button>}
   {running?<Button onClick={()=>go('downloads')}>{tr('Vedi download')}<ArrowRight size={17}/></Button>:
    canReview?<Button primary={!partial&&!dictate} data-voice-review="" disabled={locked} onClick={inspect}>
     {missing.length?<Download size={17}/>:<ShieldCheck size={17}/>}
     {tr(repair?'Ripristina file audio':'Configura audio')}{size>done?' · '+formatBytes(size-done):''}
    </Button>:problem&&<Button onClick={load} disabled={locked}><RefreshCw size={17}/>{tr('Aggiorna')}</Button>}
   {canImport&&<Button disabled={locked} onClick={()=>run('import')}><FolderOpen size={17}/>{tr('Importa cartella')}</Button>}
   {!canReview&&<Button className="plain" onClick={inspect}>{tr('Dettagli')}</Button>}
  </div>
  {review!==undefined&&<Dialog wide title={tr('Dettatura e lettura')} onClose={()=>setReview(undefined)} footer={<>
   <Button onClick={()=>setReview(undefined)}>{tr(canReview?'Annulla':'Chiudi')}</Button>
   {changed?<Button key="review-refresh" onClick={event=>{event.preventDefault();inspect()}}>{tr('Aggiorna')}</Button>:
    canReview&&<SetupAction code={voiceKit} inventory={inv} disabled={locked}
     onBegin={()=>setReview(undefined)} onComplete={load}/>}
  </>}>
   <strong>{voiceTitle}</strong>
   <p>{tr(repair?'EDEN verifica le voci e la dettatura con il motore già installato.':
    'EDEN verifica ogni file e configura i modelli audio in questo profilo. Il microfono resta spento.')}</p>
   <small>{tr('File pronti')} · {files.length-missing.length} / {files.length} · {tr('Spazio libero')} {formatBytes(diskFree)}</small>
   {!complete&&<small>{tr('Spazio libero richiesto')} · {sizeLabel} · {reserve}</small>}
   {changed&&<p role="alert">{tr(filesChanged)}</p>}
   {warning&&<p role="status">{tr(warning)}</p>}
   {repair&&<div className="pkg-receipt">
    <strong>CarbonVoice-1 · {inv.installed[voiceKit].version}</strong>
    <code>SHA-256 · {inv.installed[voiceKit].hash}</code>
   </div>}
   <PackageFiles files={files}/>
  </Dialog>}
 </article>
}

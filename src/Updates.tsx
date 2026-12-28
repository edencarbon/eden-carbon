import {useState} from 'react'
import {ArrowUpRight,RefreshCw,X,ArrowRight} from 'lucide-react'
import {api,change,confirmAction,go,refresh,route,useStateData} from './client'
import {regional,tr} from './i18n'
import type {PublishedRelease,UpdateInfo} from './types'
import {Button,Row} from './ui'
import {installerFor} from './updates/installer'
import {InstallerCheck} from './updates/InstallerCheck'

function dateText(value:number|string|null|undefined) {
 if(value==null)return '—'
 const date=new Date(value)
 if(!Number.isFinite(date.getTime()))return '—'
 return <time dateTime={date.toISOString()}>{date.toLocaleString(regional(),
  {day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}</time>
}
function label(entry:PublishedRelease){
 return tr(entry.preview?'Anteprima':'Stabile')+' · v'+entry.version
}
function currentSetup(u:UpdateInfo){
 const entry=u.latest
 return !u.needsCheck&&entry?.receipt&&installerFor(entry)?entry:undefined
}
function request(entry:PublishedRelease){
 return {version:entry.version,receipt:entry.receipt}
}
function Notes({entry,guide=false,disabled}:{entry:PublishedRelease;guide?:boolean;disabled:boolean}){
 return <div className="column release-details">
  {entry.notes&&<p className="release-text">{entry.notes}</p>}
  <Button disabled={disabled} primary={!guide}
   onClick={()=>api('update.open',{...request(entry),guide,consent:true})}>
   {tr(guide?'Apri le note su GitHub':'Apri versione su GitHub')} <ArrowUpRight size={17}/>
  </Button>
 </div>
}

export function Updates(){
 const s=useStateData(),u=s.update,paused=s.stopped||s.profile.offline
 const [error,setError]=useState(''),[busy,lock]=useState(false)
 async function check(){
  lock(true);setError('')
  try{await change('update.check',{consent:true})}
  catch(e){setError(String(e));await refresh().catch(()=>{})}
  finally{lock(false)}
 }
 const setup=currentSetup(u)
 const installer=installerFor(setup)
 const guide=!u.needsCheck&&u.guide?.receipt&&!u.guide.installer?u.guide:undefined
 const missingReceipt=u.needsCheck||!!u.latest&&!setup||!!u.guide&&!guide
 const enable=(enabled:boolean)=>change('update.auto',{enabled,consent:true})
 const details=tr('EDEN consulta le versioni pubbliche del progetto su GitHub. Non invia chat, file o dati della GPU. Non scarica né installa aggiornamenti.')
 const disabled=paused||busy||!!u.stale
 const older=!!setup&&!u.available&&setup.version!==u.version
 const noSetup=tr(!u.checked||missingReceipt?'Da verificare':guide?'Nessun Setup verificabile':'Nessuna versione pubblicata')
 return <section className="panel column updates" data-updates>
  <div className="inline spread wrap"><h2>{tr('Aggiornamenti')}</h2><small>Windows x64</small></div>
  <div className="rows">
   <Row label={tr('Versione installata')}>v{u.version}</Row>
   <Row label={tr('Setup pubblicato')}><span data-published-version="">{setup?label(setup):noSetup}</span></Row>
   {setup&&<Row label={tr('Data di pubblicazione')}><span data-published-at="">{dateText(setup.date)}</span></Row>}
   <Row label={tr('Ultimo controllo riuscito')}><span data-checked-at="">{dateText(u.checked)}</span></Row>
  </div>
  {missingReceipt&&<p role="status" className="callout" data-release-incomplete="">
   {tr('I dati salvati sono incompleti. Ripeti il controllo quando sei online.')}
  </p>}
  {u.stale&&!busy&&<p role="status" className="muted" data-update-stale="">
   {tr('Ultimo tentativo senza esito. Puoi riprovare adesso o attendere il prossimo controllo.')}
   {u.checked&&!missingReceipt&&' '+tr('I dati risalgono all’ultimo controllo riuscito.')}
  </p>}
  {error&&<p role="alert" className="callout">{tr(error)}</p>}
  <div className="inline wrap">
   <Button disabled={paused||busy} primary={!setup||!u.available||!!u.stale} onClick={check}><RefreshCw size={17}/>{tr('Controlla adesso')}</Button>
   <small>github.com/edencarbon/eden-carbon</small>
  </div>
  {paused&&<small>{tr('Solo locale o arresto globale attivo')}</small>}
  {setup&&installer&&<>
   {u.available&&!u.stale?<h3>{tr(setup.preview?'Anteprima disponibile':'Aggiornamento disponibile')} · {setup.tag}</h3>:
    !u.stale&&<p data-install-state="">{tr(older?'La versione installata è più recente del Setup pubblicato.':
     guide?'Hai già il Setup più recente per Windows.':'Hai già la versione più recente.')}</p>}
   {setup.preview&&<p className="callout" data-preview-warning="">
    {tr('Anteprima senza firma digitale. Verifica il codice SHA-256 prima di installarla.')}
   </p>}
   {older?null:u.available&&!u.stale?<Notes entry={setup} disabled={disabled}/>:
    <details className="release-notes"><summary>{tr('Note di rilascio')} · {setup.tag}</summary>
     <Notes entry={setup} disabled={disabled}/>
    </details>}
   <InstallerCheck key={JSON.stringify([s.profile.id,s.personalProfile,s.restored,u.checked,setup.receipt,installer])} installer={installer}/>
  </>}
  {guide&&<details className="release-notes" data-release-guide="" open={!setup}>
   <summary>{tr('Solo note di rilascio')} · {label(guide)}</summary>
   <small>{tr('Data di pubblicazione')} · {dateText(guide.date)}</small>
   <p>{tr('Questa versione ha note pubbliche ma manca un Setup con codice SHA-256 verificabile.')}</p>
   <Notes entry={guide} guide disabled={disabled}/>
  </details>}
  <p className="muted">{details}</p>
  {s.lightLaunch&&u.auto&&<small>{tr('Il controllo automatico è sospeso durante l’avvio leggero.')}</small>}
  <label className="check"><input aria-label={tr('Controlla all’avvio')} type="checkbox" checked={u.auto} onChange={e=>{
    if(e.currentTarget.checked)confirmAction(tr('Controlla all’avvio'),details,tr('Attiva'),()=>enable(true))
    else void enable(false).catch(e=>setError(String(e)))
  }}/>{tr('Controlla all’avvio')} · {tr('Al massimo una volta al giorno')}</label>
 </section>
}

export function ReleaseNotice(){
 const s=useStateData(),u=s.update,v=route.use().view
 const setup=currentSetup(u)
 if(!s.intro||!u.available||!setup||u.stale||u.dismissed||v==='settings'||v==='nodes'||s.profile.offline||s.stopped)return null
 return <div className="pausebanner update-notice" role="status">
  <span>{tr(setup.preview?'Anteprima disponibile':'Aggiornamento disponibile')} · EDEN Carbon {setup.version}</span>
  <div className="inline">
   <Button onClick={()=>go('settings','updates')}>{tr('Dettagli')}<ArrowRight size={16}/></Button>
   <Button className="icon" label={tr('Nascondi questo aggiornamento')} onClick={()=>change('update.dismiss',request(setup))}><X size={16}/></Button>
  </div>
 </div>
}

import {useState} from 'react'
import {ArrowUpRight,RefreshCw,X,ArrowRight} from 'lucide-react'
import {api,change,confirmAction,date,go,refresh,route,useStateData} from './client'
import {tr} from './i18n'
import {Button,Row} from './ui'
export function Updates(){
 const s=useStateData(),u=s.update,paused=s.stopped||s.profile.offline
 const [error,setError]=useState(''),[busy,lock]=useState(false)
 async function check(){lock(true);setError('');try{await change('update.check',{consent:true})}catch(e){setError(String(e));await refresh().catch(()=>{})}finally{lock(false)}}
 const enable=(enabled:boolean)=>change('update.auto',{enabled,consent:true})
 const details=tr('EDEN consulta le versioni pubbliche del progetto su GitHub. Non invia chat, file o dati della GPU. Non scarica né installa aggiornamenti.')
 return <section className="panel column updates" data-updates><div className="inline spread wrap"><h2>{tr('Aggiornamenti')}</h2><small>Windows x64</small></div>
 <div className="rows">
 <Row label={tr('Versione installata')}>v{u.version}</Row>
 <Row label={tr('Versione pubblicata')}>{u.latest?(u.latest.preview?tr('Anteprima')+' · ':'')+'v'+u.latest.version:tr(u.checked?'Nessuna versione pubblicata':'Da verificare')}</Row>
 <Row label={tr('Ultimo controllo')}>{u.checked?date(u.checked):'—'}</Row>
 </div>
 {u.latest&&u.available?<div className="column list"><h3>{tr('Aggiornamento disponibile')} · {u.latest.tag}</h3>
 {u.latest.preview&&<p className="callout">{tr('Anteprima senza firma digitale. Verifica il codice SHA-256 prima di installarla.')}</p>}
 {u.latest.notes&&<p className="release-text">{u.latest.notes}</p>}
 <Button disabled={paused} primary onClick={()=>api('update.open',{version:u.latest?.version,consent:true})}>{tr('Apri versione su GitHub')} <ArrowUpRight size={17}/></Button></div>:u.latest&&!u.stale?<p>{tr('Hai già la versione più recente.')}</p>:null}
 <p className="muted">{details}</p>
 <label className="check"><input aria-label={tr('Controlla all’avvio')} type="checkbox" checked={u.auto} onChange={e=>{if(e.currentTarget.checked)confirmAction(tr('Controlla all’avvio'),details,tr('Attiva'),()=>enable(true));else void enable(false).catch(e=>setError(String(e)))}}/>{tr('Controlla all’avvio')} · {tr('Al massimo una volta al giorno')}</label>
 {paused&&<small>{tr('Solo locale o arresto globale attivo')}</small>}
 {!error && u.stale && !busy && <p role="status" className="muted">{tr('Ultimo tentativo senza esito. Puoi riprovare adesso o attendere il prossimo controllo.')}</p>}
 {error&&<p role="alert" className="callout">{tr(error)}</p>}
 <div className="inline wrap"><Button disabled={paused||busy} primary onClick={check}><RefreshCw size={17}/>{tr('Controlla adesso')}</Button><small>github.com/edencarbon/eden-carbon</small></div>
 </section>
}
export function ReleaseNotice(){
 const s=useStateData(),u=s.update,v=route.use().view
 if(!s.intro||!u.available||!u.latest||u.dismissed||v==='settings'||v==='nodes'||s.profile.offline)return null
 return <div className="pausebanner update-notice" role="status"><span>{tr(u.latest.preview?'Anteprima disponibile':'Aggiornamento disponibile')} · EDEN Carbon {u.latest.version}</span><div className="inline"><Button onClick={()=>go('settings','updates')}>{tr('Dettagli')}<ArrowRight size={16}/></Button><Button className="icon" label={tr('Nascondi questo aggiornamento')} onClick={()=>change('update.dismiss',{version:u.latest?.version})}><X size={16}/></Button></div></div>
}

import {useCallback,useEffect,useRef,useState} from 'react'
import {ArrowRight,Check,Download,RefreshCw,ShieldCheck,Square} from 'lucide-react'
import {api,confirmAction,date,fail,go,notify,useStateData} from './client'
import {tr} from './i18n'
import {Button,PageHead,Row} from './ui'
import {InstallBar,PackageGroup,useInventory} from './Packages'
import {packageState} from './package-state'
import {nocaControls,validModelId,type BasaltOffer,type NocaStatus} from './noca-state'
import {useManaged} from './managed/useManaged'
import {BasaltBridge} from './noca/BasaltBridge'
import {missingEnvironment,reviewError} from './noca/useReview'
import {ModelChecks} from './noca/ModelChecks'
import {Planning} from './noca/Planning'
import {Overview,OverviewLinks} from './noca/Overview'
export default function Noca(){
 const s=useStateData(),status=useInventory(),inv=status.inv
 const managed=useManaged(s.managedInstalled===true)
 const [connecting,linking]=useState(false),[inference,working]=useState(false)
 const [uncertain,caution]=useState(false)
 const scope=JSON.stringify([s.profile.id,s.project,s.chat,s.profile.locale])
 const [state,set]=useState<NocaStatus>(),[err,error]=useState(''),[busy,run]=useState(false)
 const [stale,warn]=useState(''),request=useRef(0)
 const [port,P]=useState('8081'),[planning,L]=useState(''),[general,G]=useState('')
 const initializedProfile=useRef<string|undefined>(undefined)
 const load=useCallback(async()=>{
    const ticket=++request.current
    try {
       const r=await api<NocaStatus>('noca.status')
       if(ticket!==request.current)return
       set(r);warn('');caution(false)
       if(initializedProfile.current!==s.profile.id&&!r.live?.basalt){initializedProfile.current=s.profile.id;P(String(r.record.port||8081));L(r.record.planning||'');G(r.record.general||'')}
    }catch(e){if(ticket===request.current)warn(String(e))}
 },[s.profile.id])
 useEffect(()=>{void load();return()=>{request.current++}},[load,inv?.stage,s.stopped,s.profile.offline,scope])
 useEffect(()=>{
    if(!state?.owned||busy)return
    const timer=window.setInterval(()=>{if(!document.hidden)void load()},8000)
    return()=>window.clearInterval(timer)
 },[state?.owned,busy,load])
 const start=async(action:string,params:Record<string,unknown>)=>{
    error('');run(true)
    try{
       const op=api<{forced?:boolean}|null>('noca.'+action,{...params,consent:true})
       status.load().catch(fail)
       const result=await op
       if(action==='stop'&&result?.forced)notify('Sospensione NOCA non confermata.',true)
       else notify(action==='windows'?'Richiesta inviata a Windows':'Operazione completata')
    }catch(e){error(String(e));fail(e)}finally{run(false);await load().catch(fail);await status.load().catch(fail)}
 }
 const connect=async(offer:BasaltOffer)=>{
    error('');linking(true)
    try{
       const reply=await api<Pick<BasaltOffer,'model'|'port'|'borrow'>>('noca.basalt.connect',{
         project:s.project,chat:s.chat,ticket:offer.ticket,consent:true,borrow:offer.borrow
       })
       if(reply?.model!==offer.model||reply.port!==offer.port||reply.borrow!==offer.borrow)
         error('Aggiorna lo stato di NOCA prima di riprovare.')
    }catch(e){
       void api('noca.basalt.cancel',{project:s.project,chat:s.chat,ticket:offer.ticket}).catch(()=>{})
       error(reviewError(e))
    }
    finally{caution(true);await load();linking(false);await status.load().catch(fail)}
 }
 const confirm=(action:string,title:string,details:string,params:Record<string,unknown>={})=>confirmAction(tr(title),tr(details),tr('Continua'),()=>{void start(action,params)})
 const complete=inv&&packageState(inv,'noca',s.transfers)?.complete
 const messages={platform:'Attiva Piattaforma macchina virtuale per tutto il PC. Windows chiederà il permesso di amministratore. Riavvia quando vuoi.',wsl:'Installa WSL da Microsoft per tutto il PC. La distribuzione Linux verrà creata separatamente.',features:'Apri le funzionalità di Windows per controllare i prerequisiti.'}
 const windows=(feature:keyof typeof messages)=>confirm('windows','Prerequisiti Windows',messages[feature],{feature})
 const refresh=async()=>{error('');await load();await status.load();await managed.read()}
 const heading=<PageHead title="NVIDIA NOCA"><Button onClick={()=>go('components')}>{tr('Componenti')}</Button><Button label={tr('Aggiorna')} className="icon" onClick={refresh}><RefreshCw size={17}/></Button></PageHead>
 if(!state)return <>{heading}<p role={stale?'alert':'status'}>{tr(stale||'Verifica in corso')}</p><OverviewLinks/></>
 const {host:h,record:r}=state,lock=busy||connecting||inference||!!inv?.stage,offline=s.profile.offline||s.stopped
 const c=nocaControls(state,port,planning,general)
 const {params,validPort,ready}=c
 const block=lock||offline||!h.ready||h.pending||!!stale||c.moving||c.needsStop
 const unavailable=block||s.paused||!c.canTestModels||!!state.live?.testing
 const testing=!!state.live?.testing
 const otherWork=s.jobs.some(job=>['running','starting','queued'].includes(job.status))
 const stamp=(n:number|undefined,verified:boolean)=>n?<>{verified&&!stale&&<Check size={15} aria-label={tr('Verificato in questa sessione')}/>} {date(n)}</>:tr('Da verificare')
 const yes=(ok:boolean)=>tr(ok?'Rilevato':'Non rilevato')
 const session=stale?'Stato non disponibile':c.needsStop?'Arresto da confermare':c.moving?'Operazione in corso':
    ready?'Sessione WSL aperta':'Ferma'
 const invalidName=[params.planning,params.general].some(text=>!!text&&!validModelId(text))
 const installationDone=h.ready&&!h.pending&&state.registered&&!!r.gateway&&!!r.agent
 // Never probe another profile from here. Only the native connection, after
 // separate consent, can confirm that the standard environment exists.
 const mayBorrow=s.personalProfile===true&&!s.restored&&!state.registered&&h.ready&&!h.pending&&err!==missingEnvironment
 const showBridge=c.managed||connecting||s.managedInstalled&&(state.registered&&!!r.gateway||mayBorrow)
 const stop=(state.owned||connecting||uncertain)&&<Button data-noca="stop" disabled={busy||c.phase==='stopping'} onClick={()=>confirm('stop','Ferma NOCA','Arresta soltanto la distribuzione EDEN e i suoi processi. I dati restano disponibili al prossimo avvio.')}><Square size={16}/>{tr('Ferma NOCA')}</Button>
 return <>{heading}
 {!inference&&!connecting&&<InstallBar status={status}/>}
 {stale&&<div className="noca-warning" role="alert">{tr(stale)}</div>}
 {err&&<div className="noca-warning" role="alert">{tr(err)}</div>}
 {c.needsStop&&<p className="noca-warning" role="alert">{tr('Ferma la sessione NOCA prima di riavviare.')}</p>}
 {c.phase==='forced'&&<p className="noca-warning" role="status">{tr('Sospensione NOCA non confermata.')}</p>}
 <Overview state={state} controls={c} service={managed} complete={!!complete} stale={!!stale}
  busy={busy||!!inv?.stage} connecting={connecting} inference={inference} uncertain={uncertain} session={session}
  stop={stop} refresh={refresh} mayBorrow={mayBorrow}/>
 <div className="noca-grid">
 <div>
 {c.bridge&&c.linked&&c.canTestModels&&!stale&&!offline&&<Planning
   key={JSON.stringify([scope,c.bridge.model,c.bridge.port,c.bridge.borrow,r.routes])}
   bridge={c.bridge} enabled={!unavailable} otherWork={otherWork} onBusy={working} refresh={load}/>}
 {showBridge&&<BasaltBridge
   key={JSON.stringify([scope,managed.status?.model,managed.status?.port])}
   service={managed} owned={state.owned} bridge={c.bridge} connected={c.linked&&ready&&!stale}
   connecting={connecting} blocked={!!block||s.paused||testing} onConnect={connect}
   mayBorrow={mayBorrow} onMissing={error}/>}
 <details className="noca-installation" open={!installationDone||!!stale||!!err||c.needsStop||ready&&!c.managed&&!c.agent}>
 <summary>{tr('Installazione e manutenzione')}<small>{tr(installationDone?'Ambiente installato':'Da configurare')}</small></summary>
 <div>
 <section className="panel column" data-step="host" tabIndex={-1}><h2><span>01</span>{tr('Verifica Windows')}</h2>
 <p className="muted">{tr('NOCA usa Linux in WSL2. La chat locale e gli agenti EDEN funzionano anche senza NOCA.')}</p>
 <div className="rows"><Row label="WSL">{yes(h.wsl)}</Row><Row label={tr('Piattaforma macchina virtuale')}>{h.pending&&!h.compute?tr('Riavvio in attesa'):yes(h.compute)}</Row>
 <Row label={tr('Hypervisor Windows')}>{yes(h.hypervisor)}</Row><Row label="Ubuntu · EDEN">{tr(state.registered?'Registrata':s.managedInstalled?'Assente nel profilo':'Da installare')}</Row></div>
 {h.pending?<div className="noca-warning" data-pending="true">{tr('Windows ha un riavvio in sospeso. Salva il lavoro, riavvia quando vuoi e riapri questa pagina. I file scaricati verranno conservati.')}</div>:!h.ready&&<div className="inline wrap">
 {!h.compute&&<Button disabled={lock||offline} onClick={()=>windows('platform')}>{tr('Abilita virtualizzazione')}</Button>}
 {!h.wsl&&h.file&&<Button disabled={lock||offline} onClick={()=>windows('wsl')}>{tr('Installa WSL')}</Button>}
 <Button disabled={lock||offline} onClick={()=>windows('features')}>{tr('Funzionalità Windows')}</Button>
 {!h.hypervisor&&<small>{tr('Verifica che la virtualizzazione sia attiva nel firmware del PC.')}</small>}</div>}
 </section>
 <section className="panel column" data-step="setup" tabIndex={-1}><h2><span>02</span>{tr('Ambiente dedicato')}</h2>
 <p className="muted">{tr('Ubuntu, NVIDIA NOCA e Cosign per una distribuzione WSL2 riservata a EDEN.')}</p>
 {r.gateway&&<div className="inline spread wrap"><span className="inline"><Check size={18}/>{tr('Ambiente installato')}</span>
 {c.canStart&&<Button primary disabled={block} onClick={()=>confirm('start','Avvia NOCA','Riattiva i servizi Linux e il gateway OpenShell. Il gateway può verificare e scaricare i propri componenti.')}>{tr('Avvia NOCA')}</Button>}
 </div>}
 {!c.managed&&!connecting&&<details className="noca-install" open={!r.gateway}><summary>{tr(r.gateway?'Pacchetti e riparazione':'Pacchetti necessari')}</summary>
 <div className="column">
 <PackageGroup code="noca" compact status={status}/>
 <p className="muted noca-divider">{tr('Il launcher configura Docker Engine, systemd, D-Bus, il portachiavi Linux e OpenShell. Richiede Internet e diversi GB. Docker Desktop e i driver restano invariati.')}</p>
 <div className="inline wrap">
 <Button primary={!r.gateway} disabled={block||!complete} onClick={()=>confirm('setup','Configura NOCA','Crea o ripara la distribuzione WSL2 dedicata. Installa le dipendenze dai repository Ubuntu, scarica OpenShell e avvia i servizi Linux. I dischi Windows restano esclusi.')}>{tr(r.gateway?'Ripara ambiente':'Configura NOCA')}<ArrowRight size={17}/></Button>
 </div></div></details>}</section>
 <section className="panel column" data-step="agent" tabIndex={-1}><h2><span>03</span>{tr('Agente isolato')}</h2><p className="muted">{tr(r.agent?
    ready||state.owned?c.agent&&!stale?'Verificato in questa sessione':'Verifica l’agente in questa sessione.':
    'Agente installato. Avvia NOCA per riattivare lo spazio di lavoro.':
    'Scarica da GHCR l’immagine ufficiale NVIDIA. La verifica della firma è obbligatoria. Servono diversi GB e il registro può richiedere accesso.')}</p>
 <small>ghcr.io/nvidia/noca · SHA-256 {state.image}…</small>
 <div className="inline wrap"><Button disabled={block||!ready||c.managed||testing} onClick={()=>confirm('agent',r.agent?'Verifica agente':'Scarica agente','Scarica e verifica l’immagine NVIDIA. Crea un ambiente isolato senza collegare un desktop o avviare attività.',{imageConsent:true})}>{r.agent?<ShieldCheck size={17}/>:<Download size={17}/>}{tr(r.agent?'Verifica agente':'Scarica agente')}</Button></div></section>
 </div></details>
 </div>
 <div>
 <details className="noca-installation" open={c.managed||ready||inference||testing||!!err}>
 <summary>{tr(c.managed?'Prove facoltative':'Configurazione manuale Linux')}</summary>
 <div>
 <section className="panel column" data-step="routes"><h2>{tr(c.managed?'Modelli collegati':'Modelli in Linux')}</h2>
 {c.managed?<p className="muted">{tr('I due ruoli usano Basalt. Ferma NOCA per tornare alla configurazione manuale.')}</p>:<>
 <p className="muted">{tr('Usa un servizio locale compatibile con Chat Completions raggiungibile da Ubuntu. Entrambi i modelli devono supportare gli strumenti. Il modello generale deve anche leggere immagini.')}</p>
 <label>{tr('Porta locale')} · 127.0.0.1<input disabled={lock||testing} type="number" min={1024} max={65535} value={port} onChange={e=>P(e.target.value)}/></label>
 {!validPort&&<small role="alert">{tr('Scegli una porta da 1024 a 65535. Le porte 8080 e 8090 sono riservate.')}</small>}
 <label>noca/planning<input disabled={lock||testing} maxLength={160} placeholder={tr('ID modello')} value={planning} onChange={e=>L(e.target.value)}/></label>
 <label>noca/general<input disabled={lock||testing} maxLength={160} placeholder={tr('ID modello')} value={general} onChange={e=>G(e.target.value)}/></label>
 {invalidName&&<small role="alert">{tr('Usa lettere ASCII o cifre. Dopo il primo carattere sono ammessi anche . _ : / - tranne la sequenza «..».')}</small>}
 {ready&&!stale&&(!c.applied||!c.same)&&<small role="status">{tr(c.applied?'Salva prima la configurazione dei modelli':'Salva e avvia il router per questa sessione.')}</small>}
 <div className="inline wrap"><Button primary disabled={block||testing||!c.canApply} onClick={()=>confirmAction(
    tr('Salva e avvia router'),
    tr('Salva i due nomi e la porta nel profilo Linux. Il router NOCA usa la porta 8090. Nessuna chiave o conversazione verrà trasferita.')+
       ' 127.0.0.1:'+params.port+' · noca/planning → '+params.planning+' · noca/general → '+params.general,
    tr('Continua'),()=>{void start('routes',params)})}>{tr('Salva e avvia router')}</Button>
 <Button disabled={block||testing||!c.canCheckNames} onClick={()=>start('models',params)}>{tr('Verifica nomi')}</Button></div>
 </>}
 <ModelChecks key={JSON.stringify([scope,params,c.phase,c.bridge?.port,c.bridge?.borrow,r.routes,r.models,c.canTestModels,!!stale,offline])}
   route={params} bridge={c.bridge} checked={c.canTestModels&&!stale} enabled={!unavailable} otherWork={otherWork} testing={testing}
   refresh={load} onBusy={working} report={c.canTestModels&&!stale ? state.live?.capabilities : undefined}/>
 </section>
 </div></details>
 <section className="panel column" data-step="status">
 <div className="inline spread wrap"><h2>{tr('Ultimi controlli')}</h2>
 <Button disabled={block||testing||!c.canProbe} onClick={()=>start('probe',params)}><ShieldCheck size={17}/>{tr('Verifica collegamento')}</Button>
 </div>
 <small>{tr(c.canProbe?'Il controllo usa una risposta fissa e non invia l’obiettivo.':'Verifica l’agente e il router in questa sessione per provare il collegamento.')}</small>
 <details className="noca-log">
 <summary>{tr('Date e versioni')}</summary>
 <small>NOCA {state.version} · OpenShell 0.1.4 · Linux x64</small>
 <div className="rows">
 <Row label="Docker · OpenShell">{stamp(r.gateway,ready)}</Row>
 <Row label="eden-carbon">{stamp(r.agent,c.agent)}</Row>
 <Row label={tr('Instradamento')}>{stamp(r.routes,c.applied)}</Row>
 <Row label={tr('Modelli dichiarati')}>{stamp(r.models,c.canTestModels)}</Row>
 <Row label={tr('Collegamento agente')}>{stamp(r.probe,c.connectionChecked&&c.same)}</Row>
 </div>
 <p className="muted">{tr('Le date mostrano gli ultimi successi. Il segno di spunta indica una verifica in questa sessione. Il collegamento usa una risposta fissa.')}</p>
 </details></section>
 </div></div></>
}

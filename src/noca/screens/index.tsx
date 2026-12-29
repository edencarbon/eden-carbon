import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Download, Eye, EyeOff, Monitor, Play, RefreshCw, Square } from 'lucide-react'
import { go, useStateData } from '../../client'
import { tr } from '../../i18n'
import { Button, Dialog } from '../../ui'
import { SetupAction } from '../../setup/SetupAction'
import { DockerDesktopHelp } from '../DockerDesktopHelp'
import { useLaunch } from './useLaunch'
import { isSlot, slots, valid, type Scope } from './protocol'
import { useDesktops, type Job } from './useDesktops'
import { Console } from './Console'
import './style.css'

type Selection = (slot?:number)=>void
type Props = {active:boolean; selected?:number; onSelection?:Selection}
type Desk = ReturnType<typeof useDesktops>

export function VirtualScreens({selected,active,onSelection}:Props) {
  return <Scoped selected={isSlot(selected)?selected:undefined} active={active} location="noca" onSelection={onSelection}/>
}
export function VirtualSetup({disabled=false}:{disabled?:boolean}={}) {
  return <Scoped active={!disabled} location="components"/>
}
function Scoped({selected,active,location,onSelection}:Props & {location:Scope['location']}) {
  const {profile,project,chat,paused,stopped}=useStateData()
  const scope={profile:profile.id,project,chat,location}
  const blocked=profile.offline?'offline':paused||stopped?'paused':undefined
  const key=JSON.stringify([scope,profile.locale,blocked,active,selected])
  return <Deck key={key} scope={scope} active={active} blocked={blocked} selected={selected} onSelection={onSelection}/>
}
function explanation() {
  return tr('Otto desktop Linux temporanei in contenitori Docker. Condividono il kernel WSL e non accedono alla rete o ai file Windows. Sono separati dagli agenti NVIDIA e dalle VM esterne.')
}
function download() {
  return tr('EDEN scarica da Docker e Ubuntu i file per una sola immagine condivisa. La dimensione varia. Lascia circa 3 GB liberi su disco.')
}
function limits() {
  return tr('Ogni desktop può usare fino a 384 MiB di RAM e un quarto di CPU logica. Per otto desktop considera 3 GiB di RAM oltre ai servizi WSL.')
}
function dataLoss() {
  return tr('Fermando un desktop o la sessione NOCA perdi i dati temporanei del desktop.')
}
function label(job:Job) {
  if(job.action==='prepare')return tr('Prepara i desktop')
  if(job.action==='stopAll')return tr('Ferma tutti i desktop')
  if(job.action==='stop')return tr('Ferma desktop {n}',{n:job.slots[0]})
  if(job.slots.length===1)return tr('Avvia desktop {n}',{n:job.slots[0]})
  return tr('Avvia tutti i desktop')
}
function Review({desk,job}:{desk:Desk; job:Job}) {
  return <Dialog title={label(job)} onClose={desk.cancel} footer={<>
    <Button data-focus data-virtual="cancel" onClick={desk.cancel}>{tr('Annulla')}</Button>
    <Button data-virtual="confirm" primary onClick={()=>void desk.accept()}>{label(job)}</Button>
  </>}>
    {job.action==='prepare'?<><p>{download()}</p><p>{explanation()}</p></>:<>
      <p>{tr('Desktop interessati · {list}',{list:job.slots.join(', ')})}</p>
      {job.action==='start'&&<>
        <p>{limits()}</p>
        {job.slots.length>1&&<p>{tr('EDEN li avvia uno alla volta. Se le risorse non bastano, quelli già avviati restano attivi.')}</p>}
      </>}
      <p><strong>{dataLoss()}</strong></p>
    </>}
  </Dialog>
}

function Deck({scope,active,selected,blocked,onSelection}:Props & {scope:Scope;blocked?:'paused'|'offline'}) {
  const setup=scope.location==='components'
  const desk=useDesktops(scope,!setup&&active&&!blocked)
  const [slot,choose]=useState(selected)
  const [image,include]=useState(false)
  const launch=useLaunch(slot,()=>scope.location==='noca'&&valid(scope))
  const pending=launch.pending?.profile===scope.profile
  const {status,work,loading,locked,problem}=desk
  const unavailable=!active||status&&!status.available
  const running=status?.running??[]
  const ready=!blocked&&!unavailable&&status?.installed
  const startHere=!setup&&active&&status&&!status.busy&&(!status.available||!status.installed)
  // The header can return to the selected number after setup. It must not
  // carry the launch choice, a preview, or permission to send input.
  const wall=ready&&!setup&&!pending
  useLayoutEffect(()=>{
    if(!wall)onSelection?.(slot)
  },[wall,onSelection,slot])
  const prepare=<div className="nvs-toolbar">
    <p>{download()}</p>
    <Button primary data-virtual="prepare" disabled={locked} onClick={()=>desk.request('prepare')}>
      <Download size={17}/>{tr('Prepara i desktop')}</Button>
  </div>
  return <section className={'nvs'+(setup?' nvs-setup':'')} data-virtual={setup?'setup':'deck'}>
    <div className="nvs-toolbar">
      <h2><Monitor size={21}/>{tr('Desktop Linux temporanei')}</h2>
      {!blocked&&active&&!pending&&!locked&&status&&<span className="nvs-count nvs-readiness" data-virtual="readiness" role="status">
        {!status.available?tr('Sessione NOCA non attiva'):!status.installed?tr('Desktop da preparare'):
          <>{tr('Desktop preparati')} · {tr('{n} di 8 attivi',{n:running.length})}</>}
      </span>}
      {!setup&&<span className="nvs-count nvs-manual">{tr('Controllo manuale · Nessun agente collegato')}</span>}
      {!blocked&&active&&!pending&&(!setup||status)&&<Button label={tr('Aggiorna')} className="icon"
        data-virtual="refresh" disabled={loading||!!work} onClick={()=>desk.refresh()}><RefreshCw size={17}/></Button>}
    </div>
    {ready&&!setup?<details className="nvs-info">
      <summary>{tr('Ambiente e risorse')}</summary>
      <p>{explanation()}</p>
      <p>{limits()}</p>
    </details>:<p>{explanation()}</p>}
    {blocked==='offline'?<div className="nvs-toolbar">
      <p>{tr('Per avviare NOCA, disattiva Solo locale in Impostazioni.')}</p>
      <Button onClick={()=>go('settings','network')}>{tr('Impostazioni')}<ArrowRight size={16}/></Button>
    </div>:blocked==='paused'?<p>{tr('Riprendi EDEN prima di usare i desktop Linux.')}</p>:
      !setup&&pending?<p role="status">{tr('Operazione in corso')}</p>:
      startHere?<div className="nvs-first">
        {!locked&&<small>{tr('La griglia degli 8 desktop Linux è disponibile dopo la preparazione. Per le finestre di Windows scegli «{pc}».',{pc:tr('Questo PC')})}</small>}
        <label className="nvs-target">
          <span>{tr('Desktop da avviare dopo la preparazione')}</span>
          <select data-virtual="target" disabled={locked} value={slot??''}
            onChange={event=>{const n=Number(event.currentTarget.value);choose(isSlot(n)?n:undefined)}}>
            <option value="">{tr('Nessun avvio')}</option>
            {slots.map(n=><option key={n} value={n}>{tr('Desktop Linux {n}',{n})}</option>)}
          </select>
        </label>
        {slot?<SetupAction key={'launch-'+slot} code="noca" options={{desktops:true,agent:false,launch:slot}}
          onBegin={launch.authorize} mayLaunch={launch.mayLaunch} disabled={locked} onComplete={()=>desk.refresh()}/>:
        unavailable?<><label className="nvs-image">
          <input type="checkbox" data-virtual="include" checked={image} disabled={locked}
            onChange={event=>include(event.currentTarget.checked)}/>
          <span>{tr('Prepara i desktop Linux')}<small>{download()}</small></span>
        </label>
          <SetupAction code="noca" options={{desktops:image,agent:false}} disabled={locked} onComplete={()=>desk.refresh()}/>
        </>:prepare}
      </div>:
      unavailable?<div className="nvs-toolbar"><p>{tr(!active?
        'Controlla i requisiti di Windows e lo stato di NOCA prima di aprire i desktop.':
        'Avvia la sessione WSL di NOCA per accedere ai desktop.')}</p>
        <Button data-virtual="setup-noca" onClick={()=>go('noca')}>{tr('Configurazione NOCA')}<ArrowRight size={16}/></Button></div>:
      !status?<>{setup&&<Button data-virtual="check" disabled={locked} onClick={()=>desk.refresh()}>{tr('Verifica disponibilità')}</Button>}</>:
      !status.installed?prepare:null}
    {problem&&<p role="alert">{tr(problem)}</p>}
    {locked&&<p role="status">{loading?tr('Verifica in corso'):work?.action==='start'?
      tr('Avvio del desktop {n}…',{n:work.slots[0]}):work?.action==='prepare'?
      tr('Preparazione dei desktop in corso…'):tr('Operazione in corso')}</p>}
    {wall&&<Wall desk={desk} selected={slot} running={running} onSelection={onSelection}/>}
    {!blocked&&!pending&&(unavailable||problem&&!ready)&&<DockerDesktopHelp/>}
    {desk.review&&<Review desk={desk} job={desk.review}/>}
  </section>
}

function Wall({desk,running,selected,onSelection}:{desk:Desk; running:number[]; selected?:number; onSelection?:Selection}) {
  const [detail,choose]=useState(selected)
  const root=useRef<HTMLDivElement>(null)
  const previous=useRef<number|undefined>(undefined)
  const {locked,request,feed}=desk
  const missing=slots.filter(n=>!running.includes(n))
  const viewing=feed.viewing.length>0
  useLayoutEffect(()=>onSelection?.(detail),[detail,onSelection])
  const failed=()=>{
    feed.clear()
    desk.warn('Anteprima interrotta. Aggiorna lo stato dei desktop e riprova.')
  }
  useLayoutEffect(()=>{
    const slot=previous.current
    if(!slot||document.hidden||document.querySelector('dialog[open]'))return
    const tile=root.current?.querySelector<HTMLElement>('article[data-slot="'+slot+'"]')
    const target=detail?root.current?.querySelector<HTMLElement>('[data-virtual="back"]'):
      tile?.querySelector<HTMLElement>('[data-virtual="view"]:enabled,[data-virtual="start"]:enabled')??tile
    if(!target)return
    target.focus({preventScroll:true})
    const rect=target.getBoundingClientRect()
    const header=document.querySelector('.topbar')?.getBoundingClientRect().bottom??0
    if(rect.top<Math.max(0,header)||rect.bottom>window.innerHeight)
      target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
  },[detail])
  function view(n:number) {
    previous.current=n
    choose(n)
    void feed.view([n],false)
  }
  function stop(n:number) {
    return <Button data-virtual="stop" label={tr('Ferma desktop {n}',{n})} className={detail?'':'icon'}
      disabled={locked} onClick={()=>request('stop',[n])}><Square size={15}/>{detail&&tr('Ferma desktop {n}',{n})}</Button>
  }
  function action(n:number) {
    return running.includes(n)?<Button data-virtual="view" disabled={locked} onClick={()=>view(n)}>
      <Eye size={16}/>{tr('Mostra desktop {n}',{n})}</Button>:
      <Button data-virtual="start" disabled={locked} onClick={()=>request('start',[n])}>
        <Play size={16}/>{tr('Avvia desktop {n}',{n})}</Button>
  }
  const hide=<Button data-virtual="hide" onClick={()=>feed.clear()}>
    <EyeOff size={16}/>{tr('Nascondi anteprime')}</Button>
  return <div ref={root} className="nvs-wall">
    {detail?<div className="nvs-detail" data-slot={detail}>
      <div className="nvs-toolbar">
        <Button data-virtual="back" onClick={()=>{feed.clear();previous.current=detail;choose(undefined)}}>
          <ArrowLeft size={16}/>{tr('Tutti i desktop')}</Button>
        <h3>{tr('Desktop Linux {n}',{n:detail})}</h3>
        {viewing?hide:action(detail)}
        {running.includes(detail)&&stop(detail)}
      </div>
      {feed.images[detail]?<Console slot={detail} image={feed.images[detail]} requestControl={feed.arm} send={feed.send} failed={failed}/>:
        <div className="nvs-rest"><Monitor size={32}/><p role="status">{viewing?tr('Caricamento anteprima…'):
          tr('Avvio, visualizzazione e controllo richiedono tre scelte separate.')}</p></div>}
    </div>:<>
      <div className="nvs-overview">
      <div className="nvs-toolbar">
        {viewing?hide:<Button data-virtual="preview" disabled={locked||!running.length} primary={!!running.length}
          onClick={()=>void feed.view(running,true)}><Eye size={17}/>{tr('Mostra anteprime')}</Button>}
        <Button data-virtual="start-all" primary={!running.length} disabled={locked||!missing.length}
          onClick={()=>request('start',missing)}><Play size={16}/>{tr('Avvia tutti i desktop')}</Button>
        <Button data-virtual="stop-all" disabled={locked||!running.length}
          onClick={()=>request('stopAll',running)}><Square size={16}/>{tr('Ferma tutti i desktop')}</Button>
      </div>
      <p className="nvs-instructions">{viewing?tr('Le anteprime si aggiornano a turno, circa ogni 8 secondi. Seleziona un desktop per controllarlo.'):
        running.length?tr('Scegli «{previews}» per vedere insieme i desktop attivi, oppure aprine uno dalla griglia.',{previews:tr('Mostra anteprime')}):
        tr('Avvia un desktop e scegli di mostrarlo. Puoi poi attivare mouse e tastiera.')}</p>
      </div>
      <div className="nvs-tiles">
        {slots.map(n=>{
          const live=running.includes(n),image=feed.images[n]
          return <article className="nvs-tile" key={n} data-slot={n} data-running={live}
            tabIndex={-1} aria-label={tr('Desktop Linux {n}',{n})}>
            <header><h3>{tr('Desktop Linux {n}',{n})}</h3>
              <span>{tr(live?'In esecuzione':'Disattivato')}</span></header>
            <button type="button" className="nvs-tile-screen" disabled={locked||!live} tabIndex={-1}
              aria-label={tr('Mostra desktop {n}',{n})} onClick={()=>view(n)} onContextMenu={e=>e.preventDefault()}>
              {image?<img src={image.url} alt="" draggable={false} onError={failed}/>:
                viewing&&live?<span>{tr('Caricamento anteprima…')}</span>:live?<EyeOff size={25}/>:<Monitor size={25}/>}
            </button>
            <div className="nvs-tile-actions">{action(n)}{live&&stop(n)}</div>
          </article>
        })}
      </div>
    </>}
    <p className="nvs-foot">{dataLoss()}</p>
  </div>
}

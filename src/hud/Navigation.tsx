import {useEffect, useEffectEvent, useLayoutEffect, useRef, useState} from 'react'
import {AlertTriangle, ChevronRight, CircleHelp, Download, Feather, Layers, Menu, PanelLeftOpen, Pause, Play, Search, Square} from 'lucide-react'
import {Button, Dialog, Mark} from '../ui'
import {Avatar} from '../Dialogs'
import {change, current, go, modal, open, route, useStateData} from '../client'
import {tr, userLabel} from '../i18n'
import {pages,toolsDirectoryEvent} from '../registry'
import {WindowButtons} from '../WindowButtons'
import {ModeSwitch} from '../ModeSwitch'
import {ViewControls} from '../ViewControls'
import {downloadStatus} from '../DownloadsHistory'
import {SetupProgress} from '../setup/SetupAction'
import type {View} from '../types'
import {Directory} from './Directory'
import type {PreferenceTarget} from '../command-phrases'
import {usePanelPreference} from './panelPreferences'

const workspace:View[]=['home','chat','spaces','studio','automations','agents']
const local:View[]=['hub','components','noca']
const direct=new Set<View>([...workspace,...local,'downloads','settings'])
type Layout='expanded'|'icons'|'drawer'
// One workspace, one explicit choice. Zoom and chat focus can temporarily
// switch to an overlay, but do not change the stored desktop layout.
export function useNavigation(profile:string, focus=false){
  const [width,resize]=useState(innerWidth)
  const [expanded,togglePanel]=usePanelPreference('rail',profile)
  useEffect(()=>{
    const update=()=>resize(window.innerWidth)
    window.addEventListener('resize',update)
    window.addEventListener('viewzoom',update)
    return()=>{window.removeEventListener('resize',update);window.removeEventListener('viewzoom',update)}
  },[])
  const overlay=focus||width<1110
  const layout:Layout=focus||width<820?'drawer':overlay||!expanded?'icons':'expanded'
  function toggle(){if(!overlay)togglePanel()}
  return {layout,overlay,toggle,expanded}
}

function QueueButtons({show}:{show:boolean}){
  const s=useStateData()
  if(!show)return null
  return <div className="hud-queue">
    <Button className="plain" label={s.paused?tr('Riattiva coda'):tr('Pausa globale')}
      onClick={()=>change('global',{action:s.paused?'resume':'pause'})}>
      {s.paused?<Play size={15}/>:<Pause size={15}/>}
    </Button>
    <Button className="plain" label={tr('Arresta tutto')} onClick={()=>change('global',{action:'stop'},'Arresto globale attivo')}>
      <Square size={14}/>
    </Button>
  </div>
}

type RailProps={view:View;compact:boolean;drawer?:boolean;tools:()=>void;hide:()=>void;select:(v:View)=>void}
function Rail({view,compact,drawer,tools,hide,select}:RailProps){
  const s=useStateData()
  const rail=useRef<HTMLElement>(null)
  const previous=useRef<HTMLButtonElement|null>(null)
  useLayoutEffect(()=>{
    // Both destinations live in the same rail. Only move the marker, never
    // a button, and keep long jumps near the destination in a tall window.
    const node=rail.current
    if(!node||drawer)return
    const from=previous.current
    const to=node.querySelector<HTMLButtonElement>('.hud-link:is([aria-current=page],[data-selected=true])')
    previous.current=to
    if(!from||!to||from===to||!node.contains(from)||document.documentElement.dataset.motion!=='on')return
    const start=from.getBoundingClientRect(),end=to.getBoundingClientRect(),bounds=node.getBoundingClientRect()
    if(start.bottom<=bounds.top||start.top>=bounds.bottom||end.bottom<=bounds.top||end.top>=bounds.bottom)return
    to.style.setProperty('--hud-marker-y',Math.max(-64,Math.min(64,start.top-end.top))+'px')
    return ()=>{to.style.removeProperty('--hud-marker-y')}
  },[view,drawer])
  useLayoutEffect(()=>{
    // At 820 px the persistent navigation becomes a menu. If zoom removes
    // the focused link, leave keyboard users at the button that reopens it.
    const node=rail.current
    return ()=>{
      if(drawer||!node||!node.contains(document.activeElement))return
      requestAnimationFrame(()=>{
        if(node.isConnected||!document.hasFocus()||document.activeElement!==document.body||
          document.querySelector('dialog[open]'))return
        document.querySelector<HTMLButtonElement>('[data-hud-toggle]')?.focus({preventScroll:true})
      })
    }
  },[drawer])
  const {active,failed,paused}=downloadStatus(s.transfers)
  const attention=failed||active||paused
  const status=failed?tr('Download da controllare · {n}',{n:failed}):
    active?tr('Download in corso · {n}',{n:active}):paused?tr('Download in pausa · {n}',{n:paused}):
    tr(s.transfers.some(t=>t.historyEntry!==null)?'Cronologia download':'Apri download')
  const profile=s.restored?tr('Copia ripristinata'):s.personalProfile?tr('Profilo personale'):tr('Profilo standard')
  const name=userLabel(s.profile.name)
  const extra=!direct.has(view)
  const profileIdentity=profile+' · '+name
  const sectionName=extra?tr(pages[view][0]):tr('Strumenti')
  function item(id:View){
    const [label,Icon]=pages[id]
    const transfer=id==='downloads'
    const title=transfer?status:tr(label)
    return <Button key={id} className="plain hud-link" label={title} data-view={id}
      data-transfer-status={transfer?'':undefined} aria-current={id===view?'page':undefined}
      onClick={()=>select(id)}>
      {transfer?(failed?<AlertTriangle size={18}/>:paused&&!active?<Pause size={18}/>:<Download size={18}/>):<Icon size={18} aria-hidden/>}
      <span>{tr(label)}</span>
      {transfer&&!!attention&&<b aria-hidden className="hud-badge">{attention>99?'99+':attention}</b>}
    </Button>
  }
  return <nav ref={rail} id={drawer?'hud-drawer-nav':'hud-desktop-nav'} className="hud-rail" aria-label={tr('Sezioni')} data-compact={compact?'true':'false'} data-drawer={drawer?'true':undefined}>
    {drawer&&<ModeSwitch/>}
    <div className="hud-rail-set">{workspace.map(item)}</div>
    <div className="hud-rail-set">{local.map(item)}
      <Button data-hud-tools="" className="plain hud-link" aria-haspopup="dialog"
        label={extra&&compact?tr('Strumenti')+' · '+sectionName:tr('Strumenti')}
        aria-current={extra&&compact?'page':undefined} data-selected={extra||undefined} onClick={tools}>
        <Layers size={18} aria-hidden/><span>{tr('Strumenti')}</span><ChevronRight className="hud-more" size={14} aria-hidden/>
      </Button>
      {extra&&<span className="hud-subview" aria-current={compact?undefined:'page'}
        aria-hidden={compact||undefined} title={sectionName}>{sectionName}</span>}
    </div>
    <div className="hud-rail-set hud-utilities">
      {s.lightLaunch&&<Button className="plain hud-link" data-light-launch="" label={tr('Avvio leggero')}
        hint={tr('Caricamento manuale dei modelli per questa sessione')} onClick={()=>{hide();go('settings','hardware')}}>
        <Feather size={17}/><span>{tr('Avvio leggero')}</span></Button>}
      {item('downloads')}
      {item('settings')}
      {drawer&&<Button className="plain hud-link" label={tr('Guida offline')} onClick={()=>{hide();open('guide',{fromDrawer:true})}}>
        <CircleHelp size={17}/><span>{tr('Guida offline')}</span></Button>}
    </div>
    <Button className="plain hud-profile" label={tr('Profilo')} hint={profileIdentity} aria-haspopup="dialog"
      onClick={()=>open('profile')}>
      <Avatar profile={s.profile}/>
      <span><strong>{name}</strong><small>{profile}</small></span><ChevronRight size={14} aria-hidden/>
    </Button>
  </nav>
}

export function Navigation({view,nav}:{view:View;nav:ReturnType<typeof useNavigation>}){
  const s=useStateData()
  const [surface,setSurface]=useState<'tools'|'drawer'>()
  const opener=useRef<HTMLElement|null>(null)
  const {layout,overlay,toggle}=nav
  const drawer=surface==='drawer'
  const page=route.use()
  const tool=view==='agents'&&page.target==='live'?'live':view
  const hide=()=>setSurface(undefined)
  useLayoutEffect(()=>{setSurface(undefined)},[page,s.profile.id])
  useEffect(()=>{
    function showDirectory(){
      opener.current=document.querySelector<HTMLButtonElement>('[data-hud-tools]')
      setSurface('tools')
    }
    window.addEventListener(toolsDirectoryEvent,showDirectory)
    return ()=>window.removeEventListener(toolsDirectoryEvent,showDirectory)
  },[])
  useLayoutEffect(()=>{
    if(!overlay&&drawer)restore()
  },[overlay,drawer])
  function choose(id:View,preference?:PreferenceTarget){
    hide()
    if(id==='live')go('agents','live')
    else if(id==='downloads'){
      const {active,failed,paused}=downloadStatus(s.transfers)
      const history=!active&&!paused&&s.transfers.some(t=>t.historyEntry!==null)
      go('downloads',failed?'errors':history?'history':undefined)
    }
    else go(id,id==='settings'?preference:undefined)
  }
  function restore(){
    hide()
    const previous=opener.current,origin=route.get(),profile=s.profile.id
    requestAnimationFrame(()=>{
      if(!document.hasFocus()||document.querySelector('dialog[open]')||
         current()?.profile.id!==profile||route.get()!==origin)return
      // The browser may already have restored the field, or the user may
      // have tabbed to another control while the drawer was closing.
      if(document.activeElement!==document.body)return
      if(previous?.isConnected&&!previous.matches(':disabled')){
        previous.focus({preventScroll:true})
        if(document.activeElement===previous)return
      }
      document.querySelector<HTMLButtonElement>('[data-hud-toggle]')?.focus()
    })
  }
  const toggleFromKey=useEffectEvent((e:KeyboardEvent)=>{
    if(!e.ctrlKey||!e.shiftKey||e.altKey||e.metaKey||e.key.toLowerCase()!=='b'||
       e.isComposing||e.defaultPrevented)return
    if(e.target instanceof Element&&e.target.closest('[data-virtual="surface"]'))return
    e.preventDefault()
    if(e.repeat||modal.get().length)return
    const front=document.querySelector('dialog[open][data-front]')
    if(drawer&&front?.querySelector('#hud-drawer-nav')){restore();return}
    if(surface||document.querySelector('dialog[open]'))return
    if(!overlay){toggle();return}
    // In an overlay return to the original field, including a half-written
    // question. Opening the menu with the pointer still returns to its button.
    const owner=document.activeElement
    opener.current=owner instanceof HTMLElement&&owner!==document.body?owner:null
    setSurface('drawer')
  })
  useEffect(()=>{
    const shortcut=(e:KeyboardEvent)=>toggleFromKey(e)
    window.addEventListener('keydown',shortcut)
    return ()=>window.removeEventListener('keydown',shortcut)
  },[])
  function tools(){
    if(!drawer)opener.current=document.activeElement instanceof HTMLButtonElement?document.activeElement:null
    setSurface('tools')
  }
  const compact=layout==='icons'
  const label=overlay?tr('Apri navigazione'):compact?tr('Espandi navigazione'):tr('Riduci navigazione')
  const transport=s.paused||s.transfers.some(t=>['queued','checking','running'].includes(t.state))||
    s.jobs.some(j=>['running','starting','queued'].includes(j.status))||view==='noca'||view==='desktop'
  const local=s.connection?.active?s.connection.engine:s.profile.offline?tr('Solo locale'):tr('Locale')
  const props={view,hide,tools,select:choose}
  return <>
    <header className="topbar hud-titlebar" data-tauri-drag-region data-has-queue={transport||undefined}
      data-rail-folded={!nav.expanded||undefined}>
      <div className="hud-title" data-tauri-drag-region>
        <Button className="plain hud-icon" data-hud-toggle="" label={label}
          aria-keyshortcuts="Control+Shift+b" hint={label+' · '+tr('Ctrl + Maiusc + B')}
          aria-controls={drawer?'hud-drawer-nav':overlay?undefined:'hud-desktop-nav'}
          aria-expanded={overlay?drawer:!compact} aria-haspopup={overlay?'dialog':undefined}
          onClick={e=>{if(overlay){opener.current=e.currentTarget;setSurface('drawer')}else toggle()}}>
          {overlay?<Menu size={19}/>:<PanelLeftOpen size={18} aria-hidden/>}
        </Button>
        <Button className="plain hud-brand" label="EDEN Carbon" onClick={()=>go('home')}>
          <Mark size={23}/><span>EDEN Carbon</span>
        </Button>
      </div>
      <Button className="plain hud-search" onClick={()=>open('palette')} label={tr('Cerca modelli, comandi, chat e progetti')} aria-haspopup="dialog" aria-keyshortcuts="Control+k">
        <Search size={16} aria-hidden/><span>{tr('Cerca in EDEN')}</span><kbd>Ctrl K</kbd>
      </Button>
      <div className="hud-actions" data-tauri-drag-region>
        <Button className="plain hud-source" label={local} hint={s.profile.offline&&!s.connection?.active?tr('Solo locale'):tr('Connessioni')} onClick={()=>s.connection?.active?go('connections'):s.profile.offline?open('profile'):go('connections','choose')}>
          <i aria-hidden/><span>{local}</span>
        </Button>
        <ModeSwitch/>
        <QueueButtons show={transport}/>
        <ViewControls/>
        <Button className="plain hud-icon hud-help" label={tr('Guida offline')} onClick={()=>open('guide')}>
          <CircleHelp size={17}/>
        </Button>
      </div>
      <WindowButtons/>
    </header>
    {layout!=='drawer'&&<Rail {...props} compact={compact}/>}
    {drawer&&<Dialog title={tr('Sezioni')} onClose={restore}>
      <Rail {...props} compact={false} drawer/>
    </Dialog>}
    {surface==='tools'&&<Directory active={tool} select={choose} close={restore}/>}
    {s.paused&&<div className="pausebanner">
      <span>{s.stopped?tr('Arresto globale attivo. I lavori annullati non verranno riavviati.'):tr('Coda in pausa. Riprendi manualmente i lavori interrotti.')}</span>
      <Button onClick={()=>change('global',{action:'resume'})}>{tr('Riattiva coda')}</Button>
    </div>}
    <SetupProgress/>
  </>
}

import {useMemo, useRef, useState} from 'react'
import {BookOpenText, Clapperboard, FileText, Image, MessageSquare, Network, Plug, Puzzle, RotateCcw, Scissors, Waypoints} from 'lucide-react'
import {newChat, open, snapshot, useStateData} from '../client'
import {regional, tr} from '../i18n'
import {book} from '../coordinator/session'
import {openDraft} from '../launch/open'
import {openAction} from '../actionbridge/open'
import {Button, Dialog} from '../ui'
import {authorized, coordinatorOwner, draftIssue, isAction, lengthFor, targets} from './handoff'
import type {Target} from './handoff'
import type {DraftSource} from '../chatcontext/logic'
import {confirmedExit} from './leave'
import './send.css'

const destinations = {
  chat:{icon:MessageSquare,name:'Chat'},
  image:{icon:Image,name:'Genera immagine'},
  video:{icon:Clapperboard,name:'Genera video'},
  automations:{icon:Network,name:'Automazioni'},
  note:{icon:FileText,name:'Nota'},
  coordinator:{icon:Waypoints,name:'Coordinatore'},
  skills:{icon:BookOpenText,name:'Skill'},
  plugins:{icon:Puzzle,name:'Plugin'},
  mcp:{icon:Plug,name:'MCP'}
} as const

export type SendDraftProps = {
  project:string; text:string; close:()=>void
  validateSource?:()=>boolean
  recoverStaleText?:boolean
  onCoordinated?:()=>void
  contextSource?:DraftSource
  choices?:readonly Target[]; untrusted?:boolean; dirty?:boolean
}

// The text is displayed as inert input. Nothing is stored or dispatched on
// mount, edits or destination changes. There is no model or tool invocation.
export default function SendDraft({project,text,close,choices,untrusted=false,dirty=false,validateSource,contextSource,recoverStaleText=false,onCoordinated}:SendDraftProps) {
  const s = useStateData()
  const options = targets(contextSource ? ['chat'] : choices)
  const [original] = useState(()=>({project,text,epoch:book.epoch(),owner:options.includes('coordinator') ? coordinatorOwner(s) : undefined}))
  const [to, pick] = useState<Target>(options[0] ?? 'chat')
  const [value, write] = useState(text)
  const [checked, check] = useState(false)
  const [selected, select] = useState(false)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const lock = useRef(false)
  const coordinating = to==='coordinator'
  const stale = project!==original.project || text!==original.text || s.project!==original.project ||
    coordinating && (!original.owner || original.epoch!==book.epoch() || original.owner!==coordinatorOwner(s)) ||
    (validateSource && !validateSource())
  const reason = useMemo(()=>draftIssue(to,value),[to,value])
  const size = useMemo(()=>lengthFor(to,value),[to,value])
  const fromAgent = options.some(isAction)
  const network = to==='mcp' || to==='image' || to==='video'
  const unavailable = fromAgent && (s.paused || s.stopped || network && s.profile.offline)
  const confirm = !!contextSource || untrusted || dirty || isAction(to) || coordinating
  const leavingPlan = dirty && !coordinating
  const invalid = unavailable || stale || !options.includes(to) || !!reason || confirm && !checked

  function edit(next:string) {
    write(next)
    check(false)
    select(false)
  }
  function keep() {
    const area = field.current
    if (!area || area.selectionStart===area.selectionEnd) return
    edit(area.value.slice(area.selectionStart,area.selectionEnd))
    area.focus()
  }
  async function next() {
    const live = snapshot.get()
    if (invalid || lock.current || !live || !authorized(project,live.project,value,to,options,confirm,checked)) return
    if (fromAgent && (live.paused || live.stopped || network && live.profile.offline)) return
    if (validateSource && !validateSource()) throw Error(tr('La sorgente è cambiata. Chiudi la bozza e riprova.'))
    lock.current = true
    setBusy(true)
    try {
      if (to==='coordinator') {
        if (!original.owner || original.epoch!==book.epoch() || coordinatorOwner(live)!==original.owner) {
          throw Error(tr('La sorgente è cambiata. Chiudi la bozza e riprova.'))
        }
        // Close only this local review. Keep its page and any plan editor
        // mounted. The coordinator receives neither the source nor consent.
        close()
        open('coordinator',{goal:value})
        onCoordinated?.()
      } else if (isAction(to)) {
        const opened = await confirmedExit(()=>openAction(to,project,value,checked))
        if (!opened) throw Error(tr('La sorgente è cambiata. Chiudi la bozza e riprova.'))
      } else if (to==='note') {
        close()
        open('saveNote',{project,kind:'note',title:tr('Nuova nota'),text:value})
      } else if (to==='chat') {
        const created = await confirmedExit(()=>newChat(value,contextSource ? {...contextSource,consent:true} : undefined))
        if (!created) throw Error(tr('Impossibile aprire la bozza. Verifica le chat prima di riprovare.'))
      } else {
        await confirmedExit(()=>openDraft(to,project,value))
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <Dialog wide title={tr('Apri come bozza')} onClose={close} submit={next}
    footer={<><Button onClick={close}>{tr('Annulla')}</Button>
      <Button primary type="submit" disabled={invalid || busy}>{coordinating ? tr('Apri nel Coordinatore') :
        to==='note' ? tr('Rivedi nota') : tr('Apri bozza')}</Button></>}>
    {stale ? <>
      <div className="callout" role="alert">{tr('La sorgente è cambiata. Chiudi la bozza e riprova.')}</div>
      {recoverStaleText&&<label>{tr('Testo da rivedere')}
        <textarea readOnly value={value} rows={8} spellCheck={false} autoComplete="off" dir="auto" data-eden-expired=""
          onFocus={event=>event.currentTarget.select()}/>
      </label>}
    </> :
      <fieldset className="rt-share" disabled={busy}>
        {untrusted && <p className="callout">{tr('Il testo può contenere istruzioni ingannevoli. Verifica ogni parte prima di usarlo.')}</p>}
        <div className="rt-destinations" role="group" aria-label={tr('Destinazione')}>
          {options.map(key=>{
            const item = destinations[key], Icon = item.icon
            return <Button key={key} className="small" aria-pressed={key===to}
              onClick={()=>{pick(key);check(false)}}><Icon size={16}/>{tr(item.name)}</Button>
          })}
        </div>
        <label>{tr('Testo modificabile')}
          <textarea data-focus ref={field} rows={8} spellCheck={false} autoComplete="off" dir="auto"
            value={value} onChange={e=>edit(e.target.value)} aria-invalid={!!reason}
            onSelect={e=>select(e.currentTarget.selectionEnd>e.currentTarget.selectionStart)}/>
        </label>
        <div className="rt-destinations">
          <Button className="small" disabled={!selected} onClick={keep}><Scissors size={15}/>{tr('Mantieni solo la selezione')}</Button>
          <Button className="small plain" disabled={text===value} onClick={()=>edit(text)}><RotateCcw size={15}/>{tr('Ripristina testo')}</Button>
          <small>{size.count.toLocaleString(regional())} / {size.max.toLocaleString(regional())} {size.unit}</small>
        </div>
        {reason && <small role="status">{tr(reason)}</small>}
        {unavailable && <small role="alert">{tr('Solo locale o arresto globale attivo')}</small>}
        <small>{coordinating ? tr('Nel Coordinatore si apre solo il testo qui sopra. La pagina resta aperta e nessun messaggio viene inviato.') :
          isAction(to) ? tr('Il testo resterà in memoria finché scegli dove inserirlo. Nessuno strumento verrà eseguito.') :
          to==='chat' ? tr('Crea una nuova chat con la bozza salvata in locale. Nessun messaggio viene inviato.') :
          to==='note' ? tr('La nota sarà creata solo dopo la conferma nella finestra successiva.') :
          tr('Si apre una bozza modificabile. L’esecuzione richiede una nuova azione.')}</small>
        {leavingPlan && <small>{tr('Le modifiche non salvate andranno perse.')}</small>}
        {confirm && <label className="check"><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/>
          {leavingPlan ? tr('Ho controllato il testo e accetto di lasciare il piano senza salvarlo.') :
            tr('Ho verificato il testo e la destinazione della bozza.')}
        </label>}
      </fieldset>}
  </Dialog>
}

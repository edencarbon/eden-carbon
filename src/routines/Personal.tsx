import {useEffect, useRef, useState} from 'react'
import {BookOpen, CopyPlus, RefreshCw, Save, Trash2} from 'lucide-react'
import {api, confirmAction, fail, notify, refresh, snapshot} from '../client'
import {tr} from '../i18n'
import type {ObjectRow, State} from '../types'
import {Button, Dialog, Select} from '../ui'
import {bytes} from './plan'
import type {Plan} from './plan'
import {currentStamp, kind, payload, readPlan, saveIssue, templatesIn, titleIssue} from './saved'
import type {Stamp} from './saved'

type Props = {
  s:State; plan:Plan; active?:Stamp; dirty:boolean; disabled:boolean
  lock:(busy:boolean)=>void
  loaded:(stamp:Stamp|undefined,plan?:Plan)=>void
}

export default function Personal({s,plan,active,dirty,disabled,lock,loaded}:Props) {
  const [choice, pick] = useState('')
  const [dialog, show] = useState<'copy'|'update'>()
  const [title, name] = useState('')
  const mounted = useRef(false)
  const pending = useRef(false)
  const rows = templatesIn(s)
  const selected = rows.find(o=>o.id===choice)
  const stale = !!active && !currentStamp(s,active)
  const blocked = disabled || s.project!==plan.project || !!active && active.project!==s.project
  const writable = !!active && !blocked && !stale && choice===active.id
  const issue = saveIssue(s,plan)
  const heading = titleIssue(title)
  const copy = dialog === 'copy'
  const here = () => mounted.current && snapshot.get()?.project===plan.project
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  useEffect(()=>{pick(active?.id ?? '')},[active?.id])

  async function exclusive(task:(state:State)=>Promise<void>) {
    const current = snapshot.get()
    if (!current || !here() || pending.current || blocked) return
    pending.current = true
    lock(true)
    try { await task(current) }
    catch (error) {
      // A stale native revision may be newer than the visible snapshot.
      // Refresh metadata, but never retry a write or replace the local draft.
      if (here()) void refresh().catch(fail)
      throw error
    } finally {
      pending.current = false
      if (mounted.current) lock(false)
    }
  }

  function openSelected() {
    if (!selected || blocked) return
    const target = {project:s.project,id:selected.id,rev:selected.rev,name:selected.name}
    const read = ()=>exclusive(async state=>{
      if (!currentStamp(state,target)) throw Error('Il modello è cambiato. Riaprilo o salva una copia.')
      const row = await api<ObjectRow>('object.read',{project:target.project,id:target.id,kind})
      const latest = snapshot.get()
      if (!latest || !here()) return
      const next = readPlan(latest,target,row)
      loaded({...target,name:row.name},next)
    })
    if (dirty || plan.note || plan.saveNote) {
      confirmAction(tr('Aprire il modello selezionato?'),
        tr('Il piano corrente verrà sostituito. Le modifiche non salvate e la selezione della nota andranno perse.'),
        tr('Apri'),read)
    } else return read()
  }
  function prepare(asCopy:boolean) {
    if (blocked || issue || !asCopy && !writable) return
    name(active ? asCopy ? tr('{name} · copia',{name:active.name}) : active.name : '')
    show(asCopy ? 'copy' : 'update')
  }
  function save() {
    if (!dialog || heading || issue || !copy && !writable) return
    return exclusive(async state=>{
      const request = payload(state,plan,title,copy ? undefined : active)
      const result = await api<{id:string;rev:number}>('object.save',request)
      await refresh().catch(fail)
      if (!here()) return
      loaded({project:state.project,id:result.id,rev:result.rev,name:request.name})
      pick(result.id)
      show(undefined)
      notify('Modello di routine salvato')
    })
  }
  function erase() {
    if (!active || !writable) return
    confirmAction(tr('Eliminare il modello?'),active.name+' · '+
      tr('Saranno eliminati il modello, le sue revisioni e le modifiche in corso. Le esecuzioni e le note resteranno nel progetto.'),
      tr('Elimina'),()=>exclusive(async state=>{
        if (!currentStamp(state,active)) throw Error('Il modello è cambiato. Riaprilo o salva una copia.')
        await api('object.delete',{project:active.project,id:active.id,rev:active.rev,kind})
        await refresh().catch(fail)
        if (!here()) return
        loaded(undefined)
        pick('')
        notify('Modello di routine eliminato')
      }))
  }

  return <section className="rt-personal">
    <header className="rt-line">
      <h3><BookOpen size={17} aria-hidden/>{tr('Modelli personali')}</h3>
      <Button className="icon plain" label={tr('Aggiorna elenco modelli')} disabled={blocked} onClick={refresh}>
        <RefreshCw size={16}/>
      </Button>
    </header>
    {rows.length ? <div className="rt-picker">
      <Select label={tr('Modelli personali')} disabled={blocked} value={selected?.id ?? ''} onChange={pick}
        items={[[ '',tr('Scegli un modello salvato')],...rows.map(row=>[row.id,row.name+' · v'+row.rev] as [string,string])]}/>
      <Button className="small" disabled={!selected || blocked} onClick={openSelected}>
        {selected && selected.id===active?.id ? tr('Riapri') : tr('Apri')}
      </Button>
    </div> : <small>{tr('Nessun modello personale in questo progetto.')}</small>}
    {active && <small>{tr('In modifica')} · <strong>{active.name}</strong> · v{active.rev}</small>}
    <div className="rt-template-actions">
      <Button className="small" disabled={blocked || !!issue} hint={issue ? tr(issue) : undefined}
        onClick={()=>prepare(true)}><CopyPlus size={16}/>{tr('Salva come…')}</Button>
      {active && <>
        <Button className="small" disabled={!writable || !!issue} hint={issue ? tr(issue) : undefined}
          onClick={()=>prepare(false)}><Save size={16}/>{tr('Aggiorna modello')}</Button>
        <Button className="small" disabled={!writable} onClick={erase}><Trash2 size={16}/>{tr('Elimina')}</Button>
      </>}
    </div>
    {stale && <div role="alert" className="callout">{tr('Il modello è cambiato. Riaprilo o salva una copia.')}</div>}
    {issue && <small>{tr(issue)}</small>}
    {dirty && <small className="rt-dirty" role="status">{tr('Salva la bozza prima di cambiare sezione o progetto.')}</small>}
    {dialog && <Dialog title={copy ? tr('Salva come…') : tr('Aggiorna modello')} onClose={()=>show(undefined)}
      submit={save} footer={<>
        <Button onClick={()=>show(undefined)}>{tr('Annulla')}</Button>
        <Button primary type="submit" disabled={blocked || !!issue || !!heading || !copy && !writable}>{tr('Salva')}</Button>
      </>}>
      <label>{tr('Titolo')}<input data-focus required value={title} autoComplete="off" disabled={disabled}
        onChange={e=>name(e.target.value)}/></label>
      <small>{bytes(title.trim())} / 200 B</small>
      {!!title && heading && <small role="alert">{tr(heading)}</small>}
      <p>{tr('Salvi solo titolo, obiettivo e passaggi. Controlla che il testo non contenga dati riservati.')}</p>
      <small>{tr('Note e autorizzazioni non fanno parte del modello.')}</small>
      {!copy && stale && <div role="alert" className="callout">{tr('Il modello è cambiato. Riaprilo o salva una copia.')}</div>}
    </Dialog>}
  </section>
}

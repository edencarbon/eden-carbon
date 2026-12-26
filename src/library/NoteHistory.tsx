import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, History, RotateCcw } from 'lucide-react'
import { api, date } from '../client'
import { tr } from '../i18n'
import { Button, Dialog } from '../ui'
import type { Note } from '../types'
import './notes.css'

interface Revision {rev:number; title:string; modified:number; excerpt:string}
export type Original = Pick<Note, 'id'|'rev'|'title'|'content'>
interface HistoryPage {id:string; rev:number; items:Revision[]; more:boolean}

export default function NoteHistory({project,note,dirty,restore,close}:{
  project:string; note:Note; dirty:boolean; restore:(original:Original)=>void; close:()=>void
}) {
  const [rows, setRows]=useState<Revision[]>([])
  const [more,setMore]=useState(false)
  const [selected,select]=useState<Original>()
  const [confirm,setConfirm]=useState(false)
  const [busy,working]=useState(true)
  const [error,issue]=useState('')
  const version=useRef(0)
  async function load(params:{before?:number; version?:number}={}){
    const token=++version.current
    working(true); issue('');setConfirm(false)
    try{
      const data=await api<HistoryPage|Original>('note.history',{project,id:note.id,rev:note.rev,...params})
      if(token!==version.current)return
      if(data.id!==note.id || data.rev!==(params.version??note.rev))throw Error('Versione non disponibile per questa nota')
      if('items' in data){
        setRows(old=>params.before?[...old,...data.items]:data.items)
        setMore(data.more)
      } else select(data)
    }catch(error){if(token===version.current)issue(error instanceof Error?error.message:String(error))}
    finally{if(token===version.current)working(false)}
  }
  useEffect(()=>{
    void load()
    return ()=>{version.current++}
  },[project,note.id,note.rev])
  const back=()=>{select(undefined);setConfirm(false);issue('')}
  const restoreDraft=()=>{
    if(!selected||busy)return
    if(dirty&&!confirm){setConfirm(true);return}
    restore(selected)
  }
  return <Dialog wide title={tr('Versioni salvate')} onClose={close} footer={selected?
    <><Button onClick={back}><ChevronLeft size={16}/>{tr('Versioni salvate')}</Button>
      <Button primary onClick={restoreDraft}><RotateCcw size={16}/>{tr(confirm?'Sostituisci bozza':'Ripristina in bozza')}</Button></>:
    <Button onClick={close}>{tr('Chiudi')}</Button>}>
    <div className="note-history">
      <small><History size={16}/> {note.title} · v{note.rev}</small>
      {busy&&<p role="status">{tr('Caricamento…')}</p>}
      {error&&<p className="callout" role="alert">{tr(error)}</p>}
      {selected?<article>
        <h3>{selected.title}</h3>
        <small>v{selected.rev} · {date(rows.find(row=>row.rev===selected.rev)!.modified)}</small>
        <pre tabIndex={0}>{selected.content||tr('Nessun testo da mostrare.')}</pre>
        <p className={confirm?'callout':'muted'} role="status">{tr(confirm?'La bozza contiene modifiche. Sostituirle con questa versione?':'Il ripristino modifica solo la bozza. Salva per creare una nuova versione.')}</p>
      </article>:<>
        {!busy&&!error&&!rows.length&&<p>{tr('Nessuna versione precedente.')}</p>}
        {rows.map(v=><Button key={v.rev} disabled={busy} className="revision-row" data-revision={v.rev} onClick={()=>load({version:v.rev})}>
          <span><strong>{v.title}</strong><small>v{v.rev} · {date(v.modified)}</small></span>
          <span className="rev-excerpt">{v.excerpt}</span>
        </Button>)}
        {more&&<Button disabled={busy} onClick={()=>load({before:rows.at(-1)?.rev})}>{tr('Mostra versioni precedenti')}</Button>}
      </>}
    </div>
  </Dialog>
}

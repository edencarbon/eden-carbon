import { Copy } from 'lucide-react'
import { tr } from '../i18n'
import { notify, useStateData } from '../client'
import { Button, Dialog, Row } from '../ui'
import type { Note } from '../types'

type Impact={source:string; title:string; archived:boolean; before:string|null; after:string|null; sample:string;target:string}
export type Review={count:number; lost:number; gained:number; archived:number; affected:number; examples:Impact[]; digest:string}
export function stableLink(id:string,label:string){
  const alias=label.replace(/[\[\]|\r\n]/g,' ').replace(/\s+/g,' ').trim()
  return '[['+id+(alias?'|'+alias:'')+']]'
}
export async function copyReference(id:string,title:string){
  await navigator.clipboard.writeText(stableLink(id,title))
  notify('Collegamento alla nota copiato')
}
export default function RenameReview({note,title,plan,busy,onConfirm,onClose}:{
  note:Note; title:string; plan:Review; busy:boolean; onConfirm:()=>Promise<unknown>; onClose:()=>void
}){
  const s=useStateData()
  const byId=new Map(s.notes.map(n=>[n.id,n.title]))
  const name=(key:string|null)=>key?(byId.get(key)||key):tr('Assente o ambiguo')
  return <Dialog wide title={tr('Controlla i collegamenti')} onClose={()=>{if(!busy)onClose()}} footer={<>
    <Button data-focus="" onClick={onClose} disabled={busy}>{tr('Annulla')}</Button>
    <Button primary disabled={busy} onClick={onConfirm}>{tr('Conferma rinomina')}</Button>
  </>}>
    <div className="note-history">
      <h3>{note.title} → {title}</h3>
      <p>{tr('Cambierà la destinazione di {links} collegamenti in {notes} note. Il testo delle altre note rimarrà invariato.',{links:plan.count,notes:plan.affected})}</p>
      <div className="rows">
        {plan.lost>0&&<Row label={tr('Riferimenti che perderanno la destinazione')}>{plan.lost}</Row>}
        {plan.gained>0&&<Row label={tr('Riferimenti che troveranno una destinazione')}>{plan.gained}</Row>}
        {plan.archived>0&&<Row label={tr('Di cui in note archiviate')}>{plan.archived}</Row>}
      </div>
      <p className="muted">{tr('Per mantenere una destinazione, copia il collegamento stabile e usalo nella nota di origine prima di rinominare.')}</p>
      {plan.examples.map(example=><article key={example.source} className="reference-change">
        <h4>{example.title} {example.archived&&<small>· {tr('Archivio')}</small>}</h4>
        <code>{example.sample}</code>
        <div>{name(example.before)} → {example.after===note.id?title:name(example.after)}</div>
        {example.before&&<Button onClick={()=>copyReference(example.before!,name(example.before))}><Copy size={15}/>{tr('Copia collegamento stabile')}</Button>}
      </article>)}
      {plan.affected>plan.examples.length&&<small>{tr('Prime {count} note interessate',{count:plan.examples.length})}</small>}
    </div>
  </Dialog>
}

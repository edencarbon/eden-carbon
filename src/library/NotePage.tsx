import { useLayoutEffect, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { tr, regional } from '../i18n'
import { Button } from '../ui'
import './notes.css'

// Render a bounded number of controls even for large imported vaults.
export function NotePage<T>({rows,render,perPage=30,selectedIndex=-1}:{
  rows:T[];render:(row:T,index:number)=>ReactNode;perPage?:number;selectedIndex?:number
}) {
  // A ranked search result can belong to any page of the date-sorted library.
  // Keep manual pagination intact until the selection changes pages.
  const selectedPage = selectedIndex < 0 ? -1 : Math.floor(selectedIndex / perPage) * perPage
  const [offset,setOffset]=useState(Math.max(0,selectedPage))
  useLayoutEffect(() => {
    if (selectedPage >= 0) setOffset(selectedPage)
  }, [selectedPage])
  const total=rows.length
  if(!total)return null
  const start=Math.min(offset,Math.floor((total-1)/perPage)*perPage)
  const end=Math.min(start+perPage,total)
  return <>
    {total>perPage&&<div className="note-pages">
      <Button className="icon" label={tr('Pagina precedente')} disabled={!start} onClick={()=>setOffset(start-perPage)}><ChevronLeft size={17}/></Button>
      <small aria-live="polite">{start+1}–{end} / {total.toLocaleString(regional())}</small>
      <Button className="icon" label={tr('Pagina successiva')} disabled={end===total} onClick={()=>setOffset(end)}><ChevronRight size={17}/></Button>
    </div>}
    {rows.slice(start,end).map((row,i)=>render(row,start+i))}
  </>
}

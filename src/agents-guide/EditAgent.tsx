import {useState} from 'react'
import {change,close,useStateData} from '../client'
import {tr} from '../i18n'
import {labeledModels} from '../model-library/labels'
import {Button,Dialog,Select} from '../ui'
import type {Agent} from './profiles'

export function EditAgent({agent}:{agent?:Agent}){
 const s=useStateData(),[name,N]=useState(agent?.name||''),[instructions,I]=useState(agent?.instructions||''),[model,M]=useState(agent?.model||'')
 const missing=!!model&&!s.models.some(m=>m.id===model)
 return <Dialog title={agent?.rev?tr("Modifica agente"):tr("Nuovo agente")} submit={async()=>{
 if(missing)throw Error('Il modello di questo agente non è più disponibile.')
 await change('object.save',{kind:'agent',id:agent?.rev?agent.id:undefined,rev:agent?.rev,name,data:{instructions,model}},'Agente salvato');close()
 }} footer={<><Button onClick={close}>{tr("Annulla")}</Button><Button primary type="submit" disabled={missing}>{tr("Salva agente")}</Button></>}>
 <label>{tr("Nome")}<input data-focus required maxLength={70} value={name} onChange={e=>N(e.target.value)}/></label>
 <label>{tr("Istruzioni")}<textarea required maxLength={3000} rows={5} value={instructions} onChange={e=>I(e.target.value)}/></label>
 <label>{tr("Modello")}<Select label={tr("Modello agente")} items={[[ '',tr('Eredita dal progetto')],...(missing?[[model,tr('Il modello di questo agente non è più disponibile.')] as [string,string]]:[]),...labeledModels(s.models).map(m=>[m.id,'GGUF · '+m.name] as [string,string])]} value={model} onChange={M}/></label>
 {missing&&<small role="alert">{tr('Il modello di questo agente non è più disponibile.')}</small>}
 <small>{tr('Per usare Basalt, lascia che l’agente erediti il modello dal progetto.')}</small>
 <small>{tr("Questo agente riceve solo il testo e i riferimenti autorizzati. Nessun accesso al desktop, alla shell o al web.")}</small></Dialog>
}

import {useState} from 'react'
import {tr} from '../i18n'
import {Button,Dialog,Select} from '../ui'
import './command-help.css'

type Props = {close:()=>void; insert:(text:string)=>void}

// Only fixed examples go back to the composer. The number picker changes the
// examples, never the active desktop. This dialog cannot dispatch a command.
export function CommandHelp({close,insert}:Props) {
 const [slot,choose]=useState('2')
 const desktop=tr('/noca schermi')+' '+slot
 const example=(id:string,label:string,text:string)=>
  <Button data-noca-example={id} onClick={()=>insert(text)}>
   <span>{tr(label,{n:slot})}</span><code>{text}</code>
  </Button>

 // Escape belongs to the dialog, even if a chat response is streaming.
 return <div className="noca-help-scope" onKeyDown={e=>{
  if(e.key==='Escape')e.stopPropagation()
  if(e.key==='Enter'&&e.repeat)e.preventDefault()
 }}>
 <Dialog wide title={tr('Comandi NOCA')} onClose={close}>
  <div className="noca-examples" data-noca-help>
   <p>{tr('Scegli un esempio per inserirlo in chat. Puoi modificarlo prima di premere Invio.')}</p>
   <section>
    <strong>{tr('Avvio e componenti')}</strong>
    <div className="noca-example-buttons">
     {example('components','Componenti',tr('/componenti'))}
     {example('setup','Configura NOCA',tr('/noca setup'))}
     {example('start','Avvia NOCA',tr('/noca avvia'))}
     {example('status','Stato NOCA',tr('/noca stato'))}
    </div>
   </section>
   <section>
    <div className="inline spread wrap">
     <strong>{tr('Schermi virtuali NOCA')}</strong>
     <Select label={tr('Numero del desktop Linux')} value={slot} onChange={choose}
       items={Array.from({length:8},(_,i):[string,string]=>[String(i+1),tr('Desktop Linux {n}',{n:i+1})])}/>
    </div>
    <div className="noca-example-buttons">
     {example('grid','Mostra griglia',tr('/noca schermi'))}
     {example('desk','Seleziona desktop {n}',desktop)}
     {example('desk-start','Avvia desktop {n}',tr('/noca schermi {n} avvia',{n:slot}))}
    </div>
   </section>
   <section>
    <strong>{tr('Questo PC')} · Windows</strong>
    <div className="noca-example-buttons">
     {example('pc','Organizza finestre',tr('/noca pc'))}
     <small>{tr('Apri Schermi per organizzare le finestre di Windows. Nessuna cattura automatica.')} <code>/noca windows</code></small>
    </div>
   </section>
   <section className="noca-example-buttons">
    {example('plan','Piano NOCA',tr('/noca piano')+' ')}
    <small>{tr('Aggiungi un obiettivo dopo il comando. Potrai rivederlo prima di confermare.')}</small>
   </section>
   <section>
    <strong>{tr('Cosa vuoi fermare?')}</strong>
    <div className="noca-example-buttons">
     {example('desk-stop','Ferma desktop {n}',tr('/noca schermi {n} ferma',{n:slot}))}
     {example('stop','Ferma NOCA',tr('/noca ferma'))}
     {example('global-stop','Arresta tutto','/stop')}
    </div>
    <small>{tr('Ferma NOCA chiude tutti i desktop. I desktop chiusi perdono i file temporanei. Arresta tutto interrompe anche i lavori di EDEN e mette in pausa i download.')}</small>
   </section>
  </div>
 </Dialog></div>
}

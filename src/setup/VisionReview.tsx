import {useState,type ReactNode} from 'react'
import {Copy,Download} from 'lucide-react'
import {formatBytes,notify,telemetry,useStateData} from '../client'
import {tr} from '../i18n'
import {Button,Dialog,Row} from '../ui'
import {enoughSpace,type Group} from './vision'

type Props={group:Group;destination:ReactNode;disabled:boolean;close:()=>void;submit:()=>Promise<void>}

export function VisionReview({group,destination,disabled,close,submit}:Props){
 const [approved,accept]=useState(false)
 const diskFree=telemetry.use().at(-1)?.diskFree
 const {profile}=useStateData()
 const selected=group.files.filter(item=>item.state==='missing')
 const bytes=selected.reduce((sum,item)=>sum+item.bytes,0)
 const required=Math.ceil((bytes+32*1024**2)/1e6)
 const space=enoughSpace(bytes,diskFree)
 const blocked=disabled||!space||!approved||profile.offline
 const copy=async(url:string)=>{await navigator.clipboard.writeText(url);notify('Link copiato')}
 return <Dialog wide title={tr('Conferma download')} onClose={close}
  submit={async()=>{if(!blocked)await submit()}} footer={<>
   <Button onClick={close}>{tr('Annulla')}</Button>
   <Button data-vision-approve={group.engine} type="submit" primary disabled={blocked}>
    <Download size={17} aria-hidden/>{tr('Scarica')} · {formatBytes(bytes)}
   </Button>
  </>}>
  <div className="kit-review" data-vision-review-files={group.engine}>
   {destination}
   <strong dir="ltr">{group.repo}</strong>
   <small>{tr('File selezionati · {count} · {size}',{count:selected.length,size:formatBytes(bytes)})}</small>
   <div className="pkg-list">{selected.map(item=><details key={item.id}>
    <summary><span dir="ltr">{item.file}</span><small>{formatBytes(item.bytes)}</small></summary>
    <code dir="ltr">SHA-256 · {item.id}</code>
    <code dir="ltr">{item.page}</code>
   </details>)}</div>
   <div className="rows">
    <Row label={tr('Spazio libero richiesto')}>{required} MB</Row>
    <Row label={tr('Spazio libero')}>{formatBytes(diskFree)}</Row>
    <Row label={tr('Licenza dichiarata')}>{group.license}</Row>
   </div>
   {group.license==='other'&&<>
    <small>{tr('La dicitura «other» non specifica i diritti di utilizzo. Controlla le condizioni dell’autore.')}</small>
    <small>{tr('La scheda indica MIT per il rilevatore di icone. La scansione del repository è incompleta.')}</small>
   </>}
   <code dir="ltr">{group.licensePage}</code>
   <div className="inline wrap">
    <Button className="small" onClick={()=>copy(group.licensePage)}><Copy size={15}/>{tr('Copia link alla licenza')}</Button>
    <Button className="small" onClick={()=>copy(group.page)}><Copy size={15}/>{tr('Copia link alla revisione')}</Button>
   </div>
   <details><summary>{tr('Revisione')}</summary><code dir="ltr">{group.page}</code></details>
   <small>{tr('EDEN scarica da Hugging Face solo i file elencati e controlla ogni SHA-256. Nessuna immagine o chat viene inviata.')}</small>
   {group.engine==='omni'&&<small>{tr('Il download include solo il rilevatore ONNX. Per usarlo serve anche il runtime OmniVision-2 nel profilo.')}</small>}
   {group.engine==='qwen'&&group.files[1].state==='restore'&&<small>{tr('Scarica prima il modello GGUF. Poi ripristina mmproj in Visione locale.')}</small>}
   {profile.offline&&<small role="status">{tr('Solo locale è attivo. Per scaricare, disattivalo in Impostazioni → Connessioni.')}</small>}
   {!space&&<small role="alert">{tr(diskFree==null?'Verifica in corso…':'Spazio insufficiente')}</small>}
   <label className="check"><input type="checkbox" checked={approved} disabled={disabled||profile.offline||!space}
    onChange={event=>accept(event.target.checked)}/>
    <span>{tr('Accetto i termini della licenza e autorizzo il download dei soli file elencati.')}</span>
   </label>
  </div>
 </Dialog>
}

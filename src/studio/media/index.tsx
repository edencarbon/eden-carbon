import {takeGeneratedVideo} from '../generation/handoff'
import {useFfmpeg} from '../useFfmpeg'
import {useEffect,useRef,useState} from 'react'
import {AudioLines,CheckCircle2,Clapperboard,FileUp,FolderOpen,History,Redo2,Save,Undo2,X} from 'lucide-react'
import {date,fail,formatBytes,go,notify,useStateData} from '../../client'
import {tr,regional} from '../../i18n'
import type {ObjectRow} from '../../types'
import {Button} from '../../ui'
import {clock,initial,normalize,readDraft,type Clip,type Edit,type Recipe,type Report,type Snapshot} from './edit'
import {MediaRequest,prefix,release,relink,VersionWriter,type Pending,type Ready} from './session'
import {Timeline} from './Timeline'
import {Inspector,SubtitleEditor} from './Inspector'
import './media.css'

type Document={clip:Ready;writer:VersionWriter;start:Edit;rev:number}
type Props={project:string;docs:ObjectRow[];advanced:boolean;stopped:boolean}
const errorText=(e:unknown)=>tr(e instanceof Error?e.message:String(e))
function useRequest(project:string){
 const [pending,status]=useState<Pending>()
 const [error,warn]=useState('')
 const owner=useRef<MediaRequest|undefined>(undefined)
 useEffect(()=>()=>{owner.current?.cancel();owner.current=undefined},[])
 async function start(kind:Pending['kind'],fn:(req:MediaRequest)=>Promise<void>){
  if(owner.current)return
  const req=new MediaRequest(project,kind,status)
  owner.current=req
  warn('')
  try{await fn(req)}
  catch(e){if(owner.current===req)warn(errorText(e))}
  finally{
   if(owner.current===req){owner.current=undefined;status(undefined)}
  }
 }
 const message=pending?<div className="av-progress">
  <div role="status"><span>{tr(pending.stopping?'Interruzione in corso':pending.kind==='opening'?'Preparazione anteprima':pending.kind==='exporting'?'Esportazione in corso':'Salvataggio sottotitoli')}</span>
   {pending.progress>0&&<strong>{pending.progress}%</strong>}</div>
  <progress max={100} value={pending.progress||undefined}/>
  <Button className="small" disabled={pending.stopping} onClick={()=>owner.current?.cancel()}>{tr('Annulla')}</Button>
 </div>:error?<div className="av-warning" role="alert">{error}</div>:null
 return {busy:!!pending,start,message}
}

function Browser({project,docs,stopped,connect}:Props&{connect:(document:Document)=>void}){
 const {phase,info:packageInfo,recheck}=useFfmpeg(project)
 const request=useRequest(project)
 const mounted=useRef(true)
 useEffect(()=>{
   mounted.current=true
   return ()=>{mounted.current=false}
 },[])
 const locked=phase!=='ready'||request.busy||stopped
 function open(id?:string, generated?:Clip){
  void request.start('opening',async req=>{
    const saved=id?await relink(project,id):undefined
    const clip=await req.open(saved?.source.sha256, generated)
    if(!clip)return
    if(!mounted.current){release(project,clip.ticket,clip.url);return}
    try{
      const data=saved?readDraft(saved.source,clip.source.duration):initial(clip.source)
      connect({clip,writer:new VersionWriter(project,clip,saved?.link),start:{recipe:data.recipe,cues:data.cues},rev:saved?.link.rev||0})
    }catch(error){release(project,clip.ticket,clip.url);throw error}
  })
 }
 useEffect(()=>{
   if(locked || !mounted.current) return
   const clip=takeGeneratedVideo(project)
   if(clip) open(undefined, clip)
 },[project, locked])
 return <>
  {request.message}
  <div className="av-home">
   <div className="av-start">
    <div className="av-mark"><Clapperboard size={29} strokeWidth={1.5}/></div>
    <h2>{tr('Nuovo montaggio')}</h2>
    <p>{tr('Taglia un video, estrai l’audio o modifica i sottotitoli. L’originale resta intatto sul tuo PC.')}</p>
    {phase==='checking'&&<small role="status">{tr('Verifica di FFmpeg')}</small>}
    {phase==='installing'&&<small role="status">{tr('Installazione di FFmpeg in corso. Al termine potrai importare la clip.')}</small>}
    {phase==='unknown'&&<>
      <small role="alert">{tr('Impossibile verificare se FFmpeg è installato.')}</small>
      <Button primary onClick={recheck}>{tr('Ricontrolla FFmpeg')}</Button>
      <Button className="small plain" onClick={()=>go('components','ffmpeg')}>{tr('Apri Componenti')}</Button>
    </>}
    {phase==='ready'&&<Button primary disabled={locked} onClick={()=>open()}><FileUp size={18}/>{tr('Importa clip')}</Button>}
    {phase==='missing'&&<>
      <Button primary onClick={()=>go('components','ffmpeg')}><FolderOpen size={18}/>{tr('Installa FFmpeg')}</Button>
      {packageInfo&&<small>FFmpeg · {formatBytes(packageInfo.bytes)} · {packageInfo.license}</small>}
    </>}
    {stopped&&<small role="alert">{tr('Riattiva le attività per montare un file')}</small>}
    <small>MP4 · MOV · MKV · WebM · WAV · MP3 · M4A · FLAC · Ogg · Opus</small>
    <small>{tr('Una clip locale da 0,2 s a 10 min. Massimo 16 GiB.')}</small>
   </div>
   <div className="av-recents">
    <h3><History size={18}/>{tr('Montaggi del progetto')}</h3>
    <p>{tr('EDEN salva i tagli e i sottotitoli nel progetto. Per riprendere scegli di nuovo il file originale.')}</p>
    {docs.length?<div>{docs.map(doc=><article key={doc.id}>
      <div><strong>{doc.name.startsWith(prefix)?doc.name.slice(prefix.length):doc.name}</strong><small>{date(doc.modified)} · v{doc.rev}</small></div>
      <Button className="small" disabled={locked} onClick={()=>open(doc.id)}>{tr('Ricollega')}</Button>
    </article>)}</div>:<small>{tr('Non ci sono ancora montaggi.')}</small>}
   </div>
  </div>
 </>
}

function Editor({project,advanced,stopped,document,close}:Props&{document:Document;close:()=>void}){
 const {clip,writer,start,rev}=document
 const {source:m}=clip
 const request=useRequest(project)
 const [history,set]=useState<Snapshot>({past:[],now:start,future:[]})
 const [result,report]=useState<Report>()
 const [version,saved]=useState(rev)
 const [saveError,warning]=useState('')
 const [dirty,mark]=useState(!rev)
 const latest=useRef(start)
 const {past,now:edit,future}=history
 const last=useRef({key:'',at:0})
 function commit(next:Edit,key=''){
   if(request.busy)return
   const at=performance.now()
   const merge=key&&last.current.key===key&&at-last.current.at<600
   last.current={key,at}
   set(h=>({past:merge?h.past:[...h.past.slice(-29),h.now],now:next,future:[]}))
   report(undefined)
 }
 function patch(changes:Partial<Recipe>){
   const recipe=normalize({...edit.recipe,...changes})
   const key='gain'in changes?'gain':'fade'in changes?'fade':''
   if(JSON.stringify(recipe)!==JSON.stringify(edit.recipe))commit({...edit,recipe},key)
 }
 function travel(redo=false){
   if(request.busy)return
   const next=redo?future[0]:past.at(-1)
   if(!next)return
   set(redo?{past:[...past,edit],now:next,future:future.slice(1)}:{past:past.slice(0,-1),now:next,future:[edit,...future]})
   last.current={key:'',at:0}
   report(undefined)
 }
 async function save(force=false){
  const value=latest.current
  const n=await writer.save(value,force)
  saved(n)
  if(value===latest.current){warning('');mark(false)}
 }
 useEffect(()=>{
   latest.current=edit
   if(rev&&start===edit&&version===rev)return
   mark(true)
   const debounce=window.setTimeout(()=>void save().catch(e=>warning(errorText(e))),850)
   return ()=>window.clearTimeout(debounce)
 },[edit])
 useEffect(()=>()=>{
   if(!rev||latest.current!==start)void writer.save(latest.current).catch(fail)
   release(project,clip.ticket,clip.url)
 },[clip,project,rev,start,writer])
 function render(){
   report(undefined)
   void request.start('exporting',async req=>{
    const next=await req.render(clip,edit)
    if(next)report(next)
   })
 }
 function saveText(format:'srt'|'vtt',text:string){
   void request.start('writing',async req=>{
    if(await req.captions(clip,format,text))notify('Sottotitoli esportati')
   })
 }
 const shared={clip,edit,patch,advanced,render,saveText,setCues:(cues:Edit['cues'])=>commit({...edit,cues},cues.length===edit.cues.length?'text':'')}
 const Icon=m.video===null?AudioLines:Clapperboard
 return <div onKeyDown={e=>{
    if(e.defaultPrevented||!e.ctrlKey||e.altKey||e.metaKey)return
    const target=e.target as HTMLElement
    if(target.closest('input,textarea,select'))return
    const key=e.key.toLowerCase()
    if(key==='z'||key==='y'){e.preventDefault();e.stopPropagation();travel(key==='y'||e.shiftKey)}
 }}>
  <header className="av-heading">
   <div className="av-source">
     <Icon size={22}/>
     <div>
      <strong title={clip.name}>{clip.name}</strong>
      <small>{m.video!==null&&m.width+' × '+m.height+' · '+m.fps.toLocaleString(regional(),{maximumFractionDigits:2})+' fps · '}{clock(m.duration)} · {formatBytes(clip.bytes)}{m.bitrate?' · '+Math.round(m.bitrate/1000)+' kb/s':''}</small>
     </div>
   </div>
   <div className="av-strip">
    <small>{saveError?'!':dirty?tr('Salvataggio…'):'v'+version}</small>
    <Button className="icon plain" label={tr('Annulla modifica')} onClick={()=>travel()} disabled={!past.length||request.busy}><Undo2 size={17}/></Button>
    <Button className="icon plain" label={tr('Ripeti modifica')} onClick={()=>travel(true)} disabled={!future.length||request.busy}><Redo2 size={17}/></Button>
    <Button className="small" disabled={request.busy} onClick={()=>save(true)}><Save size={16}/>{tr('Salva versione')}</Button>
    <Button className="icon plain" label={tr('Chiudi montaggio')} disabled={request.busy} onClick={async()=>{await save();close()}}><X size={18}/></Button>
   </div>
  </header>
  {saveError&&<div className="av-warning" role="alert">{saveError}</div>}
  {request.message}
  {stopped&&<div className="av-warning" role="alert">{tr('Riattiva le attività per montare un file')}</div>}
  {result&&<output data-media-result="" className="av-result">
    <CheckCircle2 size={20}/><span><strong>{tr('File esportato')} · {result.name}</strong>
    <small>{clock(result.media.duration)} · {formatBytes(result.bytes)}</small>
    {advanced&&<small>SHA-256 · {result.sha256}</small>}</span>
  </output>}
  <fieldset className="av-work" disabled={request.busy||stopped}>
    <div className="av-left">
      <Timeline clip={clip} edit={edit} patch={patch} advanced={advanced}/>
      <SubtitleEditor {...shared}/>
    </div>
    <Inspector {...shared}/>
  </fieldset>
 </div>
}

function Workspace(props:Props){
 const [document,connect]=useState<Document>()
 return <section className="media-studio">
  {document?<Editor {...props} document={document} close={()=>connect(undefined)}/>:<Browser {...props} connect={connect}/>}
 </section>
}
export default function MediaStudio(){
 const s=useStateData()
 const docs=s.objects.filter(r=>r.kind==='studio'&&(r.data?.type==='media.1'||(!r.data?.type&&r.name.startsWith(prefix)))).sort((a,b)=>b.modified-a.modified)
 return <Workspace key={s.project} project={s.project} docs={docs} advanced={s.profile.mode==='advanced'} stopped={s.stopped}/>
}

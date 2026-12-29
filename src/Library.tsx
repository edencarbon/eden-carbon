import {tr,regional} from './i18n'
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import CodeMirror from '@uiw/react-codemirror'
import {markdown} from '@codemirror/lang-markdown'
import {EditorView} from '@codemirror/view'
import {
  Plus, Archive, History, Search, MessageSquare, Download, Star, Notebook, Network,
  Save, CalendarDays, EyeOff, Eye, Import, FolderOpen, FolderSync,
  PanelsTopLeft, ScrollText, RefreshCw, Link2, PanelLeft,
} from 'lucide-react'
import {api,change,current,route,go,notify,fail,confirmAction,exportText,useStateData,date} from './client'
import {editorDrafts} from './library/drafts'
import {takeSearch} from './library/historySearch'
import {LibraryNav} from './library/LibraryNav'
import {NotePage} from './library/NotePage'
import NoteFilters,{NoteTagLine} from './library/NoteFilters'
import {useNoteFilters} from './library/useNoteFilters'
import NoteHistory from './library/NoteHistory'
import RenameReview,{copyReference,type Review} from './library/RenameReview'
import {Button,PageHead,Tabs,Select,Empty} from './ui'
import './library/hud.css'
import Vault from './Vault'
import {RichText} from './chat-layout/RichText'
import type {Note} from './types'
const extensions=[markdown(),EditorView.lineWrapping]
const templates:Record<string,string>={
 'Nota':'','Lavoro':'## Obiettivo\n\n## Limiti\n\n## Criteri di successo\n\n## Passaggi\n\n## Prove\n\n## Prossima azione\n',
 'Ricerca':'## Domanda\n\n## Fonti\n\n## Risultati\n\n## Dubbi aperti\n','Decisione':'## Contesto\n\n## Opzioni\n\n## Decisione\n\n## Data della verifica\n',
 'Report':'## Risultato\n\n## Metodo\n\n## Misure\n\n## Limiti\n','Incidente':'## Sintomo\n\n## Riproduzione\n\n## Correzione\n\n## Verifica\n',
 'Benchmark':'## Modello\n\n## Parametri\n\n## Input\n\n## Tempi misurati\n','Agente':'## Obiettivo\n\n## Permessi\n\n## Riferimenti\n\n## Risultato atteso\n'}

function Editor({reports,onVault}:{reports:boolean;onVault:()=>void}){
 const s=useStateData(),r=route.use(),file=useRef<HTMLInputElement>(null)
 const filters=useNoteFilters(s,reports)
 const [requestedView,V]=useState('Scrivi'),[title,T]=useState(''),[content,C]=useState(''),[doc,D]=useState<Note|null>(null)
 const [history,H]=useState<number|null>(null),[review,reviewRename]=useState<Review|null>(null)
 const [loading,setLoading]=useState(false),saving=useRef(false)
 const view=s.profile.mode!=='advanced'&&requestedView==='Affianca'?'Scrivi':requestedView
 const [kind,K]=useState(reports?'report':'note'),[busy,B]=useState(false),[error,E]=useState('')
 const {list}=filters
 const dirty=title!==(doc?.title||'')||content!==(doc?.content||'')
 const drafts=useMemo(()=>editorDrafts(s.project,reports),[s.project,reports])
 const [draftIds,setDraftIds]=useState(()=>drafts.ids())
 const [ready,setReady]=useState(false)
 const [unsynced,setUnsynced]=useState(false)
 const rev=useMemo(()=>doc ? s.notes.find(n=>n.id===doc.id) : undefined,[s.notes,doc])
 const selectedIndex=useMemo(()=>doc ? list.findIndex(n=>n.id===doc.id) : -1,[list,doc])
 const hiddenNote=selectedIndex<0 && (!reports || rev?.kind==='report') ? rev : undefined
 useEffect(()=>{
  if(doc&&rev?.rev!==doc.rev){H(null);reviewRename(null)}
 },[doc?.id,doc?.rev,rev?.rev])
 const openId=useRef(0)
 const active=(token:number)=>token===openId.current && current().project===s.project && route.get()===r
 function fill(n:Note|null,t='',body=''){T(n?.title||t);C(n?.content??body);K(n?.kind||(reports?'report':'note'));D(n);E('');H(null);reviewRename(null);V(n&&reports?'Anteprima':'Scrivi')}
 async function load(id?:string,t='',body='',discard=false){
  const token=++openId.current
  setLoading(true);H(null);reviewRename(null)
  try{
   const cached=!discard&&!t&&!body?drafts.get(id||'new'):undefined
   if(cached){
    if(active(token)){
     fill(cached.doc);T(cached.title);C(cached.content);K(cached.kind);V('Scrivi');setReady(true)
    }
    return
   }
   const n=id&&id!=='new'?await api<Note>('note.read',{id,project:s.project}):null
   if(active(token)){
    if(discard){drafts.remove(id||'new');setDraftIds(drafts.ids())}
    fill(n,t,body);setReady(true);setUnsynced(false)
   }
  }finally{if(active(token))setLoading(false)}
 }
 function switchDoc(id?:string,t='',body=''){
  if(saving.current || route.get()!==r || current().project!==s.project)return
  const token=openId.current
  const replace=!id&&!!(t||body)&&draftIds.has('new')
  if((dirty&&unsynced)||replace)return confirmAction(tr("Abbandonare la bozza?"),tr("Le modifiche non salvate andranno perse."),tr("Continua"),()=>{if(active(token))return load(id,t,body,replace)})
  return load(id,t,body)
 }
 function discardDraft(){
  const token=openId.current
  confirmAction(tr("Abbandonare la bozza?"),tr("Le modifiche non salvate andranno perse."),tr("Scarta bozza"),()=>{
   if(active(token))return load(doc?.id,'','',true)
  })
 }
 useEffect(()=>{
  const release=()=>{openId.current++}
  const transfer = !reports && takeSearch('library', s.profile.id, s.project)
  if (transfer) filters.setQuery(transfer.query)
  const target = transfer ? transfer.first : r.target
  const requested = target && target !== 'vault' ? target : (drafts.last() ?? list.find(n => draftIds.has(n.id))?.id)
  void load(requested==='new'||s.notes.some(n=>n.id===requested)?requested:list[0]?.id).catch(fail)
  return release
 },[s.project,r])
 useEffect(()=>{
  if(!ready)return
  const id=doc?.id||'new'
  try{
   if(dirty)drafts.put({title,content,doc,kind})
   else drafts.remove(id)
   setDraftIds(ids=>ids.has(id)===dirty?ids:drafts.ids())
   setUnsynced(false)
  }catch{setUnsynced(true)}
 },[ready,title,content,doc,kind])
 async function save(copy=false,confirmed?:Review){
  if(saving.current||loading||!title.trim()||history!==null||(review&&!confirmed))return
  const token=openId.current
  if(!active(token))return
  saving.current=true; B(true)
  try{
   const args={project:s.project,title,content,kind,id:copy?undefined:doc?.id,rev:copy?undefined:doc?.rev}
   let rename
   if(!copy&&doc&&doc.title!==title.trim()){
    const plan=confirmed??await api<Review>('note.rename.preview',args)
    if(!active(token))return
    if(plan.count>0&&!confirmed){reviewRename(plan);return}
    rename={digest:plan.digest,consent:!!confirmed}
   }
   const n=await change<Note>('note.save',{...args,rename})
   if(!active(token))return
   drafts.remove(doc?.id||'new');setDraftIds(drafts.ids())
   openId.current++;D(n);T(n.title);C(n.content);H(null);reviewRename(null);E('');notify(tr('Versione {rev} salvata in Markdown',{rev:n.rev}))
   return n
  }catch(e){if(active(token)){reviewRename(null);E(e instanceof Error?e.message:String(e))}}finally{saving.current=false;B(false)}
 }
 useEffect(()=>{const shortcut=(e:KeyboardEvent)=>{if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();if(!document.querySelector('dialog[open]'))void save()}};window.addEventListener('keydown',shortcut);return ()=>window.removeEventListener('keydown',shortcut)})
 async function importFile(f:File){
  const token=openId.current
  if(f.size>2_000_000)throw Error('Il testo supera 2 MB')
  const body=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
  if(body.includes('\0'))throw Error('Il documento contiene dati binari')
  if(active(token))await switchDoc(undefined,f.name.replace(/\.[^.]+$/,''),body)
 }
 const toggle=(field:string)=>change('note.toggle',{project:s.project,id:doc?.id,field})
 const daily=()=>{
  const t=tr('Diario')+' '+new Intl.DateTimeFormat('sv-SE').format(new Date())
  const id=s.notes.find(n=>n.title===t)?.id
  return id?switchDoc(id):switchDoc(undefined,t,'## '+tr('Oggi')+'\n\n## '+tr('Prossime azioni')+'\n')
 }
 const [folded, fold] = useState(false)
 const titleInput = useRef<HTMLInputElement>(null)
 const indexRoot = useRef<HTMLElement>(null)
 const focusAfterReset = useRef<'note' | 'search' | null>(null)
 function resetList() {
   // Only change the index. Reloading the note here could replace a live draft.
   focusAfterReset.current = hiddenNote ? 'note' : 'search'
   filters.setQuery('')
   filters.tags.select('')
   filters.choose(hiddenNote?.archived ? 'Archivio' : 'Tutte')
 }
 useLayoutEffect(() => {
   const target = focusAfterReset.current
   if (!target) return
   focusAfterReset.current = null
   const root = indexRoot.current
   if (!root || document.querySelector('dialog[open]')) return
   const row = target === 'note' && root.querySelector<HTMLButtonElement>('.notelist [aria-current]')
   const control = row || root.querySelector<HTMLInputElement>('.searchbox input')
   control?.focus({preventScroll: true})
   control?.scrollIntoView({block: 'nearest', inline: 'nearest'})
 }, [filters.pageKey])
 const blocked = busy || loading || (dirty && unsynced)
 const usable = !!doc && !dirty && !!rev && rev.rev === doc.rev && !rev.excluded && !rev.archived
 const outdated = !!doc && !!rev && doc.rev !== rev.rev
 const sourceHint = !doc || usable ? '' :
   !rev ? tr('Questa nota non è più disponibile.') :
   rev.archived ? tr('Ripristina la nota per usarla come fonte.') :
   rev.excluded ? tr('La nota è esclusa dalla memoria. Puoi leggerla e cercarla, ma non allegarla alla chat.') :
   outdated ? tr('La versione salvata è cambiata. Stai leggendo la versione {rev}.', {rev: doc.rev}) :
   tr('Salva le modifiche per usare questa versione come fonte.')
 const count = list.length.toLocaleString(regional())
 const newLabel = tr(reports ? 'Nuovo report' : 'Nuova nota')
 const newDoc = async () => {
   await switchDoc()
   requestAnimationFrame(() => {
     if (!document.querySelector('dialog[open]')) titleInput.current?.focus()
   })
 }
 return <>
   <PageHead title={reports ? tr('Report') : tr('Biblioteca')}>
     {!reports && <>
       <Button className="plain library-link" disabled={blocked} onClick={() => go('canvas')}>
         <PanelsTopLeft size={17} />{tr('Canvas')}
       </Button>
       <Button className="plain library-link" disabled={blocked} onClick={() => go('graph')}>
         <Network size={17} />{tr('Grafo note')}
       </Button>
     </>}
     <Button disabled={busy || loading} onClick={() => file.current?.click()}>
       <Import size={17} />{tr('Importa')}
     </Button>
     <Button primary disabled={busy || loading} onClick={newDoc}><Plus size={17} />{newLabel}</Button>
   </PageHead>
   <input hidden ref={file} type="file" accept=".md,.txt,.markdown" onChange={e => {
     const f = e.target.files?.[0]
     e.target.value = ''
     if (f) void importFile(f).catch(fail)
   }} />
   <LibraryNav mode={reports ? 'reports' : 'library'} blocked={blocked} />
   <div className="library-body">
     <Button
       className="plain library-toggle"
       aria-controls="library-index"
       aria-expanded={!folded}
       onClick={() => fold(value => !value)}
     >
       <PanelLeft size={16} />
       {tr(folded ? 'Mostra elenco documenti' : 'Nascondi elenco documenti')}
       <small>{count}</small>
     </Button>
     <div className="noteslayout">
       <aside ref={indexRoot} id="library-index" className="panel column" data-folded={folded || undefined}>
         <div className="library-index-title">
           <h2>{tr(reports ? 'Report' : 'Note')} <small>{count}</small></h2>
           {!reports && (
             <Button className="icon" disabled={busy || loading} label={tr('Nota giornaliera')} onClick={daily}>
               <CalendarDays size={16} />
             </Button>
           )}
           <Button className="icon" label={tr('Apri cartella del progetto')}
             onClick={() => api('open.folder', {area: 'project', project: s.project})}>
             <FolderOpen size={16} />
           </Button>
         </div>
         <NoteFilters model={filters} hiddenNote={hiddenNote} switching={busy || loading} onReset={resetList} />
         <div className="list notelist">
           {draftIds.has('new') && (
             <Button className={'listrow ' + (!doc ? 'selected' : '')} onClick={() => switchDoc()}>
               <strong>{tr('Nuova bozza')}</strong>
               <small>{tr('Solo in questa sessione')}</small>
             </Button>
           )}
           <NotePage key={filters.pageKey} rows={list} selectedIndex={selectedIndex} render={n => (
             <Button
               key={n.id}
               className={'listrow ' + (doc?.id === n.id ? 'selected' : '')}
               aria-current={doc?.id === n.id ? 'true' : undefined}
               onClick={() => switchDoc(n.id)}
             >
               <strong>{!!n.favorite && <Star size={14} fill="currentColor" aria-label={tr('Preferita')} />} <bdi>{n.title}</bdi></strong>
               <small>
                 {draftIds.has(n.id) && <b>{tr('Bozza')} · </b>}
                 {!reports && n.kind === 'report' && <>{tr('Report del progetto')} · </>}
                 {date(n.modified)} · v{n.rev}{!!n.excluded && <> {tr('· Esclusa')}</>}
               </small>
               <NoteTagLine model={filters} id={n.id} />
             </Button>
           )} />
           {!list.length && !filters.search.pending && (filters.query.trim() || filters.activeTag || filters.filter !== 'Tutte'
             ? <Empty icon={Search} title={tr('Nessun risultato')} />
             : !draftIds.has('new') && <Empty icon={reports ? ScrollText : Notebook} title={tr('Raccolta vuota')}>
               {reports ? tr('Salva un risultato come report dalla vista Agenti.') : tr('Scrivi una nota o importa una copia Markdown.')}
             </Empty>)}
         </div>
         {(!reports || s.profile.mode === 'advanced') && (
           <div className="library-index-tools">
             {!reports && <Button className="small plain" disabled={blocked} onClick={onVault}>
               <FolderSync size={16} />{tr('Cartelle')}
             </Button>}
             {s.profile.mode === 'advanced' && (
               <Button className="plain small" disabled={busy || loading} onClick={async () => {
                 await change('note.reindex', {project: s.project}, 'Indice FTS5 ricostruito')
                 filters.search.retry()
               }}>
                 <RefreshCw size={15} />{tr('Ricostruisci indice')}
               </Button>
             )}
           </div>
         )}
       </aside>
       <article className="panel column" aria-busy={loading || busy} inert={loading || busy}>
         <div className="inline notehead">
           <input
             ref={titleInput}
             className="grow"
             aria-label={reports ? tr('Titolo del report') : tr('Titolo nota')}
             placeholder={reports ? tr('Titolo del report') : tr('Titolo della nota')}
             value={title}
             onChange={e => T(e.target.value)}
             maxLength={96}
           />
           {doc && <>
             <Button className="icon" label={tr('Preferita')} aria-pressed={!!rev?.favorite} onClick={() => toggle('favorite')}>
               <Star size={17} fill={rev?.favorite ? 'currentColor' : 'none'} />
             </Button>
             <Button className="icon" label={tr('Copia collegamento stabile')} onClick={() => copyReference(doc.id, doc.title)}>
               <Link2 size={17} />
             </Button>
             <Button className="icon" disabled={doc.rev !== rev?.rev} label={tr('Cronologia versioni')} onClick={() => H(openId.current)}>
               <History size={17} />
             </Button>
           </>}
           <Button disabled={busy || loading || !title.trim()} primary onClick={() => save()} aria-keyshortcuts="Control+s">
             <Save size={16} />{tr('Salva')}
           </Button>
         </div>
         <div className="library-modes">
           <Tabs
             items={s.profile.mode === 'advanced' ? ['Scrivi','Anteprima','Affianca'] : ['Scrivi','Anteprima']}
             value={view}
             onChange={V}
           />
           {!doc && !content ? (
             <div>
               <Select
                 label={tr('Modello nota')}
                 items={['Modello di nota…', ...Object.keys(templates)].map(x => [x, tr(x)])}
                 value="Modello di nota…"
                 onChange={v => C((templates[v] || '').replace(/^## (.+)$/gm, (_, heading: string) => '## ' + tr(heading)))}
               />
             </div>
           ) : (
             <small>
               {dirty ? tr('Bozza · Ctrl S') : doc ? tr('Versione') + ' ' + doc.rev : 'Markdown'}
               {' · '}{content.length.toLocaleString(regional())} {tr('caratteri')}
             </small>
           )}
         </div>
         {unsynced ? <div role="alert" className="callout">{tr('La bozza è troppo grande. Salva la nota prima di cambiare vista.')}</div>
           : !!content && !title.trim() && <small role="status">{tr('Aggiungi un titolo per salvare.')}</small>}
         {error && <div role="alert" className="callout">
           {tr(error)}<Button onClick={() => save(true)}>{tr('Salva copia')}</Button>
         </div>}
         <div className="editorContent">
           {view !== 'Anteprima' && <CodeMirror
             key={doc?.id || 'new'}
             aria-label={tr('Testo Markdown')}
             value={content}
             theme={document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'}
             extensions={extensions}
             onChange={C}
             basicSetup={{lineNumbers: false, foldGutter: false, highlightActiveLine: false}}
             placeholder={tr('Scrivi in Markdown. Usa [[Titolo]] per collegare una nota…')}
           />}
           {view !== 'Scrivi' && <RichText text={content || tr('Nessun testo da mostrare.')} />}
         </div>
         <div className="minipanels">
           {sourceHint && <div className="library-source-status">
             <small role="status">{sourceHint}</small>
             {doc && outdated && !rev?.archived && !rev?.excluded && !error && (
               dirty
                 ? <Button className="small" disabled={!title.trim()} onClick={() => save(true)}>{tr('Salva copia')}</Button>
                 : <Button className="small" onClick={() => switchDoc(doc.id)}>{tr('Ricarica la nota')}</Button>
             )}
           </div>}
           {doc && usable && <>
             <Button onClick={() => go('chat', 'note:' + doc.id)}><MessageSquare size={16} />{tr('Usa in chat')}</Button>
             <Button onClick={() => go('automations', 'note:' + doc.id + ':' + doc.rev)}>
               <Network size={16} />{tr('Automatizza')}
             </Button>
           </>}
           <Button className="plain" onClick={() => exportText('# ' + title + '\n\n' + content)} disabled={!content}>
             <Download size={16} />{tr('Esporta')}
           </Button>
           {doc && <>
             <Button className="plain" onClick={() => toggle('excluded')}>
               {rev?.excluded ? <Eye size={16} /> : <EyeOff size={16} />}
               {rev?.excluded ? tr('Riammetti in memoria') : tr('Escludi dalla memoria')}
             </Button>
             <Button className="plain" onClick={() => toggle('archived')}>
               <Archive size={16} />{rev?.archived ? tr('Ripristina') : tr('Archivia')}
             </Button>
           </>}
           {dirty && <Button className="plain" onClick={discardDraft}>{tr('Scarta bozza')}</Button>}
         </div>
       </article>
     </div>
   </div>
 {doc&&history!==null&&history===openId.current&&rev?.rev===doc.rev&&<NoteHistory key={doc.id+':'+doc.rev} project={s.project} note={doc} dirty={dirty}
  close={()=>H(null)} restore={v=>{
   if(!active(history)||v.id!==doc.id||current().notes.find(n=>n.id===doc.id)?.rev!==doc.rev)return
   T(v.title);C(v.content);H(null);E('');V('Scrivi')
  }}/>}
 {doc&&review&&<RenameReview note={doc} title={title.trim()} plan={review} busy={busy} onClose={()=>reviewRename(null)} onConfirm={()=>save(false,review)}/>}</>
}
export default function Library({mode}:{mode:'library'|'reports'}){
 const s=useStateData(),r=route.use(),[show,vault]=useState(false)
 useEffect(()=>{if(r.target==='vault')vault(true)},[r])
 const scope = JSON.stringify([s.profile.id, s.project, mode])
 return <><Editor key={scope} reports={mode==='reports'} onVault={()=>vault(true)}/>{show&&<Vault onClose={()=>vault(false)}/>}</>
}

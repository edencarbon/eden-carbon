import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {api,change,current,go,route} from '../client'
import {hasSearch,quote,sourceTicket,validQuery,type IndexInfo,type Match,type Passage,type Result,type Scope,type Summary} from './model'

type Activity='status'|'find'|'index'|'clear'|'copy'|'download'|'import'
type Task={id:string;kind:Activity;stop:boolean}
type Output={insert:(text:string,recipient:string)=>void;close:()=>void}
const operation=()=>crypto.randomUUID().replaceAll('-','')
const cancelled='Ricerca locale interrotta.'
const stale='La nota o il progetto è cambiato. Ripeti la ricerca.'

export function useRecall(scope:Scope,output:Output,initialQuery:string){
  const [status,setStatus]=useState<Summary>()
  const [query,setQuery]=useState(()=>validQuery(initialQuery)?initialQuery.trim():'')
  const [semantic,setSemantic]=useState(false)
  const [result,setResult]=useState<Result>()
  const [busy,setBusy]=useState<Activity>()
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [stopping,setStopping]=useState(false)
  const task=useRef<Task|null>(null)
  const destination=useRef(output)
  const page=useRef(route.get().view)
  useLayoutEffect(()=>{destination.current=output})
  function same(){
    const s=current()
    return s?.project===scope.project && s.chat===scope.chat && route.get().view===page.current
  }
  function stop(){
    const work=task.current
    if(!work || work.stop || (work.kind!=='find' && work.kind!=='index'))return
    work.stop=true
    void api('recall.cancel',{...scope,operation:work.id}).catch(()=>{})
  }
  async function run(kind:Activity,fn:(op:string,live:()=>boolean)=>Promise<void>){
    if(task.current || !same())return
    const handle={id:operation(),kind,stop:false}
    const live=()=>task.current===handle && !handle.stop && same()
    task.current=handle
    setBusy(kind);setStopping(false);setError('');setNotice('')
    try{await fn(handle.id,live)}
    catch(e){
      if(live()){
        setError(e instanceof Error?e.message:String(e))
        if(kind==='copy' || kind==='find' || kind==='index' || kind==='clear'){
          // Preserve an insertion rejected only for draft length. Other
          // failures require a new search against the current revision.
          if(kind!=='copy' || !(e instanceof Error))setResult(undefined)
          try{
            const next=await api<Summary>('recall.status',scope)
            if(live()){
              if(next.index.revision!==status?.index.revision)setResult(undefined)
              setStatus(next)
              if(!hasSearch(next))setSemantic(false)
            }
          }catch{/* retain the actionable error */}
        }
      }
    }finally{
      if(task.current===handle){
        if(handle.stop && same()){
          setNotice(cancelled);setResult(undefined)
          try{
            const next=await api<Summary>('recall.status',scope)
            if(task.current===handle && same())setStatus(next)
          }catch{/* allow manual refresh */}
        }
        if(task.current===handle){task.current=null;setBusy(undefined);setStopping(false)}
      }
    }
  }
  function load(){
    return run('status',async(_,live)=>{
      setResult(undefined)
      const next=await api<Summary>('recall.status',scope)
      if(live()){setStatus(next);setSemantic(hasSearch(next))}
    })
  }
  useEffect(()=>{
    void load()
    return ()=>{stop();task.current=null}
  },[scope.project,scope.chat])

  function build(days:number){
    if(!status?.ready || status.index.covered>=status.index.bytes)return
    return run('index',async(id,live)=>{
      setResult(undefined)
      let from=status.index
      // Only process a subsequent batch if the last committed range grew.
      // EDEN checks the reviewed inventory again before *each* commit.
      while(live() && from.covered<from.bytes){
        const index=await api<IndexInfo>('recall.index',{...scope,operation:id,days,revision:from.revision,consent:true})
        if(!live())return
        if(index.bytes!==from.bytes || index.covered<=from.covered || index.covered>from.bytes)throw Error(stale)
        from=index
        setStatus({...status,index})
      }
      if(live()){setNotice('Indice aggiornato. Puoi cercare anche per significato.');setSemantic(true)}
    })
  }
  function clear(){
    if(!status)return
    return run('clear',async(_,live)=>{
      setResult(undefined)
      await api('recall.clear',{...scope,revision:status.index.revision,consent:true})
      if(!live())return
      setSemantic(false)
      const next=await api<Summary>('recall.status',scope)
      if(live()){setStatus(next);setNotice('Indice eliminato. Le note sono ancora nella Biblioteca.')}
    })
  }
  function find(){
    if(!status || !validQuery(query))return
    return run('find',async(id,live)=>{
      setResult(undefined)
      const next=await api<Result>('recall.find',{...scope,operation:id,query:query.trim(),revision:status.index.revision,semantic:semantic && hasSearch(status)})
      if(live())setResult(next)
    })
  }
  function take(hit:Match,recipient:string){
    if(!result?.hits.includes(hit))return
    return run('copy',async(_,live)=>{
      const checked=await api<Passage>('recall.take',{...scope,...sourceTicket(hit)})
      if(!live())return
      if(checked.stamp!==hit.stamp || checked.text!==hit.text || checked.title!==hit.title || checked.id!==hit.id || checked.rev!==hit.rev)throw Error(stale)
      destination.current.insert(quote(checked),recipient)
      destination.current.close()
    })
  }
  function install(mode:'download'|'import'){
    if(!status || status.ready)return
    return run(mode,async(_,live)=>{
      if(mode==='download'){
        if(current().profile.offline)return
        await change('download.start',{id:status.item.id,consent:true})
        if(live()){destination.current.close();go('downloads')}
      }else{
        await change('component.import',{code:'recall-e5',consent:true})
        if(!live())return
        const next=await api<Summary>('recall.status',scope)
        if(live())setStatus(next)
      }
    })
  }
  return {status,query,semantic,result,busy,error,notice,stopping,load,build,clear,find,take,install,
    edit:(q:string)=>{setQuery(q);setResult(undefined);setNotice('');setError('')},
    toggle:(v:boolean)=>{setSemantic(v);setResult(undefined);setNotice('');setError('')},
    cancel:()=>{setStopping(true);stop()},
    close:()=>{stop();task.current=null;output.close()}}
}

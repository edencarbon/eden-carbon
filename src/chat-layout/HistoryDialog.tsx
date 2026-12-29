import {useState} from 'react'
import {ArrowRight,MessagesSquare,SquarePen} from 'lucide-react'
import {date,selectChat,useStateData} from '../client'
import {tr,localTitle} from '../i18n'
import {titleSearch} from '../titleSearch'
import {Button,Dialog,SearchBox} from '../ui'
import {searchHistory} from '../library/historySearch'
import {chatCaption,chatPositions,isChatDraft} from './chatTitles'
import {DeleteChat} from './DeleteChat'

export function HistoryDialog({initial=''}:{initial?:string}){
 const s=useStateData(),[q,Q]=useState(initial),[drafts,filterDrafts]=useState(false)
 const search=titleSearch(q)
 const positions=chatPositions(s.chats)
 const draftCount=s.chats.filter(isChatDraft).length
 const onlyDrafts=drafts&&draftCount>0
 const matches=s.chats.filter(c=>(!onlyDrafts||isChatDraft(c))&&search.test(localTitle(c.title)))
 return <Dialog title={tr("Cronologia")}>
 <div className="history-query">
   <SearchBox placeholder={tr("Cerca per titolo")} autoFocus value={q} onChange={Q}/>
   {draftCount>0&&<Button className="small" aria-pressed={onlyDrafts}
     onClick={()=>filterDrafts(!onlyDrafts)} data-history-drafts="">
     <SquarePen size={15} aria-hidden/>{tr('Bozze')} · {draftCount}
   </Button>}
 </div>
 <div className="list history-chats">{matches.map(c=>{
   const title=localTitle(c.title),position=positions.get(c.id)
   const description=chatCaption(c,position,title)
   return <div key={c.id} className="chat-list-item">
     <Button className={'listrow '+(c.id===s.chat?'selected':'')} onClick={()=>selectChat(c.id)}
       aria-current={c.id===s.chat?'true':undefined}>
       <MessagesSquare size={19} aria-hidden/><span className="grow">
         <bdi>{title}</bdi>
         {title!==tr('Bozza')&&isChatDraft(c)&&<small className="history-draft">{tr('Bozza')}</small>}
       </span>
       <small>{position&&position+' · '}{date(c.modified)}</small>
     </Button>
     <DeleteChat chat={c} displayTitle={description}/>
   </div>
 })}{!matches.length&&<p role="status">{tr("Nessun titolo corrispondente.")}</p>}</div>
 {!onlyDrafts&&<Button onClick={()=>searchHistory(s.profile.id,s.project,q)}>{tr("Cerca anche nei messaggi")} <ArrowRight/></Button>}</Dialog>
}

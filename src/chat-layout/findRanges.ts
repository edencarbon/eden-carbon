import {findOffsets,findQuery,indexText} from './findText'

type Piece={node:Text;start:number}
type Block={text:ReturnType<typeof indexText>;pieces:Piece[];query?:string;offsets:number[]}
type Found={block:Block;first:number;seq:string;inMessage:number}
export type Location={seq:string;ordinal:number}

// Keep links' visible captions, paragraphs, table cells and code. Neither
// Markdown syntax, link targets nor the renderer's copy button are messages.
const messageBody='.bubble.user > div:first-child,.bubble.assistant > .markdown,.bubble.assistant > .stream'
const ignored='.rich-code-tools,.cursor,[hidden],[aria-hidden=true]'

// Use a single visible passage for Ctrl+F. Text selected in the editor,
// another pane or an action row must never become part of the query.
export function selectedPassage(box:HTMLElement|null){
  const selection=window.getSelection()
  if(!box||!selection||selection.isCollapsed||selection.rangeCount!==1)return
  const range=selection.getRangeAt(0)
  const node=range.commonAncestorContainer
  const element=node instanceof Element?node:node.parentElement
  const body=element?.closest(messageBody)
  if(!body||!box.contains(body)||element?.closest(ignored))return
  for(const control of body.querySelectorAll(ignored))if(range.intersectsNode(control))return
  const text=selection.toString().trim().replace(/\s+/gu,' ')
  if(text&&text.length<=256)return {text,range:range.cloneRange()}
}

function readBody(body:HTMLElement):Block[]{
  const blocks:Block[]=[]
  let pieces:Piece[]=[],text='',parent:Element|null=null
  function finish(){
    if(text.trim())blocks.push({text:indexText(text),pieces,offsets:[]})
    pieces=[]
    text=''
  }
  const walk=document.createTreeWalker(body,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT)
  for(let n=walk.nextNode();n;n=walk.nextNode()){
    if(n instanceof HTMLBRElement)finish()
    if(!(n instanceof Text)||!n.length)continue
    const el=n.parentElement
    if(!el||el.closest(ignored))continue
    const group=el.closest('p,li,th,td,h1,h2,h3,h4,h5,h6,pre,blockquote')
    if(group!==parent){finish();parent=group}
    pieces.push({node:n,start:text.length})
    text+=n.data
  }
  finish()
  return blocks
}

function position(pieces:Piece[],offset:number){
  let low=0,high=pieces.length
  while(high-low>1){
    const mid=(low+high)>>>1
    if(pieces[mid].start<=offset)low=mid
    else high=mid
  }
  return pieces[low]
}

// Retain only the current query's offsets. A streaming update invalidates
// the changed message, leaving completed answers and their offsets intact.
export class TranscriptIndex{
  private cache=new WeakMap<HTMLElement,Block[]>()
  invalidate(mutations:MutationRecord[]){
    for(const mutation of mutations){
      const target=mutation.target
      const el=target instanceof Element?target:target.parentElement
      const body=el?.closest<HTMLElement>(messageBody)
      if(body)this.cache.delete(body)
    }
  }
  search(box:HTMLElement,query:string){
    const found:Found[]=[]
    let count=0
    if(query)for(const body of box.querySelectorAll<HTMLElement>(messageBody)){
      const seq=body.parentElement?.dataset.chatSeq
      if(seq===undefined)continue
      const blocks=this.cache.get(body)??readBody(body)
      this.cache.set(body,blocks)
      const first=count
      for(const block of blocks){
        if(block.query!==query){
          block.offsets=findOffsets(block.text,query)
          block.query=query
        }
        if(!block.offsets.length)continue
        found.push({block,seq,first:count,inMessage:count-first})
        count+=block.offsets.length/2
      }
    }
    function locate(mark:Location){
      const row=found.find(item=>item.seq===mark.seq&&mark.ordinal>=item.inMessage&&
        mark.ordinal<item.inMessage+item.block.offsets.length/2)
      return row?row.first+mark.ordinal-row.inMessage:-1
    }
    function at(index:number){
      if(index<0||index>=count)return
      let low=0,high=found.length
      while(high-low>1){
        const mid=(low+high)>>>1
        if(found[mid].first<=index)low=mid
        else high=mid
      }
      const {seq,first,inMessage,block:{pieces,offsets}}=found[low]
      const offset=2*(index-first)
      const start=offsets[offset],end=offsets[offset+1]
      const a=position(pieces,start),b=position(pieces,end-1)
      const range=new Range()
      range.setStart(a.node,start-a.start)
      range.setEnd(b.node,end-b.start)
      return {range,mark:{seq,ordinal:inMessage+index-first}}
    }
    // Ranges are in document order. For repeated phrases, begin at the
    // selected occurrence without constructing a Range for every match.
    function within(selection:Range){
      if(!box.contains(selection.commonAncestorContainer))return -1
      let low=0,high=count
      while(low<high){
        const mid=(low+high)>>>1
        const {range}=at(mid)!
        if(selection.comparePoint(range.startContainer,range.startOffset)<0)low=mid+1
        else high=mid
      }
      const range=at(low)?.range
      return range&&selection.comparePoint(range.startContainer,range.startOffset)===0&&
        selection.comparePoint(range.endContainer,range.endOffset)===0?low:-1
    }
    return {count,at,locate,within}
  }
}

// SQLite searches the saved source. Only highlight a match in the actual
// text of the winning row, never in hidden Markdown or a neighboring reply.
export function projectPassage(row:HTMLElement,query:string){
  const hit=new TranscriptIndex().search(row,findQuery(query)).at(0)
  if(!hit)return
  const mark=CSS.highlights&&typeof Highlight!=='undefined'?new Highlight(hit.range):undefined
  if(mark)CSS.highlights.set('eden-project-hit',mark)
  return {range:hit.range,clear(){
    if(mark&&CSS.highlights.get('eden-project-hit')===mark)CSS.highlights.delete('eden-project-hit')
  }}
}

export function paint(results:ReturnType<TranscriptIndex['search']>,selected:number){
  const hit=results.at(selected)
  if(!hit)return
  const {range}=hit
  const row=range.startContainer.parentElement?.closest<HTMLElement>('.bubble')
  if(!CSS.highlights||typeof Highlight==='undefined'){
    if(row)row.dataset.findResult=''
    return ()=>{if(row)delete row.dataset.findResult}
  }
  // Creating a Range per letter in a long answer would slow down typing.
  // Limit only the simultaneous paint, keeping every result navigable.
  const neighbors=new Highlight()
  const first=Math.max(0,Math.min(selected-80,results.count-161))
  for(let i=first;i<Math.min(first+161,results.count);i++){
    if(i!==selected)neighbors.add(results.at(i)!.range)
  }
  const active=new Highlight(range)
  CSS.highlights.set('eden-chat-match',neighbors)
  CSS.highlights.set('eden-chat-current',active)
  return ()=>{
    if(CSS.highlights.get('eden-chat-match')===neighbors)CSS.highlights.delete('eden-chat-match')
    if(CSS.highlights.get('eden-chat-current')===active)CSS.highlights.delete('eden-chat-current')
  }
}

// Only move the message pane and the code/table viewport. scrollIntoView
// on an ancestor would also move the composer or the window.
export function reveal(box:HTMLElement,range:Range,horizontalOnly=false){
  const node=range.startContainer.parentElement
  const overflow=node?.closest<HTMLElement>('pre,.rich-table')
  const rect=range.getBoundingClientRect()
  if(overflow){
    const clip=overflow.getBoundingClientRect()
    if(rect.left<clip.left+8||rect.right>clip.right-8)
      overflow.scrollLeft+=rect.left-clip.left-Math.max(8,(clip.width-rect.width)/2)
  }
  if(horizontalOnly)return
  const pane=box.getBoundingClientRect()
  box.scrollTop+=rect.top-pane.top-Math.max(8,(pane.height-rect.height)*.4)
}

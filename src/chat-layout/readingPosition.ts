// Remember the paragraph at the top of the viewport, rather than a pixel
// count for the whole transcript. A zoom or sidebar change can wrap every
// earlier message onto a different number of lines.
function firstVisible(parent:Element, top:number) {
  const rows=parent.children
  let low=0, high=rows.length
  while(low<high){
    const middle=(low+high)>>>1
    const rect=rows[middle].getBoundingClientRect()
    if(rect.bottom<=top||!rect.height)low=middle+1
    else high=middle
  }
  return rows.item(low)
}

function glyphTop(text:Text,index:number){
  if(index<0||index>=text.length)return
  const range=document.createRange()
  range.setStart(text,index)
  range.setEnd(text,index+1)
  const rect=range.getBoundingClientRect()
  if(rect.height)return rect.top
}

// A streaming reply grows below the reader. A percentage of its height
// would advance by whole screens on an unrelated refresh. Instead, capture
// a character on the first visible line, without disturbing the selection.
type ReadingLine={text:Text;index:number;offset:number}
function streamPosition(stream:Element,top:number):ReadingLine|undefined{
  const rect=stream.getBoundingClientRect()
  const text=stream.firstChild
  if(!(text instanceof Text)||!text.length||rect.top>top)return
  const caret=document.caretPositionFromPoint?.(rect.left+3,top+9)
  if(!caret||caret.offsetNode!==text)return
  const index=Math.min(caret.offset,text.length-1)
  const y=glyphTop(text,index)
  if(y!==undefined)return {text,index,offset:y-top}
}

function lineTop(row:Element,{text,index}:ReadingLine){
  if(row.contains(text))return glyphTop(text,index)
  // Markdown replaces the stream. Only reuse an unambiguous bit of the
  // same line, since formatting can split or omit the raw text.
  const body=row.querySelector(':scope > .markdown')
  if(!body)return
  const raw=text.data
  const start=Math.max(raw.lastIndexOf('\n',index-1)+1,index-14)
  const fragment=raw.slice(start,index+32).split('\n')[0].replace(/^\s*(?:[-+*]|\d+[.)])\s+/,'')
  const quote=fragment.split(/[*_`~#>|\[\]]+/).map(s=>s.trim())
    .find(s=>s.length>=8&&raw.indexOf(s)===raw.lastIndexOf(s))
  if(!quote)return
  const local=Math.max(0,Math.min(index-raw.indexOf(quote),quote.length-1))
  const walk=document.createTreeWalker(body,NodeFilter.SHOW_TEXT)
  for(let node=walk.nextNode();node;node=walk.nextNode()){
    if(!(node instanceof Text))continue
    const found=node.data.indexOf(quote)
    if(found!==-1)return glyphTop(node,found+local)
  }
}

export function readingPosition(box:HTMLElement) {
  const top=box.getBoundingClientRect().top
  const first=firstVisible(box,top)
  // When the paging button itself is visible, the first message below it
  // is the landmark that will still exist after the oldest page arrives.
  const message=first?.hasAttribute('data-earlier')?first.nextElementSibling:first
  if(!message?.classList.contains('bubble'))return
  const seq=Number(message.getAttribute('data-chat-seq'))
  const body=message.querySelector(':scope > .markdown')
  const block=body&&body.getBoundingClientRect().top<=top?firstVisible(body,top):null
  const row=block??message
  const index=body&&block?Array.prototype.indexOf.call(body.children,block):-1
  const rect=row.getBoundingClientRect()
  if(!rect.height)return
  const offset=top-rect.top
  const fraction=offset/rect.height
  const stream=!body&&message.querySelector(':scope > .stream')
  const line=stream?streamPosition(stream,top):undefined
  return ()=>{
    // A row moving from the live snapshot into read-only history will be
    // remounted. Its sequence still identifies the same message and block.
    const replacement=!box.contains(row)&&Number.isSafeInteger(seq)&&seq>0?
      box.querySelector('[data-chat-seq="'+seq+'"]'):null
    const target=replacement?
      (index>=0&&replacement.querySelector(':scope > .markdown')?.children.item(index))||replacement:row
    if(!box.contains(target))return
    const edge=box.getBoundingClientRect().top
    const y=line&&lineTop(target,line)
    const next=target.getBoundingClientRect()
    const shift=line&&y!==undefined
      ?y-edge-line.offset
      :next.top-edge+(offset>0&&!stream?next.height*fraction:offset)
    if(Math.abs(shift)>=1)box.scrollTop+=shift
  }
}

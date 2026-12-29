// Match the displayed words while keeping UTF-16 offsets into the original
// text. Spaces, CRLF and decomposed accents do not all occupy a single unit.
type Correction={end:number;extra:number}
interface IndexedText {folded:string;corrections:Correction[]}

export function indexText(text:string):IndexedText{
  const corrections:Correction[]=[]
  let extra=0
  const folded=text.replace(/\s+|\P{M}\p{M}+|[^\x00-\x7f]/gu,(input,at:number)=>{
    const part=/^\s/u.test(input)?' ':
      /^\p{Script=Latin}/u.test(input)?input.normalize('NFD').replace(/\p{M}/gu,''):input
    if(part.length!==input.length){
      extra+=input.length-part.length
      corrections.push({end:at+input.length-extra,extra})
    }
    return part
  }).toLowerCase()
  return {folded,corrections}
}

export const findQuery=(query:string)=>indexText(query.trim()).folded

// A flat array of pairs is cheap even for a frequent single-letter match.
// Both source offsets and normalization corrections advance monotonically.
export function findOffsets({folded,corrections}:IndexedText,needle:string){
  const offsets:number[]=[]
  if(!needle)return offsets
  let next=0,extra=0
  function original(at:number){
    while(next<corrections.length&&corrections[next].end<=at)extra=corrections[next++].extra
    return at+extra
  }
  for(let at=folded.indexOf(needle);at>=0;at=folded.indexOf(needle,at+needle.length)){
    offsets.push(original(at),original(at+needle.length))
  }
  return offsets
}

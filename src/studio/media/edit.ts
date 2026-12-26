export type Cut=[number,number]
export type Cue={from:number,to:number,text:string}
export type Recipe={cuts:Cut[]; speed:number; gain:number; muted:boolean; fade:number; ratio:'original'|'square'|'portrait'|'wide'; size:number; format:'mp4'|'webm'|'wav'|'gif'}
export type Media={video:number|null;audio:number|null;duration:number;fps:number;bitrate:number;width:number;height:number}
export type Clip={ticket:string;name:string;bytes:number;preview:number;chunk:number;source:Media;sha256:string;peaks:number[]}
export type Edit={recipe:Recipe;cues:Cue[]}
export type Draft=Edit&{type:'media.1';version?:1;sha256:string}
export type Snapshot={past:Edit[];now:Edit;future:Edit[]}
export type Report={name:string;bytes:number;media:Media;sha256:string}

export function initial(source:Media):Edit{
 return {recipe:{cuts:[[0,source.duration]],speed:100,gain:100,muted:false,fade:0,ratio:'original',size:0,format:source.video===null?'wav':'webm'},cues:[]}
}
export const lengthMs=(recipe:Recipe)=>Math.round(recipe.cuts.reduce((sum,[from,to])=>sum+to-from,0)*100/recipe.speed)
export const limit=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v))
export function outputAt(ms:number,recipe:Recipe){
 return Math.round(recipe.cuts.reduce((sum,[from,to])=>sum+limit(ms-from,0,to-from),0)*100/recipe.speed)
}
export function normalize(recipe:Recipe):Recipe{
 const fade=Math.min(recipe.fade,Math.floor(lengthMs(recipe)/2))
 return {...recipe,muted:recipe.format==='wav'?false:recipe.muted,fade}
}
export function dimensions(source:Media,r:Recipe){
 if(r.format==='wav')return {width:0,height:0}
 const [a,b]=r.ratio==='portrait'?[9,16]:r.ratio==='wide'?[16,9]:r.ratio==='square'?[1,1]:[source.width,source.height]
 const native=Math.min(source.width,source.height)
 const edge=r.format==='gif'?Math.min(360,native):r.size||Math.min(1080,native)
 const even=(n:number)=>Math.max(2,Math.floor(n/2)*2)
 const long=even(edge*Math.max(a,b)/Math.min(a,b))
 const small=even(edge)
 return a>=b?{width:long,height:small}:{width:small,height:long}
}
export function estimate(clip:Media,r:Recipe){
 const {width,height}=dimensions(clip,r)
 const rate=r.format==='wav'?1536000:r.format==='gif'?8000000:(width*height<=1280*720?4000000:8000000)+(clip.audio!==null&&!r.muted?160000:0)
 return Math.ceil(rate*lengthMs(r)/8000)
}
export const pad=(v:number,n=2)=>String(v).padStart(n,'0')
export function clock(ms:number,precision=2){
 const n=Math.max(Math.round(ms),0)
 const whole=`${pad(Math.floor(n/60000))}:${pad(Math.floor(n/1000)%60)}`
 return precision?whole+'.'+pad(n%1000,3).slice(0,precision):whole
}
function stamp(ms:number,ext:'vtt'|'srt'){
 const hh=pad(Math.floor(ms/3_600_000))
 const time=clock(ms%3_600_000,3)
 return hh+':'+(ext==='srt'?time.replace('.',','):time)
}
function parseStamp(value:string){
 const match=/^(?:(\d{1,2}):)?([0-5]\d):([0-5]\d)[.,](\d{1,3})$/.exec(value)
 if(!match)return NaN
 return (+match[1]||0)*3600000 + +match[2]*60000 + +match[3]*1000 + +match[4].padEnd(3,'0')
}
export function parseSubtitles(body:string,duration:number){
 const result:Cue[]=[]
 const parts=body.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().split(/\n[ \t]*\n+/)
 for(const part of parts){
  const lines=part.trim().split('\n')
  if(/^(WEBVTT|NOTE|STYLE|REGION)(\s|$)/.test(lines[0]))continue
  if(!lines[0].includes('-->'))lines.shift()
  const match=/^(\S+)\s+-->\s+(\S+)/.exec(lines.shift()||'')
  if(!match)throw Error('Controlla il formato dei sottotitoli')
  const from=parseStamp(match[1]),to=Math.min(duration,parseStamp(match[2]))
  const text=lines.join('\n').replace(/<[^<>]*>/g,'').trim()
  if(from>=duration)continue
  if(!(from>=0&&to>from&&text&&text.length<=1000)||result.length>=2000||text.includes('\0'))throw Error('Controlla il formato dei sottotitoli')
  result.push({from,to,text})
 }
 if(!result.length)throw Error('Nessuna battuta nel file selezionato')
 return result.sort((a,b)=>a.from-b.from)
}
export function sidecar(edit:Edit,format:'srt'|'vtt'){
 const {recipe,cues}=edit
 const entries:string[]=[]
 for(const cue of [...cues].sort((a,b)=>a.from-b.from)){
   const from=outputAt(cue.from,recipe),to=outputAt(cue.to,recipe)
   const text=cue.text.trim().replace(/\r\n?/g,'\n').replace(/\n\s*\n/g,'\n').replaceAll('-->','→').replaceAll('<','‹').replaceAll('>','›')
   if(to<=from||!text)continue
   entries.push((format==='srt'?entries.length+1+'\n':'')+stamp(from,format)+' --> '+stamp(to,format)+'\n'+text)
 }
 if(!entries.length)throw Error('Nessun sottotitolo nei segmenti selezionati')
 return (format==='vtt'?'WEBVTT\n\n':'')+entries.join('\n\n')+'\n'
}
// Treat restored object data as untrusted. Never accept a path or a renderer ticket.
export function readDraft(value:unknown,duration?:number):Draft{
 const raw=value as Draft,recipe=raw?.recipe
 const bad=()=>{throw Error('Montaggio non valido')}
 if(raw?.type!=='media.1'||typeof raw.sha256!=='string'||!/^[a-f0-9]{64}$/.test(raw.sha256)||!recipe||!Array.isArray(raw.cues)||raw.cues.length>2000)bad()
 const {cuts,format,ratio,speed,size,gain,muted,fade}=recipe
 if(!Array.isArray(cuts)||!cuts.length||cuts.length>16||!['mp4','wav','webm','gif'].includes(format)||!['original','portrait','wide','square'].includes(ratio)||![50,75,100,125,150,200].includes(speed)||![0,720,1080].includes(size)||!Number.isInteger(gain)||gain<0||gain>100||typeof muted!=='boolean'||!Number.isInteger(fade)||fade<0||fade>5000)bad()
 const max=duration??600000
 let cursor=0
 for(const cut of cuts){
  if(!Array.isArray(cut)||cut.length!==2||!cut.every(Number.isSafeInteger)||cut[0]<cursor||cut[1]-cut[0]<200||cut[1]>max)bad()
  cursor=cut[1]
 }
 const cues=raw.cues.map(c=>{
  if(!c||typeof c.text!=='string'||c.text.length>1000||!Number.isSafeInteger(c.from)||!Number.isSafeInteger(c.to)||c.from<0||c.to<=c.from||c.to>max)bad()
  return {from:c.from,to:c.to,text:c.text}
 })
 return {type:'media.1',sha256:raw.sha256,cues,recipe:normalize({cuts,format,ratio,speed,size,gain,muted,fade})}
}

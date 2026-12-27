// Monitor metadata and the system-approved preview have separate lifetimes.
// A video label is not a trusted monitor id or a window handle.
export type Display = {
 id:string; number:number; x:number; y:number; width:number; height:number
 primary:boolean; current:boolean; moveRestricted:boolean
}
export type Application = {key:string; name:string}
export type WindowList = {session:string; windows:Application[]}
const badLayout='La disposizione degli schermi è cambiata. Aggiorna l’elenco.'
const badList='Torna in EDEN e aggiorna le finestre disponibili.'
const record=(x:unknown):x is Record<string,unknown>=>x!==null && typeof x==='object' && !Array.isArray(x)
const key=(x:unknown,size=32):x is string=>typeof x==='string' && x.length===size && /^[0-9a-f]+$/.test(x)
const whole=(x:unknown,min:number,max:number):x is number=>typeof x==='number' && Number.isSafeInteger(x) && x>=min && x<=max
export function layout(data:unknown):Display[]{
 if(!Array.isArray(data)||!data.length||data.length>64)throw Error(badLayout)
 const ids=new Set<string>(),numbers=new Set<number>()
 for(const item of data){
  if(!record(item)||!key(item.id,64)||ids.has(item.id)||!whole(item.number,1,999)||numbers.has(item.number)||
     !whole(item.x,-2147483648,2147483647)||!whole(item.y,-2147483648,2147483647)||
     !whole(item.width,1,131072)||!whole(item.height,1,131072)||
     typeof item.current!=='boolean'||typeof item.primary!=='boolean'||
     typeof item.moveRestricted!=='boolean'||(item.moveRestricted&&!item.primary))throw Error(badLayout)
  ids.add(item.id);numbers.add(item.number)
 }
 if(data.filter(m=>m.current).length!==1||data.filter(m=>m.primary).length!==1)throw Error(badLayout)
 return data
}
export function geometry(screens:Display[]) {
 const left=Math.min(...screens.map(s=>s.x)),top=Math.min(...screens.map(s=>s.y))
 const width=Math.max(...screens.map(s=>s.x+s.width))-left
 const height=Math.max(...screens.map(s=>s.y+s.height))-top
 const scale=Math.min(920/width,420/height)
 const padX=(1000-width*scale)/2,padY=(500-height*scale)/2
 return screens.map(m=>({monitor:m,left:padX+(m.x-left)*scale,top:padY+(m.y-top)*scale,width:m.width*scale,height:m.height*scale}))
}
export function applications(data:unknown):WindowList {
 if(!record(data)||!key(data.session)||!Array.isArray(data.windows)||data.windows.length>40)throw Error(badList)
 const used=new Set<string>()
 for(const w of data.windows){
   if(!record(w)||!key(w.key)||used.has(w.key)||typeof w.name!=='string'||!w.name.trim()||w.name.length>150||
      /[\/\\:\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(w.name))throw Error(badList)
   used.add(w.key)
 }
 return {session:data.session,windows:data.windows}
}
export const previewError='Seleziona un solo schermo o una finestra, senza audio.'
export function surface(stream:MediaStream) {
 const track=stream.getVideoTracks()[0]
 if(!track||track.kind!=='video'||track.readyState!=='live'||stream.getTracks().length!==1||
    stream.getTracks()[0]!==track || stream.getAudioTracks().length!==0)throw Error(previewError)
 const source=track.getSettings().displaySurface
 if(source!=='window'&&source!=='monitor')throw Error(previewError)
 return {track,source}
}
export function hints(){
 return {
  video:{displaySurface:'monitor',frameRate:{ideal:8,max:15},width:{ideal:1920},height:{ideal:1080}},
  audio:false, selfBrowserSurface:'exclude', surfaceSwitching:'exclude',systemAudio:'exclude',windowAudio:'exclude'
 }
}
export function stopTracks(stream?:MediaStream){
 if(stream)for(const track of stream.getTracks())track.stop()
}
export function displayTime(moment:number,locale:string){
 return new Date(moment).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit'})
}

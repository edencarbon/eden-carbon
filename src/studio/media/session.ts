import {api,change} from '../../client'
import type {ObjectRow} from '../../types'
import {readDraft,type Clip,type Edit,type Draft,type Report} from './edit'

export type Ready=Clip&{url:string}
export type Link={id:string;name:string;rev:number}
export type Pending={kind:'opening'|'exporting'|'writing';progress:number;stopping?:boolean}
export const serial=()=>crypto.randomUUID().replaceAll('-','')
export const prefix='AV · '
export const description=(name:string)=>prefix+Array.from(name).slice(0,44).join('')

export class MediaRequest{
 readonly id=serial()
 readonly project:string
 private stopped=false
 private callback:(p:Pending)=>void
 private kind:Pending['kind']
 constructor(project:string,kind:Pending['kind'],update:(p:Pending)=>void){
   this.project=project;this.callback=update;this.kind=kind
   update({kind,progress:0})
 }
 cancel(){
   if(this.stopped)return
   this.stopped=true
   this.callback({kind:this.kind,progress:0,stopping:true})
   void api('media.cancel',{project:this.project,request:this.id}).catch(()=>{})
 }
 private check(){
  if(this.stopped)throw Error('Montaggio interrotto')
 }
 private async run<T>(method:string,args:Record<string,unknown>){
   this.check()
   const identity={project:this.project,request:this.id}
   let done=false,waiting=false
   const progress=window.setInterval(async()=>{
     if(waiting||done||this.stopped)return
     waiting=true
     try{
       const p=await api<number|null>('media.progress',identity)
       if(!done&&!this.stopped&&p!==null)this.callback({kind:this.kind,progress:p})
     }catch{/* The authoritative result is the operation itself. */}
     finally{waiting=false}
   },450)
   try{return await api<T>(method,{...args,...identity,consent:true})}
   finally{done=true;window.clearInterval(progress)}
 }
 async open(sha256?:string, generated?:Clip):Promise<Ready|null>{
   const clip=generated ?? await this.run<Clip|null>('media.import',{sha256})
   if(!clip)return null
   const chunks:BlobPart[]=[]
   try{
     for(let offset=0;offset<clip.preview;offset+=clip.chunk){
       this.check()
       const data=await api<string>('media.preview',{project:this.project,ticket:clip.ticket,offset})
       const raw=atob(data),bytes=new Uint8Array(raw.length)
       for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
       chunks.push(bytes)
     }
     this.check()
     const type=clip.source.video===null?'audio/webm':'video/webm'
     return {...clip,url:URL.createObjectURL(new Blob(chunks,{type}))}
   }catch(e){release(this.project,clip.ticket);throw e}
 }
 async render(clip:Ready,edit:Edit){
   return this.run<Report|null>('media.render',{ticket:clip.ticket,recipe:edit.recipe})
 }
 async captions(clip:Ready,format:'srt'|'vtt',text:string){
   return this.run<boolean|null>('media.captions',{ticket:clip.ticket,format,text})
 }
}
export function release(project:string,ticket:string,url?:string){
 if(url)URL.revokeObjectURL(url)
 void api('media.close',{project,ticket}).catch(()=>{})
}
export async function relink(project:string,id:string){
 const row=await api<ObjectRow<Draft>>('object.read',{project,id})
 if(row.kind!=='studio'||row.data?.type!=='media.1')throw Error('Montaggio non valido')
 return {source:readDraft(row.data),link:{id:row.id,rev:row.rev,name:row.name}}
}
// Edits are queued per document, independent of navigation. No file path,
// proxy, native permission or source media is stored inside the recipe.
export class VersionWriter{
 private queue=Promise.resolve()
 private previous=''
 private head:Link
 private project:string
 private sha256:string
 constructor(project:string,clip:Ready,previous?:Link){
   this.project=project
   this.sha256=clip.sha256
   this.head=previous||{id:serial(),rev:0,name:description(clip.name)}
 }
 save(edit:Edit,force=false){
   const data:Draft={type:'media.1',version:1,sha256:this.sha256,recipe:edit.recipe,cues:edit.cues}
   const value=JSON.stringify(data)
   const task=this.queue.then(async()=>{
     if(!force&&this.previous===value)return
     const saved=await change<{id:string;rev:number}>('object.save',{...this.head,kind:'studio',project:this.project,data})
     this.previous=value
     this.head={...this.head,...saved}
   })
   this.queue=task.catch(()=>{})
   return task.then(()=>this.head.rev)
 }
}

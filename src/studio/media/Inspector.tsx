import {useRef,useState} from 'react'
import {Captions,Download,FileUp,Plus,Trash2,Volume2,VolumeX} from 'lucide-react'
import {Button,Select} from '../../ui'
import {tr} from '../../i18n'
import {fail,formatBytes} from '../../client'
import {clock,dimensions,estimate,lengthMs,limit,parseSubtitles,sidecar,type Edit,type Recipe,type Cue} from './edit'
import type {Ready} from './session'

type Props={
 clip:Ready
 edit:Edit
 advanced:boolean
 patch:(patch:Partial<Recipe>)=>void
 setCues:(cues:Cue[])=>void
 render:()=>void
 saveText:(format:'srt'|'vtt',text:string)=>void
}
export function Inspector({clip,edit,patch,advanced,render}:Props){
 const {recipe:r}=edit
 const {source:m}=clip
 const video=r.format!=='wav'
 const sound=r.format!=='gif'&&m.audio!==null
 const {width,height}=dimensions(m,r)
 const duration=lengthMs(r)
 const codec={mp4:'H.264',webm:'VP9',gif:'GIF',wav:'PCM'}
 const audio={mp4:'AAC',webm:'Opus',gif:'',wav:'48 kHz · 16 bit'}
 const formats:Recipe['format'][]=[]
 if(m.video!==null)formats.push('webm','mp4','gif')
 if(m.audio!==null)formats.push('wav')
 const error=r.format==='gif'&&duration>15000?'Per una GIF seleziona al massimo 15 secondi':Math.max(width,height)>4096?'Risoluzione non supportata':''
 return <aside className="av-inspector">
   <h3>{tr('Impostazioni di uscita')}</h3>
   <div className="av-formats">
    {formats.map(f=><Button key={f} className="small" aria-pressed={f===r.format} onClick={()=>patch({format:f})}>{f.toUpperCase()}</Button>)}
   </div>
   {video&&<>
    <div className="av-setting"><span>{tr('Ritaglio centrale')}</span>
     <Select label={tr('Ritaglio centrale')} value={r.ratio} items={[['original',tr('Sorgente')],['portrait','9:16'],['square','1:1'],['wide','16:9']]} onChange={v=>patch({ratio:v as Recipe['ratio']})}/>
    </div>
    {r.format!=='gif'&&<div className="av-setting"><span>{tr('Lato corto')}</span>
     <Select label={tr('Lato corto')} value={String(r.size)} items={[['0',tr('Auto · fino a 1080p')],['720','720 px'],['1080','1080 px']]} onChange={s=>patch({size:+s})}/>
    </div>}
   </>}
   <div className="av-setting"><span>{tr('Velocità')}</span>
     <Select label={tr('Velocità')} value={String(r.speed)} items={[50,75,100,125,150,200].map(n=>[String(n),n+'%'])} onChange={s=>patch({speed:+s})}/>
   </div>
   {sound&&<div className="av-level">
     <div><span>{tr('Volume')}</span><strong>{r.muted?tr('Audio escluso'):r.gain+'%'}</strong></div>
     <div>
      {r.format!=='wav'&&<Button className="icon plain" label={tr('Includi traccia audio')} aria-pressed={!r.muted} onClick={()=>patch({muted:!r.muted})}>{r.muted?<VolumeX size={16}/>:<Volume2 size={16}/>}</Button>}
      <input type="range" min={0} max={100} value={r.gain} disabled={r.muted} aria-label={tr('Volume')} onChange={e=>patch({gain:+e.target.value})}/>
     </div>
   </div>}
   <div className="av-level">
     <div><span>{tr('Dissolvenza in entrata e uscita')}</span><strong>{r.fade} ms</strong></div>
     <input type="range" min={0} max={Math.min(5000,Math.floor(duration/2))} value={r.fade} aria-label={tr('Dissolvenza in entrata e uscita')} onChange={e=>patch({fade:+e.target.value})}/>
   </div>
   <section className="av-estimate">
    <strong>{video?width+' × '+height+' · '+(r.format==='gif'?15:30)+' fps':tr('Solo audio')}</strong>
    <small>{clock(duration)} · ≈ {formatBytes(estimate(m,r))} · {codec[r.format]}{sound&&!r.muted?' + '+audio[r.format]:''}</small>
    {video&&(width>m.width||height>m.height)&&<small>{tr('Ingrandimento digitale rispetto alla sorgente')}</small>}
    {advanced&&<small>{tr('L’esportazione usa l’originale e rimuove i metadati della sorgente.')}</small>}
    {error&&<small role="alert">{tr(error)}</small>}
    <Button primary disabled={!!error} onClick={render}><Download size={18}/>{tr('Esporta')}</Button>
   </section>
 </aside>
}

export function SubtitleEditor({edit,clip,setCues,saveText}:Props){
 const input=useRef<HTMLInputElement>(null)
 const [index,focus]=useState(0)
 const {cues}=edit
 const duration=clip.source.duration
 const current=Math.min(index,Math.max(cues.length-1,0))
 const cue=cues[current]
 const [busy,reading]=useState(false)
 const replace=(patch:Partial<Cue>)=>setCues(cues.map((item,i)=>i===current?{...item,...patch}:item))
 const append=()=>{
    const from=Math.min(duration-200,cues.at(-1)?.to||edit.recipe.cuts[0][0])
    setCues([...cues,{from,to:Math.min(duration,from+2000),text:''}])
    focus(cues.length)
 }
 async function load(file:File){
   if(!/\.(vtt|srt)$/i.test(file.name)||file.size>2_000_000)throw Error('Scegli un file SRT o VTT fino a 2 MB')
   reading(true)
   try{setCues(parseSubtitles(await file.text(),duration));focus(0)}
   finally{reading(false)}
 }
 return <details className="av-subtitles">
   <summary><Captions size={18}/>{tr('Sottotitoli')} · {cues.length}</summary>
   <p>{tr('Tempi riferiti alla sorgente. SRT e VTT seguono i tagli e la velocità e si salvano separatamente.')}</p>
   <input type="file" accept=".vtt,.srt" ref={input} hidden onChange={e=>{
    const f=e.currentTarget.files?.[0]
    e.currentTarget.value=''
    if(f)void load(f).catch(fail)
   }}/>
   <div className="av-strip">
     <Button className="small" disabled={busy} onClick={()=>input.current?.click()}><FileUp size={16}/>{tr('Importa SRT o VTT')}</Button>
     <Button className="small" disabled={busy||cues.length>=2000} onClick={append}><Plus size={16}/>{tr('Aggiungi battuta')}</Button>
   </div>
   {cue&&<>
    <div className="av-cues">
      <Select label={tr('Battuta')} value={String(current)} items={cues.map((c,i)=>[String(i),i+1+' · '+clock(c.from)+' · '+c.text.slice(0,40)])} onChange={v=>focus(+v)}/>
      <div className="av-strip" key={current}>
       {(['from','to'] as const).map(key=>{
         const min=key==='from'?0:cue.from+1,max=key==='from'?cue.to-1:duration
         return <label key={key}>{tr(key==='from'?'Inizio battuta (s)':'Fine battuta (s)')}
          <input type="number" step=".001" min={min/1000} max={max/1000} key={cue[key]} defaultValue={(cue[key]/1000).toFixed(3)}
           onBlur={e=>{
             const value=limit(Math.round(+e.target.value*1000),min,max)
             if(e.target.value.trim()&&Number.isFinite(value)&&value!==cue[key])replace({[key]:value})
             else e.target.value=(cue[key]/1000).toFixed(3)
           }}/>
         </label>
       })}
       <Button className="icon plain" label={tr('Rimuovi battuta')} onClick={()=>setCues(cues.filter((_,i)=>i!==current))}><Trash2 size={16}/></Button>
      </div>
      <textarea rows={2} aria-label={tr('Testo dei sottotitoli')} value={cue.text} maxLength={1000} onChange={e=>replace({text:e.target.value})}/>
    </div>
    <div className="av-strip">
      {(['srt','vtt'] as const).map(ext=><Button key={ext} className="small" onClick={()=>saveText(ext,sidecar(edit,ext))}><Download size={16}/>{ext.toUpperCase()}</Button>)}
    </div>
   </>}
 </details>
}

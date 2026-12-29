import {useEffect,useId,useState,type ReactNode} from 'react'
import Markdown,{type ExtraProps} from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {Check,Copy} from 'lucide-react'
import {notify} from '../client'
import {tr} from '../i18n'
import './RichText.css'

export function RichText({text}:{text:string}){
 return <div className="markdown"><Markdown remarkPlugins={[remarkGfm]} components={{
  img:({alt})=><span className="muted">{alt||tr("Immagine esterna non caricata")}</span>,
  a:({children,href})=><button type="button" className="link" title={tr("Copia indirizzo, senza aprirlo")} disabled={!href} onClick={async()=>{
   if(!href)return
   try{await navigator.clipboard.writeText(href);notify('Indirizzo copiato')}
   catch{notify('Impossibile copiare l’indirizzo. Riprova.',true)}
  }}>{children}</button>,
  pre:RichCode,
  table:RichTable
 }}>{text}</Markdown></div>
}

// Read the rendered reply, never the copy controls or a link's destination.
// Keep innerText's native spacing for paragraphs, lists and tables.
export function replyText(body?:HTMLElement|null):string{
  if(!body)return ''
  function read(node:ChildNode):string{
    if(!(node instanceof HTMLElement))return node.textContent??''
    if(node.classList.contains('rich-code-tools'))return ''
    return node.querySelector('.rich-code-tools') ? Array.from(node.childNodes,read).join(' ') : node.innerText
  }
  return read(body).trim()
}

const languages=new Map([
  ['js','JavaScript'],['javascript','JavaScript'],['ts','TypeScript'],['typescript','TypeScript'],
  ['jsx','JSX'],['tsx','TSX'],['py','Python'],['python','Python'],['rs','Rust'],['rust','Rust'],
  ['cpp','C++'],['c++','C++'],['cs','C#'],['csharp','C#'],['java','Java'],['go','Go'],
  ['html','HTML'],['css','CSS'],['json','JSON'],['sql','SQL'],['xml','XML'],['yaml','YAML'],
  ['md','Markdown'],['markdown','Markdown'],['powershell','PowerShell'],['bash','Bash'],
])

export function CopyText({source,id,disabled}:{source:string;id?:string;disabled?:boolean}){
  const label=tr(id?'Copia codice':'Copia')
  const [state,set]=useState<'ready'|'copying'|'copied'|'failed'>('ready')
  const copied=state==='copied'
  useEffect(()=>{
    if(!copied)return
    const timer=window.setTimeout(()=>set('ready'),2200)
    return ()=>window.clearTimeout(timer)
  },[copied])
  async function copy(){
    if(state==='copying')return
    set('copying')
    try{
      await navigator.clipboard.writeText(source)
      set('copied')
    }catch{set('failed')}
  }
  return <>
    <button type="button" className={id?'button plain small':'button small'} aria-label={label} aria-describedby={id} disabled={disabled}
      aria-busy={state==='copying'||undefined} onClick={copy}>
      {copied?<Check size={15} aria-hidden/>:<Copy size={15} aria-hidden/>}
      <span role="status">{copied?tr('Copiato'):label}</span>
    </button>
    {state==='failed'&&<small role="alert">{tr('Appunti non accessibili. Seleziona il testo e copialo manualmente.')}</small>}
  </>
}

export function RichCode({node,children}:ExtraProps & {children?:ReactNode}){
  const labelId=useId()
  const code=node?.children[0]
  if(code?.type!=='element'||code.tagName!=='code'||code.children[0]?.type!=='text'||!code.children[0].value)
    return <pre>{children}</pre>
  // mdast adds one display newline to every non-empty code block. Drop
  // exactly that character, preserving all authored whitespace and tabs.
  const source=code.children[0].value.replace(/\n$/,'')
  const names=code.properties.className
  const tag=Array.isArray(names)?names[0]:names
  const language=typeof tag==='string' && /^language-([\w+#.-]{1,32})$/.exec(tag)
  const label=language?languages.get(language[1].toLowerCase())??language[1]:tr('Codice')
  return <div className="rich-code">
    <div className="rich-code-tools">
      <bdi id={labelId}>{label}</bdi>
      <CopyText key={source} source={source} id={labelId}/>
    </div>
    <pre tabIndex={0} role="region" aria-label={tr('Blocco di codice')} aria-describedby={labelId}>{children}</pre>
  </div>
}

export function RichTable({children}:{children?:ReactNode}){
  return <div className="rich-table" tabIndex={0} role="region" aria-label={tr('Tabella')}>
    <table>{children}</table>
  </div>
}

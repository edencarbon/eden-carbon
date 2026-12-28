import {Copy} from 'lucide-react'
import {formatBytes,notify} from '../client'
import {tr} from '../i18n'
import type {packageState} from '../package-state'
import {Button} from '../ui'

type Files=NonNullable<ReturnType<typeof packageState>>['files']

export function PackageFiles({files}:{files:Files}){
 return <div className="pkg-list">{files.map(({pin:p,ready,problem})=><details key={p.code} data-package-issue={problem}>
 <summary><span>{p.name} · {p.revision}</span><small>{ready?'✓ ':problem?tr(problem==='missing'?'File mancante':'File da controllare')+' · ':''}{formatBytes(p.bytes)}</small></summary>
 <p>{p.file}</p>{problem&&<code>Componenti/Pacchetti/{p.component==='cuda'?p.id+'.zip':p.code+'/'+p.file}</code>}
 <small>{p.license} · {p.repo}</small><code>{p.source}</code><code>SHA-256 · {p.id}</code>
 <Button onClick={async()=>{await navigator.clipboard.writeText(p.url);notify('Link copiato')}}><Copy size={16}/>{tr('Copia link alla pagina')}</Button>
 </details>)}</div>
}

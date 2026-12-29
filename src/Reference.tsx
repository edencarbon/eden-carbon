import { useEffect, useRef, useState } from 'react'
import { BookOpenText, ChevronRight, Clipboard, Scale, Shield } from 'lucide-react'
import { Button, Dialog, SearchBox } from './ui'
import { api, notify } from './client'
import { language, tr } from './i18n'
import { RichText } from './chat-layout/RichText'
import readme from '../README.md?raw'
import readmeIt from '../README.it.md?raw'
import privacy from '../PRIVACY.md?raw'
import license from '../LICENSE?raw'
import thirdParty from '../THIRD_PARTY_NOTICES.md?raw'
import './reference.css'

// Keep the GitHub artwork and navigation out of the offline Markdown viewer.
function productGuide(source: string, heading: string) {
  const firstStep = source.indexOf('## ' + heading)
  return firstStep < 0 ? source : '# EDEN Carbon\n\n' + source.slice(firstStep)
}
const guideEn = productGuide(readme, 'Start a conversation')
const guideIt = productGuide(readmeIt, 'Prima chat')

interface Package {
  ecosystem: string
  name: string
  version: string
  license: string
  source: string
  notices: { file: string; textSha256: string }[]
}
interface Inventory {
  components: Package[]
  bodies: Record<string, string>
}
const docs = [
  ['guide', 'Guida del prodotto', BookOpenText],
  ['privacy', 'Privacy', Shield],
  ['license', 'Licenza EDEN', Scale],
  ['notices', 'Licenze di terze parti', BookOpenText],
] as const
type Key = (typeof docs)[number][0]

function Attributions() {
  const [data, set] = useState<Inventory | null>(),
    [issue, error] = useState('')
  const [query, search] = useState(''),
    [choice, choose] = useState<Package>()
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    void api<Inventory | null>('about.notices')
      .then(set)
      .catch((e) => error(tr(String(e))))
  }, [])
  useEffect(() => {
    if (choice) ref.current?.focus()
  }, [choice])
  if (issue)
    return (
      <div role="alert" className="callout">
        {issue}
      </div>
    )
  if (data === undefined) return <div role="status">{tr('Caricamento…')}</div>
  if (!data)
    return (
      <>
        <p className="callout">{tr('L’inventario completo è incluso nella versione installata.')}</p>
        <RichText text={thirdParty} />
      </>
    )
  if (choice)
    return (
      <div className="column">
        <button type="button" ref={ref} className="button plain small" onClick={() => choose(undefined)}>
          ← {tr('Tutte le licenze')}
        </button>
        <h2>
          {choice.name} · {choice.version}
        </h2>
        <small>
          {choice.ecosystem} · {choice.license}
        </small>
        <div className="reference-src">
          <span>{choice.source}</span>
          <Button
            className="icon"
            label={tr('Copia indirizzo')}
            onClick={async () => {
              await navigator.clipboard.writeText(choice.source)
              notify('Copiato')
            }}
          >
            <Clipboard size={18} />
          </Button>
        </div>
        {choice.notices.map((n, i) => (
          <div className="column" key={i}>
            <strong>{n.file}</strong>
            <pre className="reference-copy">{data.bodies[n.textSha256]}</pre>
          </div>
        ))}
      </div>
    )
  const filtered = data.components.filter((it) =>
    [it.name, it.ecosystem, it.source, it.license, it.version]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  return (
    <>
      <details>
        <summary>{tr('Informazioni e attribuzioni')} · English</summary>
        <RichText text={thirdParty} />
      </details>
      <SearchBox
        placeholder={tr('Cerca pacchetto, versione o licenza…')}
        autoFocus
        value={query}
        onChange={search}
      />
      <small role="status">
        {tr('Componenti')} · {filtered.length} / {data.components.length}
      </small>
      <div className="reference-list">
        {filtered.map((item, i) => (
          <Button key={i} className="plain" onClick={() => choose(item)}>
            <span>
              <strong>{item.name}</strong>
              <small>
                {item.ecosystem} · {item.version}
              </small>
            </span>
            <span>{item.license}</span>
            <ChevronRight size={17} />
          </Button>
        ))}
      </div>
    </>
  )
}
function Doc({ name, close }: { name: Key; close: () => void }) {
  const [italian, select] = useState(language() === 'it')
  const title = docs.find((row) => row[0] === name)![1]
  return (
    <Dialog
      wide
      title={tr(title)}
      onClose={close}
      footer={
        <Button data-focus={name === 'guide' ? undefined : true} onClick={close}>
          {tr('Chiudi')}
        </Button>
      }
    >
      <div className="reference-body">
        {name === 'guide' && (
          <>
            <div className="inline" role="group" aria-label={tr('Lingua')}>
              <Button
                className="small"
                lang="en"
                aria-pressed={!italian}
                data-focus={!italian || undefined}
                primary={!italian}
                onClick={() => select(false)}
              >
                English
              </Button>
              <Button
                className="small"
                lang="it"
                aria-pressed={italian}
                data-focus={italian || undefined}
                primary={italian}
                onClick={() => select(true)}
              >
                Italiano
              </Button>
            </div>
            <div lang={italian ? 'it' : 'en'}>
              <RichText text={italian ? guideIt : guideEn} />
            </div>
          </>
        )}
        {name === 'privacy' && (
          <div lang="en">
            <RichText text={privacy} />
          </div>
        )}
        {name === 'license' && (
          <pre lang="en" className="reference-copy">
            {license}
          </pre>
        )}
        {name === 'notices' && <Attributions />}
      </div>
    </Dialog>
  )
}
export function Reference({ privacyOnly = false }: { privacyOnly?: boolean }) {
  const [selected, show] = useState<Key>()
  return (
    <>
      {privacyOnly ? (
        <Button onClick={() => show('privacy')}>
          <Shield size={17} />
          {tr('Privacy')} · EN
        </Button>
      ) : (
        <div className="reference-buttons">
          {docs.map(([key, title, Icon]) => (
            <Button key={key} onClick={() => show(key)}>
              <Icon size={18} />
              <span>
                {tr(title)}
                {['license', 'privacy'].includes(key) ? ' · EN' : ''}
              </span>
              <ChevronRight size={16} />
            </Button>
          ))}
        </div>
      )}
      {selected && <Doc name={selected} close={() => show(undefined)} />}
    </>
  )
}

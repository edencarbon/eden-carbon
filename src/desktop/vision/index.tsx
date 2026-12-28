import { useEffect, useRef } from 'react'
import { ArrowRight, Check, Eye, RefreshCw, Scan, ShieldCheck, Square, Trash2 } from 'lucide-react'
import { confirmAction, go } from '../../client'
import { regional, tr } from '../../i18n'
import { Button } from '../../ui'
import { expired, type Engine } from './logic'
import { useVision, type VisionProps } from './useVision'
import { RestoreVision } from './RestoreVision'
import { VisionDraft } from './VisionDraft'
import './style.css'

export type { VisionFrame } from './useVision'
const role = { qwen: 'Descrivi l’immagine', omni: 'Rileva icone e indicatori' }
const component = { qwen: 'Qwen3-VL-4B-Instruct · GGUF + mmproj', omni: 'OmniParser V2' }
const title = {
  preparing: 'Preparazione dell’immagine…',
  review: 'Controlla l’analisi',
  running: 'Analisi sul PC in corso…',
  result: 'Risultato locale',
}
function endTime(until: number) {
  return new Date(until).toLocaleTimeString(regional(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
function icon(id: Engine) {
  return id === 'qwen' ? <Eye aria-hidden /> : <Scan aria-hidden />
}
export default function Vision(props: VisionProps) {
  const { busy, image, selecting, frame, show } = props
  const {
    capabilities, reload, engine, select, question, edit, checked, consent, issue, ready,
    error, prepare, until, analyze, answer, reset,
  } = useVision(props)
  const heading = useRef<HTMLHeadingElement>(null)
  const phase = frame?.phase
  useEffect(() => {
    if (phase === 'review' || phase === 'result' || error === expired) heading.current?.focus()
  }, [phase, error])
  const awaiting = phase === 'preparing' || phase === 'running'
  const review = phase === 'review'
  function browseFiles(destination: 'runtime'|'guide'|'models') {
    const models = destination === 'models'
    const browse = () => models ? go('hub', 'installed') :
      go('components', destination === 'guide' ? 'vision' : 'omnivision')
    if (!image) return browse()
    confirmAction(tr(models ? 'I miei modelli' : destination === 'guide' ?
      'Configura Visione locale' : 'Apri OmniVision-2 in Componenti'),
      tr('L’immagine si cancella quando esci o dopo 10 minuti.'),
      tr(models ? 'Apri Model Hub' : 'Apri componenti'), browse)
  }
  return (
    <section className="vision-panel" data-vision-state={phase || 'setup'} aria-labelledby="vision-title">
      <div className="desk-row">
        <h2 id="vision-title" tabIndex={-1} ref={heading}>{tr(phase ? title[phase] : 'Visione locale')}</h2>
        {!phase && (
          <Button className="icon" data-vision-refresh="" label={tr('Verifica i componenti di visione')}
            disabled={busy || !capabilities} onClick={reload}>
            <RefreshCw />
          </Button>
        )}
      </div>
      {error && <p role="alert" className="desk-alert">{tr(error)}</p>}
      {!phase ? (
        !capabilities ? <p role="status">{tr('Verifica in corso…')}</p> : capabilities.length ? (
          <>
            <div className="vision-tools" role="group" aria-label={tr('Scegli l’analisi locale')}>
              {capabilities.map(({ id, ready }) => (
                <Button key={id} disabled={busy || !ready} className="vision-tool" data-vision-engine={id}
                  aria-pressed={engine === id} onClick={() => select(id)}>
                  {icon(id)}
                  <span><b>{tr(role[id])}</b><small>{component[id]}</small>
                    {!ready && <small>{tr('Non disponibile')}</small>}
                  </span>
                  {engine === id && <Check aria-hidden />}
                </Button>
              ))}
            </div>
            {capabilities.some(item => !item.ready) && <div className="vision-tools" data-vision-requirements="">
              <RestoreVision capabilities={capabilities} disabled={busy || selecting} components={() => browseFiles('runtime')}/>
              <Button data-vision-setup-guide="" disabled={busy || selecting} onClick={() => browseFiles('guide')}>
                {tr('Configura Visione locale')} <ArrowRight size={17} aria-hidden/>
              </Button>
              <Button data-vision-library="" disabled={busy || selecting} onClick={() => browseFiles('models')}>
                {tr('I miei modelli')} <ArrowRight size={17} aria-hidden/>
              </Button>
            </div>}
          </>
        ) : <Button onClick={reload} disabled={busy}>{tr('Riprova')}</Button>
      ) : engine && (
        <div className="vision-kind">
          {icon(engine)}
          <div><b>{tr(role[engine])}</b><small>{component[engine]}</small></div>
        </div>
      )}
      {engine === 'qwen' && (!phase || review) && (
        <label className="desk-fields">
          {tr('Domanda facoltativa')}
          <textarea data-vision-prompt="" disabled={busy} value={question} spellCheck={false}
            autoComplete="off" autoCorrect="off" rows={3} dir="auto" aria-invalid={!!issue}
            placeholder={tr('Che cosa mostra il grafico in alto a destra?')}
            onChange={(e) => edit(e.currentTarget.value)} />
          {issue ? <small role="alert">{tr(issue)}</small> : review ? (
            <small>{tr('Se cambi la domanda dovrai rivedere l’analisi.')}</small>
          ) : null}
        </label>
      )}
      {!frame && (
        <>
          <div className="desk-guidance">
            <ShieldCheck aria-hidden />
            <p>{tr('Ritaglia l’immagine e copri i dati riservati. L’analisi rimane su questo PC. Non modifica le app né invia messaggi.')}</p>
          </div>
          {image && engine && (selecting ? (
            <p className="desk-alert">{tr('Applica o deseleziona l’area prima della lettura.')}</p>
          ) : (
            <>
              <label className="desk-check">
                <input data-vision-consent="" type="checkbox" checked={checked} disabled={!ready}
                  onChange={(e) => consent(e.currentTarget.checked)} />
                {tr('Ho controllato l’immagine e autorizzo la preparazione locale.')}
              </label>
              <Button primary data-vision-review="" disabled={!ready || !checked} onClick={() => { void prepare() }}>
                {tr('Rivedi analisi')}<ArrowRight aria-hidden />
              </Button>
            </>
          ))}
          <small>{tr('L’immagine si cancella quando esci o dopo 10 minuti.')}</small>
        </>
      )}
      {frame && (review || awaiting) && (
        <>
          {review && <p>{tr('Il modello riceverà una sola volta l’immagine in anteprima e l’eventuale domanda.')}</p>}
          {awaiting && <div role="status" className="desk-alert">
            <span className="desk-dot" />{tr(phase === 'preparing' ? 'Verifica in corso…' : 'Puoi interrompere l’analisi in qualsiasi momento.')}
          </div>}
          {until && <small>{tr('Tempo massimo per conferma e analisi · fino alle {time}', { time: endTime(until) })}</small>}
          {review && <Button primary data-vision-start="" disabled={!ready} onClick={() => { void analyze() }}>
            <ShieldCheck aria-hidden />{tr('Analizza una volta')}
          </Button>}
          <Button data-vision-cancel="" onClick={() => reset()}>
            {awaiting && <Square aria-hidden />}{tr(awaiting ? 'Interrompi analisi' : 'Torna all’immagine')}
          </Button>
        </>
      )}
      {frame?.phase === 'result' && answer && (
        <>
          <small role="status">
            {answer.elapsed !== undefined && <>{tr('Durata · {time} s', {
              time: (answer.elapsed / 1000).toLocaleString(regional(), { maximumFractionDigits: 2 }),
            })} · </>}
            {tr('Confronta il risultato con l’immagine. Il modello può sbagliare.')}
          </small>
          {answer.text && <div className="vision-text" data-vision-text="" dir="auto" role="region" tabIndex={0}
            aria-label={tr('Risultato locale')}>{answer.text}</div>}
          {answer.items.length > 0 ? (
            <>
              <div>
                <h3>{tr('Elementi rilevati · {count}', { count: answer.items.length })}</h3>
                <small>{tr('Seleziona un elemento per evidenziarlo solo nell’anteprima.')}</small>
              </div>
              <ol className="vision-items">
                {answer.items.map((item, index) => (
                  <li key={index}>
                    <Button data-vision-item={index} aria-pressed={frame.mark === item}
                      onClick={() => show({ ...frame, mark: frame.mark === item ? null : item })}>
                      <span>{index + 1}</span><bdi dir="auto">{item.label}</bdi>
                      {item.confidence !== undefined && <small>{item.confidence.toLocaleString(regional(), {
                        style: 'percent', maximumFractionDigits: 1,
                      })}</small>}
                    </Button>
                  </li>
                ))}
              </ol>
            </>
          ) : engine === 'omni' && <p>{tr('Nessuna icona o indicatore rilevato.')}</p>}
          {answer.draft && <VisionDraft key={answer.draft.token} project={props.project} chat={props.chat} offer={answer.draft}/>}
          <Button onClick={() => reset()} data-vision-discard="">
            <Trash2 aria-hidden />{tr('Cancella risultato')}
          </Button>
        </>
      )}
    </section>
  )
}

import { useRef, useState } from 'react'
import { FileKey, ShieldCheck } from 'lucide-react'
import { current as active, fail, refresh, time } from '../client'
import { tr } from '../i18n'
import { Button, Dialog, Select } from '../ui'
import { acceptsPassword, comparison, current, decision, jobs, models, requests, scopeNames } from './protocol'
import type { Device, Focus, Host, Invitation, Local, Scope } from './protocol'
import type { Panel } from './host'

type Close = { close: () => void }
export function Start({ ip, port, panel, close }: Close & { ip: string; port: string; panel: Panel }) {
  const input = useRef<HTMLInputElement>(null)
  const [consent, agree] = useState(false)
  const [valid, validate] = useState(false)
  function clear() {
    if (input.current) input.current.value = ''
    close()
  }
  function launch() {
    if (!consent || !input.current || !acceptsPassword(input.current.value)) return
    const password = input.current.value
    clear()
    void panel.start(ip, port, password, consent)
  }
  return <Dialog title={tr('Avvia EDEN Remote')} onClose={clear} footer={<>
    <Button onClick={clear}>{tr('Annulla')}</Button>
    <Button primary disabled={!valid || !consent} onClick={launch}>
      <FileKey size={18}/>{tr('Scegli certificato e avvia')}
    </Button>
  </>}>
    <div className="rm-dialog">
      <code className="rm-address" dir="ltr">https://{ip}:{port}/</code>
      <p>{tr(ip === '127.0.0.1' ? 'Raggiungibile solo da questo PC per un massimo di 60 minuti.' :
        'Per un massimo di 60 minuti i dispositivi sulla rete privata possono aprire la pagina di abbinamento. Scegli tu chi autorizzare.')}</p>
      <p>{tr('Usa un file PFX o P12 fino a 1 MiB, valido per questo IP e già attendibile sul dispositivo.')}</p>
      <label className="rm-field">
        {tr('Password del certificato')}
        <input ref={input} type="password" autoComplete="off" spellCheck={false} maxLength={1024} data-focus
          onChange={e => validate(acceptsPassword(e.currentTarget.value))}/>
        <small>{tr('Da 1 a 1024 byte. EDEN la usa solo per questa apertura.')}</small>
      </label>
      <p>{tr('EDEN usa la chiave in memoria e non salva il PFX o la password. Scegli un certificato dedicato e attendibile.')}</p>
      <label className="rm-consent">
        <input type="checkbox" checked={consent} onChange={e => agree(e.currentTarget.checked)}/>
        {tr('Autorizzo l’avvio di EDEN Remote su questo indirizzo con il certificato selezionato.')}
      </label>
    </div>
  </Dialog>
}

export function Invite({ invite, origin, panel, busy }: {
  invite: Invitation; origin: string; panel: Panel; busy: boolean
}) {
  const cancel = () => { if (!busy) void panel.cancelInvite() }
  return <Dialog title={tr('Codice di abbinamento')} onClose={cancel}
    footer={<Button disabled={busy} onClick={cancel}>{tr('Ritira codice')}</Button>}>
    <div className="rm-dialog">
      <p>{tr(origin.startsWith('https://127.0.0.1:')
        ? 'Apri l’indirizzo su questo PC. Se appare un errore del certificato, fermati.'
        : 'Apri questo indirizzo sul dispositivo. Se appare un errore del certificato, fermati.')}</p>
      <code className="rm-address" dir="ltr">{origin}</code>
      <p>{tr('Inserisci il codice nella pagina HTTPS. Tienilo privato. Scade alle {time}.', { time: time(invite.expires) })}</p>
      <output className="rm-code" dir="ltr" aria-label={tr('Codice monouso')}>
        {invite.code.toUpperCase().match(/.{4}/g)?.map((part, i) => <span key={i}>{part}</span>)}
      </output>
      <small>{tr('Chiudere questa finestra ritira il codice. Dopo l’uso confronta i 12 caratteri sui due schermi.')}</small>
    </div>
  </Dialog>
}

function Choices({ device, scopes, select }: { device: Device; scopes: Scope[]; select: (next: Scope[]) => void }) {
  return <>
    <p>{tr('Confronta tutti i 12 caratteri con il dispositivo. Il nome è scelto da chi richiede l’accesso.')}</p>
    <output className="rm-match" dir="ltr" aria-label={tr('Codice di confronto')}>{comparison(device.id)}</output>
    <fieldset className="rm-permissions">
      <legend>{tr('Concedi solo i permessi necessari')}</legend>
      {device.scopes.map(scope => <label key={scope}>
        <input type="checkbox" checked={scopes.includes(scope)}
          onChange={e => select(e.currentTarget.checked ? [...scopes, scope] : scopes.filter(s => s !== scope))}/>
        <span><strong>{tr(scopeNames[scope])}</strong>
          <small>{tr(scope === 'status' ? 'Mostra solo i conteggi della coda, senza nomi o testi.' :
            scope === 'chat' ? 'Conferma ogni domanda e ogni risposta separatamente sul PC.' :
              'Scegli sul PC un solo lavoro da sospendere o riprendere per ogni richiesta.')}</small></span>
      </label>)}
    </fieldset>
  </>
}

export function Review({ focus, host, local, panel, close }: Close & {
  focus: Focus; host: Host; local: Local; panel: Panel
}) {
  const [selected, select] = useState<Scope[]>([])
  const [choice, choose] = useState('')
  const [confirmed, confirm] = useState(false)
  const device = focus.type === 'device' ? focus.device : null
  const p = focus.type === 'proposal' ? focus.proposal : null
  const share = p?.state === 'review'
  const chat = p?.kind === 'chat'
  const waiting = current(focus, host, Date.now())
  const items: [string, string][] = chat ? models(local).map(m => [m.id, m.name + ' · ' + m.id.slice(0, 8)]) :
    p ? jobs(local, p.kind).map(job => [job.id, job.title + ' · ' + job.id.slice(0, 8)]) : []
  const title = p ? share ? 'Verifica la risposta' : requests[p.kind] : 'Conferma dispositivo'
  const accept = device ? 'Autorizza dispositivo' : share ? 'Condividi risposta' :
    chat ? 'Avvia chat locale' : p?.kind === 'pause' ? 'Sospendi lavoro' : 'Riprendi lavoro'
  const approve = decision(focus, host, local, true, confirmed, selected, choice, Date.now())
  function decide(allow: boolean) {
    const live = panel.get()
    if (!live.host || live.busy || live.stale) return
    const action = decision(focus, live.host, active(), allow, confirmed, selected, choice, Date.now())
    close()
    if (!action) return
    const applied = panel.submit(action)
    if (action.method === 'decide' && applied) void applied.then(() => refresh()).catch(fail)
  }
  return <Dialog wide title={tr(title)} onClose={close} footer={waiting ? <>
    <Button onClick={() => decide(false)}>{tr(share ? 'Tieni sul PC' : 'Rifiuta')}</Button>
    <Button primary disabled={!approve} onClick={() => decide(true)}><ShieldCheck size={18}/>{tr(accept)}</Button>
  </> : <Button onClick={close}>{tr('Chiudi')}</Button>}>
    {waiting ? <div className="rm-dialog">
      <div className="rm-device">
        <strong><bdi>{device?.label ?? p?.label}</bdi></strong>
        <span dir="ltr">{device?.ip ?? p?.ip}</span>
        {p && <code>{comparison(p.session)}</code>}
      </div>
      {device && <Choices device={device} scopes={selected} select={next => { select(next); confirm(false) }}/>}
      {p && chat && <>
        <strong>{tr('Domanda dal dispositivo')}</strong>
        <div className="rm-message" tabIndex={0} dir="auto">{p.text}</div>
        {share ? <>
          <strong>{tr('Risposta da condividere')}</strong>
          <div className="rm-message" tabIndex={0} dir="auto">{p.reply}</div>
          <p>{tr('Controlla il testo completo. Verrà inviato solo al dispositivo indicato.')}</p>
        </> : <>
          <p>{tr('La domanda crea una nuova chat salvata in questo progetto, senza cronologia, allegati o istruzioni personali. La risposta rimane sul PC finché non la condividi.')}</p>
          <small>{tr('Modello locale · Contesto 4096 · Risposta fino a 512 token')}</small>
        </>}
      </>}
      {p && !chat && <p>{tr(p.kind === 'pause' ?
        'Scegli un agente in coda da sospendere. Il dispositivo vedrà solo l’esito.' :
        'Scegli un agente in pausa da rimettere in coda. Il dispositivo vedrà solo l’esito.')}</p>}
      {p && !share && <div className="rm-field">
        <span>{tr(chat ? 'Modello locale' : 'Lavoro sul PC')}</span>
        <Select label={tr(chat ? 'Modello locale' : 'Lavoro sul PC')} value={choice}
          items={[[ '', tr('Scegli per continuare') ], ...items]} disabled={!items.length}
          onChange={id => { choose(id); confirm(false) }}/>
        {!items.length && <small>{tr(chat ? 'Serve un modello GGUF installato con almeno 4096 token di contesto.' :
          'Nessun agente locale compatibile in questo progetto.')}</small>}
      </div>}
      <label className="rm-consent">
        <input type="checkbox" checked={confirmed} onChange={e => confirm(e.currentTarget.checked)}
          disabled={device ? !selected.length : !share && !items.some(([id]) => id === choice)}/>
        {tr(device ? 'I 12 caratteri coincidono. Autorizzo i permessi selezionati per un massimo di 30 minuti.' :
          share ? 'Ho letto la risposta e voglio inviare questo testo.' : 'Autorizzo solo questa richiesta.')}
      </label>
    </div> : <p role="status">{tr('La richiesta è scaduta o è cambiata. Controlla l’elenco aggiornato.')}</p>}
  </Dialog>
}

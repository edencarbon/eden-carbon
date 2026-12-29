import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { ArrowRight, Check, ChevronRight, Clock3, Inbox, KeyRound, LockKeyhole, Monitor, Settings2, ShieldCheck, Smartphone, Square, Unplug } from 'lucide-react'
import { api, getProject, go, time, useStateData } from '../client'
import { localTitle, tr } from '../i18n'
import { Button, PageHead } from '../ui'
import { announceRemoteChange } from './Banner'
import { Invite, Review, Start } from './Dialogs'
import { Panel } from './host'
import { comparison, endpoint, events, requests, scopeNames } from './protocol'
import type { Focus, Host } from './protocol'
import './remote.css'

function ConnectionSettings({ disabled = false }: { disabled?: boolean }) {
  return <Button className="plain small rm-settings" disabled={disabled} onClick={() => go('settings', 'network')}>
    <Settings2 size={16} aria-hidden/>{tr('Impostazioni')}<ChevronRight size={14} aria-hidden/>{tr('Connessioni')}
  </Button>
}

function Setup({ panel, busy }: { panel: Panel; busy: boolean }) {
  const [ip, setIP] = useState('127.0.0.1')
  const [port, setPort] = useState('8443')
  const [review, show] = useState(false)
  const valid = endpoint(ip, port)
  const local = ip === '127.0.0.1'
  return <div className="rm-grid">
    <section className="rm-panel rm-setup">
      <h2>{tr('Collega un dispositivo')}</h2>
      <p>{tr('Da un telefono o da un altro computer puoi consultare l’attività e proporre richieste. Ogni azione richiede la tua conferma qui.')}</p>
      <div className="rm-fields">
        <label className="rm-field">{tr('Indirizzo IPv4 del PC')}
          <input type="text" inputMode="decimal" dir="ltr" spellCheck={false} autoComplete="off" maxLength={15}
            value={ip} disabled={busy} onChange={event => setIP(event.currentTarget.value)}
            aria-invalid={!endpoint(ip, '8443')} aria-describedby="rm-address-help"/>
        </label>
        <label className="rm-field">{tr('Porta')}
          <input type="text" inputMode="numeric" dir="ltr" autoComplete="off" maxLength={5} value={port} disabled={busy}
            onChange={event => setPort(event.currentTarget.value)} aria-invalid={!endpoint('127.0.0.1', port)}
            aria-describedby="rm-address-help"/>
        </label>
      </div>
      <p id="rm-address-help" className="rm-caption" data-invalid={!valid || undefined}>{tr(!valid
        ? 'Usa 127.0.0.1 o un IPv4 privato del PC e una porta da 1024 a 65535.'
        : local ? '127.0.0.1 funziona solo qui. Per il telefono inserisci l’IPv4 privato di questo PC.'
          : 'Verifica che questo indirizzo appartenga al PC e sia incluso nel certificato.')}</p>
      <small>{tr('Richiede un certificato PFX o P12. Nessuna modifica automatica al router o al firewall.')}</small>
      <Button primary disabled={!valid || busy} onClick={() => show(true)}>
        <LockKeyhole size={18}/>{tr('Configura HTTPS')}<ArrowRight size={17}/>
      </Button>
    </section>
    <aside className="rm-panel rm-process">
      <div className="rm-illustration" aria-hidden="true">
        <svg viewBox="0 0 306 94" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="14" y="12" width="93" height="59" rx="8"/>
          <path d="M56 71v11m10-11v11m-21 0h31M14 60h93"/>
          <path d="m47 30 14-7 14 7-14 7zM47 37l14 7 14-7M47 44l14 7 14-7"/>
          <path strokeDasharray="2 6" d="M110 42h40m42 0h54"/>
          <circle cx="171" cy="42" r="20"/>
          <path d="M163 42l6 6 11-13"/>
          <rect x="248" y="10" width="42" height="74" rx="7"/>
          <path d="M264 18h10m-9 58h8"/>
        </svg>
      </div>
      <h2>{tr('Come funziona')}</h2>
      <ol>
        <li><span>1</span><p>{tr('Avvia l’host sul PC per un massimo di 60 minuti.')}</p></li>
        <li><span>2</span><p>{tr('Crea un codice monouso qui, poi inseriscilo nella pagina HTTPS sul dispositivo.')}</p></li>
        <li><span>3</span><p>{tr('Confronta i due schermi e scegli i permessi. Puoi revocarli in qualsiasi momento.')}</p></li>
      </ol>
    </aside>
    {review && <Start ip={ip} port={port} panel={panel} close={() => show(false)}/>}
  </div>
}

type ActiveProps = { host: Host; panel: Panel; busy: boolean }
function Active({ host, panel, busy }: ActiveProps) {
  const local = useStateData()
  const region = useId()
  const [focus, review] = useState<Focus>()
  const devices = host.sessions.filter(d => d.state === 'connected')
  const incoming = host.sessions.filter(d => d.state === 'pending')
  const count = incoming.length + host.proposals.length
  const loopback = host.origin?.startsWith('https://127.0.0.1:')
  const invite = panel.get().invite
  return <>
    <div className="rm-grid rm-live" data-pending={count > 0 || undefined}>
      <section className="rm-panel rm-requests">
        <div className="rm-heading" aria-live="polite" aria-atomic="true"><Inbox size={18}/><h2>{tr('Da controllare')}</h2><strong>{count}</strong></div>
        {count === 0 && <div role="status" className="rm-empty">
          <ShieldCheck size={24}/>
          <h3>{tr('Nessuna richiesta in attesa')}</h3>
          <p>{tr('Le richieste di accesso, le proposte e le risposte da condividere appariranno qui.')}</p>
        </div>}
        {incoming.map((device, index) => <article className="rm-row" key={device.id}>
          <div id={region + '-pending-' + index}>
            <strong>{tr('Richiesta di abbinamento')}</strong>
            <p><bdi>{device.label}</bdi> · {device.ip}</p>
            <small>{tr('Scade alle {time}', { time: time(device.expires) })}</small>
          </div>
          <Button primary disabled={busy} className="small" aria-describedby={region + '-pending-' + index}
            onClick={() => review({ type: 'device', device })}>
            {tr('Confronta')}<ArrowRight size={16}/>
          </Button>
        </article>)}
        {host.proposals.map((proposal, index) => <article className="rm-row" key={proposal.id}>
          <div id={region + '-proposal-' + index}>
            <strong>{tr(proposal.state === 'review' ? 'Verifica la risposta' : requests[proposal.kind])}</strong>
            <p><bdi>{proposal.label}</bdi> · {proposal.ip}</p>
            <small>{tr('Scade alle {time}', { time: time(proposal.expires) })}</small>
          </div>
          <Button disabled={busy} className="small" aria-describedby={region + '-proposal-' + index} onClick={() => review({ type: 'proposal', proposal })}>
            {tr('Controlla')}<ArrowRight size={16}/>
          </Button>
        </article>)}
      </section>
      <aside className="rm-panel rm-active">
        <h2>{tr('Collega un dispositivo')}</h2>
        <div className="rm-origin">
          <small>{tr('Indirizzo del PC')} · {tr(loopback ? 'Solo questo PC' : 'Rete privata')}</small>
          <code className="rm-address" dir="ltr">{host.origin}</code>
        </div>
        <p>{tr(loopback ? 'Questo indirizzo funziona solo su questo PC.' :
          'Apri l’indirizzo esatto sul dispositivo. Procedi solo con un certificato valido e attendibile.')}</p>
        {host.pairing ? <>
          <small>{tr('Codice attivo fino alle {time}', { time: time(host.pairing.expires) })}</small>
          <Button disabled={busy} onClick={panel.cancelInvite}>{tr('Ritira codice')}</Button>
        </> : <Button primary disabled={busy} onClick={panel.invite}><KeyRound size={18}/>{tr('Crea codice monouso')}</Button>}
        <small>{tr('Il codice consente di chiedere l’accesso. Confronta i 12 caratteri sui due schermi prima di autorizzare il dispositivo.')}</small>
      </aside>
      <section className="rm-panel rm-authorized">
        <div className="rm-heading"><Smartphone size={18}/><h2>{tr('Dispositivi autorizzati')}</h2><strong>{devices.length}</strong></div>
        <p className="rm-caption">{tr(devices.length ? 'Revoca l’accesso a un dispositivo oppure arresta l’host per scollegarli tutti.' : 'Nessun dispositivo collegato.')}</p>
        {devices.map((device, index) => <article className="rm-row" key={device.id}>
          <div id={region + '-device-' + index}>
            <strong><bdi>{device.label}</bdi></strong>
            <p>{device.ip} · <code>{comparison(device.id)}</code> · {tr('Scade alle {time}', { time: time(device.expires) })}</p>
            <div className="rm-tags">{device.scopes.map(scope => <small key={scope}><Check size={14}/>{tr(scopeNames[scope])}</small>)}</div>
          </div>
          <Button className="small rm-revoke" disabled={busy} aria-describedby={region + '-device-' + index}
            onClick={() => panel.revoke(device.id)}><Unplug size={15} aria-hidden/>{tr('Revoca accesso')}</Button>
        </article>)}
      </section>
    </div>
    <small>{tr('Puoi cambiare pagina. Se cambi progetto o sospendi le attività, l’host si arresta.')}</small>
    {invite && host.origin && host.pairing?.expires === invite.expires &&
      <Invite invite={invite} origin={host.origin} panel={panel} busy={busy}/>}
    {focus && <Review host={host} panel={panel} focus={focus} local={local} close={() => review(undefined)}/>}
  </>
}

function RemotePage({ project }: { project: string }) {
  const s = useStateData()
  const [panel] = useState(() => new Panel(project, api, announceRemoteChange))
  const { host, busy, error, stale } = useSyncExternalStore(panel.subscribe, panel.get)
  useEffect(panel.mount, [panel])
  useEffect(() => {
    // This reads the local host state. It cannot start a listener.
    const onFocus = () => { if (!panel.get().busy) void panel.read(true) }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [panel])
  const disabled = !!busy || !!stale
  return <>
    <PageHead title="EDEN Remote">
      <ConnectionSettings disabled={!!busy}/>
      {(host?.running || stale) && <Button disabled={!!busy} onClick={panel.stop}>
        <Square size={16}/>{tr('Arresta host')}
      </Button>}
    </PageHead>
    <div className="rm-host">
      <div className="rm-summary">
        <div className="rm-kicker" role="status">
          <span aria-hidden className={'rm-dot' + (host?.running && !stale ? ' active' : '')}/>
          <strong>{tr(stale ? 'Verifica lo stato dell’host' : !host ? 'Apertura…' : host.running ? 'Host attivo' : 'Host disattivato')}</strong>
          {!stale && host?.running && host.expires && <><Clock3 size={15} aria-hidden/>{tr('Scade alle {time}', { time: time(host.expires) })}</>}
        </div>
        <div className="rm-project"><Monitor size={16} aria-hidden/>{tr('Progetto attivo')} · <bdi>{localTitle(getProject(s).name)}</bdi></div>
      </div>
      {error && <div className="rm-alert" role="alert">
        <span>{tr(error)}</span>
        <Button className="small" disabled={!!busy} onClick={() => panel.read()}>{tr('Aggiorna')}</Button>
      </div>}
      {host && (host.running ? <Active panel={panel} host={host} busy={disabled}/> : <Setup panel={panel} busy={disabled}/>)}
      {!!host?.audit.length && <details className="rm-audit">
        <summary>{tr('Registro degli accessi')}</summary>
        <small>{tr('Ora, evento e indirizzo di rete. I testi delle chat e i codici restano esclusi.')}</small>
        <ol>{[...host.audit].sort((a, b) => b.at - a.at).map((row, i) =>
          <li key={row.at + '.' + i}>
            <time>{time(row.at)}</time>
            <span>{tr(Object.hasOwn(events, row.event) ? events[row.event] : 'Evento remoto')}</span>
            <code>{row.ip}</code>
          </li>)}
        </ol>
      </details>}
    </div>
  </>
}

export default function Remote() {
  const { project, profile, paused, stopped } = useStateData()
  if (paused || stopped || profile.offline) return <>
    <PageHead title="EDEN Remote"/>
    <section className="rm-panel rm-empty">
      <LockKeyhole size={32}/><h2>{tr('Host disattivato')}</h2>
      <p>{tr(profile.offline ? 'EDEN Remote non è disponibile in modalità solo locale.' :
        'Riprendi le attività prima di avviare un nuovo host.')}</p>
      {profile.offline && <ConnectionSettings/>}
    </section>
  </>
  return <RemotePage key={project} project={project}/>
}

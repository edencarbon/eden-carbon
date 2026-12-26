// Client assets are served directly by the host. There are no CDN or launcher dependencies.
const languages = ['en', 'it', 'es', 'fr', 'de']
const strings = {
  language: ['Language', 'Lingua', 'Idioma', 'Langue', 'Sprache'],
  pairTitle: ['Connect to your PC', 'Collega il tuo PC', 'Conecta tu PC', 'Connectez votre PC', 'Mit dem PC verbinden'],
  pairHelp: ['In EDEN Remote on your PC, create a pairing code. Use it once and confirm the match on both screens.', 'Crea un codice in EDEN Remote sul PC. Usalo una sola volta e confronta i dati sui due schermi.', 'Crea un código en EDEN Remote en tu PC. Úsalo una sola vez y compara los datos en ambas pantallas.', 'Créez un code dans EDEN Remote sur le PC. Utilisez-le une fois, puis comparez les deux écrans.', 'Erstelle in EDEN Remote auf deinem PC einen einmaligen Code. Vergleiche danach die Angaben auf beiden Bildschirmen.'],
  label: ['Device nickname', 'Nome del dispositivo', 'Alias del dispositivo', 'Nom de l’appareil', 'Gerätename'],
  labelHint: ['Use 1–40 letters, numbers, spaces or . _ -', 'Usa 1–40 lettere, numeri, spazi o . _ -', 'Usa entre 1 y 40 letras, números, espacios o . _ -', 'Utilisez 1 à 40 lettres, chiffres, espaces ou . _ -', 'Nutze 1–40 Buchstaben, Ziffern, Leerzeichen oder . _ -'],
  code: ['Pairing code', 'Codice di abbinamento', 'Código de enlace', 'Code de jumelage', 'Kopplungscode'],
  codeHint: ['32 characters · Expires in 3 minutes', '32 caratteri · Scade in 3 minuti', '32 caracteres · Caduca en 3 minutos', '32 caractères · Expire dans 3 minutes', '32 Zeichen · 3 Minuten gültig'],
  scopes: ['Select the access you need', 'Scegli i permessi necessari', 'Elige los permisos que necesitas', 'Choisissez les accès nécessaires', 'Wähle die benötigten Rechte'],
  status: ['Project activity', 'Attività del progetto', 'Actividad del proyecto', 'Activité du projet', 'Projektaktivität'],
  statusHelp: ['See counts and queue status only.', 'Vedi solo i conteggi e lo stato della coda.', 'Solo recuentos y estado de la cola.', 'Uniquement les compteurs et l’état de la file.', 'Nur Anzahl und Warteschlangenstatus anzeigen.'],
  chat: ['Ask a local model', 'Chiedi a un modello locale', 'Pregunta a un modelo local', 'Interroger un modèle local', 'Lokales Modell fragen'],
  chatHelp: ['Each question starts a new chat saved on the PC. The PC must approve the question and then the reply.', 'Ogni domanda crea una nuova chat salvata sul PC. Sul PC si approva prima la domanda, poi la risposta.', 'Cada pregunta crea un chat nuevo en el PC. El PC debe aprobar primero la pregunta y luego la respuesta.', 'Chaque question crée une discussion enregistrée sur le PC. La question et la réponse sont validées séparément sur le PC.', 'Jede Frage startet einen neuen, auf dem PC gespeicherten Chat. Frage und Antwort müssen dort einzeln bestätigt werden.'],
  queue: ['Queue requests', 'Richieste per la coda', 'Solicitudes para la cola', 'Demandes pour la file', 'Anfragen zur Warteschlange'],
  queueHelp: ['Ask to pause or resume one task. The PC user selects the task and approves the change.', 'Chiedi di sospendere o riprendere un lavoro. Chi usa il PC sceglie il lavoro e conferma.', 'Pide pausar o reanudar una tarea. La persona en el PC selecciona la tarea y confirma.', 'Demandez de suspendre ou reprendre une tâche. La personne sur le PC choisit la tâche et confirme.', 'Frage an, ob ein Auftrag pausiert oder fortgesetzt werden soll. Die Auswahl und Bestätigung erfolgt am PC.'],
  pair: ['Request access', 'Richiedi accesso', 'Solicitar acceso', 'Demander l’accès', 'Zugriff anfragen'],
  sending: ['Sending…', 'Invio…', 'Enviando…', 'Envoi…', 'Wird gesendet…'],
  disconnect: ['Disconnect', 'Disconnetti', 'Desconectar', 'Déconnecter', 'Trennen'],
  retry: ['Check connection', 'Controlla connessione', 'Comprobar conexión', 'Vérifier la connexion', 'Verbindung prüfen'],
  match: ['Compare on both screens', 'Confronta i due schermi', 'Compara las dos pantallas', 'Comparez les deux écrans', 'Beide Bildschirme vergleichen'],
  matchHelp: ['Approve on the PC only if all 12 characters match. Otherwise, disconnect.', 'Approva sul PC solo se tutti i 12 caratteri coincidono. In caso contrario disconnetti.', 'Aprueba en el PC solo si coinciden los 12 caracteres. Si no, desconecta.', 'Validez sur le PC uniquement si les 12 caractères correspondent. Sinon, déconnectez-vous.', 'Bestätige am PC nur, wenn alle 12 Zeichen übereinstimmen. Sonst trenne die Verbindung.'],
  sessionTitle: ['Private session', 'Sessione privata', 'Sesión privada', 'Session privée', 'Private Sitzung'],
  waiting: ['Waiting for approval', 'In attesa di approvazione', 'Esperando aprobación', 'En attente de validation', 'Freigabe ausstehend'],
  connected: ['Connected', 'Connesso', 'Conectado', 'Connecté', 'Verbunden'],
  expires: ['Expires at', 'Scade alle', 'Caduca a las', 'Expire à', 'Gültig bis'],
  running: ['Running', 'In corso', 'En curso', 'En cours', 'Aktiv'],
  queued: ['Queued', 'In coda', 'En cola', 'En attente', 'In der Warteschlange'],
  activity: ['Queue', 'Coda', 'Cola', 'File', 'Status'],
  paused: ['Paused', 'In pausa', 'En pausa', 'En pause', 'Pausiert'],
  active: ['Active', 'Attiva', 'Activa', 'Active', 'Aktiv'],
  question: ['Question', 'Domanda', 'Pregunta', 'Question', 'Frage'],
  send: ['Send for approval', 'Invia per approvazione', 'Enviar para aprobación', 'Soumettre à validation', 'Zur Freigabe senden'],
  pause: ['Request pause', 'Chiedi pausa', 'Solicitar pausa', 'Demander une pause', 'Pause anfragen'],
  resume: ['Request resume', 'Chiedi ripresa', 'Solicitar reanudación', 'Demander la reprise', 'Fortsetzung anfragen'],
  history: ['Your requests', 'Le tue richieste', 'Tus solicitudes', 'Vos demandes', 'Deine Anfragen'],
  pending: ['Awaiting PC approval', 'In attesa di conferma sul PC', 'Esperando aprobación del PC', 'En attente de validation sur le PC', 'Wartet auf Bestätigung am PC'],
  processing: ['Waiting for a reviewed reply', 'In attesa della risposta verificata', 'Esperando la respuesta revisada', 'En attente de la réponse vérifiée', 'Wartet auf die geprüfte Antwort'],
  done: ['Completed', 'Completato', 'Completado', 'Terminé', 'Abgeschlossen'],
  rejected: ['Declined on the PC', 'Rifiutata sul PC', 'Rechazada en el PC', 'Refusée sur le PC', 'Am PC abgelehnt'],
  failed: ['Request failed', 'Richiesta non riuscita', 'Error en la solicitud', 'Échec de la demande', 'Anfrage fehlgeschlagen'],
  single: ['One request at a time. Check its progress below.', 'Una richiesta alla volta. Segui i progressi qui sotto.', 'Una solicitud a la vez. Consulta el progreso abajo.', 'Une demande à la fois. Suivez son état ci-dessous.', 'Nur eine Anfrage gleichzeitig. Den Fortschritt siehst du unten.'],
  answer: ['Reply approved on the PC', 'Risposta approvata sul PC', 'Respuesta aprobada en el PC', 'Réponse validée sur le PC', 'Am PC freigegebene Antwort'],
  privacy: ['EDEN Remote · This tab keeps your session in memory. Disconnect when you finish.', 'EDEN Remote · La scheda mantiene la sessione in memoria. Disconnettiti al termine.', 'EDEN Remote · Esta pestaña mantiene la sesión en memoria. Desconéctate al terminar.', 'EDEN Remote · La session reste en mémoire dans cet onglet. Déconnectez-vous à la fin.', 'EDEN Remote · Dieser Tab hält die Sitzung im Speicher. Trenne zum Schluss die Verbindung.'],
  unsafe: ['Open the exact HTTPS address shown on your PC. Stop if your browser reports a certificate error.', 'Apri l’indirizzo HTTPS esatto mostrato sul PC. Fermati se il browser segnala un errore del certificato.', 'Abre la dirección HTTPS exacta del PC. Detente si hay un error de certificado.', 'Ouvrez l’adresse HTTPS exacte affichée sur le PC. Arrêtez-vous en cas d’erreur de certificat.', 'Öffne die genaue HTTPS-Adresse vom PC. Brich bei einem Zertifikatsfehler ab.'],
  invalid: ['Check the nickname, the 32-character code and the selected permissions.', 'Controlla nome, codice di 32 caratteri e permessi selezionati.', 'Comprueba el alias, el código de 32 caracteres y los permisos.', 'Vérifiez le nom, le code de 32 caractères et les accès choisis.', 'Prüfe Namen, 32-stelligen Code und gewählte Rechte.'],
  badText: ['Use plain text with 1–2000 characters.', 'Usa testo semplice da 1 a 2000 caratteri.', 'Usa texto sin formato de 1 a 2000 caracteres.', 'Utilisez du texte simple de 1 à 2 000 caractères.', 'Verwende einfachen Text mit 1–2000 Zeichen.'],
  denied: ['Pairing was not accepted. Create a fresh code on the PC.', 'Abbinamento non accettato. Crea un nuovo codice sul PC.', 'No se aceptó el enlace. Crea otro código en el PC.', 'Jumelage refusé. Créez un autre code sur le PC.', 'Kopplung abgelehnt. Erstelle am PC einen neuen Code.'],
  lost: ['Session ended or access revoked. Request a new code on the PC.', 'Sessione terminata o accesso revocato. Richiedi un nuovo codice sul PC.', 'Sesión terminada o acceso revocado. Pide otro código en el PC.', 'Session terminée ou accès révoqué. Demandez un nouveau code sur le PC.', 'Sitzung beendet oder Zugriff entzogen. Fordere am PC einen neuen Code an.'],
  offline: ['The PC is unreachable. Check EDEN Remote on the PC.', 'PC non raggiungibile. Controlla EDEN Remote sul PC.', 'No se puede conectar. Comprueba EDEN Remote en el PC.', 'PC inaccessible. Vérifiez EDEN Remote sur le PC.', 'PC nicht erreichbar. Prüfe EDEN Remote am PC.'],
  uncertain: ['Delivery is uncertain. Check on the PC before sending another request.', 'Invio incerto. Controlla sul PC prima di riprovare.', 'Envío incierto. Comprueba el PC antes de volver a enviar.', 'Envoi incertain. Vérifiez sur le PC avant de réessayer.', 'Zustellung unklar. Prüfe vor dem erneuten Senden den PC.'],
  wait: ['Too many requests. Wait before trying again.', 'Troppe richieste. Attendi prima di riprovare.', 'Demasiadas solicitudes. Espera antes de volver a intentarlo.', 'Trop de demandes. Patientez avant de réessayer.', 'Zu viele Anfragen. Warte vor dem nächsten Versuch.'],
  full: ['The PC cannot accept another request yet.', 'Il PC non può ancora accettare altre richieste.', 'El PC aún no acepta otra solicitud.', 'Le PC ne peut pas encore accepter une autre demande.', 'Der PC kann noch keine weitere Anfrage annehmen.'],
  ended: ['Disconnected on this device. If the PC was offline, revoke the session there.', 'Disconnesso su questo dispositivo. Se il PC era offline, revoca la sessione sul PC.', 'Desconectado en este dispositivo. Si el PC estaba sin conexión, revoca allí la sesión.', 'Déconnexion sur cet appareil. Si le PC était hors ligne, révoquez la session sur le PC.', 'Auf diesem Gerät getrennt. Falls der PC offline war, widerrufe die Sitzung dort.'],
}

const scopes = ['status', 'chat', 'queue']
const kinds = ['chat', 'pause', 'resume']
const states = ['pending', 'running', 'done', 'rejected', 'failed']
const idPattern = /^[a-f0-9]{32}$/
const tokenPattern = /^[a-f0-9]{64}$/
const count = text => Array.from(text).length
const validId = text => typeof text === 'string' && idPattern.test(text)
const validToken = text => typeof text === 'string' && tokenPattern.test(text)
const validScopes = list => Array.isArray(list) && list.length <= 3 &&
  list.every(scope => scopes.includes(scope)) && new Set(list).size === list.length
export function onHost(location, secure) {
  if (!secure || location.protocol !== 'https:' || location.pathname !== '/' ||
      location.username || location.password || location.search || location.hash) return false
  if (!/^[1-9]\d{3,4}$/.test(location.port) || Number(location.port) < 1024 || Number(location.port) > 65535) return false
  const parts = location.hostname.split('.')
  if (parts.length !== 4 || parts.some(p => !/^(?:0|[1-9]\d{0,2})$/.test(p) || Number(p) > 255)) return false
  const [a, b] = parts.map(Number)
  return location.hostname === '127.0.0.1' || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}
export function pairData(label, code, wanted) {
  if (typeof label !== 'string' || typeof code !== 'string' || !validScopes(wanted) || !wanted.length) return null
  const name = label.trim()
  const value = code.replace(/[ -]/g, '').toLowerCase()
  if (!/^[\p{L}\p{N} ._-]{1,40}$/u.test(name) || !validId(value)) return null
  return { label: name, code: value, scopes: [...wanted] }
}
export function proposalData(kind, input, granted) {
  if (!validScopes(granted) || !kinds.includes(kind) || typeof input !== 'string') return null
  if (kind !== 'chat') return granted.includes('queue') && input === '' ? { kind, text: '' } : null
  const text = input.trim()
  if (!granted.includes('chat') || !text || count(text) > 2000 ||
      /[\p{Cf}\p{Cs}\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(text)) return null
  return { kind, text }
}
export function comparison(id) {
  return validId(id) ? id.slice(0, 12).toUpperCase().match(/.{4}/g).join(' ') : ''
}
export function readSession(raw, previous) {
  if (!raw || !validId(raw.id) || raw.id !== previous.id || !['pending', 'connected'].includes(raw.state) ||
      !Number.isSafeInteger(raw.expires) || raw.expires < 1 || !validScopes(raw.scopes) ||
      !raw.scopes.every(s => previous.requested.includes(s)) || !Array.isArray(raw.requests)) return null
  const connected = raw.state === 'connected'
  if (previous.state === 'connected' && (!connected || raw.scopes.some(s => !previous.scopes.includes(s)))) return null
  if (connected && !raw.scopes.length) return null
  const granted = connected ? raw.scopes.slice() : []
  let summary = null
  if (granted.includes('status') && raw.summary) {
    const { running, queued, paused } = raw.summary
    if (![running, queued].every(n => Number.isSafeInteger(n) && n >= 0) || typeof paused !== 'boolean') return null
    summary = { running, queued, paused }
  }
  const requests = []
  const seen = new Set()
  for (const row of raw.requests) {
    if (!row || !validId(row.id) || seen.has(row.id)) continue
    const original = previous.sent.get(row.id)
    if (!original || original.kind !== row.kind || !states.includes(row.state) ||
        !granted.includes(row.kind === 'chat' ? 'chat' : 'queue')) continue
    seen.add(row.id)
    const reply = row.kind === 'chat' && row.state === 'done' && typeof row.reply === 'string' ? row.reply : ''
    requests.push({ id: row.id, kind: row.kind, state: row.state, text: original.text, reply })
  }
  return { state: raw.state, scopes: granted, expires: raw.expires, summary, requests }
}
export function requestFor(method, body, token = '') {
  if (!['pair', 'state', 'propose', 'disconnect'].includes(method) ||
      (method === 'pair' ? token !== '' : !validToken(token))) throw new Error('request')
  const headers = { 'Content-Type': 'application/json', 'X-EDEN-Remote': '1' }
  if (token) headers.Authorization = 'Bearer ' + token
  let payload = {}
  if (method === 'pair') payload = pairData(body.label, body.code, body.scopes)
  if (method === 'propose') payload = proposalData(body.kind, body.text, scopes)
  if (!payload) throw new Error('request')
  return {
    path: '/api/' + method,
    init: {
      method: 'POST', headers, body: JSON.stringify(payload),
      mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error',
      referrerPolicy: 'same-origin', keepalive: method === 'disconnect',
    },
  }
}
function failure(status, method) {
  if (status === 429) return 'wait'
  if ([401, 403].includes(status)) return method === 'pair' ? 'denied' : 'lost'
  if ([409, 503].includes(status)) return 'full'
  if (status === 400) return method === 'pair' ? 'invalid' : 'failed'
  if (method === 'propose') return 'uncertain'
  return 'offline'
}


function mount() {
  const node = id => document.getElementById(id)
  const show = (id, yes) => { node(id).hidden = !yes }
  const write = (target, text) => {
    const element = typeof target === 'string' ? node(target) : target
    if (element.textContent !== String(text)) element.textContent = text
  }
  let locale = 0
  let session = null
  let operation = null
  let timer = 0
  let warning = ''
  let notice = ''
  let signature = ''
  let suspended = false
  let hidden = document.hidden
  let resuming = false
  let retryAfter = 0
  let cooldown = 0
  const allowed = () => onHost(window.location, window.isSecureContext)
  const tr = key => strings[key]?.[locale] || ''
  const localTime = value => new Date(value).toLocaleTimeString(languages[locale], { hour: '2-digit', minute: '2-digit' })
  function error(key) {
    warning = key
    write('warning', tr(key))
    show('warning', !!key)
  }
  function feedback(key) {
    notice = key
    write('notice', tr(key))
    show('notice', !!key)
  }
  function language() {
    locale = Math.max(0, languages.indexOf(node('lang').value))
    document.documentElement.lang = languages[locale]
    node('lang').setAttribute('aria-label', tr('language'))
    for (const element of document.querySelectorAll('[data-t]')) write(element, tr(element.dataset.t))
    signature = ''
    error(warning)
    feedback(notice)
    paint()
  }
  function history() {
    const entries = session?.requests || []
    show('history', entries.length > 0)
    const key = JSON.stringify(entries.map(entry => [entry.id, entry.state, !!entry.reply]))
    if (signature === key) return
    signature = key
    const list = document.createDocumentFragment()
    for (const row of entries.slice().reverse()) {
      const article = document.createElement('article')
      const prompt = document.createElement('div')
      prompt.dir = 'auto'
      write(prompt, row.kind === 'chat' ? row.text : tr(row.kind))
      const status = document.createElement('small')
      write(status, tr(row.state === 'running' ? 'processing' : row.state))
      article.append(prompt, status)
      if (row.reply) {
        const heading = document.createElement('strong')
        const message = document.createElement('p')
        message.dir = 'auto'
        write(heading, tr('answer'))
        write(message, row.reply)
        article.append(heading, message)
      }
      list.append(article)
    }
    node('messages').replaceChildren(list)
  }
  function paint() {
    show('pairing', allowed() && !session)
    show('session', !!session)
    const pairing = operation?.method === 'pair'
    write('pair', tr(pairing ? 'sending' : 'pair'))
    const limited = Date.now() < retryAfter
    for (const id of ['label', 'code', 'scopes', 'pair']) node(id).disabled = pairing || !allowed() || limited
    if (!session) return
    const connected = session.state === 'connected'
    const ready = connected && !suspended && !resuming
    const writing = operation?.method === 'propose'
    write('state', suspended || resuming ? tr('retry') : connected ? tr('connected') : tr('waiting'))
    write('session-title', tr(connected ? 'sessionTitle' : 'waiting'))
    write('expires', session.expires ? tr('expires') + ' ' + localTime(session.expires) : '')
    write('fingerprint', !connected ? comparison(session.id) : '')
    show('retry', suspended)
    node('retry').disabled = !!operation || limited
    show('match', !connected && !suspended && !resuming)
    show('access', ready)
    const { summary } = session
    show('overview', ready && !!summary)
    write('running', summary ? summary.running : '')
    write('queued', summary ? summary.queued : '')
    write('activity', summary ? tr(summary.paused ? 'paused' : 'active') : '')
    show('compose', ready && session.scopes.includes('chat'))
    show('actions', ready && session.scopes.includes('queue'))
    const awaiting = session.requests.some(row => row.state === 'pending' || row.state === 'running')
    node('prompt').disabled = !ready || writing
    for (const id of ['send', 'pause', 'resume']) node(id).disabled = !ready || writing || awaiting
    if (ready && awaiting) feedback('single')
    else if (notice === 'single') feedback('')
    history()
  }
  function clearFields() {
    for (const id of ['label', 'code', 'prompt']) node(id).value = ''
    write('code-count', '0 / 32')
    for (const id of scopes) node(id).checked = false
    for (const id of ['messages', 'expires', 'fingerprint', 'queued', 'running', 'activity']) node(id).replaceChildren()
    write('count', '0 / 2000')
    signature = ''
  }
  function interrupt() {
    clearTimeout(timer)
    const previous = operation
    operation = null
    previous?.controller.abort()
  }
  function release(token) {
    if (!validToken(token) || !allowed()) return
    const { path, init } = requestFor('disconnect', {}, token)
    void fetch(path, init).catch(() => {})
  }
  function disconnect(message = 'ended', remote = true) {
    interrupt()
    const previous = session
    session = null
    suspended = false
    resuming = false
    if (previous) {
      if (remote) release(previous.token)
      previous.token = ''
      previous.sent.clear()
      previous.requests = []
    }
    clearFields()
    error(message === 'lost' ? message : '')
    feedback(message === 'lost' ? '' : message)
    paint()
    if (!hidden) node('pair-title').focus()
  }
  function schedule() {
    clearTimeout(timer)
    if (session && !operation && !suspended && !hidden)
      timer = setTimeout(() => send('state', {}), 4000)
  }
  async function send(method, data) {
    if (!allowed() || hidden || Date.now() < retryAfter || (!!session === (method === 'pair'))) return
    // A user action can supersede an in-flight poll, never another write.
    if (operation && (method === 'state' || operation.method !== 'state')) return
    interrupt()
    const task = { method, controller: new AbortController() }
    operation = task
    const deadline = setTimeout(() => task.controller.abort(), 12000)
    if (method !== 'state') {
      error('')
      feedback('')
    }
    paint()
    let status = 0
    try {
      const { path, init } = requestFor(method, data, session?.token)
      const response = await fetch(path, { ...init, signal: task.controller.signal })
      status = response.status
      if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
        throw new Error('response')
      const value = await response.json()
      if (operation !== task) {
        if (method === 'pair' && validToken(value?.token)) release(value.token)
        return
      }
      if (method === 'pair') {
        if (!validId(value?.id) || !validToken(value?.token)) throw new Error('pairing')
        session = {
          id: value.id, token: value.token, requested: data.scopes, sent: new Map(),
          state: 'pending', scopes: [], summary: null, requests: [], expires: null,
        }
        clearFields()
        paint()
        node('session-title').focus()
      } else if (method === 'state') {
        const checked = readSession(value, session)
        if (!checked) { disconnect('lost'); return }
        const connectedNow = session.state === 'pending' && checked.state === 'connected'
        Object.assign(session, checked)
        if (suspended || connectedNow) error('')
        suspended = false
        resuming = false
        if (connectedNow) {
          paint()
          node('session-title').focus()
        }
      } else {
        if (!validId(value?.id) || session.sent.has(value.id)) throw new Error('request')
        if (session.sent.size >= 64) session.sent.delete(session.sent.keys().next().value)
        session.sent.set(value.id, data)
        session.requests.push({ ...data, id: value.id, state: 'pending', reply: '' })
        if (data.kind === 'chat') {
          node('prompt').value = ''
          write('count', '0 / 2000')
        }
        feedback('pending')
      }
    } catch {
      if (operation !== task) return
      const key = failure(status, method)
      if (key === 'lost') { disconnect('lost', false); return }
      if (key === 'wait') {
        retryAfter = Date.now() + 15000
        clearTimeout(cooldown)
        cooldown = setTimeout(() => { retryAfter = 0; paint() }, 15100)
      }
      if (method === 'pair') node('code').value = ''
      if (method === 'state' || key === 'uncertain' || (session && key === 'wait')) suspended = true
      error(key)
      if (!hidden) node('warning').scrollIntoView({ block: 'nearest' })
    } finally {
      clearTimeout(deadline)
      if (operation === task) {
        operation = null
        paint()
        schedule()
      }
    }
  }
  function propose(kind) {
    if (suspended || resuming || session?.state !== 'connected' ||
        session.requests.some(row => row.state === 'pending' || row.state === 'running')) return
    const payload = proposalData(kind, kind === 'chat' ? node('prompt').value : '', session.scopes)
    if (!payload) { error('badText'); node('prompt').focus(); return }
    void send('propose', payload)
  }
  node('code').addEventListener('input', () => {
    const value = node('code').value.replace(/[ -]/g, '')
    write('code-count', count(value) + ' / 32')
  })
  node('pair').addEventListener('click', () => {
    const payload = pairData(node('label').value, node('code').value, scopes.filter(id => node(id).checked))
    if (!payload) { error('invalid'); node('warning').scrollIntoView({ block: 'nearest' }); return }
    node('code').value = ''
    write('code-count', '0 / 32')
    void send('pair', payload)
  })
  node('lang').addEventListener('change', language)
  node('disconnect').addEventListener('click', () => disconnect())
  node('retry').addEventListener('click', () => send('state', {}))
  node('send').addEventListener('click', () => propose('chat'))
  node('pause').addEventListener('click', () => propose('pause'))
  node('resume').addEventListener('click', () => propose('resume'))
  node('prompt').addEventListener('input', () => write('count', count(node('prompt').value) + ' / 2000'))
  function visibility() {
    hidden = document.hidden
    document.body.classList.toggle('covered', hidden)
    clearTimeout(timer)
    if (hidden && session) { resuming = true; paint() }
    if (!hidden && !operation && session && !suspended) schedule()
  }
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', () => { hidden = true; disconnect('') })
  window.addEventListener('pageshow', event => { if (event.persisted) { clearFields(); visibility(); paint() } })
  write('host', window.location.host)
  clearFields()
  language()
  visibility()
  if (!allowed()) error('unsafe')
}
if (typeof document !== 'undefined') mount()

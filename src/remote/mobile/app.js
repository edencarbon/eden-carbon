// Client assets are served directly by the host. There are no CDN or launcher dependencies.
const languages = ['en', 'it', 'es', 'fr', 'de']
const strings = {
  language: ['Language', 'Lingua', 'Idioma', 'Langue', 'Sprache'],
  pairTitle: ['Connect to your PC', 'Collega il tuo PC', 'Conecta tu PC', 'Connectez votre PC', 'Mit dem PC verbinden'],
  pairHelp: ['Create a one-time code in EDEN Remote on your PC. After requesting access, compare the two screens.', 'Crea un codice monouso in EDEN Remote sul PC. Dopo aver richiesto l’accesso, confronta i due schermi.', 'Crea un código de un solo uso en EDEN Remote en el PC. Tras solicitar acceso, compara las dos pantallas.', 'Créez un code à usage unique dans EDEN Remote sur le PC. Après la demande, comparez les deux écrans.', 'Erstelle in EDEN Remote am PC einen Einmalcode. Vergleiche nach der Anfrage beide Bildschirme.'],
  label: ['Device nickname', 'Nome del dispositivo', 'Alias del dispositivo', 'Nom de l’appareil', 'Gerätename'],
  labelHint: ['Use 1–40 letters, numbers, spaces or . _ -', 'Usa 1–40 lettere, numeri, spazi o . _ -', 'Usa entre 1 y 40 letras, números, espacios o . _ -', 'Utilisez 1 à 40 lettres, chiffres, espaces ou . _ -', 'Nutze 1–40 Buchstaben, Ziffern, Leerzeichen oder . _ -'],
  code: ['Pairing code', 'Codice di abbinamento', 'Código de enlace', 'Code de jumelage', 'Kopplungscode'],
  codeHint: ['32 characters · 0–9 and A–F · Valid for 3 minutes', '32 caratteri · 0–9 e A–F · Valido per 3 minuti', '32 caracteres · 0–9 y A–F · Válido 3 minutos', '32 caractères · 0–9 et A–F · Valable 3 minutes', '32 Zeichen · 0–9 und A–F · 3 Minuten gültig'],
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
  matchHelp: ['On the PC, select Compare. Approve only if all 12 characters match. Otherwise, disconnect.', 'Sul PC scegli Confronta. Approva solo se tutti i 12 caratteri coincidono. In caso contrario disconnetti.', 'En el PC, elige Comparar. Aprueba solo si coinciden los 12 caracteres. Si no, desconéctate.', 'Sur le PC, choisissez Comparer. Validez uniquement si les 12 caractères correspondent. Sinon, déconnectez-vous.', 'Wähle am PC Vergleichen. Bestätige nur, wenn alle 12 Zeichen übereinstimmen. Sonst trenne die Verbindung.'],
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
  ended: ['Disconnected here. The PC did not confirm. Revoke this device in EDEN Remote on the PC.', 'Disconnesso qui. Il PC non ha confermato. Revoca il dispositivo in EDEN Remote sul PC.', 'Desconectado aquí. El PC no lo confirmó. Revoca el acceso en EDEN Remote en el PC.', 'Déconnexion locale sans confirmation du PC. Révoquez cet appareil dans EDEN Remote sur le PC.', 'Hier getrennt. Die Bestätigung vom PC fehlt. Entziehe diesem Gerät den Zugriff in EDEN Remote am PC.'],
  reveal: ['Show pairing code', 'Mostra il codice di abbinamento', 'Mostrar código de enlace', 'Afficher le code de jumelage', 'Kopplungscode anzeigen'],
  badLabel: ['Choose a valid nickname for this device.', 'Scegli un nome valido per il dispositivo.', 'Elige un alias válido para este dispositivo.', 'Choisissez un nom valide pour cet appareil.', 'Wähle einen gültigen Gerätenamen.'],
  badCode: ['Check all 32 characters. Spaces and hyphens are optional.', 'Controlla i 32 caratteri. Spazi e trattini sono facoltativi.', 'Comprueba los 32 caracteres. Los espacios y guiones son opcionales.', 'Vérifiez les 32 caractères. Les espaces et les tirets sont facultatifs.', 'Prüfe alle 32 Zeichen. Leerzeichen und Bindestriche sind optional.'],
  badScopes: ['Select at least one permission.', 'Scegli almeno un permesso.', 'Elige al menos un permiso.', 'Sélectionnez au moins une autorisation.', 'Wähle mindestens eine Berechtigung.'],
  requested: ['Requested access', 'Permessi richiesti', 'Permisos solicitados', 'Accès demandés', 'Angeforderte Berechtigungen'],
  granted: ['Allowed by the PC', 'Permessi concessi dal PC', 'Autorizado por el PC', 'Accès accordés par le PC', 'Vom PC erteilt'],
  remaining: ['Time remaining', 'Tempo residuo', 'Tiempo restante', 'Temps restant', 'Verbleibende Zeit'],
  by: ['Approve by', 'Approva entro le', 'Aprueba antes de las', 'Validez avant', 'Bestätigen bis'],
  timedOut: ['Time’s up. Check EDEN Remote on the PC and request a new code.', 'Tempo scaduto. Controlla EDEN Remote sul PC e richiedi un nuovo codice.', 'Tiempo agotado. Comprueba EDEN Remote en el PC y pide otro código.', 'Délai expiré. Vérifiez EDEN Remote sur le PC et demandez un nouveau code.', 'Zeit abgelaufen. Prüfe EDEN Remote am PC und fordere einen neuen Code an.'],
  unverified: ['Access on hold', 'Accesso sospeso', 'Acceso en pausa', 'Accès suspendu', 'Zugriff pausiert'],
  verifying: ['Checking access…', 'Verifica dell’accesso…', 'Comprobando acceso…', 'Vérification de l’accès…', 'Zugriff wird geprüft…'],
  ending: ['Disconnected here. Waiting for the PC to confirm…', 'Disconnesso qui. Attendo conferma dal PC…', 'Desconectado aquí. Esperando la confirmación del PC…', 'Déconnexion locale. En attente de confirmation du PC…', 'Hier getrennt. Warte auf Bestätigung vom PC…'],
  confirmed: ['Disconnected. The PC confirmed that access has ended.', 'Disconnesso. Il PC ha confermato la fine dell’accesso.', 'Desconectado. El PC confirmó el fin del acceso.', 'Déconnexion effectuée. Le PC a confirmé la fin de l’accès.', 'Verbindung getrennt. Der PC hat das Ende des Zugriffs bestätigt.'],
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
const validName = name => /^[\p{L}\p{N} ._-]{1,40}$/u.test(name.trim())
const codeValue = code => code.replace(/[ -]/g, '').toLowerCase()
export function pairData(label, code, wanted) {
  if (typeof label !== 'string' || typeof code !== 'string' || !validScopes(wanted) || !wanted.length) return null
  const name = label.trim()
  const value = codeValue(code)
  if (!validName(name) || !validId(value)) return null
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
  let expiry = 0
  let mask = 0
  let generation = 0
  const allowed = () => onHost(new URL(window.location.href), window.isSecureContext)
  const tr = key => strings[key]?.[locale] || ''
  const localTime = value => new Date(value).toLocaleTimeString(languages[locale], {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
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
  function showCode(showing) {
    clearTimeout(mask)
    node('code').type = showing ? 'text' : 'password'
    node('reveal').setAttribute('aria-pressed', String(showing))
    if (showing) mask = setTimeout(() => showCode(false), 12000)
  }
  function issue(id, invalid) {
    show(id + '-error', invalid)
    const field = node(id === 'scopes' ? 'status' : id)
    if (invalid) {
      field.setAttribute('aria-invalid', 'true')
      field.focus()
    } else field.removeAttribute('aria-invalid')
    return invalid
  }
  // The host may stop sooner than these upper bounds. A backwards clock
  // change or a failed poll must never give this tab additional time.
  function limit(seconds) {
    const ms = seconds * 1000
    return { expires: Date.now() + ms, until: performance.now() + ms }
  }
  function timeLeft() {
    return Math.min(session.expires - Date.now(), session.until - performance.now())
  }
  function expired() {
    if (!session || timeLeft() > 0) return false
    disconnect('timedOut')
    return true
  }
  function tick() {
    clearTimeout(expiry)
    if (!session || expired()) return
    const ms = timeLeft()
    const seconds = Math.max(0, Math.ceil(ms / 1000))
    write('remaining', [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':'))
    node('remaining').classList.toggle('urgent', seconds <= 60)
    expiry = setTimeout(tick, Math.max(1, Math.ceil(hidden ? ms : Math.min(ms, 1000))))
  }
  function language() {
    locale = Math.max(0, languages.indexOf(node('lang').value))
    document.documentElement.lang = languages[locale]
    node('lang').setAttribute('aria-label', tr('language'))
    node('reveal').setAttribute('aria-label', tr('reveal'))
    node('reveal').title = tr('reveal')
    node('remaining').setAttribute('aria-label', tr('remaining'))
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
    for (const id of ['label', 'code', 'reveal', 'scopes', 'pair']) node(id).disabled = pairing || !allowed() || limited
    if (!session || expired()) return
    const connected = session.state === 'connected'
    const verified = !hidden && !suspended && !resuming
    const ready = connected && verified
    const writing = operation?.method === 'propose'
    write('state', suspended ? tr('unverified') : resuming ? tr('verifying') : connected ? tr('connected') : tr('waiting'))
    write('session-title', connected ? tr('sessionTitle') : tr('match'))
    write('deadline', tr(connected ? 'expires' : 'by') + ' ' + localTime(session.expires))
    tick()
    if (!session) return
    write('fingerprint', !connected && verified ? comparison(session.id) : '')
    show('retry', suspended)
    node('retry').disabled = !!operation || limited
    show('match', !connected && verified)
    show('permissions', verified)
    write('permission-title', tr(connected ? 'granted' : 'requested'))
    const rights = connected ? session.scopes : session.requested
    for (const scope of scopes) show('right-' + scope, rights.includes(scope))
    show('access', ready)
    const summary = ready ? session.summary : null
    show('overview', ready && !!summary)
    write('running', summary ? summary.running : '')
    write('queued', summary ? summary.queued : '')
    write('activity', summary ? tr(summary.paused ? 'paused' : 'active') : '')
    show('compose', ready && session.scopes.includes('chat'))
    show('actions', ready && session.scopes.includes('queue'))
    if (connected && !session.scopes.includes('chat')) {
      node('prompt').value = ''
      write('count', '0 / 2000')
      issue('prompt', false)
    }
    const awaiting = session.requests.some(row => row.state === 'pending' || row.state === 'running')
    node('prompt').disabled = !ready || writing || !session.scopes.includes('chat')
    for (const id of ['send', 'pause', 'resume'])
      node(id).disabled = !ready || writing || awaiting || !session.scopes.includes(id === 'send' ? 'chat' : 'queue')
    show('single', ready && awaiting)
    if (ready) history()
    else {
      signature = ''
      node('messages').replaceChildren()
      show('history', false)
    }
  }
  function clearFields() {
    showCode(false)
    for (const id of ['label', 'code', 'scopes', 'prompt']) issue(id, false)
    for (const id of ['label', 'code', 'prompt']) node(id).value = ''
    write('code-count', '0 / 32')
    for (const id of scopes) node(id).checked = false
    for (const id of ['messages', 'deadline', 'remaining', 'fingerprint', 'queued', 'running', 'activity']) node(id).replaceChildren()
    for (const scope of scopes) show('right-' + scope, false)
    write('count', '0 / 2000')
    signature = ''
  }
  function interrupt() {
    clearTimeout(timer)
    const previous = operation
    operation = null
    previous?.controller.abort()
  }
  async function release(token) {
    if (!validToken(token) || !allowed()) return false
    const { path, init } = requestFor('disconnect', {}, token)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 6500)
    try {
      const response = await fetch(path, { ...init, signal: controller.signal })
      return response.ok && !!response.headers.get('content-type')?.toLowerCase().startsWith('application/json') &&
        (await response.json())?.ok === true
    } catch { return false } finally { clearTimeout(timeout) }
  }
  function disconnect(message = 'ended', remote = true) {
    interrupt()
    clearTimeout(expiry)
    const stamp = ++generation
    const previous = session
    session = null
    suspended = false
    resuming = false
    if (previous) {
      if (remote) {
        void release(previous.token).then(confirmed => {
          if (stamp === generation && !session && notice === 'ending')
            feedback(confirmed ? 'confirmed' : 'ended')
        })
      }
      previous.token = ''
      previous.sent.clear()
      previous.requests = []
    }
    clearFields()
    error(message === 'lost' || message === 'timedOut' ? message : '')
    feedback(message === 'ended' ? 'ending' : '')
    paint()
    if (!hidden && allowed()) {
      node('pair-title').focus()
      node('pair-title').closest('main').scrollIntoView({ block: 'start' })
    }
  }
  function schedule() {
    clearTimeout(timer)
    if (session && !operation && !suspended && !hidden)
      timer = setTimeout(() => send('state', {}), 4000)
  }
  async function send(method, data) {
    if (!allowed() || hidden || expired() || Date.now() < retryAfter || (!!session === (method === 'pair'))) return
    // A user action can supersede an in-flight poll, never another write.
    if (operation && (method === 'state' || operation.method !== 'state')) return
    interrupt()
    if (method === 'pair') ++generation
    const task = { method, controller: new AbortController() }
    const pendingLimit = method === 'pair' ? limit(180) : null
    operation = task
    const deadline = setTimeout(() => task.controller.abort(), 12000)
    if (method !== 'state') {
      error('')
      feedback('')
    }
    paint()
    if (operation !== task) { clearTimeout(deadline); return }
    let status = 0
    let submitted = false
    try {
      const { path, init } = requestFor(method, data, session?.token)
      const response = await fetch(path, { ...init, signal: task.controller.signal })
      status = response.status
      if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
        throw new Error('response')
      const value = await response.json()
      if (operation !== task || expired()) {
        if (method === 'pair' && validToken(value?.token)) void release(value.token)
        return
      }
      if (method === 'pair') {
        if (!validId(value?.id) || !validToken(value?.token)) throw new Error('pairing')
        session = {
          id: value.id, token: value.token, requested: data.scopes, sent: new Map(),
          state: 'pending', scopes: [], summary: null, requests: [], ...pendingLimit,
        }
        resuming = hidden
        clearFields()
        paint()
        if (!hidden && session) node('session-title').focus()
      } else if (method === 'state') {
        const checked = readSession(value, session)
        if (!checked) { disconnect('lost'); return }
        const connectedNow = session.state === 'pending' && checked.state === 'connected'
        const cap = connectedNow ? limit(1800) : session
        const expires = Math.min(cap.expires, checked.expires)
        const until = Math.min(cap.until, performance.now() + Math.max(0, expires - Date.now()))
        Object.assign(session, checked, { expires, until })
        if (expired()) return
        if ((suspended || connectedNow) && warning !== 'uncertain') error('')
        suspended = false
        resuming = hidden
        if (connectedNow && !hidden) {
          paint()
          if (session && document.activeElement === document.body) node('session-title').focus()
        }
      } else {
        if (!validId(value?.id) || session.sent.has(value.id)) throw new Error('request')
        // Match HISTORY in remote/sessions.rs. Do not retain prompts once
        // their request falls out of the four-item server history.
        if (session.sent.size >= 4) {
          const oldest = session.sent.keys().next().value
          session.sent.delete(oldest)
          session.requests = session.requests.filter(row => row.id !== oldest)
        }
        session.sent.set(value.id, data)
        session.requests.push({ ...data, id: value.id, state: 'pending', reply: '' })
        if (data.kind === 'chat') {
          node('prompt').value = ''
          write('count', '0 / 2000')
        }
        submitted = true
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
        if (submitted && session && !hidden && !resuming && !suspended &&
            [document.body, node('send'), node('pause'), node('resume')].includes(document.activeElement))
          node('history-title').focus()
        schedule()
      }
    }
  }
  function propose(kind) {
    if (suspended || resuming || session?.state !== 'connected' ||
        session.requests.some(row => row.state === 'pending' || row.state === 'running')) return
    const payload = proposalData(kind, kind === 'chat' ? node('prompt').value : '', session.scopes)
    if (!payload) { issue('prompt', true); return }
    void send('propose', payload)
  }
  function next(event, id, valid, target) {
    if (event.key !== 'Enter' || event.isComposing || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return
    event.preventDefault()
    if (!issue(id, !valid)) node(target).focus()
  }
  node('label').addEventListener('keydown', e => next(e, 'label', validName(node('label').value), 'code'))
  node('label').addEventListener('input', () => issue('label', false))
  node('code').addEventListener('keydown', e => next(e, 'code', validId(codeValue(node('code').value)), 'status'))
  node('code').addEventListener('input', () => {
    issue('code', false)
    write('code-count', count(codeValue(node('code').value)) + ' / 32')
  })
  node('reveal').addEventListener('click', () => showCode(node('code').type === 'password'))
  node('code').parentElement.addEventListener('focusout', e => {
    if (!node('code').parentElement.contains(e.relatedTarget)) showCode(false)
  })
  window.addEventListener('blur', () => showCode(false))
  node('scopes').addEventListener('change', () => issue('scopes', false))
  node('pair').addEventListener('click', () => {
    showCode(false)
    const wanted = scopes.filter(id => node(id).checked)
    if (issue('label', !validName(node('label').value)) ||
        issue('code', !validId(codeValue(node('code').value))) ||
        issue('scopes', !wanted.length)) return
    const payload = pairData(node('label').value, node('code').value, wanted)
    if (!payload) { error('invalid'); return }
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
  node('prompt').addEventListener('input', () => {
    issue('prompt', false)
    write('count', count(node('prompt').value) + ' / 2000')
  })
  function visibility() {
    hidden = document.hidden
    document.body.classList.toggle('covered', hidden)
    clearTimeout(timer)
    if (hidden) {
      showCode(false)
      if (operation?.method === 'state') interrupt()
      if (session) { resuming = true; paint() }
      return
    }
    if (expired() || !session) {
      if (warning === 'timedOut' || warning === 'lost') node('warning').scrollIntoView({ block: 'nearest' })
      return
    }
    paint()
    if (!operation && !suspended && resuming) void send('state', {})
    else if (!operation && !suspended) schedule()
  }
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', () => { hidden = true; disconnect('') })
  window.addEventListener('pageshow', event => { if (event.persisted) { clearFields(); visibility(); paint() } })
  write('host', window.location.host)
  write('verify-host', window.location.host)
  clearFields()
  language()
  visibility()
  if (!allowed()) error('unsafe')
}
if (typeof document !== 'undefined') mount()

import type { Status } from './logic.ts'

export type Operation = 'start' | 'attach' | 'stop' | 'detach' | 'autostart'

// Only these UI keys may reach the translator. A native error can include
// arbitrary text, even when it has no path separators or control characters.
const hints = {
  host: 'Memoria di sistema insufficiente per Basalt. Chiudi le app che usano molta RAM e controlla la memoria disponibile in Sistema.',
  hostUnknown: 'Impossibile verificare la memoria disponibile su Windows',
  vram: 'VRAM insufficiente per Basalt. Chiudi le app che usano la GPU o scegli un modello più piccolo.',
  gpu: 'Basalt non riceve dati dalla GPU. Controlla il driver NVIDIA.',
  gpuMemory: 'Basalt non può verificare la VRAM disponibile. Controlla il driver NVIDIA.',
  temperature: 'La GPU è troppo calda per Basalt. Attendi che si raffreddi prima di riprovare.',
  sensor: 'Basalt non può leggere la temperatura della GPU. Controlla il driver NVIDIA.',
  thermalCheck: 'Temperatura della GPU elevata o non disponibile. Verifica il raffreddamento e il driver NVIDIA.',
  model: 'Verifica del modello non riuscita. Controlla i file locali in Model Hub.',
  runtime: 'Verifica di Basalt non riuscita. Controlla l’installazione in Componenti.',
  missing: 'Questo modello non è più disponibile. Controlla i file locali in Model Hub.',
  limits: 'Windows non ha applicato i limiti di CPU e memoria. EDEN ha interrotto l’avvio di Basalt.',
  protection: 'EDEN ha interrotto l’avvio perché Windows non ha potuto proteggere il processo Basalt.',
  system: 'Basalt non riesce a trovare la cartella di sistema di Windows.',
  launch: 'Impossibile avviare Basalt. Controlla l’installazione in Componenti.',
  cancelled: 'Avvio di Basalt annullato.',
  earlyExit: 'Basalt si è chiuso durante il caricamento. Controlla il modello, il driver NVIDIA e la memoria disponibile.',
  exit: 'Basalt si è chiuso. Aggiorna lo stato prima di riavviarlo.',
  timeout: 'Basalt non ha confermato il caricamento in tempo. Controlla la memoria disponibile prima di riprovare.',
  portTimeout: 'Tempo scaduto durante la verifica della porta locale di Basalt. Aggiorna lo stato prima di riprovare.',
  modelTimeout: 'Basalt non ha confermato il modello in tempo. Controlla i file in Model Hub e la memoria disponibile.',
  port: 'Basalt non ha potuto riservare una porta locale. Aggiorna lo stato e riprova.',
  connection: 'Impossibile preparare la connessione locale a Basalt. Aggiorna lo stato e riprova.',
  process: 'Impossibile verificare il processo Basalt. Aggiorna lo stato prima di riprovare.',
  busy: 'Un motore locale è occupato. Attendi che finisca o libera il modello in memoria.',
  gguf: 'Libera la memoria occupata da questo GGUF. Poi puoi avviare Basalt.',
  installing: 'Attendi la fine dell’installazione prima di avviare Basalt.',
  settings: 'Controlla il contesto, le richieste parallele e il ragionamento nelle impostazioni di avvio di Basalt.',
  window: 'Basalt ha segnalato una finestra di contesto diversa da quella richiesta. Prova con una finestra più piccola.',
  hybrid: 'Per Mistral 5 Nano scegli fino a 1.048.576 token, una richiesta alla volta e ragionamento basso o alto.',
  service: 'Scollega il servizio corrente prima di continuare',
  changed: 'Il progetto o la chat è cambiato. Controlla la selezione prima di riprovare.',
  stopped: 'Basalt è sospeso o fermo. Controlla la coda e lo stato del motore.',
} as const
export type Reason = keyof typeof hints

// Exact matches only. Keep the older combined diagnostics distinct from
// newer ones so that a missing reading is never reported as overheating.
const causes = new Map<string, Reason>([
  ['Memoria di sistema insufficiente per avviare o mantenere il motore', 'host'],
  ['Impossibile verificare la memoria disponibile su Windows', 'hostUnknown'],
  ['VRAM insufficiente. Riduci contesto o sessioni simultanee', 'vram'],
  ['Dati GPU non disponibili. Verifica il driver NVIDIA', 'gpu'],
  ['Dati sulla memoria GPU non disponibili', 'gpuMemory'],
  ['Temperatura della GPU troppo alta', 'temperature'],
  ['Temperatura della GPU non disponibile', 'sensor'],
  ['Temperatura della GPU elevata o non disponibile', 'thermalCheck'],
  ['Verifica del modello Basalt non riuscita', 'model'],
  ['Verifica del runtime Basalt non riuscita', 'runtime'],
  ['Componenti del motore mancanti o modificati', 'runtime'],
  ['Modello Basalt non disponibile', 'missing'],
  ['Impossibile applicare i limiti di memoria e CPU', 'limits'],
  ['Impossibile creare il gruppo di processi', 'protection'],
  ['Protezione del processo di inferenza non disponibile', 'protection'],
  ['Cartella di sistema non disponibile', 'system'],
  ['Cartella Windows non valida', 'system'],
  ['Avvio di Basalt non riuscito', 'launch'],
  ['Avvio del servizio non disponibile', 'launch'],
  ['Avvio annullato', 'cancelled'],
  ['Basalt si è chiuso durante il caricamento', 'earlyExit'],
  ['Basalt si è chiuso. Verifica il modello, il driver e la memoria disponibile', 'earlyExit'],
  ['Il processo Basalt si è chiuso', 'exit'],
  ['Basalt non ha confermato il caricamento entro il tempo previsto', 'timeout'],
  ['Impossibile confermare la porta locale di Basalt entro il tempo previsto', 'portTimeout'],
  ['Basalt non ha confermato il modello sulla porta locale entro il tempo previsto', 'modelTimeout'],
  ['Impossibile riservare la porta locale per Basalt', 'port'],
  ['Impossibile inizializzare il collegamento locale a Basalt', 'connection'],
  ['Impossibile verificare il processo Basalt', 'process'],
  ['Impossibile verificare il processo locale', 'process'],
  ['Un motore è già in uso o in avvio', 'busy'],
  ['Scarica dalla memoria il modello GGUF prima di avviare Basalt', 'gguf'],
  ['Installazione in corso', 'installing'],
  ['Contesto non disponibile', 'settings'],
  ['Sessioni non valide', 'settings'],
  ['Livello di ragionamento non valido', 'settings'],
  ['Basalt ha segnalato una finestra di contesto diversa da quella richiesta', 'window'],
  ['Per Mistral 5 Nano scegli una finestra fino a 1.048.576 token, una richiesta e ragionamento basso o alto', 'hybrid'],
  ['Scollega il servizio corrente', 'service'],
  ['Scollega il servizio corrente prima di collegare Basalt', 'service'],
  ['Il progetto o la sessione è cambiato', 'changed'],
  ['Servizio locale sospeso o arrestato', 'stopped'],
])

export const reasonOf = (raw: unknown) => typeof raw === 'string' ? causes.get(raw) : undefined
export const operationReason = (error: unknown) => reasonOf(error instanceof Error ? error.message : error)

// An IPC failure can be followed by an idle status. Keep the known cause
// for that operation without inferring it from a translated message.
export function reviewRuntime(status: Status, reason = status.reason) {
  return !status.ready && (status.state === 'error' || status.state === 'idle') && reason === 'runtime'
}

export function statusFailure(status: Status) {
  if (status.state !== 'error' || status.ready) return
  return status.reason && Object.hasOwn(hints, status.reason) ? hints[status.reason] :
    'Causa non identificata. Controlla il modello in Model Hub e la memoria in Sistema.'
}

// Called only after re-reading the service. An interrupted IPC response
// must not prompt another start when the service is already running.
export function operationFailure(op: Operation, error: unknown, status: Status | undefined, requested: string) {
  if (!status) return 'Basalt non è disponibile in questo profilo.'
  if (op === 'start') {
    if (status.state === 'starting' || status.state === 'stopping') return
    if (status.state === 'ready' && status.ready) {
      const loaded = status.live?.id ?? status.selected
      return loaded && loaded !== requested ? 'È attivo un altro modello Basalt. Controlla la selezione in Connessioni.' : undefined
    }
  }
  if (op === 'attach' && status.state === 'ready' && status.ready && status.attached) return
  if (op === 'detach' && status.attached === false) return
  if (op === 'stop' && (status.state === 'stopping' || status.state === 'idle' && !status.ready)) return
  const reason = operationReason(error)
  if (reason) return hints[reason]
  return statusFailure(status) ?? 'Aggiorna lo stato di Basalt e controlla la connessione prima di riprovare.'
}

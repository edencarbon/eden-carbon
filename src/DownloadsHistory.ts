import type {Transfer} from './types'
import {fileTitle} from './model-library/component-files.ts'

const finished = new Set(['done', 'cancelled', 'error', 'removed'])

// Keep the footer consistent with the queue. An intentionally hidden failure
// is still recoverable in the partial files list, but should not keep warning.
export function downloadStatus(items: Transfer[]) {
  let active=0, paused=0, failed=0
  for (const t of items) {
    if (t.state === 'paused') paused++
    else if (t.state === 'error' && t.historyEntry !== null) failed++
    else if (!finished.has(t.state)) active++
  }
  return {active, paused, failed}
}

const restart = 'Il server non supporta la ripresa. Download ricominciato da zero.'
const progressHints = new Set([
  'Attendo la fine della generazione',
  'Nuovo tentativo automatico (2 di 3)',
  'Nuovo tentativo automatico (3 di 3)',
])

const passiveNetworkHints:Record<string,string> = {
  'Tempo scaduto. Controlla la connessione e premi Riprova.':'Tempo di connessione scaduto.',
  'Connessione non riuscita. Controlla la rete e premi Riprova.':'Connessione non riuscita.',
  'Rete interrotta. Premi Riprova per continuare.':'Connessione interrotta.',
  'Il server non ha accettato il download. Riprova più tardi.':'Il server ha rifiutato il download.',
}

export function transferHint({state,reason,size,done}:Transfer, canRetry=true) {
  if (state === 'error') {
    // Older builds named the pause action even when the file had failed.
    if (reason === 'Rete interrotta. Riprendi per continuare') reason = 'Rete interrotta. Premi Riprova per continuare.'
    if (reason === 'Download non raggiungibile. Controlla la rete e riprova') reason = 'Connessione non riuscita. Controlla la rete e premi Riprova.'
    if (!canRetry && Object.hasOwn(passiveNetworkHints,reason)) return passiveNetworkHints[reason]
    return reason
  }
  if (state === 'paused' && canRetry && size>0 && done===size) return 'Dati ricevuti. Premi Riprendi per verificare il file.'
  if (state === 'paused' && reason === 'Interrotto alla chiusura') return reason
  if (reason === restart && ['running','checking','done'].includes(state)) return reason
  if (state === 'running' && progressHints.has(reason)) return reason
  if (reason === 'Verifica integrità' && ['queued','checking'].includes(state)) return reason
  return ''
}

export function downloadLists(transfers: Transfer[], waiting: string[]) {
  const queue: Transfer[] = [], history: Transfer[] = [], partials: Transfer[] = []
  for (const t of transfers) {
    if (!finished.has(t.state)) queue.push(t)
    // null is an intentionally cleared record. A missing entry can also
    // mean we're between a live progress message and its final snapshot.
    else if (t.historyEntry !== null) history.push(t)
    else if (t.state === 'error' && t.done > 0) partials.push(t)
  }
  const rank = (t: Transfer) => {
    if (t.state === 'running' || t.state === 'checking') return -1
    if (t.state !== 'queued') return waiting.length + 1
    const index = waiting.indexOf(t.id)
    return index === -1 ? waiting.length : index
  }
  queue.sort((a,b) => rank(a) - rank(b))
  history.sort((a,b) => b.updated - a.updated || (b.historyEntry ?? 0) - (a.historyEntry ?? 0))
  return {queue, history, partials}
}

export function filterDownloads(items: Transfer[], query: string, type: string, state: string) {
  const needle = query.trim().toLowerCase()
  return items.filter(t => {
    const m = t.meta
    const kind = m.component ? 'Componenti' : m.external ? 'Pacchetti' : 'GGUF'
    return (!type || type === kind) && (!state || state === t.state)
      && (!needle || [fileTitle(m), m.file, m.repo, m.container, m.format, m.revision, kind]
        .some(field => field?.toLowerCase().includes(needle)))
  })
}

// A progress event has the file ID, but only the snapshot identifies this
// particular attempt. Never round an unsafe ID or reuse a queued receipt.
export function hasHistoryEntry(t: Transfer): t is Transfer & {historyEntry: number} {
  const entry = t.historyEntry
  return finished.has(t.state) && typeof entry==='number' && Number.isSafeInteger(entry) && entry>0
}

export function historySelection(items: Transfer[]) {
  return items.filter(hasHistoryEntry).map(t=>t.historyEntry)
}

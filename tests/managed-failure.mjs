import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import { operationFailure, operationReason, reasonOf, statusFailure, reviewRuntime } from '../src/managed/failure.ts'
import { controls, defaults, memory, statusOf } from '../src/managed/logic.ts'

// Only source translations and synthetic status replies. No IPC or GPU.
const dir = new URL('../src/locales/', import.meta.url)
const labels = new Map()
for (const file of readdirSync(dir).filter(name => name.endsWith('.txt'))) {
  for (const line of readFileSync(new URL(file, dir), 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('//')) continue
    const [key, ...others] = line.split('|')
    if (file === 'managed-failures.txt' || file === 'basalt-recovery.txt') {
      assert.equal(others.length, 4)
      assert.ok(others.every(label => label.trim() && label !== key))
      const placeholders = text => Array.from(text.matchAll(/\{\w+\}/g), match => match[0]).sort()
      for (const translation of others) assert.deepEqual(placeholders(translation), placeholders(key))
    }
    labels.set(key, others)
  }
}
function translated(key) {
  assert.equal(labels.get(key)?.length, 4, 'Missing Basalt translation for ' + key)
  return labels.get(key)[0]
}

const hybrid = {
  id: 'a'.repeat(64), bytes: 59e9, name: 'Synthetic MXFP4', hybrid: true, spec: 4,
  requiredMiB: 20480, reserveMiB: 4096, hostRequiredMiB: 34816, contextLimit: 1048576, parallelLimit: 1,
  modelContext: 1048576, contextMiB: [20480,20544,20672,20928,21198,21440,22464,24512,28608],
}
const sample = { installed: true, state: 'error', ready: false, attached: false, choices: [hybrid],
  selected: hybrid.id, context: 8192, parallel: 1, reasoning: 'high', freeMiB: 20479, hostFreeMiB: 34815 }
const app = { managedInstalled: true, managedBusy: false, paused: false, stopped: false }
const status = (reason, patch = {}) => statusOf({ ...sample, reason, ...patch })
const start = (error, next) => operationFailure('start', error, next, hybrid.id)
const known = [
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
  ['Modello Basalt non disponibile', 'missing'],
  ['Impossibile applicare i limiti di memoria e CPU', 'limits'],
  ['Impossibile creare il gruppo di processi', 'protection'],
  ['Cartella di sistema non disponibile', 'system'],
  ['Avvio di Basalt non riuscito', 'launch'],
  ['Avvio annullato', 'cancelled'],
  ['Basalt si è chiuso durante il caricamento', 'earlyExit'],
  ['Il processo Basalt si è chiuso', 'exit'],
  ['Basalt non ha confermato il caricamento entro il tempo previsto', 'timeout'],
  ['Impossibile confermare la porta locale di Basalt entro il tempo previsto', 'portTimeout'],
  ['Basalt non ha confermato il modello sulla porta locale entro il tempo previsto', 'modelTimeout'],
  ['Impossibile riservare la porta locale per Basalt', 'port'],
  ['Impossibile inizializzare il collegamento locale a Basalt', 'connection'],
  ['Impossibile verificare il processo Basalt', 'process'],
  ['Un motore è già in uso o in avvio', 'busy'],
  ['Scarica dalla memoria il modello GGUF prima di avviare Basalt', 'gguf'],
  ['Installazione in corso', 'installing'],
  ['Contesto non disponibile', 'settings'],
  ['Basalt ha segnalato una finestra di contesto diversa da quella richiesta', 'window'],
  ['Per Mistral 5 Nano scegli una finestra fino a 1.048.576 token, una richiesta e ragionamento basso o alto', 'hybrid'],
  ['Scollega il servizio corrente', 'service'],
  ['Il progetto o la sessione è cambiato', 'changed'],
  ['Servizio locale sospeso o arrestato', 'stopped'],
]
const idle = status(null, { state: 'idle' })
const messages = new Map()
for (const [native, code] of known) {
  const parsed = status(native)
  assert.equal(parsed.reason, code)
  const text = statusFailure(parsed)
  assert.equal(start(new Error('synthetic response lost'), parsed), text)
  assert.equal(start(native, idle), text)
  assert.equal(start(new Error(native), idle), text)
  assert.equal(reviewRuntime(parsed), code === 'runtime')
  assert.equal(reviewRuntime(idle, operationReason(new Error(native))), code === 'runtime')
  messages.set(code, translated(text))
}
assert.match(messages.get('host'), /system memory/)
assert.match(messages.get('vram'), /VRAM/)
assert.doesNotMatch(messages.get('sensor'), /too hot/i)
assert.notEqual(messages.get('sensor'), messages.get('temperature'))
assert.notEqual(messages.get('portTimeout'), messages.get('modelTimeout'))
assert.notEqual(messages.get('model'), messages.get('runtime'))
assert.equal(translated('SHA-256 previsto del manifesto'), 'Expected manifest SHA-256')
assert.equal(translated('Apri cartella Componenti'), 'Open Components folder')

const hot = 'Temperatura della GPU troppo alta'
const fallback = statusFailure(status(null))
assert.match(translated(fallback), /unknown/)
for (const raw of [null, 0, 'temperature', 'constructor', '__proto__', { message: hot },
  'private-marker', 'C:\\private-marker\\file', 'Bearer private-marker', hot + '\n', hot + ' ',
  'private-marker ' + hot, hot + ' · private-marker', '\u202e' + hot]) {
  const parsed = status(raw)
  assert.equal(reasonOf(raw), undefined)
  assert.equal(parsed.reason, undefined)
  assert.equal(statusFailure(parsed), fallback)
  assert.equal(reviewRuntime(parsed), false)
  assert.equal(start(raw, parsed), fallback)
  assert.doesNotMatch(JSON.stringify(parsed), /private-marker/)
}
assert.match(translated(start('private-marker', idle)), /Refresh/)
assert.match(translated(start('private-marker', undefined)), /unavailable/)

// The current memory sample may differ from the reading at the time of
// failure. Never guess a cause from the displayed estimate or retry.
const failed = status('Basalt si è chiuso durante il caricamento')
const options = defaults(failed)
assert.equal(memory(failed, options).low, true)
assert.equal(memory(failed, options).hostLow, true)
assert.match(translated(statusFailure(failed)), /closed while loading/)
assert.equal(controls(app, failed, options).stop, false)
assert.equal(controls(app, failed, options).start, true)
assert.equal(controls({ ...app, managedBusy: true }, failed, options).stop, true)
assert.equal(controls({ ...app, managedBusy: true }, failed, options).start, false)
assert.equal(controls({ ...app, connection: { managed: true, cloud: false } }, failed, options).stop, true)
assert.equal(controls(app, { ...failed, attached: true }, options).stop, true)
assert.equal(controls(app, { ...failed, ready: true }, options).stop, true)
const live = { id: hybrid.id, generation: 'c'.repeat(32) }
const ready = status(hot, { state: 'ready', ready: true, attached: true, live })
const runtimeError = reasonOf('Verifica del runtime Basalt non riuscita')
assert.equal(reviewRuntime(ready, runtimeError), false)
assert.equal(reviewRuntime(idle), false)
const runtimeFailure = status('Verifica del runtime Basalt non riuscita')
assert.equal(reviewRuntime(runtimeFailure, operationReason(hot)), false)
assert.equal(reviewRuntime(runtimeFailure, operationReason('unrecognized')), true)
assert.equal(reviewRuntime(idle, operationReason({message:'Verifica del runtime Basalt non riuscita'})), false)
assert.equal(reviewRuntime(idle, operationReason(statusFailure(runtimeFailure))), false)
assert.equal(ready.reason, undefined)
assert.equal(statusFailure(ready), undefined)
assert.equal(start(hot, ready), undefined)
assert.equal(start(hot, { ...ready, attached: false }), undefined)
assert.equal(operationFailure('attach', hot, ready, hybrid.id), undefined)
assert.equal(operationFailure('stop', hot, idle, hybrid.id), undefined)
assert.equal(controls(app, ready, options).stop, true)
const different = { ...ready, live: { ...live, id: 'b'.repeat(64) } }
assert.match(translated(start(hot, different)), /different Basalt model/)
for (const state of ['starting', 'stopping']) {
  const pending = status(hot, { state })
  assert.equal(reviewRuntime(pending, runtimeError), false)
  assert.equal(start(hot, pending), undefined)
  assert.equal(controls(app, pending, options).stop, state === 'starting')
}
console.log('PASS Basalt diagnostics, localization, redaction, status reconciliation and stop controls')

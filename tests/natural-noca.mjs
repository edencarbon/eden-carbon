// No UI, IPC, services, endpoints or model. Reparse every successful suggestion
// with the production slash-command parser, including the complete goal.
import test from 'node:test'
import assert from 'node:assert/strict'
import {naturalNoca} from '../src/noca/natural.ts'
import {nocaCommand} from '../src/noca/command.ts'

const cases = {
  it:[
    'Apri NOCA', 'avvia noca', 'Ferma NOCA!', 'Configura NVIDIA NOCA',
    'Qual è lo stato di NOCA?', 'Mostrami i comandi di NOCA', 'Apri gli schermi di NOCA',
    'Mostrami lo schermo 3 di NOCA', 'Avvia il desktop 3 di NOCA', 'Ferma lo schermo NOCA 3',
    'Apri il mio PC principale con NOCA',
  ],
  en:[
    'Open NOCA', 'Can you please start NOCA?', 'Stop NOCA', 'Set up NOCA',
    'Is NOCA running?', 'Show me NOCA help', 'Show all NOCA screens',
    'Open NOCA screen 3', 'Start NOCA desktop 3', 'Stop desktop 3 in NOCA',
    'Open my PC in NOCA',
  ],
  es:[
    'Abre NOCA', '¿Podrías iniciar NOCA, por favor?', 'Detén NOCA', 'Configurar NOCA',
    '¿Cuál es el estado de NOCA?', 'Ayuda con NOCA', 'Muestra los escritorios de NOCA',
    'Abre la pantalla 3 de NOCA', 'Inicia el escritorio 3 de NOCA', 'Apaga la pantalla NOCA 3',
    'Abre el PC principal de NOCA',
  ],
  fr:[
    'Ouvre NOCA', 'Peux-tu démarrer NOCA, s’il te plaît ?', 'Arrête NOCA', 'Configurer NOCA',
    'Quel est l’état de NOCA ?', 'Aide de NOCA', 'Affiche les écrans de NOCA',
    'Ouvre l’écran 3 de NOCA', 'Démarre le bureau 3 de NOCA', 'Arrête l’écran 3 de NOCA',
    'Ouvre le PC principal de NOCA',
  ],
  de:[
    'Öffne NOCA', 'Könntest du bitte NOCA starten?', 'Stoppe NOCA', 'Richte NOCA ein',
    'Läuft NOCA?', 'Hilfe zu NOCA', 'Zeig mir die NOCA-Bildschirme',
    'Öffne den NOCA-Bildschirm 3', 'Starte den NOCA-Desktop 3', 'NOCA-Bildschirm 3 stoppen',
    'Öffne den Haupt-PC von NOCA',
  ],
}
test('Live checks always go to the local status reader',()=>{
  for(const text of ['Controlla se NOCA è in esecuzione', 'Mi puoi dire se NOCA è acceso?',
    'Puoi verificare se NOCA è già attivo?', 'Please check whether NOCA is currently running in EDEN.',
    'Can you see if NOCA is ready?', 'Comprueba si NOCA está funcionando', 'Vérifie si NOCA est actif', 'Prüfe, ob NOCA läuft']){
    matches(text,'/noca status')
  }
  for(const text of ['Vedi se NOCA è acceso e poi spegnilo','Check if NOCA is up and stop it',
    'Explain how to check if NOCA is running','Non verificare se NOCA è acceso'])assert.equal(naturalNoca(text),undefined,text)
})
const commands=[
  '/noca','/noca start','/noca stop','/noca setup','/noca status','/noca help','/noca screens',
  '/noca screens 3','/noca screens 3 start','/noca screens 3 stop','/noca pc',
]
function matches(text,expected) {
  const suggested=naturalNoca(text)
  assert.equal(suggested,expected,text)
  const parsed=nocaCommand(suggested)
  assert.ok(parsed&&parsed.kind!=='invalid',text)
  assert.deepEqual(parsed,nocaCommand(expected),text)
}
for (const [locale,inputs] of Object.entries(cases)) {
  test('one explicit request in '+locale+' yields only an existing local command',()=>{
    assert.equal(inputs.length,commands.length)
    inputs.forEach((text,index)=>matches(text,commands[index]))
  })
}

test('polite requests, casing, service name and all eight desktop numbers',()=>{
  for (const text of [
    'potresti avviarmi NOCA per favore?', 'fammi partire noca', 'Avviami NOCA!',
    'Per favore, puoi far partire NOCA?', '  AVVIA\t NVIDIA  NOCA  ', 'Avvia il servizio NOCA',
    'Would you launch NOCA for me?', 'Por favor, arranca NOCA.',
    'Pourriez-vous de\u0301marrer NOCA ?', 'Starte bitte NOCA.',
  ]) matches(text,'/noca start')
  for (let slot=1;slot<=8;slot++) {
    matches('Apri lo schermo numero '+slot+' di NOCA','/noca screens '+slot)
    matches('Show NOCA’s screen #'+slot,'/noca screens '+slot)
    matches('Inicia el escritorio '+slot+' de NOCA','/noca screens '+slot+' start')
    matches('Arrête le bureau '+slot+' de NOCA','/noca screens '+slot+' stop')
    matches('NOCA-Bildschirm '+slot+' öffnen','/noca screens '+slot)
  }
  matches('Mostrami il PC di NOCA','/noca pc')
  matches('Apri la configurazione di NOCA','/noca setup')
  matches('NOCA è in esecuzione?', '/noca status')
  matches('What is NOCA’s status?', '/noca status')
  matches('Wie ist der Status von NOCA?', '/noca status')
  matches('Could you help me with NOCA?', '/noca help')
})

test('only an explicit plan formula carries text, preserved byte for byte',()=>{
  const goal='Confronta  i Ricavi Q1/Q2: costi, € e Cafe\u0301 📊.'
  for (const head of [
    'Piano NOCA: ', 'Preparami un piano con NOCA per ', 'Create a NOCA plan for ',
    'NOCA plan: ', 'Crea un plan con NOCA para ', 'Crée un plan avec NOCA pour ',
    'Plan NOCA : ', 'Erstelle einen Plan mit NOCA für ', 'NOCA-Plan: ',
  ]) {
    const text=head+goal
    matches(text,'/noca plan '+goal)
    assert.deepEqual(nocaCommand(naturalNoca(text)),{kind:'control',control:{action:'plan',goal}})
  }
  const exact='è'.repeat(512)
  matches('Piano NOCA: '+exact,'/noca plan '+exact)
})

test('quoted, negated, explanatory and conditional messages stay ordinary text',()=>{
  for (const text of [
    undefined,null,{},'', 'NOCA', 'noca?', 'NVIDIA NOCA', 'avvia', 'start', 'Apri gli schermi',
    'NOCA è un programma', 'Mi chiede di avviare NOCA', 'Prova ad avviare NOCA se puoi',
    'non avviare noca', 'Non potresti avviarmi NOCA?', 'Do not start NOCA', 'Please don’t stop NOCA',
    'No inicies NOCA', 'Ne démarre pas NOCA', 'Bitte NOCA nicht starten', 'NOCA auf keinen Fall starten',
    'Come avvio NOCA?', 'Puoi spiegarmi come avviare NOCA?', 'How do I stop NOCA?',
    '¿Cómo se configura NOCA?', 'Comment démarrer NOCA ?', 'Wie starte ich NOCA?',
    '"avvia noca"', "'start NOCA'", '«Démarre NOCA»', '“stop NOCA”', '»NOCA starten«',
    '\x60apri noca\x60', '> open NOCA', 'User: start NOCA', 'esempio: avvia NOCA',
    'se possibile, avvia NOCA', 'If NOCA is running, stop NOCA', 'NOCA: avvia',
    '/noca', '/noca start', '/noca screens 1 stop', 'avvia /noca', '/coordina Avvia NOCA',
    'Apri NOCA\n', '\nStart NOCA', 'Avvia\u202e NOCA', 'avvia\u200b noca', 'stop\u0000 NOCA',
  ]) assert.equal(naturalNoca(text),undefined,String(text))
})

test('no extra requests, arbitrary PC operations, malformed slots or inferred desktop actions',()=>{
  for (const text of [
    'avvia NOCA e poi fermala', 'start NOCA and open chat', 'avvia NOCA. Apri NOCA',
    'configura NOCA, avviala', 'inicia NOCA y muestra las pantallas', 'ouvre NOCA puis arrête NOCA',
    'NOCA starten und stoppen', 'stop NOCA\nstart NOCA', 'Apri il PC e avvia NOCA',
    'Mostrami gli schermi di NOCA e il mio PC', 'Controlla il mio PC con NOCA',
    'Open my PC in NOCA and click OK', 'NOCA PC start', 'avvia gli schermi di NOCA',
    'stop NOCA desktops', 'Ferma NOCA 3', 'Open NOCA screen 3 start', 'NOCA screen NOCA',
    ...['0','00','01','9','10','-1','1.5','2 3','1/2','1 and 2','1,2','1-8','tutti','３']
      .map(value=>'Open NOCA screen '+value),
  ]) assert.equal(naturalNoca(text),undefined,text)
})

test('unsafe, missing and ambiguous goals never become a valid NOCA plan',()=>{
  for (const text of [
    'Piano NOCA', 'Piano NOCA:', 'Piano NOCA per favore?', 'Crea un piano con NOCA',
    'Pianifica il viaggio', 'Plan a trip with NOCA', 'Avvia NOCA per fare una ricerca',
    'Piano NOCA: non avviare il servizio', 'NOCA plan: how do I start it?',
    'Piano NOCA: analizza un documento e poi ferma NOCA', 'Piano NOCA: analizza il file e apri il PC',
    'NOCA plan: compare two items; stop', 'NOCA plan: compare items. Then open chat',
    'NOCA plan: /noca start', 'NOCA plan: start NOCA', 'Piano NOCA: «Apri la chat»',
    'Piano NOCA: primo\nsecondo','Piano NOCA: x\ud800', 'NOCA plan: password: fixture',
    'Piano NOCA: '+'è'.repeat(513),'NOCA plan: '+'x'.repeat(1025), 'A'.repeat(1500)+' NOCA',
  ]) assert.equal(naturalNoca(text),undefined,text)
})

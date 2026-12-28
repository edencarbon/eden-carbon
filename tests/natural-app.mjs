// node --experimental-strip-types tests/natural-app.mjs
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {naturalApp} from '../src/launch/natural.ts'
import {draftShortcut} from '../src/launch/intent.ts'
import {serviceShortcut} from '../src/triggers.ts'

const pages = {
  impostazioni: ['Apri le impostazioni', 'Open settings', 'Abre los ajustes', 'Ouvre les paramètres', 'Öffne die Einstellungen'],
  installati: ['Mostrami i miei modelli installati', 'Show me my installed models', 'Muéstrame mis modelos instalados', 'Montre-moi mes modèles installés', 'Zeig mir die installierten Modelle'],
  download: ['Apri i download', 'Show downloads', 'Muestra las descargas', 'Affiche les téléchargements', 'Zeige mir die Downloads'],
  componenti: ['Mostra i componenti', 'Open components', 'Abre los componentes', 'Ouvre les composants', 'Öffne die Komponenten'],
  'api-keys': ['Apri le chiavi API', 'Open API keys', 'Abre las claves de API', 'Affiche les clés d’API', 'Zeige die API-Schlüssel'],
  mcp: ['Connetti MCP', 'Connect to an MCP server', 'Conecta un servidor MCP', 'Connecte un serveur MCP', 'Verbinde einen MCP-Server'],
  agente: ['Apri gli agenti', 'Show agents', 'Muestra los agentes', 'Ouvre les agents', 'Zeige mir die Agenten'],
  schermi: ['Apri il desktop', 'Show me the screens', 'Abre el escritorio', 'Affiche les écrans', 'Öffne den Desktop'],
  libera: ['Libera la VRAM', 'Free up VRAM', 'Libera VRAM', 'Libère la VRAM', 'Gib den VRAM frei'],
  modello: ['Apri Model Hub', 'Open the model catalog'],
  connessioni: ['Apri le connessioni'], plugin: ['Open plugins'], skill: ['Mostra le skill'],
  sistema: ['Mostra il sistema'], voce: ['Open voice'], visione: ['Open local vision'],
  incarichi: ['Mostra i lavori'], coordina: ['Apri il coordinatore']
}

for (const [id,examples] of Object.entries(pages)) {
  test('One complete command for '+id,()=>{
    for (const phrase of examples) {
      const shortcut = naturalApp(phrase)
      assert.equal(typeof shortcut,'string',phrase)
      assert.deepEqual(serviceShortcut(shortcut),{id,extra:false},phrase)
      assert.equal(draftShortcut(shortcut),undefined)
      for (const other of ['Non '+phrase, 'How do I '+phrase, '«'+phrase+'»', phrase+' and open settings'])
        assert.equal(naturalApp(other),undefined,other)
    }
  })
}

test('Whitespace and accents are normalized only when matching instructions',()=>{
  assert.equal(naturalApp('  Per favore,  APRI    I  DOWNLOAD!  '),'/download')
  assert.equal(naturalApp('Please show me my models.'),'/installati')
  assert.equal(naturalApp('Ouvre les parame\u0300tres, s’il te plaît.'),'/impostazioni')
  assert.equal(naturalApp('Bitte o\u0308ffne die Einstellungen'),'/impostazioni')
  assert.equal(naturalApp('Abre los ajustes, por favor'),'/impostazioni')
  assert.equal(naturalApp('Collega un server MCP'),'/mcp')
  assert.equal(naturalApp('libera VRAM'),'/libera')
})

test('Only the goal reaches the coordinator shortcut',()=>{
  const goal = 'Analizza questi dati e scrivi un report. Aprile 80, maggio 100.'
  for (const start of ['Coordina ', 'Coordinate: ', 'Coordina: ', 'Coordonne : ', 'Koordiniere ']) {
    const command = naturalApp(start+goal)
    assert.equal(command,'/coordina '+goal)
    assert.deepEqual(serviceShortcut(command),{id:'coordina',extra:true})
    assert.equal(draftShortcut(command),undefined)
  }
})

test('The existing generation form gets the exact content and no second action',()=>{
  const prompts = {
    image: ['Genera un’immagine di ', "Crea un'immagine: ", 'Generate an image of ', 'Crea una imagen de ', 'Génère une image : ', 'Erstelle ein Bild von '],
    video: ['Genera video ', 'Create a video of ', 'Genera un vídeo de ', 'Crée une vidéo de ', 'Erzeuge ein Video: ']
  }
  const text = "L'aube  sur l’été,  BleU\u0308 et orange. 16:9 🌅"
  for (const [kind,examples] of Object.entries(prompts)) for (const start of examples) {
    const command = naturalApp(start+text)
    assert.equal(command,'/'+kind+' '+text,start)
    assert.deepEqual(draftShortcut(command),{kind,text})
    assert.equal(serviceShortcut(command),undefined)
  }
  assert.equal(naturalApp('Genera immagine: di notte'),'/image di notte')
  assert.equal(naturalApp('Generate an image of the sky and sea'),'/image the sky and sea')
  assert.equal(naturalApp('Generate an image of open fields  '),'/image open fields  ')
  assert.equal(naturalApp('Coordina: crea un piano di lavoro'),'/coordina crea un piano di lavoro')
})

test('Ordinary messages, quotations, multiple actions and unsupported arguments stay ordinary',()=>{
  for (const phrase of [
    '', '   ', 'settings', 'models', 'coordinate', '/download', 'Please /settings', '@provider open settings',
    'Non aprire le impostazioni', 'Do not open settings', 'No abras los ajustes', 'N’ouvre pas les paramètres',
    'Öffne die Einstellungen nicht', 'Come si fa ad aprire i download?', 'How do I open settings?',
    '¿Cómo abro las descargas?', 'Comment ouvrir les paramètres ?', 'Wie öffne ich die Einstellungen?',
    'Mi spieghi come generare un video', 'I said "open settings"', '“Apri le impostazioni”', '> Open models',
    'Apri i download e le impostazioni', 'Show models then open agents', 'Open API keys example',
    'Connect MCP https://example.invalid', 'Collega MCP a un server', 'Apri gli agenti adesso',
    'Elimina i download', 'Scarica un modello', 'Stop all', 'Switch to offline', 'Go online',
    'Open NOCA', 'Show NOCA screens', 'Coordina /stop', 'Coordina @provider test',
    'Generate a video', 'Generate an image of', 'Generate image: "open settings"', 'Génère une vidéo ?',
    'Crea un’immagine e un video', 'Genera video di un lago e poi apri i download',
    'Generate an image of dusk and a video of dawn', 'Genera una imagen de un tren y abre los ajustes',
    'Crée une vidéo de Paris et ouvre les paramètres', 'Erzeuge ein Bild und öffne die Einstellungen',
    'Create an image: cat & open settings', 'Generate a video: do not open settings', 'Coordina libera la VRAM',
    'Coordina analisi, poi libera VRAM', 'Coordinate a report; open jobs', 'Coordinate a report\n/stop',
    'Create an image: /stop', 'Genera video del mare /api', 'Generate a video: @provider test',
    'Coordina un report token=example', 'Generate a video: password=example', 'Open sett\u200bings',
    'Coordinate a report\u202e', 'Genera immagine: una prova\u0000'
  ]) assert.equal(naturalApp(phrase),undefined,phrase)
})

test('Neither a prompt nor a goal is silently truncated',()=>{
  const image = '🌅'.repeat(699)+'a', goal = 'a'.repeat(20000)
  assert.equal(naturalApp('Generate image: '+image),'/image '+image)
  assert.equal(naturalApp('Generate image: '+image+'x'),undefined)
  assert.equal(naturalApp('Coordina '+goal),'/coordina '+goal)
  assert.equal(naturalApp('Coordina '+goal+'a'),undefined)
})

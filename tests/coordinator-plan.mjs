// node --experimental-strip-types tests/coordinator-plan.mjs
// Synthetic input only. These recommendations must remain editable local data.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {recommend} from '../src/coordinator/plan.ts'
import {prepareCoordination} from '../src/launch/coordination.ts'
import {bytes, clean, issue, roles} from '../src/routines/plan.ts'

const tr = key => key
const examples = {
  plan: ['Analizza questi dati e scrivi un report', 'Analyze the data and draft a report',
    'Analiza los datos y redacta un informe', 'Analyse ces données et rédige un rapport',
    'Analysiere die Daten und schreibe einen Bericht'],
  delegate: ['Controlla questo codice', 'Review this code', 'Revisa este código',
    'Vérifie ce code', 'Prüfe diesen Code'],
  team: ['Confronta tre proposte in parallelo', 'Compare three proposals in parallel',
    'Compara tres propuestas en paralelo', 'Compare trois propositions en parallèle',
    'Vergleiche drei Vorschläge parallel'],
  chat: ['Come funziona NOCA?', 'How do I create a video?', '¿Qué es un modelo?',
    'Comment installer la voix ?', 'Was ist ein Bildmodell?'],
  image: ["Crea un'immagine di un ritratto", 'Generate an image of a lake',
    'Crea una imagen de un lago', 'Crée une image de montagne', 'Erzeuge ein Bild vom Wald'],
  video: ['Crea un video di una cascata', 'Make a short video of a waterfall',
    'Genera un vídeo de una cascada', 'Génère une vidéo de cascade', 'Erstelle ein kurzes Video'],
  noca: ['Apri gli schermi di NOCA', 'Show NOCA desktops', 'Abre las pantallas de NOCA',
    'Ouvre les écrans de NOCA', 'Zeige die NOCA-Bildschirme'],
  models: ['Scegli un modello', 'Find a GGUF model', 'Descarga un modelo',
    'Choisis un modèle', 'Wähle ein Modell'],
  components: ['Installa la voce', 'Install the voice pack', 'Instala los componentes',
    'Installe les dépendances', 'Installiere die Sprachpakete'],
  library: ['Cerca tra le note', 'Search my notes', 'Busca en mis notas',
    'Cherche dans mes notes', 'Durchsuche meine Notizen']
}

for (const [destination, goals] of Object.entries(examples)) {
  test('Coordinator · ' + destination + ' across five languages', () => {
    for (const goal of goals) {
      const {destination:chosen,agent,steps} = recommend(goal,tr)
      assert.equal(chosen,destination,goal)
      assert.ok(roles.some(([id])=>id===agent))
      assert.ok(steps.length >= 1 && steps.length <= 8)
      for (const step of steps) {
        assert.deepEqual(Object.keys(step).sort(),['agent','task'])
        assert.ok(roles.some(([id])=>id===step.agent))
        assert.ok(step.task.trim() && bytes(step.task)<=4000)
      }
      if (destination==='delegate') assert.equal(agent,'A03')
      if (destination==='plan') assert.deepEqual(steps.map(s=>s.agent),['A02','A05','A06'])
      const state={project:'p',settings:{model:'m'},models:[{id:'m',name:'Fixture'}],objects:[],notes:[]}
      assert.equal(issue(state,{project:'p',note:null,saveNote:false,goal,steps}), '')
    }
  })
}

test('The offline CPU probe uses the exact coordinator draft and review payload',()=>{
  const read = path => readFileSync(new URL(path,import.meta.url),'utf8')
  const fixture = JSON.parse(read('./fixtures/coordinator-plan.json'))
  const english = new Map(read('../src/locales/coordinator-plan.txt').trim()
    .split(/\r?\n/).map(row=>row.split('|')))
  const {goal} = fixture
  const {destination,steps} = recommend(goal,key=>english.get(key))
  assert.equal(destination,'plan')
  assert.deepEqual(steps.map(step=>step.agent),['A02','A05','A06'])
  const state = {
    profile:{id:'local'},project:'p',chat:'c',projects:[{id:'p',archived:0}],chats:[{id:'c'}],
    settings:{model:'m'},models:[{id:'m',name:'Fixture'}],objects:[],notes:[],paused:false,stopped:false
  }
  const offer = prepareCoordination({view:'home'},state,state,{kind:destination,goal,steps})
  assert.deepEqual(offer?.page,{view:'automations'})
  const draft = offer.read(offer.page,state)
  assert.equal(draft?.kind,'plan')
  assert.equal(issue(state,draft.plan),'')
  const {project,...payload} = clean(draft.plan)
  assert.equal(project,state.project)
  assert.deepEqual(payload,fixture)
})

test('Reviewing, explaining or preparing text about media does not request generation',()=>{
  for (const goal of ['Analizza questa immagine', 'Review this video and write a report',
    'Analiza una imagen', 'Décris la vidéo', 'Analysiere das Bild']) {
    const result = recommend(goal,tr)
    assert.ok(['delegate','plan'].includes(result.destination),goal)
    assert.equal(result.steps[0].agent,'A04')
  }
  for (const goal of ['Write a prompt to generate an image', 'Crea una guida per generare un video',
    'Genera un guion para un vídeo', 'Crée un scénario de vidéo', 'Erstelle ein Video-Skript',
    'Create a video script', 'Explain how to install NOCA', 'Do not generate an image',
    'Non creare video', 'Compare two image models', 'Describe this picture. Generate a video']) {
    assert.ok(['delegate','plan','chat'].includes(recommend(goal,tr).destination),goal)
  }
  assert.equal(recommend('Find an image model',tr).destination,'models')
  assert.equal(recommend('Compare two image models',tr).agent,'A02')
  assert.equal(recommend('Create a plan for a video',tr).destination,'plan')
  assert.equal(recommend('Crea un video e una foto',tr).destination,'plan')
  assert.equal(recommend('Controlla questi calcoli',tr).agent,'A05')
  assert.equal(recommend('Write a short biography',tr).agent,'A06')
  assert.equal(recommend('Generate an image of a model',tr).destination,'image')
  assert.equal(recommend('Installa FFmpeg per creare un video',tr).destination,'components')
  assert.equal(recommend('Cerca nelle note e scrivi un report',tr).destination,'plan')
  assert.equal(recommend('Analizza il codice e scrivi una guida',tr).steps[0].agent,'A03')
  assert.equal(recommend('  GE\u0301NE\u0300RE   UNE   VIDE\u0301O  ',tr).destination,'video')
})

test('Only fixed translated instructions, fresh drafts and built-in roles are proposed',()=>{
  const marker = 'SYNTHETIC_78144'
  const calls = []
  const result = recommend('Analyze the data and draft a report on '+marker,key=>{
    calls.push(key)
    return 'Translated '+key
  })
  assert.deepEqual(Object.keys(result).sort(),['agent','destination','steps'])
  assert.ok(!JSON.stringify([result,calls]).includes(marker))
  assert.deepEqual(result.steps.map(s=>s.task),calls.map(key=>'Translated '+key))
  result.steps[0].task='edited'
  assert.notEqual(recommend('Analyze the data and draft a report',tr).steps[0].task,'edited')
  for (const goal of ['','...','Dacci una mano','A99','A99 do this','noteworthy remodeled imagery',
    'Install CUDA token='+marker,'Install CUDA\u202e', 'Create an image'+'🙂'.repeat(2100)]) {
    const safe=recommend(goal,tr)
    assert.equal(safe.destination,'plan')
    assert.equal(safe.agent,'A01')
    assert.equal(safe.steps[0].agent,'A01')
    assert.ok(!JSON.stringify(safe).includes(marker))
  }
})

// Default: node --experimental-strip-types tests/automations.mjs
// Native opt-in: add --fresh to exercise only a new instrumented QA profile.
// No model imports, suggestions, generation requests or job starts.
import assert from 'node:assert/strict'
import {createHandoff, destinationText, suggested} from '../src/launch/intent.ts'
import {historyLink, historyPage, initialNote, issue, linkStep, template} from '../src/routines/plan.ts'
import {proposal} from '../src/routines/planner/logic.ts'
import {currentStamp, payload, readPlan, templatesIn} from '../src/routines/saved.ts'

// A job can refer to a particular step in a run older than the default page.
{
  const project = 'P'
  const state = {project, jobs:[
    {kind:'routine',id:'J1',parent:'A'}, {kind:'routine',id:'J2',parent:'A'},
    {kind:'agent',id:'J3',parent:'C'}, {kind:'routine',id:'J4'}
  ]}
  const link = historyLink(state,'job:J2')
  assert.deepEqual(link,{run:'A',job:'J2'})
  for (const raw of ['job:J3','job:J4','job:X','run:A','note:X:2','job:','',undefined])
    assert.equal(historyLink(state,raw),undefined)
  assert.equal(historyLink({project:'Q',jobs:[]},'job:J2'),undefined)
  const recent = Array.from({length:30},(_,i)=>({id:'B'+i,project,steps:[]}))
  let reads = 0
  const older = {id:'A', project, steps:[{job:'J1',text:'private one'},{job:'J2',text:'private two'}]}
  const latest = await historyPage(project,'B0',recent,async()=>{reads++;return []})
  assert.equal(latest.length,30)
  assert.equal(reads,0)
  const page = await historyPage(project,link.run,[...recent,{...older,project:'Q'}],async id=>{
    reads++
    assert.equal(id,'A')
    return [{...older,project:'Q'},older]
  })
  assert.equal(reads,1)
  assert.equal(page.length,31)
  assert.equal(recent.length,30)
  assert.equal(page.at(-1).id,'A')
  assert.equal(page.at(-1).project,project)
  assert.equal(linkStep(page.at(-1),link.job),1)
  assert.equal(linkStep(page.at(-1),'J3'),undefined)
  assert.equal(linkStep(page.at(-1),undefined),undefined)
  assert.equal(JSON.stringify(page).includes('private'),false)
  assert.equal(older.steps[1].text,'private two')
  assert.deepEqual(await historyPage(project,'A',recent,async()=>[{...older,project:'Q'}]),recent)
}

const noteTitle = 'Appunti di prova'
const revised = 'Appunti di prova aggiornati'
const privateText = 'Dettaglio riservato del progetto sintetico'
const goal = 'Metti in ordine le attività di prova.'
const command = '/automazioni ' + goal
const planName = 'Piano di verifica QA'
const missing = 'Scegli un modello locale installato per ogni agente.'

function unit() {
  const project = 'a'.repeat(32)
  const note = {id:'b'.repeat(32),rev:2,archived:0,excluded:0,title:revised,content:privateText}
  const state = {project,objects:[],settings:{model:''},models:[],notes:[note],paused:false,stopped:false}
  const page = {view:'automations'}
  const handoff = createHandoff()
  const chosen = suggested(command)
  assert.equal(chosen,'automations')
  assert.equal(handoff.give(page, project, chosen, destinationText(chosen,command)),true)
  assert.equal(handoff.read(page,'other'),'')
  assert.equal(handoff.read(page,project),goal)

  const target = 'note:'+note.id+':'+note.rev
  assert.equal(initialNote(state,target),note.id)
  for(const selection of [undefined,'note:other:2','note:'+note.id+':1',target+'0']) {
    assert.equal(initialNote(state,selection),null)
  }
  assert.equal(initialNote({...state,project:''},target),null)
  for(const change of [{excluded:1},{archived:1},{rev:3}]) {
    assert.equal(initialNote({...state,notes:[{...note,...change}]},target),null)
  }
  const plan = {project,goal,note:initialNote(state,target),steps:template(0,k=>k),saveNote:true}
  assert.equal(issue(state,plan),missing)
  assert.equal(issue(state,proposal(project,goal,'it')),missing)
  const saved = payload(state,plan,planName)
  assert.deepEqual(Object.keys(saved.data).sort(),['goal','schema','steps'])
  assert.ok(!JSON.stringify(saved).includes(note.id))
  assert.ok(!JSON.stringify(saved).includes(privateText))
  const row = {...saved,id:'c'.repeat(32),rev:1}
  const stamp = {project,id:row.id,rev:row.rev,name:row.name}
  const loaded = {...state,objects:[row]}
  assert.equal(currentStamp(loaded,stamp),true)
  assert.deepEqual(readPlan(loaded,stamp,row),{...plan,note:null,saveNote:false})
  const edited = {...loaded,objects:[{...row,rev:2}]}
  assert.throws(()=>readPlan(edited,stamp,row))
  assert.throws(()=>readPlan({...loaded,project:'d'.repeat(32)},stamp,row))
  assert.deepEqual(templatesIn(state),[])
  assert.equal(currentStamp(state,stamp),false)
  assert.throws(()=>readPlan(state,stamp,row))
  console.log('Offline automation fixture passed. No native session requested by the fixture.')
}

async function native() {
  assert.ok(!process.argv.includes('--installed') && !process.argv.includes('--languages'),
    'Use a fresh instrumented QA profile with the standard Italian harness')
  const {exercise} = await import('./app.mjs')
  const {navButton} = await import('./hud-navigation.mjs')
  await exercise(async ({page,btn,click,tab,size})=>{
    const modal = page.locator('dialog[open]').last()
    const editor = page.locator('.rt-editor')
    const summary = page.locator('.rt-summary')
    const personal = page.locator('.rt-personal')
    const history = page.locator('.rt-history')
    const goalField = editor.getByRole('textbox',{name:'Obiettivo',exact:true})
    const source = editor.getByRole('combobox',{name:'Nota di partenza',exact:true})
    const publish = summary.getByRole('checkbox',{name:'Salva il risultato come nuova nota',exact:true})
    const savedPlans = personal.getByRole('combobox',{name:'Piani salvati',exact:true})
    const task = editor.getByLabel('Compito del passaggio 1',{exact:true})
    const home = page.locator('.easy-home .goal')
    const rail = page.locator('.hud-shell > nav.hud-rail')
    const toggle = page.locator('[data-hud-toggle]')
    const library = page.locator('.noteslayout')
    const title = library.getByLabel('Titolo nota',{exact:true})
    const localOnly = btn('Solo locale',page.locator('.hud-titlebar'))
    const noRuns = async()=>{
      await history.getByText('Nessuna routine avviata',{exact:true}).waitFor()
      assert.equal(await history.locator('.rt-run').count(),0)
    }
    const noModel = async()=>{
      await summary.getByText(missing,{exact:true}).waitFor()
      assert.ok(await btn('Rivedi il piano',summary).isDisabled())
      assert.ok(await btn('Suggerisci passaggi con l’IA locale',editor).isDisabled())
      assert.ok(await btn('Apri Model Hub…',summary).isEnabled())
      await noRuns()
    }
    const revision = async n=>{
      await savedPlans.locator('option:checked').filter({hasText:planName+' · v'+n}).waitFor({state:'attached'})
      await editor.getByText('In modifica · '+planName+' · v'+n,{exact:true}).waitFor()
      await btn('Riapri',personal).waitFor()
    }
    const dialogAction = async (label,action)=>{
      const box = page.getByRole('dialog',{name:label,exact:true})
      await click(action,box)
      await box.waitFor({state:'hidden'})
    }

    await size(1440,900)
    await click('Salta per ora',modal)
    await home.waitFor()
    await click('Profilo',rail)
    await modal.getByRole('checkbox',{name:'Solo locale',exact:true}).check()
    await click('Salva',modal)
    await localOnly.waitFor()
    assert.equal(await btn('Chat',home).getAttribute('aria-pressed'),'true')
    await click('Automatizza',home)
    assert.equal(await btn('Automatizza',home).getAttribute('aria-pressed'),'true')
    assert.equal(await home.getByRole('textbox').inputValue(),'')
    assert.equal(await home.locator('.goal-modes button').count(),4)
    await size(390,720)
    await page.locator('.hud-shell[data-mode=easy][data-hud-layout=drawer]').waitFor()
    const automationLink = await navButton(page,'automations')
    assert.equal(await toggle.getAttribute('aria-expanded'),'true')
    assert.equal(await automationLink.getAttribute('aria-label'),'Automazioni')
    await automationLink.click()
    await editor.waitFor()
    assert.equal(await toggle.getAttribute('aria-expanded'),'false')
    assert.equal(await goalField.inputValue(),'')
    assert.equal(await source.inputValue(),'')
    assert.equal(await publish.isChecked(),false)
    await noRuns()
    await size(1440,900)
    await tab('home')

    // A saved, eligible note is linked by id and current revision. Editing
    // removes the shortcut until the new Markdown revision is committed.
    await click('Nuova nota',page.locator('.easy-links'))
    await title.fill(noteTitle)
    await library.locator('.cm-content').fill(privateText)
    await click('Salva',library.locator('.notehead'))
    await library.getByText(/^Versione 1 ·/).waitFor()
    await click('Automatizza',library)
    await editor.waitFor()
    const noteId = await source.inputValue()
    assert.match(noteId,/^[a-f0-9]{32}$/)
    assert.equal(await source.locator('option:checked').innerText(),noteTitle)
    assert.equal(await publish.isChecked(),false)
    assert.ok(!(await goalField.inputValue()).includes(privateText))
    await tab('library')
    await btn('Automatizza',library).waitFor()
    await title.fill(revised)
    await btn('Automatizza',library).waitFor({state:'detached'})
    await click('Salva',library.locator('.notehead'))
    await library.getByText(/^Versione 2 ·/).waitFor()
    await click('Automatizza',library)
    await editor.waitFor()
    assert.equal(await source.inputValue(),noteId)
    assert.equal(await source.locator('option:checked').innerText(),revised)
    assert.equal(await publish.isChecked(),false)
    await noRuns()

    // A Home goal is a separate draft and cannot inherit the last note.
    await tab('home')
    await home.getByLabel('Obiettivo o richiesta',{exact:true}).fill(command)
    await click('Prepara il piano',home)
    await editor.waitFor()
    assert.equal(await goalField.inputValue(),goal)
    assert.equal(await source.inputValue(),'')
    await noModel()
    await source.selectOption(noteId)
    await publish.check()
    const initialTask = await task.inputValue()
    await click('Salva come…',personal)
    await modal.getByLabel('Titolo',{exact:true}).fill(planName)
    await dialogAction('Salva come…','Salva')
    await revision(1)
    await click('Riapri',personal)
    await dialogAction('Aprire il piano selezionato?','Apri')
    assert.equal(await source.inputValue(),'')
    assert.equal(await publish.isChecked(),false)
    assert.equal(await task.inputValue(),initialTask)
    await noModel()
    const revisedTask = 'Elenca soltanto le attività esplicite.'
    await task.fill(revisedTask)
    // Changing the selection must neither reload the saved steps nor lose edits.
    const unsaved = editor.getByText('In modifica · '+planName+' · v1 · Modifiche non salvate',{exact:true})
    await unsaved.waitFor()
    await savedPlans.selectOption({value:''})
    await personal.getByText(/Seleziona di nuovo questo piano per aggiornarlo o eliminarlo\./).waitFor()
    assert.ok(await btn('Aggiorna piano',personal).isDisabled())
    assert.ok(await btn('Elimina',personal).isDisabled())
    assert.ok(await btn('Salva come…',personal).isEnabled())
    await savedPlans.selectOption({label:planName+' · v1'})
    await unsaved.waitFor()
    assert.equal(await task.inputValue(),revisedTask)
    assert.ok(await btn('Elimina',personal).isEnabled())
    await click('Aggiorna piano',personal)
    await dialogAction('Aggiorna piano','Salva')
    await revision(2)

    // Merely opening Studio must not submit a generation request.
    await click('Avanzata',page.locator('.hud-titlebar .mode-switch'))
    await page.locator('.hud-shell[data-mode=hard][data-hud-layout=expanded]').waitFor()
    await tab('studio')
    await page.locator('.gen-editor').waitFor()
    assert.equal(await btn('Genera',page.locator('.studio-views')).getAttribute('aria-pressed'),'true')
    assert.equal(await btn('Immagine',page.locator('.gen-switch')).getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('.gen-pending').count(),0)
    await tab('automations')
    await rail.locator('[data-view=automations][aria-current=page]').waitFor()
    await savedPlans.selectOption({label:planName+' · v2'})
    await personal.getByText('Premi «Apri» per usare il piano selezionato. «Salva come…» salva la bozza corrente.',{exact:true}).waitFor()
    assert.equal(await goalField.inputValue(),'')
    assert.equal(await task.inputValue(),initialTask)
    assert.equal(await btn('Aggiorna piano',personal).count(),0)
    assert.equal(await btn('Elimina',personal).count(),0)
    await noRuns()
    await click('Apri',personal)
    await revision(2)
    assert.equal(await goalField.inputValue(),goal)
    assert.equal(await task.inputValue(),revisedTask)
    assert.equal(await source.inputValue(),'')
    assert.equal(await publish.isChecked(),false)
    await noModel()
    await click('Elimina',personal)
    await dialogAction('Eliminare il piano?','Indietro')
    await revision(2)
    await click('Elimina',personal)
    await dialogAction('Eliminare il piano?','Elimina')
    await personal.getByText('Nessun piano salvato in questo progetto.',{exact:true}).waitFor()
    assert.equal(await goalField.inputValue(),'')
    await noRuns()
    await tab('library')
    await library.getByText(/^Versione 2 ·/).waitFor()
    assert.equal(await title.inputValue(),revised)
    assert.equal(await library.locator('.cm-content').innerText(),privateText)
    assert.equal(await library.locator('.notelist .listrow').count(),1)
    await localOnly.waitFor()
    console.log('Offline automation navigation, note revisions and template lifecycle passed.')
  })
}

unit()
if (process.argv.includes('--fresh')) await native()

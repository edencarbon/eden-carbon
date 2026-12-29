// Optional isolated UI scenario. No real credentials, API calls or model runs.
// All scenarios intentionally refuse every send, including Enter on the composer.
import {strict as assert} from 'node:assert'

export const cloudFixture={
  key:'DEMO-ONLY-NOT-A-CREDENTIAL',
  privateInstruction:'Istruzione privata del progetto di prova.',
  prompt:'Proponi tre titoli per <b>Il giardino di notte</b>.\nUsa frasi brevi.',
  history:[
    {role:'user',text:'Il laboratorio dura quindici minuti.'},
    {role:'assistant',text:'Riserviamo cinque minuti alle domande.'},
  ],
  providers:[
    {engine:'Anthropic',title:'Anthropic · Claude',host:'api.anthropic.com',models:['claude-fixture-small','claude-fixture-large']},
    {engine:'Gemini',title:'Google Gemini',host:'generativelanguage.googleapis.com',models:['gemini-fixture-pro','gemini-fixture-flash']},
    {engine:'OpenRouter',title:'OpenRouter',host:'openrouter.ai',models:['demo/fixture-pro','demo/fixture-small']},
    {engine:'OpenAI',title:'OpenAI',host:'api.openai.com',models:Array.from({length:36},(_,n)=>'gpt-example-'+String(n).padStart(2,'0'))},
  ],
}

export async function cloudScenario(page,expect,problems,capture){
  const f=cloudFixture
  const actions=[]
  const button=(root,name)=>root.getByRole('button',{name,exact:true})
  const setup=page.locator('.cloudsetup')
  const provider=p=>setup.locator('[data-cloud-provider="'+p.engine+'"]')
  const key=setup.locator('input[type=password]')
  const authorization=setup.getByRole('checkbox',{name:/Sono autorizzato/})
  const load=button(setup,'Carica modelli')
  const select=setup.getByRole('combobox',{name:'Modello API',exact:true})
  const status=setup.locator('[data-cloud-chat]')
  const use=button(setup,'Usa nella chat')
  const disconnect=button(setup,'Scollega servizio')
  const options=button(page.locator('.chat-heading'),'Opzioni della chat')
  const choice=page.getByRole('dialog',{name:'Opzioni della chat',exact:true}).locator('.api-choice')
  const tag=page.locator('.composearea .connection-tag')
  const history=page.locator('.composearea').getByRole('checkbox',{name:'Includi fino a 8 messaggi precedenti',exact:true})
  const composer=page.locator('.composer')
  const field=composer.locator('textarea')
  const preview=button(composer,'Anteprima')
  const dialog=page.getByRole('dialog').filter({has:page.locator('pre.connection-preview')})
  const config=page.locator('.chat-options')
  const chatContext=config.getByRole('combobox',{name:'Contesto',exact:true})
  const local={model:'a'.repeat(64),context:8192,limit:512}
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  async function simulate(action){
    await page.evaluate(value=>window.__cloudCommand(value),action)
    await frames()
  }
  async function openApi(){
    await options.click()
    await expect(choice).toHaveText('Collega API')
    await choice.click()
    await expect(setup).toBeVisible()
  }
  async function checkContext(value){
    const toggle=config.locator('.hud-config-toggle')
    await expect(toggle).toHaveAttribute('aria-expanded','false')
    await toggle.click()
    await expect(chatContext).toHaveValue(value)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded','false')
  }
  async function check(extra={}){
    await frames()
    const result=await report()
    assert.deepEqual([...result.faults,...problems],[])
    assert.ok(!result.calls.includes('chat.send'))
    assert.deepEqual(result.actions,actions)
    assert.deepEqual(result.local,local,'The local model and its permanent limits must stay unchanged')
    assert.ok(result.clean,'Mock credential leaked into state, page text or web storage')
    for(const [name,value] of Object.entries(extra))assert.deepEqual(result[name],value,name)
  }
  async function fit(root,width,height){
    await page.setViewportSize({width,height})
    await page.evaluate(()=>document.fonts.ready)
    await frames()
    const geometry=await root.evaluate(el=>{
      const r=el.getBoundingClientRect()
      const doc=document.documentElement
      const regions=[el,...el.querySelectorAll('.dialogbody,.connection-preview,.devicechoice,.cloud-model-summary,[data-cloud-chat],footer fieldset')]
      return {page:doc.scrollWidth-doc.clientWidth,local:Math.max(...regions.map(n=>n.scrollWidth-n.clientWidth)),
        left:r.left,right:r.right}
    })
    assert.ok(geometry.page<=1 && geometry.local<=1 && geometry.left>=-1 && geometry.right<=width+1,JSON.stringify(geometry))
  }
  async function prepare(p){
    await provider(p).click()
    await expect(provider(p)).toHaveAttribute('aria-pressed','true')
    await expect(provider(p)).toContainText(p.title)
    await expect(setup.locator('aside')).toContainText(p.host)
    await expect(key).toHaveAttribute('autocomplete','off')
    await expect(key).toHaveValue('')
    await expect(authorization).not.toBeChecked()
    await key.fill(f.key)
    await expect(load).toBeDisabled()
    await authorization.check()
    await expect(load).toBeEnabled()
    await check({connected:false})
  }
  async function activate(p,index){
    const model=p.models[index]
    await select.selectOption(model)
    await expect(select).toHaveValue(model)
    await check()
    await use.click()
    actions.push('use '+model)
    await expect(tag).toContainText(p.engine)
    await expect(tag).toContainText(model)
    await expect(history).not.toBeChecked()
    await expect(field).toBeEditable()
    await check({active:true})
  }
  async function review(p,index,include=false,keyboard=false,limit=local.limit){
    await expect(field).toHaveValue(f.prompt)
    await expect(history).toBeChecked({checked:include})
    await expect(preview).toBeEnabled()
    if(keyboard)await field.press('Enter')
    else await preview.click()
    actions.push('preview '+p.models[index]+(include?' history':''))
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('https://'+p.host)
    await expect(dialog).toContainText(p.models[index])
    await expect(dialog).toContainText(String((include?744:583)+limit-local.limit))
    await expect(dialog).toContainText('Massimo '+limit+' token di risposta')
    await expect(dialog).toContainText('Costo API')
    await expect(button(dialog,'Conferma invio')).toBeEnabled()
    const body=dialog.locator('pre.connection-preview')
    await expect(body.locator('*')).toHaveCount(0)
    const value=await body.textContent()
    assert.ok(!value.includes(f.privateInstruction))
    if(include){
      assert.ok(value.endsWith(f.prompt))
      for(const row of f.history)assert.ok(value.includes(row.text))
    }else assert.equal(value,f.prompt)
    await check({hasDraft:true,active:true})
  }
  async function reject(escape=false){
    if(escape)await page.keyboard.press('Escape')
    else await button(dialog,'Annulla').click()
    await expect(dialog).toHaveCount(0)
    await expect(field).toHaveValue(f.prompt)
    await check({hasDraft:true,active:true})
  }
  async function switchWithLimits(p){
    const [next,original]=p.models
    const requestLimits={context:16384,limit:768}
    const current={active:true,activeModel:original,requestLimits,hasDraft:true}
    const maximum=setup.locator('aside .kv').filter({hasText:'Risposta massima'})
    const edit=setup.locator('aside').getByRole('button',{name:/Risposta massima/})
    const answers=button(setup.locator('aside'),'Chat e risposte')
    const params=page.getByRole('dialog',{name:'Parametri del progetto',exact:true})
    const context=params.getByRole('spinbutton',{name:'Contesto',exact:true})
    const limit=params.getByRole('spinbutton',{name:'Limite risposta',exact:true})
    await page.setViewportSize({width:1440,height:900})
    await simulate('advanced')
    await expect(status).toHaveAttribute('data-cloud-chat','active')
    await expect(status).toContainText('Modello attivo in chat')
    await expect(status.locator('bdi')).toHaveText([original])
    await expect(edit).toContainText('512 token')
    await edit.click()
    await expect(params.locator('[data-service-limits]')).toContainText(original)
    await expect(params.getByRole('combobox',{name:'Modello locale'})).toHaveCount(0)
    await params.locator('.parameters-advanced summary').click()
    await expect(context).toHaveValue('8192')
    await expect(limit).toHaveValue('512')
    // The local model cannot accept 16K. Only the active service may save this.
    await context.fill(String(requestLimits.context))
    await limit.fill(String(requestLimits.limit))
    await check({activeModel:original,requestLimits:null,hasDraft:true})
    await button(params,'Applica').click()
    actions.push('options '+original)
    await expect(params).toHaveCount(0)
    await expect(edit).toContainText('768 token')
    await check(current)
    await button(setup,'Apri chat').click()
    await checkContext('16384')
    await expect(dialog).toHaveCount(0)
    await check(current)
    await review(p,1,false,false,requestLimits.limit)
    await reject()
    await tag.click()

    // Browsing another candidate previews the inherited limit without changing
    // the active connection, issuing a new preview or submitting the draft.
    await select.selectOption(next)
    await expect(status).toHaveAttribute('data-cloud-chat','active')
    await expect(status.locator('div')).toHaveText(['Modello selezionato '+next,'Modello attivo in chat '+original])
    await expect(use).toBeEnabled()
    await expect(maximum).toContainText('512 token')
    await expect(edit).toHaveCount(0)
    await expect(answers).toHaveCount(0)
    await check(current)
    await button(setup,'Torna al modello attivo').click()
    await expect(select).toHaveValue(original)
    await expect(status.locator('bdi')).toHaveText([original])
    await expect(use).toHaveCount(0)
    await expect(edit).toContainText('768 token')
    await expect(answers).toBeVisible()
    await check(current)
    await activate(p,0)
    await checkContext('8192')
    await expect(dialog).toHaveCount(0)
    await expect(field).toHaveValue(f.prompt)
    await check({active:true,activeModel:next,requestLimits:null,hasDraft:true})
    await simulate('simple')
    await page.setViewportSize({width:520,height:700})
  }

  await expect(field).toHaveValue('')
  await openApi()
  await fit(setup,1440,900)
  const [first,second]=f.providers
  await prepare(first)
  await provider(second).click()
  await expect(key).toHaveValue('')
  await expect(authorization).not.toBeChecked()
  await expect(load).toBeDisabled()
  await check({connected:false})

  // Cancel before the catalogue response is delivered. A late success must be
  // revoked by ID, never turned into a model picker or an active connection.
  await prepare(first)
  await simulate('deferCatalogue')
  await load.click()
  actions.push('models '+first.engine)
  await expect(disconnect).toBeVisible()
  await expect(key).toHaveCount(0)
  await check({pending:'connection.models',active:false})
  await disconnect.click()
  actions.push('cancel')
  await check({connected:false})
  await simulate('release')
  actions.push('cleanup')
  await expect(key).toHaveValue('')
  await expect(authorization).not.toBeChecked()
  await expect(select).toHaveCount(0)
  await check({connected:false,pending:''})

  for(const [i,p] of f.providers.entries()){
    if(i===1)await simulate('light')
    await prepare(p)
    await load.click()
    actions.push('models '+p.engine)
    await expect(key).toHaveCount(0)
    await expect(select).toHaveValue(p.models[0])
    assert.deepEqual(await select.locator('option').allTextContents(),p.models)
    await expect(status).toHaveAttribute('data-cloud-chat','inactive')
    await expect(status).toContainText('La chat non usa ancora questo servizio.')
    await expect(status.locator('div')).toHaveText('Modello selezionato '+p.models[0])
    await expect(button(setup,'Apri chat')).toHaveCount(0)
    await expect(provider(p)).toBeDisabled()
    await check({connected:true,active:false})
    if(i===0){
      await capture(page,'cloud-models')
      await page.locator('[data-connection-back]').click()
      const api=page.locator('[data-connection-choice="api"]')
      await expect(api).toHaveAccessibleDescription('Catalogo pronto. Chat da collegare. · '+p.engine)
      await api.click()
      await expect(select).toHaveValue(p.models[0])
      await check({connected:true,active:false})
    }
    if(i===1)await fit(setup,520,700)
    if(p.engine==='OpenAI'){
      const filter=setup.getByRole('searchbox',{name:'Cerca nel catalogo API'})
      await filter.fill('missing')
      await expect(select).toBeDisabled()
      await expect(status).toContainText('Nessun modello corrispondente')
      await expect(status.locator('bdi')).toHaveCount(0)
      await expect(use).toBeDisabled()
      await filter.fill('EXAMPLE 01')
      await expect(select).toBeEnabled()
      await expect(select).toHaveValue('')
      await expect(status).toContainText('Scegli un modello dai risultati.')
      await expect(use).toBeDisabled()
      await expect(select.locator('option')).toHaveCount(2)
    }
    await activate(p,1)
    if(i===0)await field.fill(f.prompt)
    await review(p,1,false,true)
    if(i===0){
      await capture(page,'cloud-preview')
      await fit(dialog,520,700)
      await capture(page,'cloud-preview-compact')
    }
    await reject()
    if(i===0){
      await history.check()
      await review(p,1,true)
      await reject(true)

      // Changing the selected model requires a separate click. The draft stays
      // local and including earlier messages needs fresh authorization.
      await tag.click()
      await expect(select).toHaveValue(p.models[1])
      await switchWithLimits(p)
      await expect(field).toHaveValue(f.prompt)
      await history.check()
      await review(p,0,true)
      await simulate('replace')
      await expect(tag).toContainText(p.models[1])
      await expect(dialog).toHaveCount(0)
      await expect(history).not.toBeChecked()
      await check({hasDraft:true,active:true})

      // A late preview for a different connection must not re-open the dialog.
      await simulate('deferPreview')
      await preview.click()
      actions.push('preview '+p.models[1])
      await check({pending:'connection.preview'})
      await simulate('replace')
      await expect(tag).toContainText(p.models[0])
      await simulate('release')
      await expect(field).toBeEditable()
      await expect(dialog).toHaveCount(0)
      await expect(field).toHaveValue(f.prompt)
      await check({pending:'',hasDraft:true,active:true})
      await review(p,0)
      await reject()
    }
    if(i===f.providers.length-1)break
    await openApi()
    await expect(select).toBeVisible()
    await disconnect.click()
    actions.push('disable '+p.engine)
    await expect(key).toHaveValue('')
    await expect(authorization).not.toBeChecked()
    await expect(select).toHaveCount(0)
    await check({hasDraft:true,connected:false})
  }

  // The actual profile form turns on local-only mode while an API is active.
  await page.setViewportSize({width:1440,height:900})
  await button(page.locator('nav'),'Profilo').click()
  const profile=page.getByRole('dialog',{name:'Profilo locale',exact:true})
  await profile.getByRole('checkbox',{name:'Solo locale',exact:true}).check()
  await check({active:true,offline:false})
  await button(profile,'Salva').click()
  actions.push('offline')
  await expect(profile).toHaveCount(0)
  await expect(page.locator('.topbar .hud-source')).toHaveText('Solo locale')
  await expect(tag).toHaveCount(0)
  await expect(history).toHaveCount(0)
  await expect(preview).toHaveCount(0)
  await expect(field).toHaveValue(f.prompt)
  await expect(button(composer,'Invia')).toBeVisible()
  await simulate('advanced')
  const picker=config.locator('.hud-picker')
  await expect(picker).toContainText('Modello locale di prova')
  await picker.click()
  const models=page.getByRole('dialog',{name:'Scegli modello',exact:true})
  await expect(models.locator('.model-picker-list button[aria-pressed=true]')).toContainText('Modello locale di prova')
  await page.keyboard.press('Escape')
  await expect(models).toHaveCount(0)
  await checkContext('8192')
  await check({active:false,connected:false,offline:true,requestLimits:null,hasDraft:true})
  await simulate('simple')
  await openApi()
  await expect(setup).toContainText('Le connessioni sono sospese.')
  await expect(key).toHaveCount(0)
  await expect(load).toHaveCount(0)
  await expect(select).toHaveCount(0)
  await expect(use).toHaveCount(0)
  await check({connected:false,active:false,offline:true,hasDraft:true,pending:''})
}

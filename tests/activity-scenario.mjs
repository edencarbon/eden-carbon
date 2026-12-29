// Optional isolated UI test. All usage is synthetic and the profile is offline.
import {strict as assert} from 'node:assert'

function row(provider,model,values){
  const item={provider,model,reportedRequests:0,estimatedRequests:0,uncounted:0,interrupted:0,
    input:0,output:0,cacheRead:0,cacheWrite:0,cachedPrompt:0,reasoning:0,reportedTokens:0,estimatedTokens:0,...values}
  const requests=item.reportedRequests+item.estimatedRequests+item.uncounted
  const known={}
  for(const key of ['input','output','cacheRead','cacheWrite','cachedPrompt','reasoning']){
    known[key+'Known']=values[key+'Known'] ?? (values[key]===undefined ? 0 : requests)
  }
  return {...item,...known,requests,budgetTokens:item.reportedTokens+item.estimatedTokens}
}

export const activityFixture={
  name:'Workshop notes',
  other:'Second project',
  midnight:Date.UTC(2026,1,7),
  chat:[
    row('Anthropic','claude-fixture-large',{reportedRequests:3,estimatedRequests:1,interrupted:1,
      input:4000,output:1000,cacheRead:800,cacheWrite:200,reportedTokens:6000,estimatedTokens:100}),
    row('Anthropic','claude-fixture-small',{reportedRequests:1,estimatedRequests:1,uncounted:1,interrupted:2,
      input:600,output:40,cacheRead:300,cacheReadKnown:1,cacheWrite:60,cacheWriteKnown:2,reportedTokens:1000,estimatedTokens:100}),
    row('OpenRouter','demo/'+'research-model-'.repeat(10)+'small',{reportedRequests:2,uncounted:1,interrupted:1,
      input:1500,inputKnown:2,output:270,outputKnown:2,cachedPrompt:400,cachedPromptKnown:1,
      reasoning:100,reasoningKnown:2,reportedTokens:1770}),
    row('OpenAI','gpt-fixture-text',{reportedRequests:2,input:2000,output:350,cachedPrompt:512,reasoning:150,
      reportedTokens:2350}),
  ],
  arena:[
    // An interruption can leave an absent output, or an explicitly reported zero.
    row('Gemini',null,{estimatedRequests:2,uncounted:2,interrupted:2,input:120,inputKnown:2,estimatedTokens:500}),
    row('Azure OpenAI','Workshop-Notes_v2.0',{reportedRequests:1,interrupted:1,input:100,output:0,
      cachedPrompt:0,reportedTokens:100}),
  ],
  extra:row('OpenRouter','demo/test-',{reportedRequests:1,input:1,output:1,reportedTokens:2}),
}

export async function activityScenario(page,expect,problems,capture){
  const queries=[]
  const root=page.locator('[data-activity="root"]')
  const byName=name=>root.locator('[data-activity="'+name+'"]')
  const total=byName('totals'),models=byName('models'),rows=models.locator('details')
  const period=root.getByRole('combobox',{name:'Period',exact:true})
  const scope=root.getByRole('combobox',{name:'Scope',exact:true})
  const service=root.getByRole('combobox',{name:'Service',exact:true})
  const button=name=>root.getByRole('button',{name,exact:true})
  const refresh=button('Refresh')
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  const value=(scope,field)=>scope.locator('[data-activity-value="'+field+'"] dd').first()
  async function simulate(action){
    await page.evaluate(name=>window.__activityCommand(name),action)
    await frames()
  }
  async function check(pending=false){
    await frames()
    const result=await report()
    assert.deepEqual([...result.faults,...problems],[])
    assert.deepEqual(result.queries,queries)
    assert.equal(result.pending,pending)
    assert.deepEqual(result.calls.filter(name=>!['snapshot','system','remote.signal','connection.saved','connection.activity'].includes(name)),[])
  }
  async function fit(width,height){
    await page.setViewportSize({width,height})
    await page.evaluate(()=>document.fonts.ready)
    await frames()
    const box=await root.evaluate(el=>{
      const rect=el.getBoundingClientRect()
      const doc=document.documentElement
      const children=[el,...el.querySelectorAll('.panel,header,dl,summary,.act-filters,.act-breakdown')]
      return {page:doc.scrollWidth-doc.clientWidth,local:Math.max(...children.map(n=>n.scrollWidth-n.clientWidth)),
        left:rect.left,right:rect.right}
    })
    assert.ok(box.page<=1 && box.local<=1 && box.left>=-1 && box.right<=width+1,JSON.stringify(box))
  }
  async function metrics(requests,reported,estimated,budget){
    const target={requests,reportedTokens:reported,estimatedTokens:estimated,budgetTokens:budget}
    for(const [field,n] of Object.entries(target))await expect(value(total,field)).toHaveText(n.toLocaleString('en-GB'))
  }
  async function periodTo(next){
    await period.selectOption(next)
    queries.push(await scope.inputValue()+'/'+next)
  }
  async function scopeTo(next){
    await scope.selectOption(next)
    queries.push(next+'/'+await period.inputValue())
  }
  const caption=(row,field)=>row.locator('[data-activity-value="'+field+'"] dd.act-caption')
  const missing=rows.filter({hasText:'Google Gemini'})
  const zero=rows.filter({hasText:'Workshop-Notes_v2.0'})
  const reveal='Token counts for blind comparisons stay hidden until you reveal the models in Arena.'

  await expect(page.locator('html')).toHaveAttribute('lang','en')
  await page.locator('.chat-heading').getByRole('button',{name:'Chat options',exact:true}).click()
  const choice=page.getByRole('dialog',{name:'Chat options',exact:true}).locator('.api-choice')
  await expect(choice).toHaveText('Connect API')
  await choice.click()
  const tab=page.locator('[data-cloud-tab="activity"]')
  await expect(tab).toHaveText('API usage')
  await check()
  await tab.click()
  queries.push('all/7d')
  await expect(period).toHaveValue('7d')
  await expect(scope).toHaveValue('all')
  await expect(scope.locator('option:checked')).toHaveText('Chat and Arena')
  await expect(service).toHaveValue('')
  await expect(byName('cost')).toHaveText('API cost · Unavailable')
  await expect(byName('partial')).toContainText(reveal)
  await expect(root).toContainText(activityFixture.name)
  await expect(byName('range')).toContainText('1 Feb 2026')
  await expect(byName('range')).toContainText('14:05 UTC')
  await expect(byName('partial')).toBeVisible()
  await expect(byName('interrupted')).toContainText('7')
  await expect(rows).toHaveCount(6)
  await expect(models).toContainText('Other or unidentified models')
  await expect(models).toContainText('Azure deployment')
  await metrics(17,11220,700,11920)
  await check()
  await fit(1440,900)
  await capture(page,'activity')

  // Cache and reasoning are visible without adding subsets a second time.
  const ai=rows.filter({hasText:'gpt-fixture-text'})
  await ai.locator('summary').focus()
  await page.keyboard.press('Enter')
  await expect(value(ai,'cachedPrompt')).toHaveText('512')
  await expect(value(ai,'reasoning')).toHaveText('150')
  await expect(ai.locator('summary [data-activity-value="reportedTokens"]')).toContainText('2,350')
  await metrics(17,11220,700,11920)
  await fit(520,700)
  await check()

  // Filtering is local. The aggregate must include both matching models.
  await service.selectOption('Anthropic')
  await expect(rows).toHaveCount(2)
  await metrics(7,7000,200,7200)
  await expect(byName('interrupted')).toContainText('3')
  const small=rows.filter({hasText:'claude-fixture-small'})
  await small.locator('summary').click()
  await expect(value(small,'cacheRead')).toHaveText('300')
  await expect(value(small,'cacheWrite')).toHaveText('60')
  await expect(caption(small,'cacheRead')).toHaveText('Partial sum · 1 of 3 requests')
  await expect(caption(small,'cacheWrite')).toHaveText('Partial sum · 2 of 3 requests')
  await expect(value(small,'interrupted')).toHaveText('2')
  await expect(value(small,'uncounted')).toHaveText('1')
  await fit(520,700)
  await capture(page,'activity-compact')
  await check()

  // A delayed Chat response cannot overwrite Arena. The provider filter stays local.
  await simulate('hold')
  await scopeTo('chat')
  await expect(refresh).toBeDisabled()
  await expect(total).toHaveCount(0)
  await check(true)
  await scopeTo('arena')
  await expect(service).toHaveValue('Anthropic')
  await expect(byName('empty')).toBeVisible()
  await expect(byName('partial')).toContainText(reveal)
  await button('All services').click()
  await metrics(5,100,500,600)
  await simulate('release')
  await expect(scope).toHaveValue('arena')
  await expect(rows).toHaveCount(2)
  await metrics(5,100,500,600)
  await expect(byName('interrupted')).toContainText('3')
  await missing.locator('summary').click()
  await zero.locator('summary').click()
  await expect(value(missing,'output')).toHaveText('Unavailable')
  await expect(value(missing,'input')).toHaveText('120')
  await expect(caption(missing,'input')).toHaveText('Partial sum · 2 of 4 requests')
  await expect(missing.locator('[data-activity-value="reasoning"]')).toHaveCount(0)
  await expect(missing.locator('[data-activity-value="cacheRead"]')).toHaveCount(0)
  await expect(value(zero,'output')).toHaveText('0')
  await expect(caption(zero,'output')).toHaveCount(0)
  await expect(value(zero,'cachedPrompt')).toHaveText('0')
  await expect(caption(zero,'cachedPrompt')).toHaveCount(0)
  await fit(520,700)
  await check()

  // A blind Arena comparison may leave no displayable rows until the user reveals it.
  await simulate('concealed')
  await refresh.click()
  queries.push('arena/7d')
  await expect(byName('partial')).toContainText(reveal)
  await expect(byName('empty')).toHaveText('No API requests are visible for this selection.')
  await expect(total).toHaveCount(0)
  await expect(rows).toHaveCount(0)
  await check()

  await scopeTo('chat')
  await metrics(12,11120,200,11320)
  await expect(rows).toHaveCount(4)
  await expect(byName('partial')).toBeVisible()
  await expect(byName('partial')).not.toContainText(reveal)
  await expect(missing).toHaveCount(0)
  const router=rows.filter({hasText:'OpenRouter'})
  await router.locator('summary').click()
  await expect(caption(router,'cachedPrompt')).toHaveText('Partial sum · 1 of 3 requests')
  await expect(caption(router,'reasoning')).toHaveText('Partial sum · 2 of 3 requests')
  await expect(caption(router,'output')).toHaveText('Partial sum · 2 of 3 requests')
  await service.selectOption('Anthropic')
  await scopeTo('all')
  await metrics(7,7000,200,7200)
  await check()

  // Keep the user's filter explicit even when the new period has no entries.
  await periodTo('today')
  await expect(byName('empty')).toBeVisible()
  await expect(service).toHaveValue('Anthropic')
  await expect(total).toHaveCount(0)
  await expect(byName('partial')).toHaveCount(0)
  await button('All services').click()
  await expect(service).toHaveValue('')
  await check()

  // A collapsed page is a display limit, never a limit on the counters.
  await periodTo('all')
  await expect(scope).toHaveValue('all')
  await expect(rows).toHaveCount(12)
  await metrics(24,11234,700,11934)
  await models.getByRole('button',{name:/Show more rows/}).click()
  await expect(rows).toHaveCount(13)
  await expect(rows.last().locator('summary')).toBeFocused()
  await metrics(24,11234,700,11934)

  // A delayed reply cannot replace more recent results.
  await simulate('hold')
  await refresh.click()
  queries.push('all/all')
  await expect(refresh).toBeDisabled()
  await expect(total).toHaveCount(0)
  await check(true)
  await periodTo('7d')
  await metrics(17,11220,700,11920)
  await simulate('release')
  await expect(period).toHaveValue('7d')
  await expect(rows).toHaveCount(6)
  await check()

  // Stale scopes, malformed totals and internal errors all fail closed.
  for(const kind of ['wrongProject','wrongScope','malformed','coverageMismatch','overCoverage','missingCoverage','error']){
    await simulate(kind)
    await refresh.click()
    queries.push('all/7d')
    await expect(root.getByRole('alert')).toBeVisible()
    await expect(root).not.toContainText('Synthetic internal diagnostic')
    await expect(total).toHaveCount(0)
    await expect(models).toHaveCount(0)
    await button('Retry').click()
    queries.push('all/7d')
    await metrics(17,11220,700,11920)
    await check()
  }

  await missing.locator('summary').click()
  await zero.locator('summary').click()
  for(const [locale,heading,scopeLabel,both,unknown,partial] of [
    ['de','API-Nutzung','Bereich','Chat und Arena','Nicht verfügbar','Teilsumme · 2 von 4 Anfragen'],
    ['fr','Utilisation des API','Périmètre','Discussion et Arène','Indisponible','Somme partielle · 2 sur 4 requêtes'],
    ['es','Uso de API','Ámbito','Chat y Arena','No disponible','Suma parcial · 2 de 4 solicitudes'],
    ['it','Utilizzo API','Ambito','Chat e Arena','Non disponibile','Somma parziale · 2 su 4 richieste'],
    ['en','API usage','Scope','Chat and Arena','Unavailable','Partial sum · 2 of 4 requests'],
  ]){
    await simulate(locale)
    await expect(root.getByRole('heading',{name:heading,exact:true})).toBeVisible()
    await expect(root.getByRole('combobox',{name:scopeLabel,exact:true}).locator('option:checked')).toHaveText(both)
    await expect(byName('cost')).toContainText(unknown)
    await expect(value(missing,'output')).toBeVisible()
    await expect(value(missing,'output')).toHaveText(unknown)
    await expect(caption(missing,'input')).toHaveText(partial)
    await expect(value(zero,'output')).toHaveText('0')
    await fit(520,700)
    await check()
  }

  await scopeTo('arena')
  await metrics(5,100,500,600)
  await simulate('hold')
  await periodTo('30d')
  await expect(refresh).toBeDisabled()
  await check(true)
  await simulate('project')
  queries.push('other/all/7d')
  await expect(root).toContainText(activityFixture.other)
  await expect(byName('empty')).toBeVisible()
  await simulate('release')
  await expect(period).toHaveValue('7d')
  await expect(scope).toHaveValue('all')
  await expect(models).toHaveCount(0)
  await expect(total).toHaveCount(0)
  await expect(root).not.toContainText(activityFixture.name)
  await check()
}

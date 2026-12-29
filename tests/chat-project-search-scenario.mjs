import {strict as assert} from 'node:assert'
import {layoutFixture} from './chat-layout-bridge.mjs'
import {navigateTo} from './hud-navigation.mjs'

export function projectLookupFixture(){
  const view=layoutFixture()
  view.projectLookup=true
  view.names[0]='Prove in studio'
  for(const [i,row] of view.messages.entries())row.seq=i+77
  view.messages[0].text='Ti mando il piano delle luci.'
  view.messages[1].text='Ottimo, lo controllo.'
  view.messages[2].text='Cosa succede dopo le prove?'
  view.messages[3].text=[
    '## Il giorno della registrazione',
    ...Array.from({length:48},(_,i)=>(i+1)+'. Verifica i livelli dei microfoni in studio.'),
    'Consegna il **piano delle luci** alla regia prima del ciak.',
    '[Scheda della regia](https://indirizzo-nascosto.invalid)',
    ...Array.from({length:25},(_,i)=>(i+1)+'. Controlla il volume delle cuffie.'),
  ].join('\n\n')
  view.archive=[
    ...Array.from({length:30},(_,i)=>'Prova audio '+(i+1)+'.'),
    'Al termine conserva il **foglio di sala** nel registro.',
    'Controlla i volumi dopo la pausa.',
  ].join('\n\n')
  return view
}

export async function chatProjectSearchScenario(page,expect,problems,capture){
  const search=page.locator('.library-search input')
  const rows=page.locator('.library-results .listrow')
  const editor=page.locator('.composer textarea')
  const back=page.getByRole('button',{name:'Torna ai risultati',exact:true})
  const log=page.locator('.chat-log .messages')
  const jump=page.locator('[data-chat-result]')
  const draft='Lascia questo appunto in chat.'
  const highlight=()=>page.evaluate(()=>{
    const r=CSS.highlights.get('eden-project-hit')?.values().next().value
    if(!r)return null
    const node=r.startContainer.parentElement
    const pane=node.closest('.messages').getBoundingClientRect()
    const hit=r.getBoundingClientRect()
    return {text:r.toString(),seq:node.closest('[data-chat-seq]').dataset.chatSeq,
      visible:hit.top>=pane.top-1&&hit.bottom<=pane.bottom+1}
  })
  async function open(query,titleOnly=false){
    await navigateTo(page,'search')
    await expect(search).toHaveValue('')
    assert.equal(await highlight(),null)
    await search.fill(query)
    await expect(rows).toHaveCount(1)
    if(!titleOnly)await expect(rows).toContainText('Vai al messaggio corrispondente')
    await rows.click()
    await expect(log).toBeVisible()
    await expect(editor).toHaveValue(draft)
  }
  await editor.fill(draft)
  await page.locator('#chat-shelf .shelf-chat').nth(1).click()
  await expect(editor).toHaveValue('')
  await open('Piano delle luci')
  await expect(jump).toHaveAttribute('data-chat-seq','80')
  await expect.poll(highlight).toEqual({text:'piano delle luci',seq:'80',visible:true})
  await expect(jump).toBeFocused()
  await expect(back).toBeInViewport()
  await capture(page,'project-search-jump')
  // Opening Find via the palette must not replace the search route.
  await page.keyboard.press('Control+k')
  const palette=page.locator('dialog[open] [role=combobox]')
  await palette.fill('Trova nella chat')
  await palette.press('Enter')
  await expect(page.locator('[data-chat-find] input')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(back).toBeInViewport()
  await back.click()
  await expect(search).toHaveValue('Piano delle luci')
  await expect(rows).toHaveCount(1)
  await navigateTo(page,'chat')
  await expect(back).toHaveCount(0)
  await open('indirizzo-nascosto')
  // SQLite can find text in a Markdown destination. Do not select or
  // reveal that destination when it is absent from the rendered text.
  await expect(jump).toHaveAttribute('data-chat-seq','80')
  await expect(jump).not.toContainText('indirizzo-nascosto')
  assert.equal(await highlight(),null)
  await page.setViewportSize({width:390,height:785})
  await open('foglio di sala')
  await expect(jump).toHaveAttribute('data-chat-seq','54')
  await expect.poll(highlight).toEqual({text:'foglio di sala',seq:'54',visible:true})
  await expect(log.locator('[data-earlier]')).toHaveCount(2)
  await expect(back).toBeInViewport()
  assert.ok(await page.locator('.chat-ident h1').evaluate(title=>title.clientWidth>=70))
  await capture(page,'project-search-archive')
  const top=log.locator('[data-earlier]').first(),gap=log.locator('[data-earlier]').nth(1)
  await gap.press('Enter')
  await page.waitForFunction(()=>typeof window.__releaseGap==='function')
  await top.focus()
  await page.evaluate(()=>window.__releaseGap())
  await expect(log.locator('[data-chat-seq="72"]')).toHaveCount(1)
  await expect(top).toBeFocused()
  await expect(top).toHaveAccessibleName('Carica messaggi precedenti')
  await expect(gap).toHaveAccessibleName('Carica messaggi intermedi')
  for(const [variant,lang,label] of [
    ['light','en','Load messages in between'],['es','es','Cargar mensajes intermedios'],
    ['fr','fr','Charger les messages intermédiaires'],['de','de','Dazwischenliegende Nachrichten laden'],
    ['base','it','Carica messaggi intermedi'],
  ]){
    await page.evaluate(v=>window.__layoutVariant(v),variant)
    await expect(page.locator('html')).toHaveAttribute('lang',lang)
    await expect(gap).toHaveAccessibleName(label)
    assert.ok(await gap.evaluate(button=>button.scrollWidth<=button.clientWidth+1&&
      button.scrollHeight<=button.clientHeight+1&&button.getBoundingClientRect().right<=innerWidth))
  }
  // Fill the rest of the gap using the keyboard. Tab belongs at the new
  // messages and must not go back to the start of the entire transcript.
  await gap.focus()
  await gap.evaluate(button=>button.scrollIntoView({block:'center'}))
  const y=()=>log.locator('[data-chat-seq="54"]').evaluate(row=>row.getBoundingClientRect().bottom)
  const before=await y()
  await gap.press('Enter')
  await expect(log.locator('[data-earlier]')).toHaveCount(1)
  await expect(log.locator('[data-chat-seq="54"]')).toHaveCount(1)
  await expect(log.locator('[data-earlier-message]')).toHaveCount(23)
  await expect(log.locator('[data-chat-seq="55"]')).toBeFocused()
  assert.ok(Math.abs((await y())-before)<3,'Closing the interval lost the reading position')
  await page.keyboard.press('Tab')
  await expect(log.locator('[data-chat-seq="56"] .answer-label')).toBeFocused()
  await expect(editor).toHaveValue(draft)
  await open('nastro perso')
  const missing=page.locator('.chat-search-notice[role="alert"]')
  await expect(missing).toContainText('Il messaggio cercato non è più disponibile.')
  await missing.getByRole('button',{name:'Cerca di nuovo',exact:true}).click()
  await expect(search).toHaveValue('nastro perso')
  await expect(search).toBeFocused()
  await expect(rows).toHaveCount(1)
  await navigateTo(page,'chat')
  await open('Prove in studio',true)
  await expect(jump).toHaveCount(0)
  assert.equal(await highlight(),null)
  await back.click()
  await expect(search).toHaveValue('Prove in studio')
  await expect(rows).toHaveCount(1)
  const {calls,faults}=await page.evaluate(()=>window.__isolatedReport())
  assert.equal(calls.filter(name=>name==='search').length,8)
  assert.equal(calls.filter(name=>name==='chat.history').length,4)
  assert.deepEqual(calls.filter(name=>/^(chat\.send|job\.action|global|model\.use)$/.test(name)),[])
  assert.equal(await page.evaluate(()=>/nastro perso|foglio di sala|piano delle luci/i.test(
    JSON.stringify([localStorage,sessionStorage,location.href]))),false)
  assert.deepEqual(faults,[])
  assert.deepEqual(problems,[])
  console.log('PASS project search points to the exact visible passage, includes archived hits and restores a missing query once')
}

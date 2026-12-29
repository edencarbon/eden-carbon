import {strict as assert} from 'node:assert'
import {chatReadingFixture} from './chat-reading-scenario.mjs'

export function chatFindFixture(){
  const view=chatReadingFixture()
  view.messages[0].text='Stasera registriamo al Caffè Centrale. Puoi controllare la scaletta?'
  view.messages[1].text=[
    'Il **caffe\u0300** *centrale* è nella prima scena. [Mappa](https://hidden-destination.invalid)',
    ...Array.from({length:36},(_,i)=>(i+1)+'. Verifica i livelli del microfono e le pause.'),
    'Per il finale torna al **Caffè** Centrale, subito dopo i titoli.',
    '~~~js\nconst titolo = "'+'a'.repeat(240)+'-antenna";\n~~~',
  ].join('\n\n')
  view.messages[2].text='Perfetto, ora prepara la sigla.'
  return view
}

export async function chatFindScenario(page,expect,problems,capture){
  const editor=page.locator('.composer textarea')
  const log=page.locator('.chat-log .messages')
  const find=page.locator('.thread [role="search"]')
  const input=find.getByRole('searchbox')
  const result=find.locator('[data-find-count]')
  const older=find.locator('[data-find-older]')
  const settled=()=>page.evaluate(async()=>{
    await document.fonts.ready
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  })
  const hit=()=>page.evaluate(()=>{
    const r=CSS.highlights.get('eden-chat-current')?.values().next().value
    if(!r)return null
    const node=r.startContainer.parentElement
    const box=node.closest('.messages').getBoundingClientRect()
    const clip=(node.closest('pre,.rich-table')??node.closest('.messages')).getBoundingClientRect()
    const target=r.getBoundingClientRect()
    return {text:r.toString(),seq:node.closest('[data-chat-seq]').dataset.chatSeq,
      visible:target.top>=box.top-1&&target.bottom<=box.bottom+1&&target.left>=clip.left-1&&target.right<=clip.right+1}
  })
  const chosen=async (seq,text)=>{
    await expect.poll(hit).toEqual({seq:String(seq),text,visible:true})
  }
  const checkFit=async()=>{
    await settled()
    const fit=await find.evaluate(bar=>{
      const view=bar.getBoundingClientRect()
      const log=document.querySelector('.messages').getBoundingClientRect()
      return view.left>=-1&&view.right<=innerWidth+1&&view.bottom<=log.top+1&&
        bar.scrollWidth<=bar.clientWidth+1&&bar.querySelector('input').clientWidth>=68&&
        document.documentElement.scrollWidth<=innerWidth+1
    })
    assert.ok(fit,'The find controls clipped or covered the transcript')
  }
  const draft='Da conservare, senza invio.'
  await editor.fill(draft)
  // The opener may be unmounted (shelf) or still mounted but hidden
  // (parameters). Neither should put the next Enter in a non-empty draft.
  const filter=page.locator('#chat-shelf .shelf-search input')
  const expand=page.locator('[data-chat-focus]')
  for(const opener of [filter,page.locator('.chat-options .hud-config-toggle')]){
    await opener.press('Control+f')
    await expect(input).toBeFocused()
    await input.press('Control+Shift+f')
    await expect(opener).toBeHidden()
    await input.press('Escape')
    await expect(find).toHaveCount(0)
    await expect(expand).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(opener).toBeVisible()
    await expect(editor).toHaveValue(draft)
  }
  // A focused field with its own Escape action goes first. A held key
  // must not dismiss a second layer or cancel the live reply.
  for(const control of [editor,filter]){
    await editor.press('Control+f')
    await input.fill('Centrale')
    await expect(result).toHaveText('1 di 3')
    if(control===editor){
      await editor.fill(draft+' @')
      await expect(editor).toHaveAttribute('aria-expanded','true')
    }else await filter.fill('ospiti')
    await page.keyboard.down('Escape')
    await expect(editor).toHaveAttribute('aria-expanded','false')
    await expect(filter).toHaveValue('')
    await expect(result).toHaveText('1 di 3')
    await page.keyboard.down('Escape')
    await page.keyboard.up('Escape')
    await expect(control).toBeFocused()
    await expect(result).toHaveText('1 di 3')
    await input.press('Escape')
    await expect(find).toHaveCount(0)
    await editor.fill(draft)
  }
  await filter.fill('ospiti')
  await filter.press('Control+f')
  await expect(input).toBeFocused()
  await page.keyboard.down('Escape')
  await expect(filter).toBeFocused()
  await page.keyboard.down('Escape')
  await page.keyboard.up('Escape')
  await expect(filter).toHaveValue('ospiti')
  await filter.press('Escape')
  await expect(filter).toHaveValue('')
  await editor.press('Control+f')
  await expect(input).toBeFocused()
  await expect(input).toHaveAccessibleName('Trova nella chat')
  await input.fill('CAFFE centrale')
  await expect(result).toHaveText('1 di 3')
  await chosen(77,'Caffè Centrale')
  await input.press('F1')
  const help=page.locator('dialog[open][data-front]')
  await expect(help).toContainText('F3')
  await expect(help).not.toContainText('CAFFE centrale')
  await expect(help).not.toContainText(draft)
  await page.keyboard.press('F3')
  await expect(result).toHaveText('1 di 3')
  await page.keyboard.press('Escape')
  await expect(input).toBeFocused()
  await expect(result).toHaveText('1 di 3')
  await input.press('Enter')
  await expect(result).toHaveText('2 di 3')
  await chosen(78,'caffe\u0300 centrale')
  await input.press('Enter')
  await chosen(78,'Caffè Centrale')
  await expect(result).toHaveText('3 di 3')
  await expect(input).toBeFocused()
  await checkFit()
  assert.ok(await page.locator('.hud-titlebar .hud-search span').evaluate(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1),
    'Global search label clipped with active queue')
  await capture(page,'chat-find')
  await input.press('Enter')
  await chosen(77,'Caffè Centrale')
  await input.press('Shift+Enter')
  await chosen(78,'Caffè Centrale')
  for(const text of ['Copia codice','hidden-destination','Da conservare','EDEN Carbon']){
    await input.fill(text)
    await expect(result).toHaveText('Nessun risultato')
    assert.equal(await hit(),null)
  }
  await input.fill('antenna')
  await chosen(78,'antenna')
  // An unrelated chunk must not refocus the editor, lose a highlighted
  // match or reset the reader to the end of the conversation.
  await page.evaluate(()=>window.__readingChunk('Prima idea per la sigla.\n\n'))
  await chosen(78,'antenna')
  await input.fill('ritornello')
  await expect(result).toHaveText('Nessun risultato')
  await page.evaluate(()=>window.__readingChunk('Aggiungi il ritornello dopo la pausa.'))
  await chosen(80,'ritornello')
  // A result may fit against the bottom edge when it first appears. More
  // chunks must not carry the reader several screens past that result.
  await page.evaluate(()=>window.__readingChunk(('\n\nUna nuova riga di spartito.').repeat(60)))
  await expect(log.locator('.stream')).toContainText('Una nuova riga')
  await settled()
  await chosen(80,'ritornello')
  await expect(page.locator('.jump-latest')).toBeVisible()
  await page.locator('.jump-latest').click()
  await page.evaluate(()=>window.__readingChunk(('\n\nLa risposta continua.').repeat(20)))
  await expect(log.locator('.stream')).toContainText('La risposta continua.')
  await expect.poll(()=>log.evaluate(box=>box.scrollHeight-box.clientHeight-box.scrollTop)).toBeLessThan(3)
  await expect(page.locator('.jump-latest')).toHaveCount(0)
  await input.focus()
  await input.press('Escape')
  await expect(find).toHaveCount(0)
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue(draft)
  assert.equal(await hit(),null)
  assert.equal(await page.evaluate(()=>CSS.highlights.has('eden-chat-match')),false)
  await page.evaluate(()=>window.__readingChunk(' Il ritornello va ripetuto.'))
  await editor.press('Control+Shift+f')
  await expect(page.locator('[data-chat-focus]')).toHaveAttribute('aria-pressed','true')
  await expect(find).toHaveCount(0)
  await page.getByRole('button',{name:'Opzioni della chat',exact:true}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Trova nella chat',exact:true}).click()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('')
  await input.fill('ritornello')
  await expect(result).toHaveText('1 di 2')
  await editor.press('F3')
  await expect(result).toHaveText('2 di 2')
  await expect(editor).toBeFocused()
  await editor.press('Shift+F3')
  await expect(result).toHaveText('1 di 2')
  await expect(editor).toHaveValue(draft)
  await input.press('Enter')
  await page.evaluate(()=>window.__readingChunk('\n\n~~~js\nconst titolo = "'+'x'.repeat(240)+'-valvola";\n~~~\n\n'+'Altra riga.\n\n'.repeat(70)))
  // Keep the entire search navigable without drawing a highlight for each
  // character. The last occurrence is many viewports away from the first.
  await page.evaluate(()=>window.__readingChunk('Ω 1234 '.repeat(12000)))
  await input.fill('ω')
  await expect(result).toHaveText('1 di 12000')
  await chosen(80,'Ω')
  const paintSize=()=>page.evaluate(()=>['eden-chat-current','eden-chat-match'].map(id=>CSS.highlights.get(id)?.size))
  assert.deepEqual(await paintSize(),[1,160])
  await input.press('Shift+F3')
  await expect(result).toHaveText('12000 di 12000')
  await chosen(80,'Ω')
  assert.deepEqual(await paintSize(),[1,160])
  // The reader moved away deliberately. Refresh the count without
  // jumping back to the last occurrence or resuming automatic following.
  await log.evaluate(box=>{box.scrollTop-=box.clientHeight*3})
  await settled()
  const position=await log.evaluate(box=>box.scrollTop)
  await page.evaluate(()=>window.__readingChunk('Ω 5678.'))
  await expect(result).toHaveText('12000 di 12001')
  await settled()
  assert.ok(Math.abs((await log.evaluate(box=>box.scrollTop))-position)<2)
  assert.equal((await hit()).visible,false)
  await input.press('F3')
  await chosen(80,'Ω')
  await expect(result).toHaveText('12001 di 12001')
  await input.press('F3')
  await expect(result).toHaveText('1 di 12001')
  await chosen(80,'Ω')
  await input.fill('valvola')
  await chosen(80,'valvola')
  await page.evaluate(()=>window.__readingFinish())
  await expect(log.locator('.stream')).toHaveCount(0)
  await settled()
  await chosen(80,'valvola')
  await input.fill('ritornello')
  await input.press('Enter')
  await expect(result).toHaveText('2 di 2')
  await chosen(80,'ritornello')
  await input.fill('Archivio della puntata')
  await expect(result).toHaveText('Nessun risultato')
  await expect(older).toBeVisible()
  await page.setViewportSize({width:390,height:785})
  await checkFit()
  await older.click()
  await expect(result).toHaveText('1 di 4')
  await chosen(73,'Archivio della puntata')
  await expect(input).toBeFocused()
  await expect(older).toHaveCount(0)
  await checkFit()
  assert.equal(await page.locator('.toast').count(),0,'A redundant history toast covers search on narrow displays')
  await capture(page,'chat-find-narrow')
  for(const variant of ['light','de','fr','es','base']){
    await page.evaluate(name=>window.__layoutVariant(name),variant)
    await expect(page.locator('html')).toHaveAttribute('lang',variant==='light'?'en':variant==='base'?'it':variant)
    await checkFit()
    await chosen(73,'Archivio della puntata')
  }
  await input.press('Escape')
  await expect(page.locator('[data-chat-more]')).toBeFocused()
  await log.locator('[data-chat-seq="78"] .markdown strong').first().evaluate(element=>{
    const range=document.createRange()
    range.selectNodeContents(element)
    const selection=window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.press('Control+f')
  await expect(input).toHaveValue('caffe\u0300')
  await expect(result).toHaveText('2 di 3')
  await chosen(78,'caffe\u0300')
  await page.setViewportSize({width:1440,height:900})
  await input.press('Control+Shift+f')
  await expect(page.locator('[data-chat-focus]')).toHaveAttribute('aria-pressed','false')
  await page.locator('#chat-shelf .shelf-chat').nth(1).click()
  await expect(find).toHaveCount(0)
  assert.equal(await hit(),null)
  await page.locator('#chat-shelf .shelf-chat').first().click()
  await expect(editor).toHaveValue(draft)
  await expect(find).toHaveCount(0)
  await editor.press('Control+k')
  const palette=page.locator('dialog[open] [role=combobox]')
  await palette.fill('Trova nella chat')
  await palette.press('Enter')
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('')
  await input.press('Escape')
  await expect(editor).toHaveValue(draft)
  const {calls,faults}=await page.evaluate(()=>window.__isolatedReport())
  assert.equal(calls.filter(name=>name==='chat.history').length,1)
  assert.deepEqual(calls.filter(name=>/^(chat\.send|job\.action|global|search)$/.test(name)),[])
  assert.deepEqual(faults,[])
  assert.deepEqual(problems,[])
  console.log('PASS Find within rendered chat, code, streaming and older messages without sending or cancelling')
}

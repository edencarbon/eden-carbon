// Optional isolated browser check. All rows come from rowfitBridge.
import {strict as assert} from 'node:assert'
import {localAndConfirmHelp} from './help-focus.mjs'

export async function rowfitScenario(page,expect,problems,capture){
  const front=page.locator('dialog[open][data-front]')
  const palette=front.locator('.palette')
  const results=palette.locator('.list')
  const search=palette.getByRole('combobox',{name:'Search models, commands, chats and projects'})
  const resultRows=results.getByRole('row')
  const active=results.locator('[role="row"][aria-selected="true"]')
  const modelRows=results.locator('[data-palette-kind="model"]')
  const savedDraft='Unsent text for ThreadVault 24.'
  const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  async function check(){
    const {faults}=await report()
    assert.deepEqual([...faults,...problems],[])
  }
  async function openPalette(){
    await page.keyboard.press('Control+k')
    await expect(search).toBeFocused()
  }
  async function close(){
    await page.keyboard.press('Escape')
    await expect(front).toHaveCount(0)
  }
  async function marked(i){
    await expect(search).toBeFocused()
    const row=resultRows.nth(i)
    await expect(active).toHaveCount(1)
    await expect(row).toHaveAttribute('aria-selected','true')
    await expect(search).toHaveAttribute('aria-activedescendant',await row.getAttribute('id'))
    await frames()
    assert.ok(await row.evaluate(el=>{
      const control=el.querySelector('.suggestion,.listrow')
      const box=el.getBoundingClientRect()
      const bounds=el.closest('[role=grid]').getBoundingClientRect()
      return box.top>=bounds.top-1 && box.bottom<=bounds.bottom+1 && getComputedStyle(control).outlineStyle!=='none'
    }),'The active result and its keyboard indicator must be visible')
  }
  async function navigate(id,command=id){
    await openPalette()
    await search.fill('/'+id)
    await expect(active.locator('small')).toHaveText('/'+command)
    await marked(0)
    await search.press('Enter')
    await expect(front).toHaveCount(0)
  }

  // Check real text ranges too. A clipped child can leave scrollHeight unchanged
  // on the parent, and shrinking a two-line button can erase just its padding.
  async function fit(list,selector,count){
    const rows=list.locator(selector)
    if(count)await expect(rows).toHaveCount(count)
    await expect(rows.first()).toBeVisible()
    await page.evaluate(()=>document.fonts.ready)
    await frames()
    const result=await list.evaluate((area,selector)=>{
      const bounds=area.getBoundingClientRect()
      const rows=Array.from(area.querySelectorAll(selector))
      const bad=[]
      let previous=-Infinity
      for(const [index,row] of rows.entries()){
        const rect=row.getBoundingClientRect()
        const style=getComputedStyle(row)
        const top=rect.top+parseFloat(style.paddingTop)
        const bottom=rect.bottom-parseFloat(style.paddingBottom)
        if(rect.top<previous-1 || rect.left<bounds.left-1 || rect.right>bounds.right+1)bad.push([index,'overlap'])
        previous=rect.bottom
        if(row.scrollHeight>row.clientHeight+1||row.scrollWidth>row.clientWidth+1)bad.push([index,'overflow'])
        const walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT)
        const range=document.createRange()
        for(let node=walker.nextNode();node;node=walker.nextNode()){
          if(!node.textContent.trim()||node.parentElement.closest('svg'))continue
          range.selectNodeContents(node)
          for(const glyphs of range.getClientRects()){
            if(glyphs.top<top-2 || glyphs.bottom>bottom+2 || glyphs.left<rect.left-1 || glyphs.right>rect.right+1){
              bad.push([index,'clipped text'])
              break
            }
          }
        }
      }
      return {bad:bad.slice(0,5),count:rows.length,horizontal:area.scrollWidth-area.clientWidth,
        scroll:area.scrollHeight-area.clientHeight,inside:bounds.left>=-1&&bounds.right<=innerWidth+1}
    },selector)
    assert.deepEqual(result.bad,[],selector+' '+JSON.stringify(result))
    assert.ok(result.count>0 && result.horizontal<=1 && result.inside,selector+' '+JSON.stringify(result))
    return result
  }

  // Follow each widget's keyboard order without scrolling it from the test.
  async function keyboard(list,selector,{full=false,grid=false,deleteButtons}={}){
    const buttons=list.locator(selector)
    const n=await buttons.count()
    assert.ok(n>=20)
    if(deleteButtons)await expect(deleteButtons).toHaveCount(n)
    const first=full?0:n-3
    await buttons.nth(first).focus()
    if(grid){
      // Only the active result is in the tab order. The clear button
      // precedes the grid when the search field has a value.
      await expect(list.locator('[data-palette-pick][tabindex="0"]')).toHaveCount(1)
      await expect(buttons.nth(first)).toHaveAttribute('tabindex','0')
      await page.keyboard.press('Shift+Tab')
      await expect(palette.locator('.searchbox button')).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(buttons.nth(first)).toBeFocused()
    }
    for(let i=first+1;i<n;i++){
      await page.keyboard.press(grid?'ArrowDown':'Tab')
      if(deleteButtons){
        await expect(deleteButtons.nth(i-1)).toBeFocused()
        await page.keyboard.press('Tab')
      }
      if(grid||deleteButtons)await expect(buttons.nth(i)).toBeFocused()
    }
    await expect(buttons.last()).toBeFocused()
    await frames()
    const result=await list.evaluate(area=>{
      const focus=document.activeElement
      const box=focus.getBoundingClientRect()
      const bounds=area.getBoundingClientRect()
      return {inside:area.contains(focus)&&box.top>=bounds.top-1&&box.bottom<=bounds.bottom+1,
        focusVisible:focus.matches(':focus-visible')&&getComputedStyle(focus).outlineStyle!=='none',
        scrolled:area.scrollTop>0}
    })
    assert.deepEqual(result,{inside:true,focusVisible:true,scrolled:true},selector+' '+JSON.stringify(result))
    if(deleteButtons){
      await page.keyboard.press('Tab')
      await expect(deleteButtons.last()).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(buttons.last()).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(deleteButtons.nth(n-2)).toBeFocused()
    }
    await page.keyboard.press(grid?'ArrowUp':'Shift+Tab')
    await expect(buttons.nth(n-2)).toBeFocused()
  }

  await expect(page.locator('.view-chat .pagehead')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-zoom','150')
  await localAndConfirmHelp(page,expect)
  await check()
  await openPalette()
  const choices=results.locator('[role=row]:has(.suggestion)')
  await expect(search).toHaveAttribute('aria-haspopup','grid')
  await expect(search).toHaveAttribute('aria-controls',await results.getAttribute('id'))
  await expect(results).toHaveAttribute('role','grid')
  await expect(modelRows).toHaveCount(0)
  await marked(0)
  await expect(choices.first().locator('.icon')).toHaveCount(3)
  await fit(results,'.suggestion')
  await page.keyboard.press('ArrowUp')
  await marked(-1)
  await frames()
  assert.ok(await results.evaluate(el=>el.scrollTop>0))
  await page.keyboard.press('ArrowDown')
  await marked(0)
  // Reordering a favorite keeps the identity of the selected command, even
  // though its numeric position changes. Tab actions must not run a command.
  const favoriteRow=choices.filter({hasText:'/genera-immagine'})
  await favoriteRow.getByRole('button',{name:/^Move down/}).press('Enter')
  await expect(choices.nth(1)).toContainText('/genera-immagine')
  await expect(active).toContainText('/genera-immagine')
  const favorite=favoriteRow.getByRole('button',{name:/^Favorite/})
  await favorite.press('Enter')
  await expect(favorite).toHaveAttribute('aria-pressed','false')
  await expect(favorite).toBeEnabled()
  await favorite.press('Enter')
  await expect(favorite).toHaveAttribute('aria-pressed','true')
  assert.deepEqual((await report()).favorites,['automations','connessioni','genera-immagine'])
  assert.deepEqual((await report()).navigation,[])
  await search.fill('ThreadVault')
  assert.ok((await fit(results,'.listrow',24)).scroll>0)
  await search.clear()
  await expect(choices.first()).toHaveAttribute('aria-selected','true')

  // Emulate the CSS viewport of a 780x1050 window at 150% and a further
  // 135% text setting. No measurements or scaling of the host desktop.
  await page.setViewportSize({width:520,height:700})
  await frames()
  const enlarged=await page.evaluate(()=>{
    const html=document.documentElement
    const base=parseFloat(getComputedStyle(html).fontSize)
    html.style.fontSize=base*1.35+'px'
    return parseFloat(getComputedStyle(html).fontSize)/base
  })
  assert.ok(enlarged>1.3)
  await fit(results,'.suggestion')
  await search.fill('ThreadVault')
  assert.ok((await fit(results,'.listrow',24)).scroll>0)
  await keyboard(results,'.listrow',{grid:true,full:true})
  await capture(page,'rowfit-palette')
  await search.fill('BranchDesk')
  assert.ok((await fit(results,'.listrow',23)).scroll>0)
  await expect(results).not.toContainText('private item')
  await expect(results).not.toContainText('archived item')
  await expect(results).not.toContainText('BranchDesk 01')
  await keyboard(results,'.listrow',{grid:true})
  await close()

  await page.locator('.pagehead').getByRole('button',{name:'History',exact:true}).click()
  const history=front.locator('.dialogbody')
  await expect(history.getByPlaceholder('Search by title')).toBeFocused()
  await expect(history.locator('[data-history-drafts]')).toContainText('Drafts · 2')
  await expect(history.locator('.history-draft')).toHaveText(['Draft','Draft'])
  await expect(history).not.toContainText(savedDraft)
  await expect(history).not.toContainText('Catalogue')
  assert.ok((await fit(history,'.listrow',24)).scroll>0)
  await keyboard(history,'.listrow',{
    full:true,deleteButtons:history.locator('.history-chats .listrow + [data-delete-chat]'),
  })
  await capture(page,'rowfit-history')
  await close()
  await check()

  // Cross the Chat → Project → Command boundary, including the reverse direction.
  await openPalette()
  await search.fill('chat')
  await marked(0)
  await expect(active).toContainText('ThreadVault')
  await search.press('ArrowDown')
  await marked(1)
  await expect(active).toContainText('BranchDesk')
  await search.press('ArrowDown')
  await marked(2)
  await expect(active.locator('.suggestion')).toHaveCount(1)
  await search.press('ArrowUp')
  await marked(1)
  const picks=results.locator('[data-palette-pick]')
  await picks.first().focus()
  await page.keyboard.press('ArrowDown')
  await expect(picks.nth(1)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(picks.first()).toBeFocused()
  // An empty match list and an invalid service shortcut must not invoke anything.
  await search.fill('zzzz-no-fixture-zzzz')
  await expect(search).toHaveAttribute('aria-expanded','false')
  await expect(search).not.toHaveAttribute('aria-activedescendant',/.+/)
  await search.press('Enter')
  await expect(palette.getByRole('status')).toHaveText('No results.')
  await search.fill('/api argument-must-stay-local')
  await search.press('Enter')
  await expect(palette.getByRole('status')).toContainText('key field')
  await expect(resultRows).toHaveCount(0)
  assert.deepEqual((await report()).navigation,[])
  assert.deepEqual((await report()).selected,[])

  await search.fill('ThreadVault')
  await marked(0)
  await search.press('ArrowUp')
  await marked(23)
  await expect(active).toContainText('24 · Draft')
  await expect(results).not.toContainText(savedDraft)
  await expect(results).not.toContainText('Catalogue')
  await search.press('Enter')
  await expect(front).toHaveCount(0)
  await expect(page.locator('.pagehead h1')).toContainText('24')
  await expect(page.locator('.conversation .composer textarea')).toHaveValue(savedDraft)
  assert.deepEqual((await report()).selected,['chat/24'])

  // Guide rows always open the command description, never its action.
  await openPalette()
  await search.fill('/aiuto')
  await search.press('Enter')
  const guide=front.getByRole('combobox',{name:'Offline guide'})
  await expect(guide).toBeFocused()
  await expect(guide).toHaveValue('')
  for(const [text,command,heading,example] of [
    ['Glimmer','installati','My models','Check local files'],
    ['Visione locale','visione','Local vision','Detect icons and indicators'],
    ['download','download','Downloads','Delete partial file'],
  ]){
    await guide.fill(text)
    await expect(active.locator('small')).toHaveText('/'+command)
    await expect(modelRows).toHaveCount(0)
    await guide.press('Enter')
    await expect(front.getByRole('heading',{name:heading,exact:true})).toBeVisible()
    await expect(front).toContainText(example)
    await page.keyboard.press('Escape')
    await expect(guide).toBeVisible()
  }
  await guide.fill('/api')
  await expect(active.locator('small')).toHaveText('/api-keys')
  await expect(results.locator('.listrow')).toHaveCount(0)
  await guide.press('Enter')
  await expect(front.getByRole('heading',{name:'API keys'})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide).toBeVisible()
  await close()
  assert.deepEqual((await report()).navigation,['aiuto'])

  // A slash command outranks even a similarly named chat or project.
  await openPalette()
  for(const [text,command] of [['/usage','api-usage'],['/costi','api-usage'],['/connections','connessioni'],
    ['/offline','offline'],['/image','genera-immagine'],['/api','api-keys']]){
    await search.fill(text)
    await marked(0)
    await expect(active.locator('small')).toHaveText('/'+command)
  }
  await expect(results.locator('.listrow')).toHaveCount(2)
  await search.press('Enter')
  await expect(page.locator('[data-cloud-provider="Anthropic"]')).toBeVisible()
  await check()

  await navigate('spazi')
  const projects=page.locator('.project-list')
  assert.ok((await fit(projects,'.project-item',24)).scroll>0)
  await keyboard(projects,'.project-item > .item-actions button, .project-item > .project-pick')

  await navigate('grafo')
  const graph=page.locator('.mapgrid aside')
  const notes=graph.locator('.notelist')
  await graph.locator('summary').click()
  await expect(notes.locator('.note-pages')).toHaveCount(2)
  assert.ok((await fit(notes,'.listrow',38)).scroll>0)
  await notes.locator('.listrow').last().focus()
  await frames()
  assert.ok(await notes.evaluate(el=>{
    const [a,b]=Array.from(el.querySelectorAll('.note-pages'),e=>e.getBoundingClientRect())
    return el.scrollTop>0 && a.bottom<=b.top+1
  }))
  const last=notes.locator('.listrow').last()
  const title=await last.textContent()
  await page.keyboard.press('Enter')
  await expect(graph.locator('h2')).toHaveText(title)
  await check()

  await navigate('mcp')
  const tools=page.locator('.mcp-tools')
  assert.ok((await fit(tools,'button',24)).scroll>0)
  await keyboard(tools,'button',{full:true})
  await page.keyboard.press('Enter')
  await expect(tools.locator('button').nth(22)).toHaveAttribute('aria-pressed','true')
  await capture(page,'rowfit-tools')
  await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'))
  await page.setViewportSize({width:1440,height:900})
  await fit(tools,'button',24)
  await check()
  await navigate('spazi')
  await expect(projects).toBeVisible()
  await openPalette()
  await search.fill('BranchDesk')
  await marked(0)
  await search.press('ArrowDown')
  await marked(1)
  await search.press('ArrowUp')
  await marked(0)
  await search.press('Enter')
  await expect(front).toHaveCount(0)
  await expect(page.locator('.project-item.is-current')).toContainText('BranchDesk Chat /api 02')
  await check()
  const {calls,navigation,selected}=await report()
  assert.deepEqual(navigation,['aiuto','api-keys','spazi','grafo','mcp','spazi'])
  assert.deepEqual(selected,['chat/24','project/02'])
  assert.deepEqual(calls.filter(m=>m.startsWith('connection.')&&m!=='connection.saved'),[])
  assert.deepEqual(calls.filter(m=>m.startsWith('mcp.')),['mcp.list'])
  assert.deepEqual(calls.filter(m=>m.startsWith('note.')),['note.links'])

  // An installed GGUF and a Basalt weight with cleared history are both
  // discoverable. Recommendations and removed or incomplete files are not.
  await page.setViewportSize({width:390,height:840})
  await openPalette()
  await expect(modelRows).toHaveCount(0)
  await search.fill('/Glimmer')
  await expect(modelRows).toHaveCount(0)
  await expect(active.locator('small')).toHaveText('/installati')
  await search.fill('Glimmer')
  await fit(results,'.listrow',2)
  await expect(modelRows).toHaveCount(2)
  await expect(modelRows.first().locator('small')).toHaveText('Model · GGUF')
  await expect(modelRows.last().locator('small')).toHaveText('Model · Basalt')
  await expect(results).not.toContainText(/catalog only|deleted copy|incomplete copy/)
  await marked(0)
  await search.press('ArrowDown')
  await marked(1)
  await capture(page,'rowfit-model-results')
  await search.press('Enter')
  const detail=page.locator('.model-library .detail')
  await expect(detail).toHaveAttribute('data-model-id','d'.repeat(64))
  await expect(detail.locator('h2')).toBeInViewport()
  await expect(detail.locator('h2')).toBeFocused()
  await expect(detail.locator('[data-connect-engine="Basalt"]')).toBeVisible()
  await page.getByRole('button',{name:'Recommended',exact:true}).click()
  await expect(detail).toHaveCount(0)
  await openPalette()
  await search.fill('Glimmer')
  await marked(0)
  await search.press('Enter')
  await expect(detail.locator('h2')).toHaveText('Glimmer')
  await expect(detail.locator('h2')).toBeFocused()
  // Reopening the same target must also clear an old in-library filter.
  await page.locator('.model-library .searchbox input').fill('no-such-item')
  await expect(page.locator('.model-library .empty h3')).toHaveText('No matching models')
  await expect(detail.locator('h2 bdi')).toHaveCount(0)
  await openPalette()
  await search.fill('glimmer')
  await search.press('Enter')
  await expect(page.locator('.model-library .searchbox input')).toHaveValue('')
  await expect(detail.locator('h2')).toHaveText('Glimmer')
  await expect(detail.locator('h2')).toBeInViewport()
  await expect(detail.locator('h2')).toBeFocused()
  await check()
  const after=await report()
  assert.equal(after.activeModel,'a'.repeat(64))
  assert.deepEqual(after.navigation,navigation)
  assert.deepEqual(after.selected,selected)
  assert.deepEqual(after.calls.filter(m=>/^(model|download|hub|managed)\./.test(m)),[])
}

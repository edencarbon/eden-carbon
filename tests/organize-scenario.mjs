import {strict as assert} from 'node:assert'
import {navigateTo} from './hud-navigation.mjs'

// Only the in-memory organizeTest inventory may receive these requests.
export async function organizeScenario(page,expect,problems,capture){
  const report=()=>page.evaluate(()=>window.__isolatedReport())
  const button=(root,name)=>root.getByRole('button',{name,exact:true})
  const dialog=name=>page.getByRole('dialog',{name,exact:true})
  const shelf=page.locator('#chat-shelf')
  const heading=page.locator('.chat-heading')
  const current=shelf.locator('.shelf-chat[aria-current=true]')
  await expect(current).toHaveText('Chat corrente')
  const initial=await report()
  const {project,chats,agents}=initial
  const [active,recent,side,reserve]=chats
  assert.deepEqual(chats.map(row=>row.title),['Chat corrente','Chat recente','Chat laterale','Chat di riserva'])
  assert.equal(initial.currentChat,active.id)
  assert.deepEqual(agents,[{id:'a',name:'Comandi',rev:1}])
  const deleted=[]
  async function check(){
    const state=await report()
    assert.deepEqual([...state.faults,...problems],[])
    assert.equal(state.project,project)
    assert.equal(state.api,false)
    assert.deepEqual(state.calls.filter(c=>c.method.endsWith('.delete')),deleted)
    assert.deepEqual(state.calls.filter(c=>['chat.select','chat.new','chat.send','job.create','object.save'].includes(c.method)),[])
    return state
  }
  async function confirm(title,action,warning){
    const panel=dialog(title)
    await expect(panel).toBeVisible()
    await expect(panel).toHaveAccessibleDescription(warning)
    await expect(button(panel,'Indietro')).toBeFocused()
    await expect(button(panel,action)).toBeEnabled()
    await check()
    return panel
  }
  async function removeChat(trigger,row,cancel=false,displayTitle=row.title){
    await expect(trigger).toHaveAttribute('aria-haspopup','dialog')
    await trigger.press('Enter')
    const panel=await confirm('Eliminare la chat «'+displayTitle+'»?','Elimina chat',/messaggi e la bozza.*definitivamente/i)
    if(row.modified>0)await expect(panel).toHaveAccessibleDescription(/Ultima modifica/)
    if(cancel){
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      await expect(trigger).toBeFocused()
    }else{
      await button(panel,'Elimina chat').click()
      await expect(panel).toHaveCount(0)
      deleted.push({method:'chat.delete',project,chat:row.id,title:row.title,modified:row.modified,consent:true})
    }
    return check()
  }

  const sideAction=button(shelf,'Elimina chat · '+side.title)
  const untouched=await removeChat(sideAction,side,true)
  assert.deepEqual(untouched.chats,chats)
  assert.equal(untouched.currentChat,active.id)
  // Back out of a busy-chat review. Nothing is cancelled and returning
  // to the list must require a fresh confirmation for a later deletion.
  await sideAction.press('Enter')
  const hold=await confirm('Eliminare la chat «'+side.title+'»?','Elimina chat',/Ultima modifica/)
  await button(hold,'Elimina chat').click()
  deleted.push({method:'chat.delete',project,chat:side.id,title:side.title,modified:side.modified,consent:true})
  const review=await confirm('La chat «'+side.title+'» è ancora in uso','Apri chat',/richiesta in corso/)
  await expect(button(review,'Elimina chat')).toHaveCount(0)
  await button(review,'Indietro').press('Enter')
  await expect(sideAction).toBeFocused()
  assert.deepEqual((await check()).chats,chats)
  const afterSide=await removeChat(sideAction,side)
  assert.deepEqual(afterSide.chats,[active,recent,reserve])
  assert.equal(afterSide.currentChat,active.id)
  await expect(sideAction).toHaveCount(0)
  await expect(button(shelf,'Apri chat · '+reserve.title)).toBeFocused()
  await expect(current).toHaveText(active.title)

  // The confirmation is nested inside History. Keep the query and its owner.
  const shelfFilter=shelf.getByRole('textbox',{name:'Filtra le chat',exact:true})
  await shelfFilter.fill('recente')
  const all=button(shelf,'Tutte le chat')
  await all.press('Enter')
  const history=dialog('Cronologia')
  const search=history.getByRole('textbox',{name:'Cerca per titolo'})
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('recente')
  await expect(history.locator('.chat-list-item')).toHaveCount(1)
  const drafts=history.locator('[data-history-drafts]')
  await expect(drafts).toContainText('Bozze · 1')
  await search.fill('')
  await expect(history.locator('.chat-list-item')).toHaveCount(3)
  await drafts.press('Enter')
  await expect(drafts).toHaveAttribute('aria-pressed','true')
  await expect(history.locator('.chat-list-item')).toHaveCount(1)
  await expect(history.locator('.history-draft')).toHaveText('Bozza')
  await expect(history.locator('.history-chats')).toContainText(recent.title)
  await search.fill('recente')
  const draftTitle=recent.title+' · Bozza'
  const historyAction=button(history,'Elimina chat · '+draftTitle)
  const kept=await removeChat(historyAction,recent,true,draftTitle)
  assert.deepEqual(kept.chats,afterSide.chats)
  await expect(search).toHaveValue('recente')
  const afterHistory=await removeChat(historyAction,recent,false,draftTitle)
  await expect(drafts).toHaveCount(0)
  assert.deepEqual(afterHistory.chats,[active,reserve])
  assert.equal(afterHistory.currentChat,active.id)
  await expect(search).toHaveValue('recente')
  await expect(search).toBeFocused()
  await expect(history.locator('.history-chats')).toContainText('Nessun titolo corrispondente.')
  await search.fill('')
  await expect(history.locator('.chat-list-item')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(all).toBeFocused()
  await expect(shelfFilter).toHaveValue('recente')
  await shelfFilter.press('Escape')
  await expect(shelfFilter).toHaveValue('')

  async function removeActive(row){
    await expect(heading.locator('h1')).toHaveText(row.title)
    await button(heading,'Opzioni della chat').press('Enter')
    const menu=dialog('Opzioni della chat')
    const state=await removeChat(button(menu,'Elimina chat'),row)
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    return state
  }
  const afterActive=await removeActive(active)
  assert.deepEqual(afterActive.chats,[reserve])
  assert.equal(afterActive.currentChat,reserve.id)
  await expect(current).toHaveText(reserve.title)
  await page.setViewportSize({width:460,height:760})
  await expect(shelf).toHaveCount(0)
  const empty=await removeActive(reserve)
  assert.equal(empty.chats.length,1)
  assert.equal(empty.currentChat,empty.chats[0].id)
  assert.ok(!chats.some(row=>row.id===empty.currentChat))
  await expect(heading.locator('h1')).toHaveText('Nuova chat')
  await expect(page.locator('.composer textarea')).toHaveValue('')
  await expect(page.locator('.messages .bubble')).toHaveCount(0)
  await capture(page,'organize-empty-chat')

  await page.setViewportSize({width:1440,height:900})
  await expect(shelf).toBeVisible()
  await navigateTo(page,'agents')
  const directory=page.locator('[data-agent=profiles] .agent-directory')
  const role=id=>directory.locator('[data-agent-role="'+id+'"]')
  const [custom]=agents
  const personal=role(custom.id)
  const builtIn=role('A01')
  const hidden=directory.locator('[data-hidden-agent=A01]')
  const savedHidden=()=>page.evaluate(project=>localStorage.getItem('eden.agents.hidden.v1:'+JSON.stringify(['test',project])),project)
  await expect(directory.locator('[data-agent-role]')).toHaveCount(7)
  await expect(personal).toContainText(custom.name)
  await expect(personal.locator('[data-agent=hide]')).toHaveCount(0)
  await expect(builtIn.locator('[data-agent=delete]')).toHaveCount(0)
  await button(builtIn,'Nascondi agente').press('Enter')
  await expect(builtIn).toHaveCount(0)
  await expect(role('A02').locator('[data-agent=assign]')).toBeFocused()
  await expect(directory.locator('.agent-hidden summary')).toContainText('Mostra nascosti')
  assert.deepEqual(JSON.parse(await savedHidden()),['A01'])
  assert.deepEqual((await check()).agents,agents)

  // The hidden built-in survives leaving the directory. Restoring it also
  // clears a filter which would otherwise keep the role out of sight.
  await navigateTo(page,'chat')
  await expect(current).toHaveText('Nuova chat')
  await navigateTo(page,'agents')
  const filter=directory.getByRole('textbox',{name:'Cerca agenti per nome'})
  await expect(directory.locator('[data-agent-role]')).toHaveCount(6)
  await expect(builtIn).toHaveCount(0)
  await filter.fill('coordinatore')
  await expect(directory.locator('.agent-match-status')).toContainText('Corrispondenze tra i nascosti · 1')
  await expect(builtIn).toHaveCount(0)
  await expect(hidden).toBeHidden()
  await filter.fill(custom.name)
  await expect(directory.locator('[data-agent-role]')).toHaveCount(1)
  await directory.locator('.agent-hidden summary').press('Enter')
  await expect(hidden).toBeVisible()
  await capture(page,'organize-hidden-agent')
  const restore=hidden.locator('[data-agent=restore]')
  await expect(restore).toHaveAccessibleName('Mostra in elenco')
  await expect(restore).toHaveAccessibleDescription('Coordinatore')
  await restore.press('Enter')
  await expect(filter).toHaveValue('')
  await expect(builtIn.locator('[data-agent=assign]')).toBeFocused()
  await expect(directory.locator('.agent-hidden')).toHaveCount(0)
  await expect(directory.locator('[data-agent-role]')).toHaveCount(7)
  assert.equal(await savedHidden(),null)
  assert.deepEqual((await check()).agents,agents)

  // Cancelling a rename must keep both the query and its original row.
  await filter.fill(custom.name)
  const edit=button(personal,'Modifica agente')
  await edit.press('Enter')
  const editor=dialog('Modifica agente')
  await editor.getByRole('textbox',{name:'Nome',exact:true}).fill('Analisi')
  await button(editor,'Annulla').press('Enter')
  await expect(edit).toBeFocused()
  await expect(filter).toHaveValue(custom.name)
  assert.deepEqual((await check()).agents,agents)
  await filter.fill('')

  const remove=button(personal,'Elimina agente')
  async function askAgent(){
    await remove.press('Enter')
    return confirm('Eliminare l’agente «'+custom.name+'»?','Elimina agente',/lavori e le risposte resteranno nella cronologia/i)
  }
  const cancelled=await askAgent()
  await button(cancelled,'Indietro').press('Enter')
  await expect(remove).toBeFocused()
  assert.deepEqual((await check()).agents,agents)
  const deletion={method:'object.delete',project,chat:empty.currentChat,kind:'agent',id:custom.id,rev:custom.rev,consent:true}
  for(const [label,details] of [
    ['Apri lavori',/lavori attivi/],['Apri i piani salvati',/automazioni salvate/],['Apri la squadra',/incarichi della squadra/],
  ]){
    const attempt=await askAgent()
    await button(attempt,'Elimina agente').click()
    deleted.push(deletion)
    const blocked=await confirm('L’agente «'+custom.name+'» è ancora in uso',label,details)
    await expect(button(blocked,'Elimina agente')).toHaveCount(0)
    if(label==='Apri lavori'){
      await button(blocked,label).click()
      await expect(page.locator('.agent-jobs')).toBeVisible()
      await button(page.locator('.view-agents .tabs'),'Profili').click()
    }else{
      await page.keyboard.press('Escape')
      await expect(blocked).toHaveCount(0)
      await expect(remove).toBeFocused()
    }
    await expect(personal).toBeVisible()
    assert.deepEqual((await check()).agents,agents)
  }
  // Comandi and Coordinatore both match. Keep the existing next-row check
  // and then clear the filter with no personal or hidden agents left.
  await filter.fill('co')
  const accepted=await askAgent()
  await button(accepted,'Elimina agente').click()
  await expect(accepted).toHaveCount(0)
  deleted.push(deletion)
  await expect(personal).toHaveCount(0)
  await expect(builtIn.locator('[data-agent=assign]')).toBeFocused()
  await expect(filter).toHaveValue('co')
  await button(directory,'Pulisci ricerca').press('Enter')
  await expect(filter).toHaveValue('')
  await expect(filter).toBeFocused()
  await expect(directory.locator('[data-agent=hide]')).toHaveCount(6)
  await expect(directory.locator('[data-agent=delete]')).toHaveCount(0)
  const done=await check()
  assert.deepEqual(done.agents,[])
  assert.deepEqual(done.chats,empty.chats)
  assert.equal(done.currentChat,empty.currentChat)
  console.log('PASS chat deletion from shelf, history and menu, personal agent deletion and reversible built-in visibility')
}

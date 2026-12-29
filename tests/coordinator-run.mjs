import {strict as assert} from 'node:assert'
import {navButton} from './hud-navigation.mjs'

export async function coordinatorRunScenario(page,expect,problems,capture) {
  const goal='Analyze this data and write a report'
  const firstEdit='Check that the totals agree.'
  const revision='Check that the totals agree and flag incomplete rows.'
  const agents=['A02','A05','A06']
  const home=page.locator('.goal')
  const panel=page.locator('dialog[open]:has(.coordinator)')
  const editor=page.locator('.view-automations')
  const tasks=editor.locator('.rt-sequence textarea[data-task]')
  const roles=editor.locator('.rt-sequence select')
  const review=page.locator('dialog[open]:has(.rt-review)')
  const consent=review.locator('.rt-consent input[type=checkbox]')
  const confirm=review.getByRole('button',{name:'Run once',exact:true})
  const history=editor.locator('.rt-history')
  const outcomes=history.locator('.rt-result')
  const summary=()=>page.evaluate(()=>window.__isolatedReport())

  async function checkCalls(previews,started=false) {
    const {calls,faults,runId}=await summary()
    assert.deepEqual([...faults,...problems],[])
    const requested=calls.map(call=>call.method).filter(method=>
      !['snapshot','system','remote.signal','routine.list'].includes(method))
    const expected=Array(previews).fill('routine.preview')
    if(started)expected.push('routine.start')
    assert.deepEqual(requested,expected,'Only explicit previews and a single confirmed run are allowed')
    const bodies=calls.filter(call=>call.method==='routine.list' && call.id)
    assert.ok(bodies.every(call=>started && call.id===runId),'Unexpected result read')
    return {bodies:bodies.length,lists:calls.filter(call=>call.method==='routine.list' && !call.id).length}
  }

  // Start with an ordinary Home goal, without prefilling the route or agent IDs.
  await home.locator('textarea').fill(goal)
  await home.locator('[data-coordinator]').click()
  await expect(panel.locator('[data-coord-goal]')).toHaveValue(goal)
  await expect(panel.locator('[data-coord-route=plan]')).toContainText('Fixture local GGUF')
  const suggested=panel.locator('.coord-plan li > span:last-child')
  await expect(suggested).toHaveCount(3)
  const initial=await suggested.allTextContents()
  assert.equal(new Set(initial).size,3)
  await panel.locator('[data-coord-continue]').click()
  await expect(editor.locator('[data-coordinated-plan]')).toBeVisible()
  await expect(editor.locator('.rt-fields textarea').first()).toHaveValue(goal)
  await expect(editor.locator('.rt-summary input[type=checkbox]')).not.toBeChecked()
  await expect(tasks).toHaveCount(3)
  for(const [i,agent] of agents.entries()){
    await expect(roles.nth(i)).toHaveValue(agent)
    await expect(tasks.nth(i)).toHaveValue(initial[i])
  }
  await tasks.nth(1).fill(firstEdit)

  // The coordinator cannot silently replace a modified plan in the current editor.
  await page.keyboard.press('Control+k')
  const palette=page.locator('dialog[open] [role=combobox]')
  await palette.fill('/coordinate '+goal)
  await palette.press('Enter')
  await expect(panel.locator('[data-coord-goal]')).toHaveValue(goal)
  await expect(panel.locator('[data-coord-continue]')).toBeDisabled()
  await expect(panel.locator('.coord-warning')).toContainText('reopen Coordinate from Home or Chat')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(tasks.nth(1)).toHaveValue(firstEdit)
  await checkCalls(0)

  async function preview(number,task) {
    await editor.locator('.rt-summary').getByRole('button',{name:'Review plan',exact:true}).click()
    await expect(review.locator('.rt-inspect').first().locator('pre')).toHaveText(goal)
    await expect(review.locator('.rt-inspect > p')).toHaveText([initial[0],task,initial[2]])
    await expect(review.locator('.rt-inspect > strong')).toHaveText(Array(3).fill('Fixture local GGUF'))
    await expect(consent).not.toBeChecked()
    await expect(confirm).toBeDisabled()
    await consent.check()
    await expect(confirm).toBeEnabled()
    await checkCalls(number)
  }
  // Checking the box is not a submission. Reopening must start unchecked, with
  // a fresh review ticket bound to the second revision of A05.
  await preview(1,firstEdit)
  await page.keyboard.press('Escape')
  await expect(review).toHaveCount(0)
  await expect(tasks.nth(1)).toHaveValue(firstEdit)
  await tasks.nth(1).fill(revision)
  await checkCalls(1)
  await preview(2,revision)
  await capture(page,'coordinator-run-review')
  await confirm.click()
  await expect(review).toHaveCount(0)

  async function expectReport() {
    const {runId}=await summary()
    await expect(editor.locator('.rt-history > .select > select')).toHaveValue(runId)
    await expect(history.locator('.rt-goal')).toHaveText(goal)
    await expect(history.locator('.rt-progress b')).toHaveText('3 / 3')
    await expect(outcomes).toHaveCount(3)
    await expect(outcomes.nth(2)).toHaveAttribute('aria-pressed','true')
    await expect(history.locator('.rt-readout pre.rt-text')).toHaveText('Fixture final report with verified totals')
  }
  await expectReport()
  await checkCalls(2,true)

  // Leave via the real dirty-editor guard. The first cancellation retains the
  // edit, then an explicit discard clears only the local draft.
  // Home cannot become visible until the user accepts the warning.
  const leave=async()=>{await (await navButton(page,'home')).click()}
  const warning=page.getByRole('dialog',{name:'Unsaved changes',exact:true})
  await leave()
  await expect(warning).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(warning).toHaveCount(0)
  await expect(editor).toBeVisible()
  await expect(tasks.nth(1)).toHaveValue(revision)
  await leave()
  await warning.getByRole('button',{name:'Discard changes',exact:true}).click()
  await expect(home).toBeVisible()
  const left=await checkCalls(2,true)

  // The compact summary must issue only a list read, group all three steps
  // together and point to the correct job despite a newer, same-goal run.
  await home.locator('[data-coordinator]').click()
  await panel.locator('.coord-activity summary').press('Enter')
  const rows=panel.locator('[data-coord-result=routine]')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Other fixture run')
  const target=rows.filter({hasText:'Fixture step A06'})
  await expect(target).toContainText('3 / 3')
  await expect(rows.first()).toBeInViewport({ratio:.95,timeout:1200})
  await expect(target).toBeInViewport({ratio:.95,timeout:1200})
  await capture(page,'coordinator-run-activity')
  const opened=await checkCalls(2,true)
  assert.ok(opened.lists>left.lists,'Activity did not load fresh summaries')
  assert.equal(opened.bodies,left.bodies,'Activity read a full result before selection')
  await target.click()
  await expect(panel).toHaveCount(0)
  await expectReport()
  await expect(editor.locator('[data-coordinated-plan]')).toHaveCount(0)
  await expect(editor.locator('.rt-fields textarea').first()).toHaveValue('')
  await outcomes.nth(1).click()
  await expect(history.locator('.rt-readout > p')).toHaveText(revision)
  await expect(history.locator('.rt-readout pre.rt-text')).toHaveText('Fixture totals checked')
  await outcomes.nth(2).click()
  await expectReport()
  const reopened=await checkCalls(2,true)
  assert.ok(reopened.bodies>opened.bodies,'The chosen result was not read from history')
}

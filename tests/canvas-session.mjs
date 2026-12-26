import test from 'node:test'
import assert from 'node:assert/strict'
import { CanvasSession, blankPage } from '../src/canvasSession.ts'
import { makeCard } from '../src/canvasData.ts'

test('overlapping saves keep the latest edit and advance one revision at a time', async () => {
  const seen = []
  let release
  const stop = new Promise((done) => {
    release = done
  })
  const session = new CanvasSession(blankPage('First'), async (page) => {
    seen.push([page.name, page.id, page.rev])
    if (!page.rev) await stop
    return { id: 'doc', rev: page.rev + 1 }
  })
  session.edit({ name: 'One' })
  const first = session.save()
  session.edit({ name: 'Two' })
  const second = session.save()
  session.edit({ name: 'Three' })
  assert.throws(() => session.open(blankPage('Other')))
  release()
  await Promise.all([first, second])
  assert.deepEqual(seen, [
    ['One', '', 0],
    ['Three', 'doc', 1],
  ])
  assert.equal(session.get().dirty, false)
  assert.equal(session.get().rev, 2)
  session.history()
  assert.equal(session.get().name, 'Two')
  session.history(true)
  assert.equal(session.get().name, 'Three')
})
test('drag coalescing, invalid data and revision conflict preserve the draft', async () => {
  const session = new CanvasSession({ ...blankPage('Old'), id: 'lost', rev: 4 }, async (page) => {
    if (page.id) throw Error('conflict')
    return { id: 'copy', rev: 1 }
  })
  const card = makeCard('text', 0, 0)
  for (let x = 0; x < 70; x++) session.edit({ data: { nodes: [{ ...card, x }], edges: [] } }, 'drag:a')
  session.history()
  assert.deepEqual(session.get().data.nodes, [])
  session.history(true)
  assert.equal(session.get().data.nodes[0].x, 69)
  await assert.rejects(session.save(), /conflict/)
  assert.equal(session.get().dirty, true)
  session.fork('New')
  session.edit({ data: { nodes: [card, card], edges: [] } })
  await assert.rejects(session.save(), /Canvas/)
  session.history()
  await session.save()
  assert.equal(session.get().id, 'copy')
  assert.equal(session.get().name, 'New')
  assert.equal(session.get().rev, 1)
  session.open(blankPage('Another'))
  assert.equal(session.get().back, false)
})

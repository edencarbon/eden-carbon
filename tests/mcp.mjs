import assert from 'node:assert/strict'
import { reviewDraft } from './draft-review.mjs'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

export async function fixture() {
  const calls = [],
    faults = []
  const http = createServer(async (req, res) => {
    try {
      assert.equal(req.method, 'POST')
      assert.equal(req.url, '/mcp')
      assert.equal(req.headers.authorization, undefined)
      assert.equal(req.headers.accept, 'application/json, text/event-stream')
      let input = ''
      req.setEncoding('utf8')
      for await (const piece of req) input += piece
      const message = JSON.parse(input)
      calls.push(message)
      assert.equal(message.jsonrpc, '2.0')
      assert.equal(req.headers['mcp-method'], message.method)
      assert.equal(req.headers['mcp-protocol-version'], '2026-07-28')
      assert.equal(message.params._meta['io.modelcontextprotocol/protocolVersion'], '2026-07-28')
      if (message.method === 'tools/list') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: message.id,
            result: {
              tools: [
                {
                  name: 'fixture.echo',
                  description: 'Synthetic echo',
                  inputSchema: {
                    type: 'object',
                    properties: { message: { type: 'string', minLength: 1, 'x-mcp-header': 'Label' } },
                    required: ['message'],
                    additionalProperties: false,
                  },
                },
                {
                  name: 'fixture.count',
                  description: 'Count characters',
                  inputSchema: {
                    type: 'object',
                    properties: { message: { type: 'string' } },
                    required: ['message'],
                    additionalProperties: false,
                  },
                },
                {
                  name: 'nope',
                  inputSchema: {
                    type: 'object',
                    properties: { arg: { type: 'number', 'x-mcp-header': 'Invalid' } },
                  },
                },
              ],
            },
          }),
        )
      }
      assert.equal(message.method, 'tools/call')
      assert.equal(message.params.name, 'fixture.echo')
      assert.equal(req.headers['mcp-name'], 'fixture.echo')
      const arg = message.params.arguments.message
      assert.equal(req.headers['mcp-param-label'], arg)
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })
      res.write(': start\r\n\r\n')
      if (arg === 'wait') {
        const timer = setTimeout(() => res.end(), 8000)
        res.once('close', () => clearTimeout(timer))
        return
      }
      const result = {
        content: [
          { type: 'text', text: 'Echo ' + arg + ' <img src="https://invalid.invalid/"> ' },
          { type: 'resource_link', uri: 'file:///ignored' },
        ],
      }
      const payload = JSON.stringify({ jsonrpc: '2.0', id: message.id, result })
      res.write('event: message\r\ndata: ' + payload.slice(0, 12))
      res.end(payload.slice(12) + '\r\n\r\n')
    } catch (error) {
      faults.push(error.message)
      res.destroy()
    }
  })
  await new Promise((ok, no) => {
    http.once('error', no)
    http.listen(0, '127.0.0.1', ok)
  })
  return {
    url: 'http://127.0.0.1:' + http.address().port + '/mcp',
    calls,
    faults,
    close: () =>
      new Promise((ok) => {
        http.close(ok)
        http.closeAllConnections()
      }),
  }
}
export async function scenario({ page, size, shot, click }, local) {
  const root = page.locator('[data-mcp]')
  const dialog = root.locator('dialog[open]')
  const role = (key) => root.locator('[data-mcp-' + key + ']')
  const authorize = async () => {
    assert.equal(await role('approve').isDisabled(), true)
    await role('confirm').check()
    await role('approve').click()
    await dialog.waitFor({ state: 'hidden' })
  }
  await size(1540, 960)
  await root.waitFor()
  await role('name').fill('Server QA')
  await role('url').fill(local.url)
  await shot('mcp-connect')
  await role('connect').click()
  await dialog.waitFor()
  assert.equal(local.calls.length, 0)
  assert.ok((await dialog.innerText()).includes(local.url))
  await click('Annulla', dialog)
  assert.equal(local.calls.length, 0)
  await role('connect').click()
  await authorize()
  await role('permission').waitFor()
  assert.equal(local.calls.length, 1)
  assert.equal(await role('permission').getAttribute('aria-pressed'), 'false')
  assert.equal(await role('review').isDisabled(), true)
  const tools = root.locator('.mcp-tools button')
  const search = root.getByLabel('Cerca strumenti', { exact: true })
  const details = root.locator('.mcp-tool')
  const names = () => tools.locator('span.grow').allTextContents()
  assert.equal(await tools.count(), 2)
  assert.deepEqual(await names(), ['fixture.echo', 'fixture.count'])
  assert.equal(await tools.first().getAttribute('aria-pressed'), 'true')
  await role('permission').click()
  await role('permission').and(page.locator('[aria-pressed=true]')).waitFor()
  const msg = root.getByLabel('message', { exact: true })
  await msg.fill('hello')
  // Neither an empty result set nor a single remaining match selects a new tool.
  for (const [query, matches, notice] of [
    ['missing-tool', [], 'Nessun risultato. Prova con un altro nome.'],
    ['  COUNT CHARACTERS  ', ['fixture.count'], 'Scegli uno strumento tra i risultati per vedere i parametri.'],
  ]) {
    await search.fill(query)
    await root.getByText(notice, { exact: true }).waitFor()
    assert.deepEqual(await names(), matches)
    assert.equal(await root.locator('.mcp-tools button[aria-pressed=true]').count(), 0)
    assert.equal(await details.isHidden(), true)
    assert.equal(await role('permission').isDisabled(), true)
    assert.equal(await role('review').isDisabled(), true)
    assert.equal(await dialog.count(), 0)
    assert.equal(local.calls.length, 1)
    await click('Cancella filtro', root)
    await details.waitFor()
    assert.equal(await search.inputValue(), '')
    assert.equal(await search.evaluate((el) => el.ownerDocument.activeElement === el), true)
    assert.equal(await tools.first().getAttribute('aria-pressed'), 'true')
    assert.equal(await details.locator('h3').innerText(), 'fixture.echo')
    assert.equal(await msg.inputValue(), 'hello')
    assert.equal(await role('permission').getAttribute('aria-pressed'), 'true')
    assert.equal(await role('review').isEnabled(), true)
  }
  await role('review').click()
  await dialog.waitFor()
  assert.equal(local.calls.length, 1)
  assert.equal(await role('preview').innerText(), '{"message":"hello"}')
  await shot('mcp-approve')
  await click('Annulla', dialog)
  assert.equal(local.calls.length, 1)
  await role('review').click()
  await authorize()
  await role('result').waitFor()
  assert.equal(local.calls.length, 2)
  assert.equal(local.calls[1].params.arguments.message, 'hello')
  assert.match(await role('result').innerText(), /Echo hello <img/)
  assert.equal(await role('result').locator('img,iframe,a').count(), 0)
  await shot('mcp-result')
  await reviewDraft(page, 'mcp', /Echo hello <img/)
  assert.equal(local.calls.length, 2)
  assert.match(await role('result').innerText(), /Echo hello <img/)
  await role('draft').click()
  await dialog.waitFor()
  await click('Annulla', dialog)
  assert.equal(local.calls.length, 2)
  await size(760, 720)
  assert.ok(await root.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await shot('mcp-narrow')
  await msg.fill('wait')
  await role('review').click()
  await authorize()
  for (let n = 0; n < 80 && local.calls.length !== 3; n++) await delay(35)
  assert.equal(local.calls.length, 3)
  await role('stop').click()
  await role('stop').waitFor({ state: 'hidden', timeout: 4500 })
  assert.equal(await role('result').count(), 0)
  await search.fill('fixture.count')
  await tools.filter({ hasText: 'fixture.count' }).click()
  await details.waitFor()
  assert.equal(await details.locator('h3').innerText(), 'fixture.count')
  assert.equal(await msg.inputValue(), '')
  assert.equal(await role('permission').getAttribute('aria-pressed'), 'false')
  assert.equal(await role('review').isDisabled(), true)
  await search.fill('')
  await tools.filter({ hasText: 'fixture.echo' }).click()
  assert.equal(await details.locator('h3').innerText(), 'fixture.echo')
  assert.equal(await role('permission').getAttribute('aria-pressed'), 'true')
  assert.equal(local.calls.length, 3)
  await role('disable').click()
  await role('reconnect').waitFor()
  await role('reconnect').click()
  await authorize()
  await role('permission').waitFor()
  assert.equal(await details.locator('h3').innerText(), 'fixture.echo')
  assert.equal(await role('permission').getAttribute('aria-pressed'), 'false')
  await role('forget').click()
  await click('Rimuovi', dialog)
  await role('name').waitFor()
  assert.deepEqual(
    local.calls.map((c) => c.method),
    ['tools/list', 'tools/call', 'tools/call', 'tools/list'],
  )
  assert.deepEqual(local.faults, [])
}
if (process.argv.includes('--fresh')) {
  const { exercise } = await import('./app.mjs')
  const local = await fixture()
  try {
    await exercise(async (app) => {
      if (await app.btn('Salta per ora').isVisible()) await app.click('Salta per ora')
      await app.tab('extensions')
      await app.click('MCP', app.page.locator('.view-extensions'))
      await scenario(app, local)
      console.log('MCP authorization, calls, cancellation and revocation passed')
    })
  } finally {
    await local.close()
  }
}

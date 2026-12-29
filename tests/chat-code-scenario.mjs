import {strict as assert} from 'node:assert'
import {layoutFixture} from './chat-layout-bridge.mjs'

const snippet = '  const città = "Bologna"  \n\tconsole.log(città)\n\n  // <b>testo</b>  \n'
const longLine = 'modello = "' + 'dato-'.repeat(48) + '"'
const answer = [
  'Ecco due esempi con `città`. [Riferimento](https://example.invalid/nota)',
  '',
  '```ts file=esempio.ts\n' + snippet + '\n```',
  '',
  '```\n' + longLine + '\n```',
  '',
  '| Modello | Parametri | Contesto | Velocità | Memoria | Dispositivo |',
  '| --- | ---: | ---: | ---: | ---: | --- |',
  '| Modello A | 7B | 4096 | 42 token/s | 6 GB | GPU |',
  '',
  '![Schema](https://example.invalid/image.png)',
].join('\n')

export function chatCodeFixture(){
  const layout = layoutFixture()
  const lines=Array.from({length:72},(_,i)=>'print('+(i+1)+')')
  layout.messages[1].text=['```python',...lines,'```'].join('\n')
  layout.messages.at(-1).text = answer
  return layout
}

export async function chatCodeScenario(page,expect,problems,capture){
  // Keep the Windows clipboard untouched. Fail the next write on request.
  await page.evaluate(()=>{
    const writes=[]
    let deny=false
    Object.defineProperty(navigator,'clipboard',{value:{async writeText(text){
      if(deny){deny=false;throw new DOMException('Denied','NotAllowedError')}
      writes.push(text)
    }}})
    window.__denyCopy=()=>{deny=true}
    window.__copied=()=>writes.slice()
    // The preview only needs an inventory. No readers or devices in this fixture.
    const bridge=window.__TAURI_INTERNALS__, invoke=bridge.invoke
    bridge.invoke=async (op,payload)=>op==='call' && payload?.method==='voice.inventory'
      ? {engines:[],whisper:false} : invoke(op,payload)
  })
  const copied=()=>page.evaluate(()=>window.__copied())
  const replies=page.locator('.messages .bubble.assistant')
  const reply=replies.last()
  const content=reply.locator('.markdown')
  const copy=content.getByRole('button',{name:'Copia codice',exact:true})
  await expect(content.locator('pre code')).toHaveCount(2)
  await expect(copy).toHaveCount(2)
  await expect(copy.first()).toHaveAccessibleDescription('TypeScript')
  await expect(content.getByText('TypeScript',{exact:true})).toBeVisible()
  await expect(content).not.toContainText('file=esempio.ts')
  await expect(content.locator('b,img,a')).toHaveCount(0)
  assert.deepEqual(await copied(),[])
  const width=()=>copy.first().evaluate(button=>button.offsetWidth)
  const initialWidth=await width()
  await copy.first().press('Enter')
  await expect(content.getByText('Copiato',{exact:true})).toBeVisible()
  await expect(copy.first()).toBeFocused()
  assert.equal(await width(),initialWidth,'Confirmation must not move the copy button')
  assert.deepEqual(await copied(),[snippet])
  await page.evaluate(()=>window.__denyCopy())
  await copy.nth(1).click()
  await expect(page.getByRole('alert')).toContainText('Appunti non accessibili')
  assert.deepEqual(await copied(),[snippet])
  await copy.nth(1).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  assert.deepEqual(await copied(),[snippet,longLine])
  await content.getByRole('button',{name:'Riferimento'}).click()
  await reply.locator('.answer-actions').getByRole('button',{name:'Copia',exact:true}).click()
  assert.deepEqual(await copied(),[snippet,longLine,'https://example.invalid/nota',answer])
  await page.getByRole('button',{name:'Chiudi avviso'}).click()
  await reply.locator('[data-read-reply]').click()
  const preview=page.locator('dialog[open] .cv-passage')
  await expect(preview).toContainText('Ecco due esempi con città. Riferimento')
  await expect(preview).toContainText('console.log(città)')
  await expect(preview).toContainText('42 token/s')
  await expect(preview).not.toContainText(/Copia|Copiato|example.invalid|TypeScript/)
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  const code=content.getByRole('region',{name:'Blocco di codice'}).last()
  const tableRegion=content.getByRole('region',{name:'Tabella'})
  const table=tableRegion.getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveCount(6)
  await page.setViewportSize({width:360,height:740})
  await page.evaluate(async()=>document.fonts.ready)
  await replies.first().locator('pre').evaluate(el=>el.scrollIntoView({block:'center'}))
  const previous=replies.first().getByRole('button',{name:'Copia codice',exact:true})
  await expect(previous).toBeInViewport({ratio:.99})
  await expect(previous).toHaveAccessibleDescription('Python')
  const regionTop=await page.locator('.messages').evaluate(el=>el.getBoundingClientRect().top)
  const toolbarTop=await previous.evaluate(el=>el.parentElement.getBoundingClientRect().top)
  assert.ok(Math.abs(regionTop-toolbarTop)<2,`Code toolbar at ${toolbarTop} should reach the scrollport at ${regionTop}`)
  const broken=await table.getByRole('columnheader').evaluateAll(cells=>cells.filter(cell=>{
    const text=document.createRange()
    text.selectNodeContents(cell)
    return text.getClientRects().length>1
  }).map(cell=>cell.innerText))
  assert.deepEqual(broken,[],'Short words in a table header must stay whole')
  for(const area of [code,tableRegion]){
    await area.focus()
    await expect(area).toBeFocused()
    assert.ok(await area.evaluate(el=>el.scrollWidth>el.clientWidth))
    await area.press('ArrowRight')
    await expect.poll(()=>area.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
    await area.evaluate(el=>el.scrollTo({left:0,behavior:'instant'}))
  }
  await expect(content.getByText('Copiato',{exact:true})).toHaveCount(0)
  await tableRegion.blur()
  await copy.first().evaluate(el=>el.closest('.rich-code').scrollIntoView({block:'start'}))
  assert.ok(await page.locator('.messages').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await capture(page,'chat-code-narrow')
  for(const [language,label] of [['de','Code kopieren'],['fr','Copier le code'],['es','Copiar código']]){
    await page.evaluate(value=>window.__layoutVariant(value),language)
    await expect(content.getByRole('button',{name:label,exact:true})).toHaveCount(2)
    assert.ok(await page.locator('.messages').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  }
  await page.setViewportSize({width:1440,height:900})
  await page.evaluate(()=>window.__layoutVariant('light'))
  await expect(content.getByRole('button',{name:'Copy code',exact:true})).toHaveCount(2)
  await capture(page,'chat-code-light')
  await page.evaluate(()=>window.__denyCopy())
  await content.getByRole('button',{name:'Riferimento'}).click()
  await expect(page.getByRole('alert')).toContainText('Couldn’t copy the address. Try again.')
  assert.deepEqual(await copied(),[snippet,longLine,'https://example.invalid/nota',answer])
  assert.deepEqual([...(await page.evaluate(()=>window.__isolatedReport())).faults,...problems],[])
  console.log('PASS individual code copy, formatting, denied clipboard, table and keyboard overflow')
}

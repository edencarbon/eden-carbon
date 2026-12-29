import {strict as assert} from 'node:assert'

// Wrap the isolated generation fixture only. File metadata and both folder
// reports live in memory. All downloads, file copies and URLs are forbidden.
export async function prepareWeightKit(page,expect) {
  await page.evaluate(() => {
    if (location.hostname !== '127.0.0.1' || window !== window.top ||
        !window.__generationFixture || !window.__isolatedReport?.().api || window.__weightKit)
      throw Error('A fresh generation fixture is required')
    const core = window.__TAURI_INTERNALS__
    const invoke = core.invoke.bind(core)
    const repo = 'Comfy-Org/Wan-2.1', revision = 'a'.repeat(40)
    const base = 'https://huggingface.co/' + repo
    const files = ['diffusion_models','text_encoders','vae'].map((folder,i)=>({
      folder,name:'sample-'+i+'.safetensors',bytes:100+i,sha256:String(i+1).repeat(64),
    }))
    const job=files[2], ids=files.map(f=>f.sha256)
    const meta={id:job.sha256,bytes:job.bytes,external:true,container:'Safetensors',format:'Safetensors',
      name:'Fixture cache',repo,revision,file:'split_files/'+job.folder+'/'+job.name,license:'Apache-2.0',origin:'hf'}
    const source={recipe:'wan21.1',repo,revision,page:base+'/tree/'+revision,license:'https://www.apache.org/licenses/LICENSE-2.0',
      files:files.map(f=>{
        const file='split_files/'+f.folder+'/'+f.name
        return {id:f.sha256,file,bytes:f.bytes,page:base+'/blob/'+revision+'/'+file}
      })}
    let project, chat, permit=false, info=0, fault=false
    const checks=new Set()
    function check(ok) {
      if (!ok) {fault=true;throw Error('Unexpected weight kit operation')}
    }
    window.__weightKit=allow=>{
      if (allow) {check(!permit);permit=true}
      return {info,checks:checks.size,permit,fault}
    }
    core.invoke=async (op,payload={})=>{
      const {method,args}=payload
      if (op!=='call') return invoke(op,payload)
      if (method==='snapshot') {
        const state=await invoke(op,payload)
        project??=state.project
        chat??=state.chat
        check(project===state.project && chat===state.chat)
        state.transfers.push({id:meta.id,state:'done',size:meta.bytes,done:meta.bytes,updated:1,reason:'',meta:{...meta}})
        return state
      }
      if (method==='generation.catalog') {
        const catalog=await invoke(op,payload)
        Object.assign(catalog.recipes.find(r=>r.recipe===source.recipe),{
          repository:repo,revision,license:'Apache-2.0',files:structuredClone(files),
        })
        return catalog
      }
      if (!method.startsWith('weightkit.')) return invoke(op,payload)
      check(!!project && args.project===project && args.chat===chat && args.recipe===source.recipe)
      const keys=Object.keys(args).sort().join(' ')
      if (method==='weightkit.info') {
        check(keys==='chat project recipe')
        info++
        return structuredClone(source)
      }
      check(method==='weightkit.check' && permit && args.consent===true &&
        keys==='chat consent project recipe request revision' && args.revision===revision &&
        /^[0-9a-f]{32}$/.test(args.request) && !checks.has(args.request))
      permit=false
      checks.add(args.request)
      const n=checks.size===1 ? 2 : checks.size===2 ? 1 : 3
      return {present:ids.slice(0,n),missing:ids.slice(n),conflict:[]}
    }
  })
  // Use the ordinary application refresh to publish the cached transfer.
  for (const name of ['Avanzata','Essenziale']) {
    const group=page.locator('.topbar .mode-switch')
    const mode=group.getByRole('button',{name,exact:true})
    await mode.click()
    await expect(mode).toHaveAttribute('aria-pressed','true')
    await expect(group).not.toHaveAttribute('aria-busy','true')
    await expect(mode).toBeEnabled()
  }
}

export async function weightKitCached(page,expect,capture) {
  const editor=page.locator('.gen-editor')
  const kit=page.getByRole('dialog',{name:'Pesi per ComfyUI',exact:true})
  const button=(name,root=kit)=>root.getByRole('button',{name,exact:true})
  const first=button('Prima volta',editor)
  const expanded=await first.getAttribute('aria-expanded')==='true'
  const prompt=editor.locator('.gen-prompt textarea').first()
  const previous=await prompt.inputValue()
  const files=kit.locator('.wk-files input')
  const approved=kit.locator('.wk-accept input')
  const checkFolder=async ()=>{
    await page.evaluate(()=>window.__weightKit(true))
    await button('Verifica solo i pesi').click()
  }
  if (!expanded) await first.click()
  await button('Pesi per ComfyUI',editor).click()
  await expect(files).toHaveCount(3)
  await expect(files.nth(2)).toBeDisabled()
  await checkFolder()
  await expect(kit).toContainText('2 su 3 verificati')
  await expect(kit).toContainText('Già in EDEN, da copiare · 1')
  await expect(button('Seleziona tutto')).toHaveCount(0)
  await expect(button('Seleziona i file da scaricare')).toHaveCount(0)
  const size=page.viewportSize()
  await page.setViewportSize({width:390,height:820})
  try {
    await expect(button('Passa a Copia in ComfyUI')).toHaveCount(0)
    await expect(kit).not.toContainText('Hugging Face riceverà')
    await expect(files).toHaveCount(1)
    await expect(files.first()).toBeChecked()
    await files.first().scrollIntoViewIfNeeded()
    await expect.poll(()=>kit.evaluate(el=>Math.max(...[el,...el.querySelectorAll('.wk,.wk-files,button')]
      .filter(n=>n.clientWidth).map(n=>n.scrollWidth-n.clientWidth)))).toBeLessThanOrEqual(1)
    await capture(page,'generation-cached-wan')
    await button('Mostra i file verificati').click()
    await expect(files).toHaveCount(3)
  } finally {
    await page.setViewportSize(size)
  }
  await expect(files.nth(2)).toBeChecked()
  await expect(kit.locator('.wk-files input:checked')).toHaveCount(1)
  await expect(kit).toContainText('File selezionati · 1 · 102 B')
  await expect(approved).not.toBeChecked()
  await expect(button('Scegli models e copia')).toBeDisabled()
  await approved.check()
  await expect(button('Scegli models e copia')).toBeEnabled()
  await checkFolder()
  await expect(kit).toContainText('1 su 3 verificati')
  await expect(kit).toContainText('File da scaricare · 1')
  await button('Passa a Scarica in EDEN').click()
  await expect(files).toHaveCount(2)
  await expect(files.nth(0)).toBeChecked()
  await expect(kit.locator('.wk-files input:checked')).toHaveCount(1)
  await expect(approved).not.toBeChecked()
  await expect(button('Conferma download')).toBeDisabled()
  await approved.check()
  await expect(button('Conferma download')).toBeEnabled()
  await button('Passa a Copia in ComfyUI').click()
  await expect(files.nth(1)).toBeChecked()
  await expect(approved).not.toBeChecked()
  await expect(button('Scegli models e copia')).toBeDisabled()
  await checkFolder()
  await expect(kit).toContainText('3 su 3 verificati')
  await expect(files).toHaveCount(0)
  await expect(button('Conferma download')).toHaveCount(0)
  await expect(button('Scegli models e copia')).toHaveCount(0)
  await expect(approved).toHaveCount(0)
  await button('Torna a Genera',kit.locator('footer')).click()
  if (!expanded) await first.click()
  await expect(prompt).toHaveValue(previous)
  const report=await page.evaluate(()=>window.__weightKit())
  assert.ok(report.info>=1)
  assert.deepEqual([report.checks,report.permit,report.fault],[3,false,false])
  console.log('PASS Wan cached and mixed folder plans, narrow UI and separate consent, no queue or copy')
}

import assert from 'node:assert/strict'
import {visionSample,visionReceipt,gguf,mmproj,omni} from './vision-setup-fixture.mjs'

// Overlay only the three synthetic receipts on the fixture's cloned snapshot.
// The original bridge still validates every method, scope and approval.
async function trackVision(page,expect,exact,inspect,guide,item,installed){
 const feed=await page.evaluateHandle(()=>{
  const command=window.__voiceKitCommand
  if(typeof command!=='function'||typeof window.__isolatedReport!=='function')throw Error('Missing isolated bridge')
  const bridge=window.__TAURI_INTERNALS__,invoke=bridge.invoke
  let rows=[]
  bridge.invoke=async function(op,args){
   const value=await invoke.call(bridge,op,args)
   if(op==='call'&&args?.method==='snapshot')value.transfers.push(...structuredClone(rows))
   return value
  }
  return {push(next){rows=next;command('online')},restore(){bridge.invoke=invoke}}
 })
 const progress=async(q,o='queued',hidden=false)=>{
  const file=visionReceipt(mmproj,q)
  if(hidden){file.historyEntry=null;file.done=0}
  await feed.evaluate((source,rows)=>source.push(rows),[visionReceipt(gguf),file,visionReceipt(omni,o)])
  await expect(item('qwen').locator('[data-kit-progress]')).toHaveAttribute('data-kit-progress',q)
  await expect(item('omni').locator('[data-kit-progress]')).toHaveAttribute('data-kit-progress',o)
  await expect(guide.locator('[data-kit-action]')).toHaveCount(0)
  await exact()
 }
 const follow=async(engine,id,label)=>{
  await item(engine).locator('[data-kit-follow="downloads"] button').click()
  const back=page.locator('[data-download-vision="'+id+'"]')
  const row=page.locator('.download-row').filter({has:back})
  await expect(row).toBeFocused()
  await expect(row.getByRole('button',{name:label,exact:true})).toBeEnabled()
  await back.click()
  await expect(guide).toBeVisible()
  await exact()
 }
 try{
  await progress('running')
  await expect(guide.locator('[data-kit-switch]')).toBeDisabled()
  await expect(guide.locator('[data-kit-file="'+mmproj+'"]')).toContainText('50%')
  await progress('paused')
  const busy=structuredClone(installed)
  busy.groups[0].files[1].state=busy.groups[1].files[0].state='busy'
  await inspect(busy)
  await expect(item('qwen').locator('[data-kit-progress]')).toContainText('paused')
  await follow('qwen',mmproj,'Resume')
  await progress('running')
  await progress('error','paused')
  await follow('qwen',mmproj,'Retry')
  await follow('omni',omni,'Resume')
  await progress('error','done',true)
  await follow('qwen',mmproj,'Retry')
  await progress('checking','done')
  await progress('done','done')
  await expect(guide.getByRole('alert')).toHaveCount(0)
  await expect(guide.locator('[data-kit-follow="check"]')).toHaveCount(2)
  await expect(item('qwen')).toContainText('Downloaded · not yet checked')
  await inspect(installed,item('qwen').locator('[data-kit-follow="check"] button'))
  await expect(guide.locator('[data-kit-progress]')).toHaveCount(0)
 }finally{
  await feed.evaluate(source=>source.restore())
  await feed.dispose()
 }
}

// Runs in the same constrained context as the audio setup. Only the local
// manifest and exact mock queue are enabled. Pressing a review cannot capture.
export async function visionSetupScenario(page,expect,problems,capture){
 const command=value=>page.evaluate(arg=>window.__voiceKitCommand(arg),value)
 const report=()=>page.evaluate(()=>window.__isolatedReport())
 const before=(await report()).calls
 const expected=[]
 const guide=page.locator('[data-kit-vision]')
 const check=guide.locator('[data-kit-check]')
 const profile=guide.locator('[data-kit-profile]')
 const change=profile.locator('[data-kit-switch]')
 const item=engine=>guide.locator('[data-kit-engine="'+engine+'"]')
 const action=(engine,status)=>item(engine).locator('[data-kit-action="'+status+'"] button')
 const modal=guide.locator('dialog[open]')
 const approve=modal.locator('[data-vision-approve]')
 const terms=modal.getByRole('checkbox')
 const exact=async()=>{
  const result=await report()
  assert.deepEqual([...result.faults,...result.queue,...problems],[])
  assert.equal(result.permit,'')
  assert.deepEqual(result.calls,[...before,...expected])
 }
 const inspect=async(manifest,button=check)=>{
  await command({inspect:manifest})
  expected.push('vision.setupInfo')
  await button.click()
  await expect(check).toBeEnabled()
  await exact()
 }
 const cancel=async()=>{
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await expect(guide.locator('[data-kit-action]')).toHaveCount(0)
  await exact()
 }
 const authorize=async(engine,bytes)=>{
  await expect(modal.locator('[data-kit-destination]')).toContainText('Standard profile · Studio A')
  await expect(change).toBeDisabled()
  await expect(approve).toBeDisabled()
  await expect(terms).not.toBeChecked()
  await terms.check()
  await expect(approve).toBeEnabled()
  await command({approve:engine})
  expected.push('vision.setupQueue:'+engine+':'+bytes)
  await approve.click()
  await expect(modal).toHaveCount(0)
  await expect(check).toBeEnabled()
  await expect(guide.locator('[data-kit-action]')).toHaveCount(0)
  await exact()
 }

 await page.locator('.pkg-toolbar input').fill('mmproj')
 await command({visionProfile:'restored'})
 await page.locator('[data-setup-vision]').click()
 await expect(check).toBeEnabled()
 await expect(profile).toContainText('Restored copy · Studio A')
 await expect(change).toHaveCount(0)
 await expect(profile).toContainText('This restored copy uses only its own profile.')
 await command({visionProfile:'none'})
 await expect(profile).toContainText('Standard profile · Studio A')
 await expect(profile).toContainText('EDEN checks only this profile for files.')
 await expect(change).toHaveCount(0)
 await command({visionProfile:'personal'})
 await expect(profile).toContainText('Personal profile · Studio A')
 await expect(change).toHaveText('Switch profile')
 await command({visionProfile:'paused'})
 await expect(change).toBeDisabled()
 await expect(check).toBeDisabled()
 await command({visionProfile:'multiple'})
 await expect(change).toHaveText('Choose a profile')
 await expect(profile).toContainText('EDEN checks only this profile for files.')
 await exact()
 await command('allow-picker')
 expected.push('profiles.list')
 await change.click()
 const picker=page.getByRole('dialog',{name:'Switch profile'})
 await expect(picker.locator('.profile-choices [role="group"]')).toHaveCount(3)
 await expect(change).toBeDisabled()
 await expect(check).toBeDisabled()
 await page.keyboard.press('Escape')
 await expect(picker).toHaveCount(0)
 await command({visionProfile:'single'})
 await expect(profile).toContainText('Standard profile · Studio A')
 await expect(change).toHaveText('Open personal profile')
 await expect(change).toBeEnabled()
 await expect(guide.locator('[data-kit-action]')).toHaveCount(0)
 await exact()
 const malformed=visionSample()
 malformed.groups[1].license='mit'
 await inspect(malformed)
 await expect(guide.getByRole('alert')).toBeVisible()
 await expect(guide.locator('[data-kit-action]')).toHaveCount(0)
 await inspect(visionSample())
 await expect(profile).toContainText('Some files are missing from this profile.')
 await expect(action('qwen','missing')).toBeEnabled()
 await expect(action('omni','missing')).toBeEnabled()
 const beforeSize=page.viewportSize()
 for(const width of [1240,390]){
  await page.setViewportSize({width,height:width>600?870:720})
  await profile.scrollIntoViewIfNeeded()
  await expect(change).toBeInViewport()
  assert.ok(await profile.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1))
  await capture(page,'vision-profile-'+width)
 }
 await page.setViewportSize(beforeSize)
 const requestProfile=async()=>{
  await command('allow-personal')
  expected.push('profiles.list')
  await change.click()
  await expect.poll(async()=>(await report()).permit).toBe('profiles.open')
  await expect(change).toBeDisabled()
  await expect(check).toBeDisabled()
  await expect(guide.locator('[data-kit-action]')).toHaveCount(0)
 }
 // Restore the original conditions *before* delivering each late reply.
 // Checking only the current snapshot at resolution must not suffice.
 for(const interruption of ['blur','pause','eden:before-minimize','eden:dialog-opening','pagehide']){
  await requestProfile()
  if(interruption.startsWith('eden:')||interruption==='pagehide'){
   await page.evaluate(type=>window.dispatchEvent(new Event(type)),interruption)
  }else if(interruption==='blur'){
   await page.evaluate(()=>{
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
   })
  }else{
   const banner=page.locator('.pausebanner')
   await command('pause-personal')
   await expect(banner).toBeVisible()
   await command('resume-personal')
   await expect(banner).toHaveCount(0)
  }
  await command('release-personal')
  await expect(change).toBeEnabled()
  await expect(check).toBeEnabled()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(profile).toContainText('Standard profile · Studio A')
  await expect(guide.locator('[data-kit-action]')).toHaveCount(0)
  await command('discard-personal')
  await exact()
 }
 // A fresh user action must still work without reopening Components.
 await requestProfile()
 expected.push('profiles.open')
 await command('release-personal')
 await expect(change).toBeEnabled()
 await expect(check).toBeEnabled()
 await expect(profile).toContainText('Standard profile · Studio A')
 await expect(guide.locator('[data-kit-action]')).toHaveCount(0)
 await exact()
 await inspect(visionSample())
 await action('qwen','missing').click()
 await expect(change).toBeDisabled()
 await expect(modal.locator('[data-kit-destination]')).toContainText('To check another profile, cancel')
 await expect(modal.locator('.pkg-list details')).toHaveCount(2)
 await expect(terms).toBeDisabled() // 3.33 GB plus margin exceeds the local fixture's 2 GB.
 await expect(approve).toBeDisabled()
 await cancel()
 const resume=visionSample()
 resume.groups[0].files[0].state='present'
 await command('offline')
 await expect(guide).toContainText('Local only')
 await inspect(resume)
 await action('qwen','missing').click()
 await expect(terms).toBeDisabled()
 await command('online')
 await expect(modal).toHaveCount(0)
 await expect(guide.locator('[data-kit-action]')).toHaveCount(0)
 await exact()
 await inspect(resume)
 await action('qwen','missing').click()
 await expect(modal.locator('.pkg-list details')).toHaveCount(1)
 await expect(modal).toContainText('mmproj-Qwen3VL-4B-Instruct-F16.gguf')
 await authorize('qwen',836180256)
 await expect(item('qwen').locator('[data-kit-progress]')).toHaveAttribute('data-kit-progress','unknown')
 const restore=visionSample()
 restore.groups[0].files[0].state='present'
 restore.groups[0].files[1].state='restore'
 delete restore.groups[0].ticket
 await inspect(restore)
 await expect(profile).toContainText('Some files are missing from this profile.')
 await expect(change).toBeEnabled()
 await expect(action('qwen','restore')).toBeVisible()
 await expect(action('qwen','missing')).toHaveCount(0)
 await action('omni','missing').click()
 await expect(modal).toContainText('icon_detect/model.onnx')
 await expect(modal).toContainText('other')
 await expect(modal).toContainText('icon_detect/LICENSE')
 await expect(modal).toContainText('The repository scan is incomplete.')
 await page.setViewportSize({width:410,height:760})
 await expect.poll(()=>profile.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
 await expect.poll(()=>modal.evaluate(el=>Math.max(el.scrollWidth-el.clientWidth,
  ...[...el.querySelectorAll('footer,footer fieldset,footer button')].map(node=>node.scrollWidth-node.clientWidth)))).toBeLessThanOrEqual(1)
 await authorize('omni',116430055)
 const installed=visionSample()
 for(const group of installed.groups){
  delete group.ticket
  for(const file of group.files)file.state='present'
 }
 await trackVision(page,expect,exact,inspect,guide,item,installed)
 await expect(action('qwen','present')).toHaveText('Open Local vision')
 await expect(action('omni','present')).toContainText('OmniVision-2')
 await exact()
 console.log('PASS profile-scoped local vision checks, explicit profile choice, approvals, live transfers, targeted returns and repair')
}

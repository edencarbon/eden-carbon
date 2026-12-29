// Follow the same controls as the user, including the drawer after zoom.
// The directory indexes view IDs in every language. No URL or state injection.
const routeName = view => view==='live' ? 'agents' : view
export async function navButton(page,view){
  if(!/^[a-z]+$/.test(view))throw new Error('Invalid view')
  const shell=page.locator('.shell.hud-shell')
  await shell.waitFor({state:'visible'})
  // setViewportSize can complete before React has committed the new rail.
  // The expanded chat intentionally uses the drawer at every width.
  await page.waitForFunction(()=>{
    const app=document.querySelector('.shell.hud-shell')
    if(!app)return false
    const overlay=innerWidth<820||!!app.querySelector('.chat-heading[data-chat-expanded=true]')
    return (app.getAttribute('data-hud-layout')==='drawer')===overlay
  })
  const control='button[data-view="'+view+'"]'
  const directory=page.locator('dialog[open] .hud-directory')
  if(!await directory.isVisible()){
    const menu=page.locator('dialog[open] .hud-rail')
    const drawer=(await shell.getAttribute('data-hud-layout'))==='drawer'
    if(drawer&&!await menu.isVisible())await shell.locator('[data-hud-toggle]').click()
    const rail=drawer||await menu.isVisible()?menu:shell.locator('nav.hud-rail:not([data-drawer])')
    await rail.waitFor({state:'visible'})
    const link=rail.locator(control)
    if(await link.count())return link
    await rail.locator('[data-hud-tools]').click()
  }
  await directory.locator('input').fill(view)
  const found=directory.locator('.hud-directory-results '+control)
  await found.waitFor({state:'visible'})
  return found
}
export async function navigateTo(page,view){
  await (await navButton(page,view)).click()
  await page.locator('.shell.hud-shell.view-'+routeName(view)).waitFor({state:'visible'})
}

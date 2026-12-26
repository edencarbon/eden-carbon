import {exercise} from './app.mjs'
await exercise(async({size,shot,page,click,tab})=>{
 await size(1600,1000)
 await shot('welcome')
 console.log((await page.locator('dialog').innerText()).slice(0,180))
 await click('Salta per ora')
 await shot('home')
 await tab('nodes')
 await page.locator('.block').first().waitFor()
 await shot('nodes')
 await click('Verifica',page.locator('.nodebar'))
 await page.getByText('Collegamenti validi').first().waitFor()
 console.log(await page.locator('.flowfoot').innerText())
})

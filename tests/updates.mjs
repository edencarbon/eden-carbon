import {exercise,data} from './app.mjs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
assert.ok(process.argv.includes('--fresh'))
await exercise(async({page,btn,click,tab,shot})=>{
 await click('Salta per ora');await tab('settings')
 await click('Aggiornamenti')
 const auto=page.getByRole('checkbox',{name:'Controlla all’avvio',exact:true})
 assert.ok(!await auto.isChecked())
 await click('Controlla adesso')
 const versions=page.locator('[data-updates] .rows')
 await versions.locator('[data-published-version]').filter({hasText:/^(?:Nessuna versione pubblicata|Nessun Setup verificabile|(?:Anteprima|Stabile) · v\d+\.\d+\.\d+)$/}).waitFor({timeout:18000})
 await versions.locator('[data-checked-at] time').waitFor({timeout:18000})
 await page.locator('[data-updates]').getByText('Da verificare',{exact:true}).first().waitFor({state:'hidden',timeout:18000})
 assert.equal(await page.locator('[data-updates] [role=alert]').count(),0)
 await shot('updates')
 await auto.click();await click('Indietro',page.locator('dialog[open]'))
 assert.ok(!await auto.isChecked())
 await auto.click();await click('Attiva',page.locator('dialog[open]'))
 await page.locator('[data-updates] input:checked').waitFor()
 console.log('Official release list reachable. Opt-in respected.')
})
// Exercise the notification and skip action with a newer version in this isolated profile only.
execFileSync('py.exe',['-3.13','-B','-c',String.raw`
import sys,sqlite3,pathlib,json,time,re
p=pathlib.Path(sys.argv[1]).resolve(strict=True)
assert p.parent.name=='Dati' and p.parent.parent.name==pathlib.Path('.local/qa/profile.id').read_text('ascii').strip()
assert re.fullmatch('[a-f0-9]{32}',p.parent.parent.name)
with sqlite3.connect(p) as c:
 assert c.execute("SELECT value FROM settings WHERE key='updateAuto'").fetchone()[0]=='true'
 release={'version':'90.1.0','tag':'v90.1.0','preview':True,'date':'2024-06-07T08:09:10Z',
          'notes':'QA fixture <b>safe text</b>',
          'installer':{'name':'EDEN-Carbon-Setup-90.1.0-x64.exe','size':3,'sha256':'a'*64}}
 c.execute("UPDATE settings SET value=? WHERE key='updateCache'",(json.dumps({'release':release,'checked':int(time.time()*1000)}),))
`,join(data,'carbon.sqlite')],{windowsHide:true})
await exercise(async({page,btn,click,tab,shot})=>{
 await page.locator('.update-notice').waitFor()
 await click('Dettagli',page.locator('.update-notice'))
 assert.ok(await page.locator('.release-text').innerText().then(x=>x.includes('<b>safe text</b>')))
 assert.equal(await page.locator('.release-text b').count(),0)
 await page.getByText(/Anteprima senza firma digitale.*SHA-256/).waitFor()
 assert.equal(await page.locator('[data-published-at] time').getAttribute('datetime'),'2024-06-07T08:09:10.000Z')
 await tab('home')
 await click('Nascondi questo aggiornamento')
 await page.locator('.update-notice').waitFor({state:'detached'})
 console.log('Fixture version notice displays plain text only. Dismissed.')
})
await exercise(async({page,tab,click})=>{
 await delay(500)
 assert.equal(await page.locator('.update-notice').count(),0)
 await tab('settings');await click('Dati e privacy')
 await page.getByRole('checkbox',{name:'Solo locale',exact:true}).click()
 await page.locator('.prefsbody input:checked').first().waitFor()
 await click('Aggiornamenti')
 assert.ok(await page.getByRole('button',{name:'Controlla adesso'}).isDisabled())
 console.log('Version dismissal persisted. Offline prevents checking.')
})

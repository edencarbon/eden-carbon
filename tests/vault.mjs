import { exercise, qa } from './app.mjs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
assert.ok(process.argv.includes('--fresh'))
const folder = join(qa, 'vault-' + randomUUID())
const destination = join(qa, 'vault-outputs-' + randomUUID())
mkdirSync(destination)
for (const name of ['Scienze', 'Storia', 'Media', '.obsidian/plugins'])
  mkdirSync(join(folder, name), { recursive: true })
const files = {
  'Scienze/Fisica.md': 'Primo esperimento. [[Storia/Fisica#Inicio|precedente]]\n\n![schema](../Media/schema.png)',
  'Storia/Fisica.md': '## Inicio\nDalla mostra di Milano',
  'Città.md': 'Vedi [[Fisica]] e [origini](Storia/Fisica.md).',
  'Media/schema.png': Buffer.from('89504e470d0a1a0a0000000049454e44', 'hex'),
  'Media/note.txt': 'File di prova',
  'Prova.canvas': JSON.stringify({
    nodes: [{ id: 'one', type: 'file', file: 'Storia/Fisica.md', x: 0, y: 0, width: 280, height: 170 }],
  }),
  'malformed.canvas': 'invalid',
  '.obsidian/plugins/file.md': 'Non leggere',
  'script.js': 'Non eseguire',
}
for (const [path, body] of Object.entries(files)) writeFileSync(join(folder, path), body)
const title = 'Scienze e storia'
await exercise(async ({ page, tab, click, size, shot, fileDialog }) => {
  await click('Salta per ora')
  await tab('library')
  const box = page.locator('dialog[open]')
  const choose = async () => {
    await box.getByRole('button', { name: /^Importa cartella/ }).click()
    console.log(fileDialog('vault', folder))
    await box.getByLabel('Nome del nuovo progetto').fill(title)
    assert.deepEqual(await box.locator('.vault-summary strong').allTextContents(), ['3', '1', '2', '3'])
  }
  await click('Cartelle')
  await choose()
  await box.locator('summary').first().click()
  await box.getByText('Fisica · 2').waitFor()
  await shot('vault-review')
  await size(390, 760)
  assert.ok(await box.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
  await size(1480, 950)
  await click('Crea copia', box)
  await box.getByRole('button', { name: 'Annulla importazione' }).waitFor()
  await click('Annulla importazione', box)
  await click('Sposta nel cestino', box)
  await box.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.notelist .listrow').count(), 0)
  await click('Cartelle')
  await choose()
  await click('Crea copia', box)
  await box.getByText('Nome già in uso in questo spazio', { exact: true }).waitFor()
  await box.getByLabel('Nome del nuovo progetto').fill(title + ' 2')
  await click('Crea copia', box)
  await click('Apri Canvas', box)
  await page.locator('.cv-file').getByText('Fisica · 2', { exact: true }).waitFor()
  await page.locator('.cv-file').click()
  await click('Apri nota')
  await page.locator('.cm-content').getByText('Dalla mostra di Milano').waitFor()
  await click('Cartelle')
  await box.getByRole('button', { name: /^Esporta cartella/ }).click()
  await click('Scegli destinazione', box)
  console.log(fileDialog('vault-out', destination))
  await box.getByText('Cartella esportata', { exact: true }).waitFor()
  await click('Fine', box)
  const [out] = readdirSync(destination)
  const copied = join(destination, out)
  assert.deepEqual(readFileSync(join(copied, 'Allegati/schema.png')), files['Media/schema.png'])
  assert.match(readFileSync(join(copied, 'Fisica · 1.md'), 'utf8'), /\[\[Fisica · 2#Inicio\|precedente\]\]/)
  assert.equal(JSON.parse(readFileSync(join(copied, 'Prova.canvas'), 'utf8')).nodes[0].file, 'Fisica · 2.md')
  for (const [path, body] of Object.entries(files))
    assert.deepEqual(readFileSync(join(folder, path)), Buffer.from(body))
  console.log('Native folder dialogs, report, collision, rollback, Canvas and attachments verified')
})
await exercise(async ({ page, tab, click }) => {
  await tab('library')
  await click('Cartelle')
  await click('Resoconto importazione')
  assert.deepEqual(await page.locator('.vault-summary strong').allTextContents(), ['3', '1', '2', '3'])
  await click('Apri Biblioteca')
  await page.locator('.notelist .listrow').last().waitFor()
  assert.equal(await page.locator('.notelist .listrow').count(), 3)
  console.log('Import details, copied notes and project restored after app restart')
})

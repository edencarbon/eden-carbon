// Playwright helper only. The caller supplies its own isolated fixture page.
// Never submit a receipt or trigger an inference, service, tool or note write.
import assert from 'node:assert/strict'

export async function reviewDraft(page, source, expected) {
  const button = page.locator('[data-toolbridge="' + source + '"]')
  await button.click()
  const modal = page.getByRole('dialog', { name: 'Apri come bozza', exact: true })
  const action = name => modal.getByRole('button', { name, exact: true })
  const field = modal.getByLabel('Testo modificabile', { exact: true })
  await field.waitFor()
  const original = await field.inputValue()
  if (expected instanceof RegExp) assert.match(original, expected)
  else assert.equal(original.trim(), expected.trim())
  assert.equal(await modal.locator('img,iframe,a[href],script').count(), 0)
  const consent = modal.getByRole('checkbox')
  assert.equal(await consent.isChecked(), false)
  assert.equal(await action('Apri bozza').isDisabled(), true)
  await field.fill('Riassumi il risultato di prova.')
  await consent.check()
  assert.equal(await action('Apri bozza').isEnabled(), true)
  await action('Automazioni').click()
  assert.equal(await action('Automazioni').getAttribute('aria-pressed'), 'true')
  assert.equal(await consent.isChecked(), false)
  assert.equal(await action('Apri bozza').isDisabled(), true)
  await consent.check()
  assert.equal(await action('Apri bozza').isEnabled(), true)
  await field.fill('Controlla i punti principali.')
  assert.equal(await consent.isChecked(), false)
  assert.equal(await action('Apri bozza').isDisabled(), true)
  await action('Annulla').click()
  await modal.waitFor({ state: 'hidden' })
  await button.waitFor()
}

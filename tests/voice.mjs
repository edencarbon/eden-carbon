// No test in this file may request a physical microphone or play audio.
// node tests/voice.mjs --unit
// node tests/voice.mjs --fresh (instrumented QA app, local approved package folder)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { VoiceGate, speechChunks, binary, encode, pcmFromWave } from '../src/voice/signal.ts'

function units() {
  const gate = new VoiceGate()
  const frame = new Int16Array(800)
  for (let i = 0; i < 30; i++) assert.equal(gate.update(frame).silence, false)
  for (let i = 0; i < 5; i++) gate.update(new Int16Array(800).fill(4000))
  for (let i = 0; i < 25; i++) assert.equal(gate.update(frame).silence, false)
  assert.equal(gate.update(frame).silence, true)
  const max = new VoiceGate()
  for (let i = 0; i < 599; i++) assert.equal(max.update(frame).full, false)
  assert.equal(max.update(frame).full, true)
  const text = 'Hello. ' + 'ciao mondo! '.repeat(500) + '🧪'.repeat(250)
  const parts = speechChunks(text)
  assert.ok(parts.every((s) => Array.from(s).length <= 220 && !s.includes('\ufffd')))
  assert.equal(parts.join('').replace(/\s/g, ''), text.replace(/\s/g, ''))
  assert.throws(() => speechChunks('a'.repeat(16001)))
  assert.throws(() => speechChunks('\0'))
  const raw = new Uint8Array(100000).map((_, i) => i & 255)
  assert.deepEqual(binary(encode(raw)), raw)
  assert.throws(() => pcmFromWave(encode(raw)))
  let worklet
  class MockProcessor {
    frames = []
    port = { postMessage: (s) => this.frames.push(s.slice()) }
  }
  runInNewContext(readFileSync(new URL('../src/voice/pcm-worklet.js', import.meta.url), 'utf8'), {
    AudioWorkletProcessor: MockProcessor,
    Int16Array,
    registerProcessor: (name, type) => {
      assert.equal(name, 'eden-voice-capture')
      worklet = new type()
    },
  })
  const samples = new Float32Array(400)
  samples.set([-2, -1, 0.5, 1, 2])
  worklet.process([[samples]])
  assert.equal(worklet.frames.length, 0)
  worklet.process([[samples]])
  assert.equal(worklet.frames.length, 1)
  assert.deepEqual([...worklet.frames[0].slice(0, 5)], [-32768, -32768, 16384, 32767, 32767])
  console.log('Voice PCM, activity detection, duration, waveform checks and speech segmentation passed')
}
async function native() {
  if (!process.argv.includes('--fresh')) throw Error('Use an isolated --fresh profile or --unit')
  const { exercise } = await import('./app.mjs')
  await exercise(async ({ page, size, shot, btn, click, tab, packages }) => {
    await size(1600, 1000)
    await click('Salta per ora')
    await tab('components')
    const group = page.locator('[data-group="whisper"]')
    await click('Importa cartella', group)
    packages()
    await group.getByText('File verificati').waitFor({ timeout: 30000 })
    // Block capture and playback before opening the voice view. Even an unintended
    // request would be counted and rejected, never forwarded to an actual device.
    await page.evaluate(() => {
      window.__voiceQA = { capture: 0, playback: 0 }
      const deny = async () => {
        window.__voiceQA.capture++
        throw new DOMException('Denied', 'NotAllowedError')
      }
      if (!navigator.mediaDevices) throw Error('WebView2 MediaDevices API absent')
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: deny, configurable: true })
      Object.defineProperty(HTMLMediaElement.prototype, 'play', {
        value: async () => {
          window.__voiceQA.playback++
          throw Error('Unexpected playback')
        },
        configurable: true,
      })
    })
    await tab('voice')
    const box = page.locator('.voice-desk')
    const launch = btn('Autorizza sessione', box)
    await box.getByLabel('Motore di dettatura').waitFor()
    assert.equal(await launch.isEnabled(), false)
    assert.equal(await btn('Avvia dettatura', box).count(), 0)
    await box.getByLabel('Motore di dettatura').selectOption('whisper')
    await box.getByLabel('Lingua della dettatura').selectOption('it')
    const choices = box.getByLabel('Voce di lettura')
    const option = await choices
      .locator('option')
      .filter({ hasText: 'Italiano' })
      .first()
      .getAttribute('value')
    assert.ok(option)
    await choices.selectOption(option)
    await box.getByRole('checkbox', { name: /Riconoscimento audio locale/ }).check()
    await box.getByRole('checkbox', { name: /Lettura a voce alta/ }).check()
    await launch.click()
    await btn('Avvia dettatura', box).waitFor()
    await click('Prova senza microfono', box)
    const result = box.locator('[data-voice-test]')
    await result.waitFor({ timeout: 60000 })
    assert.match(await result.locator('span').last().innerText(), /prova/i)
    assert.deepEqual(await page.evaluate(() => window.__voiceQA), { capture: 0, playback: 0 })
    assert.equal(await box.getByLabel('Testo da rivedere').inputValue(), '')
    assert.equal(await btn('Invia alla chat locale', box).isEnabled(), false)
    for (const [w, h] of [
      [360, 760],
      [770, 680],
      [1600, 1000],
      [2560, 1440],
    ]) {
      await size(w, h)
      assert.ok(await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'voice overflow at ' + w)
      if (w === 360 || w === 1600) await shot('voice-' + w)
    }
    await click('Avvia dettatura', box)
    await box
      .getByRole('alert')
      .filter({ hasText: /Microfono negato/ })
      .waitFor()
    assert.deepEqual(await page.evaluate(() => window.__voiceQA), { capture: 1, playback: 0 })
    await box.getByLabel('Testo da rivedere').fill('Ephemeral input')
    await click('Revoca sessione')
    await launch.waitFor()
    assert.equal(await launch.isEnabled(), false)
    assert.equal(await result.count(), 0)
    assert.equal(await box.locator('textarea').count(), 0)
    await box.getByRole('checkbox', { name: /Lettura a voce alta/ }).check()
    await launch.click()
    await btn('Leggi testo', box).waitFor()
    assert.equal(await btn('Avvia dettatura', box).count(), 0)
    assert.equal(await box.getByLabel('Testo da rivedere').inputValue(), '')
    await tab('home')
    await tab('voice')
    await launch.waitFor()
    assert.equal(await launch.isEnabled(), false)
    assert.deepEqual(await page.evaluate(() => window.__voiceQA), { capture: 1, playback: 0 })
  })
  console.log('Local voice consent, synthetic Whisper route, denied device and revocation passed')
}
units()
if (!process.argv.includes('--unit')) await native()

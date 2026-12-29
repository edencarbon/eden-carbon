// No test in this file may request a physical microphone or play audio.
// node tests/voice.mjs --unit
// node tests/voice.mjs --fresh (instrumented QA app, local approved package folder)
import assert from 'node:assert/strict'
import { voiceReading } from './voice-reading.mjs'
import { readingPages } from '../src/voice/readingPages.ts'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { VoiceGate, hasSpeechText, speechChunks, binary, encode, pcmFromWave } from '../src/voice/signal.ts'

function units() {
  assert.deepEqual(readingPages(' \n\t  '), [])
  assert.deepEqual(readingPages('  Read\n\n this   reply.  '), ['Read this reply.'])
  const paragraph = 'Very long text. '.repeat(421).trim()
  const pages = readingPages(paragraph)
  assert.equal(pages.length, 2)
  assert.equal(pages.join(' '), paragraph)
  assert.ok(pages[0].endsWith('.'))
  const continuous = '😀'.repeat(14555)
  const long = readingPages(continuous)
  assert.equal(long.join(''), continuous)
  assert.deepEqual(long.map(page => [...page].length), [6000, 6000, 2555])
  assert.ok(long.every(page => speechChunks(page).length > 0 && !page.includes('�')))
  const gate = new VoiceGate()
  const frame = new Int16Array(800)
  for (let i = 0; i < 30; i++) assert.equal(gate.update(frame).silence, false)
  assert.equal(gate.hasDictation, false)
  const short = new VoiceGate()
  short.update(new Int16Array(800).fill(2000))
  assert.equal(short.hasDictation, false)
  short.update(new Int16Array(800).fill(2000))
  assert.equal(short.hasDictation, true)
  assert.equal(short.hasSpeech, false)
  // Two or three voiced packets can make a short word. The 1.3 s pause
  // must finish an explicit draft, but never authorize a call submission.
  for (const voiced of [1, 2, 3, 4]) {
    for (const isCall of [true, false]) {
      const sample = new VoiceGate()
      for (let i = 0; i < voiced; i++) sample.update(new Int16Array(800).fill(2000), isCall)
      for (let i = 0; i < 25; i++) assert.equal(sample.update(frame, isCall).silence, false)
      assert.equal(sample.update(frame, isCall).silence, voiced >= (isCall ? 4 : 2))
    }
  }
  for (let i = 0; i < 5; i++) gate.update(new Int16Array(800).fill(4000))
  for (let i = 0; i < 25; i++) assert.equal(gate.update(frame).silence, false)
  assert.equal(gate.update(frame).silence, true)
  const max = new VoiceGate()
  for (let i = 0; i < 599; i++) assert.equal(max.update(frame).full, false)
  assert.equal(max.update(frame).full, true)
  assert.equal(max.hasDictation, false)
  const quietRoom = new VoiceGate()
  for (let i = 0; i < 600; i++) quietRoom.update(new Int16Array(800).fill(i === 150 ? 1600 : 100))
  assert.equal(quietRoom.hasDictation, false)
  assert.equal(quietRoom.hasSpeech, false)
  const text = 'Hello. ' + 'ciao mondo! '.repeat(500) + '🧪'.repeat(250)
  const parts = speechChunks(text)
  assert.ok(parts.every((s) => Array.from(s).length <= 220 && !s.includes('\ufffd')))
  assert.equal(parts.join('').replace(/\s/g, ''), text.replace(/\s/g, ''))
  assert.throws(() => speechChunks('a'.repeat(16001)))
  assert.throws(() => speechChunks('\0'))
  const reader = 'kokoro:fixture'
  for (const symbols of ['👍', '…', '★ + ──', '👩‍🔬', '!', '🇮🇹']) {
    assert.equal(hasSpeechText(symbols), false)
    assert.throws(() => speechChunks(symbols, reader), /non contiene testo da leggere/)
    assert.deepEqual(speechChunks(symbols, 'windows'), [symbols])
  }
  for (const phrase of ['0', 'È', '事', '١٢', '🧪 H₂O.', 'Ctrl+K', 'A-01', 'C++', 'x += 2', 'OK 👍']) {
    assert.equal(hasSpeechText(phrase), true)
    assert.deepEqual(speechChunks(phrase, reader), [phrase])
  }
  const symbols = '…'.repeat(220), lead = 'A'.repeat(220)
  assert.deepEqual(speechChunks(symbols + lead + symbols + 'Fine.' + symbols, reader),
    [lead, 'Fine.' + '…'.repeat(215)])
  const ending = 'Read this complete sentence before the trailing symbols. It should reach the end.'
  assert.deepEqual(speechChunks(ending + ' ' + symbols, reader), [ending])
  assert.throws(() => speechChunks('a\0' + symbols, reader), /più breve/)
  assert.throws(() => speechChunks('…'.repeat(16001), reader), /più breve/)
  const raw = new Uint8Array(100000).map((_, i) => i & 255)
  assert.deepEqual(binary(encode(raw)), raw)
  assert.throws(() => pcmFromWave(encode(raw)))
  const speechWave = (hz) => {
    const source = Buffer.alloc(44 + hz * 2)
    source.write('RIFF', 0)
    source.writeUInt32LE(source.length - 8, 4)
    source.write('WAVEfmt ', 8)
    source.writeUInt32LE(16, 16)
    source.writeUInt16LE(1, 20)
    source.writeUInt16LE(1, 22)
    source.writeUInt32LE(hz, 24)
    source.writeUInt32LE(hz * 2, 28)
    source.writeUInt16LE(2, 32)
    source.writeUInt16LE(16, 34)
    source.write('data', 36)
    source.writeUInt32LE(source.length - 44, 40)
    for (let p = 44; p < source.length; p += 2) source.writeInt16LE(-1277, p)
    return source
  }
  for (const rate of [16000, 24000]) {
    const wav = speechWave(rate)
    const converted = Buffer.from(pcmFromWave(wav.toString('base64')))
    assert.equal(converted.length, 32000)
    assert.equal(converted.readInt16LE(0), -1277)
    assert.equal(converted.readInt16LE(31998), -1277)
    wav.writeUInt16LE(2, 22)
    assert.throws(() => pcmFromWave(wav.toString('base64')))
  }
  assert.throws(() => pcmFromWave(speechWave(44100).toString('base64')))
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
    await page.locator('button.pkg-line[data-group="whisper"]').click()
    const group = page.locator('.pkg-focus article[data-group="whisper"]')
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
await voiceReading()
if (!process.argv.includes('--unit')) await native()

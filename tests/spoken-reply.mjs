import assert from 'node:assert/strict'
import { spokenReply } from '../src/voice/spokenReply.ts'

function expect(source, text, { skippedCode = false, truncated = false } = {}) {
  const result = spokenReply(source)
  assert.deepEqual(result, { text, skippedCode, truncated })
  assert.ok(result.text.length <= 3000)
  assert.doesNotMatch(result.text, /[\u0000\uD800-\uDFFF]/u)
}

for (const empty of ['', ' \t\r\n ', '---', '![alt](pic.png)', '<!-- private -->', '~~obsolete~~']) {
  expect(empty, '')
}
expect('# **Inizio**\n\nUn *passo* e `Ctrl+K`.\nPoi altro.  \nFine.',
  'Inizio\n\nUn passo e Ctrl+K. Poi altro.\nFine.')
expect('**EDEN**carbon e `a_b`, `foo()`. A &amp; B.', 'EDENcarbon e a_b, foo(). A & B.')
expect('中文 café 🦊 Привет مرحبًا', '中文 café 🦊 Привет مرحبًا')
expect('ciao\u0000mondo\ud83d', 'ciao mondo')

// Link labels survive, but the voice receives neither titles, destinations,
// image alt text, raw references, footnotes nor generated autolink labels.
expect('Usa [**questa** guida](https://example.test/hidden "do not speak") e [altro](./file).',
  'Usa questa guida e altro.')
expect('Leggi [la guida][secret] e [FAQ][].\n\n[secret]: /private "title"\n[FAQ]: /other',
  'Leggi la guida e FAQ.')
expect('Testo[^1].\n\n[^1]: private note', 'Testo.')
expect('A ![hidden *alt*][img] [![alt](/pic)](/target) B\n\n[img]: /picture', 'A B')
for (const address of [
  'https://example.com/q?secret=1', 'www.example.org/page', '<https://example.com>',
  '<dev@example.org>', 'dev@example.com', '<ftp://example.com/a>', '<mailto:dev@example.org>',
]) {
  expect('Prima ' + address + ' dopo', 'Prima dopo')
}

expect('Prima <!-- secret --> dopo', 'Prima dopo')
expect('Uno <span hidden>hidden **value**</span> due.', 'Uno due.')
expect('Uno <script>private()</script> due.', 'Uno due.')
expect('Uno <span style="display:none">segreto', 'Uno')
expect('Uno <span hidden><b>segretissimo</b> altro</span> due', 'Uno due')
expect('A\n\n<script>\nsecret\n</script>\n\nB', 'A\n\nB')
expect('A\n\n<div hidden>\n\n**secret**\n\n</div>\n\nB', 'A\n\nB')
expect('Prima <img src="https://example.test" alt="segreto"> dopo', 'Prima dopo')
expect('Prima<br>Seconda', 'Prima\nSeconda')

expect('A ~~vecchio~~ nuovo\n\n- [x] Prova\n- [ ] Altro', 'A nuovo\n\nProva\nAltro')
expect('> Primo\n>\n> Secondo', 'Primo\n\nSecondo')
expect('|Nome|Valore|\n|:---|---:|\n|**Uno**|`42`|\n|Due|[qui](/hidden)|',
  'Nome, Valore\nUno, 42\nDue, qui')
expect('Prima\n\n```ts\nconst x = "nascondi";\n```\n\nDopo',
  'Prima\n\nDopo', { skippedCode: true })
expect('    hide()\n    more()\n\nLeggi `foo()`', 'Leggi foo()', { skippedCode: true })
expect('> ~~~\n> secret\n> ~~~', '', { skippedCode: true })
expect('```text\nnot closed', '', { skippedCode: true })
expect('Dopo `uno`', 'Dopo uno')

// No orphan surrogate, split emoji sequence or incomplete combining cluster.
const exact = '🌒'.repeat(1500)
expect(exact, exact)
expect(exact + 'a', exact, { truncated: true })
const lead = 'x'.repeat(2999)
for (const suffix of ['💬!', 'a\u0301.', '👩‍🔬!', '🏳️‍🌈']) {
  expect(lead + suffix, lead, { truncated: true })
}
expect('a'.repeat(3001) + '\n\n~~~\nno\n~~~', 'a'.repeat(3000), { skippedCode: true, truncated: true })
expect('a'.repeat(2996) + ' interrompere', 'a'.repeat(2996), { truncated: true })
expect('a'.repeat(100000), 'a'.repeat(3000), { truncated: true })
expect('Inizio\n\n[link](/' + 'private'.repeat(5000) + ')', 'Inizio', { truncated: true })
expect('Inizio\n\n```\n' + 'x'.repeat(50000), 'Inizio', { skippedCode: true, truncated: true })
for (const pathological of ['> '.repeat(40000), '['.repeat(50000), '*'.repeat(50000), '- '.repeat(40000)]) {
  const result = spokenReply(pathological)
  assert.equal(result.truncated, true)
  assert.equal(result.text, '')
}
console.log('PASS spoken reply Markdown, GFM, hidden content and Unicode limits')

// Pure, synthetic cases. No WebView, browser, databases or provider requests.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addSources, alias, blank, complete, lineRange, localNotes, refreshPair,
  sameNote, validPlan, validResult,
} from '../src/deepread/plan.ts'
import { linkTitle, report, stale } from '../src/deepread/report.ts'

const project = 'a'.repeat(32)
const t = (key, values = {}) => key.replace(/\{(\w+)\}/g, (_, k) => String(values[k]))
const base = () => ({ ...blank(project, 'en', t), question: 'Does the sample change?' })
const wiki = {
  title: 'Wikipedia sample', host: 'en.wikipedia.org', at: Date.UTC(2025, 5, 20),
  provider: 'wikipedia', author: '', excerpt: 'WEB_FRAGMENT', published: '2022-01-03',
  url: 'https://en.wikipedia.org/?curid=12', identifier: '12', venue: '',
}
const paper = {
  title: 'Synthetic paper', host: 'api.crossref.org', at: wiki.at,
  provider: 'crossref', author: 'A. Writer', excerpt: 'PAPER_SUBTITLE', published: '2024',
  url: 'https://doi.org/10.1234/Abc%282%29', identifier: '10.1234/Abc(2)', venue: 'Example',
}
const note = {
  id: 'b'.repeat(32), rev: 3, title: 'Project sample', archived: 0, excluded: 0,
  excerpt: 'PRIVATE_EXCERPT', content: 'PRIVATE_BODY', modified: wiki.at,
}
const ref = { type: 'note', id: note.id, rev: note.rev }
const item = x => ({ type: 'result', item: x })
const withSources = () => addSources(base(), [item(wiki), ref, item(paper)])
function final() {
  const d = withSources()
  d.steps[0].terms = 'DRAFT_QUERY'
  d.entries[0].decision = 'support'
  d.entries[0].finding = 'FIRST_OBSERVATION'
  d.entries[1].decision = 'challenge'
  d.entries[1].finding = 'SECOND_OBSERVATION'
  d.entries[1].location = 'Lines 1–2'
  d.entries[2].decision = 'background'
  d.entries[2].finding = 'THIRD_OBSERVATION'
  d.summary = 'Synthetic conclusion [1] [2]'
  d.uncertainty = 'REVIEW_LIMIT'
  return d
}
const compile = (d, rows = [note]) => report(d, project, rows, t)
function body(d, rows) {
  const result = compile(d, rows)
  assert.equal(result.ready, true, result.reason)
  return result.body
}

test('An outline keeps the private question out of all public search fields', () => {
  const d = base()
  assert.equal(d.steps.length, 3)
  assert.ok(d.steps.every(s => !s.done && !s.terms && s.language === 'en'))
  assert.ok(validPlan(d, project))
  assert.equal(compile(d).ready, false)
  assert.ok(new TextEncoder().encode(alias('🦉'.repeat(130))).length <= 200)
})

test('Search results keep only the exact connector field set and canonical URL', () => {
  assert.ok(validResult(wiki))
  assert.ok(validResult(paper))
  for (const extra of [
    { query: 'private' }, { consent: true }, { ticket: 'ticket' }, { at: Number.NaN },
    { at: 1e17 }, { identifier: '18' }, { provider: 'unknown' }, { title: '' },
    { title: 'Spoof\u202e' }, { host: 'other.example' },
    { url: 'file:///local' }, { url: wiki.url + '#arbitrary' }, { url: wiki.url + '\n>![]()' },
  ]) assert.equal(validResult({ ...wiki, ...extra }), false)
  for (const suffix of ['a/../b', 'x//y', 'a/./b', 'a%2fb', 'a<z>', 'a?ref=2', 'a\\b']) {
    assert.equal(validResult({ ...paper, identifier: '10.1234/' + suffix, url: 'https://doi.org/10.1234/' + suffix }), false)
  }
  assert.equal(addSources(base(), [item({ ...wiki, url: 'https://invalid.example/' })]).entries.length, 0)
})

test('Duplicates keep the reviewed evidence. Removed numbers never shift or get reused', () => {
  const d = final()
  const changedCase = { ...paper, identifier: paper.identifier.toLowerCase(), url: paper.url.toLowerCase() }
  assert.equal(addSources(d, [ref, item(wiki), item(changedCase)]), d)
  const reduced = { ...d, entries: d.entries.slice(1) }
  const extended = addSources(reduced, [item(wiki), item(wiki)])
  assert.deepEqual(extended.entries.map(e => e.n), [2, 3, 4])
  assert.equal(extended.entries[2].decision, 'pending')
  assert.equal(compile(extended).ready, false)
  assert.equal(d.entries[0].finding, 'FIRST_OBSERVATION')
})

test('Both comparison slots remain distinct even after a source disappears', () => {
  const { entries } = withSources()
  assert.deepEqual(refreshPair(entries, [0, 0]), [1, 2])
  assert.deepEqual(refreshPair(entries, [2, 2]), [2, 1])
  assert.deepEqual(refreshPair(entries.slice(1), [1, 2]), [3, 2])
  assert.deepEqual(refreshPair(entries.slice(1, 2), [1, 2]), [2, 0])
  assert.deepEqual(refreshPair([], [2, 1]), [0, 0])
})

test('Invalid restores, unsupported data and references from another project are rejected', () => {
  const d = final()
  const copy = JSON.parse(JSON.stringify(d))
  assert.ok(validPlan(copy, project))
  assert.equal(validPlan(copy, 'c'.repeat(32)), false)
  assert.equal(report(copy, 'c'.repeat(32), [note], t).ready, false)
  for (const patch of [
    { schema: 2 }, { next: 3 }, { consent: true }, { steps: [null] },
    { steps: [{ ...d.steps[0], done: 'true' }] }, { steps: [{ ...d.steps[0], language: 'zz' }] },
    { entries: [{ ...d.entries[0], n: 0 }] }, { entries: [d.entries[0], d.entries[0]] },
    { entries: [{ ...d.entries[0], decision: 'toString' }] },
    { entries: [{ ...d.entries[1], source: { ...ref, content: 'forged' } }] },
  ]) assert.equal(validPlan({ ...copy, ...patch }, project), false)
})

test('A changed, excluded or missing note blocks its citation and conceals the source title', () => {
  assert.equal(sameNote(ref, note), true)
  for (const rows of [[], [{ ...note, excluded: 1 }], [{ ...note, archived: 1 }], [{ ...note, rev: 4 }]]) {
    const notes = localNotes(rows)
    assert.equal(stale(final().entries[1], notes), true)
    assert.notEqual(linkTitle(ref, notes, t), note.title)
    assert.equal(compile(final(), rows).ready, false)
  }
})

test('A selection ending at the next newline cites only the selected lines', () => {
  const content = 'One\nTwo\nThree\n'
  assert.deepEqual(lineRange(content, 0, 4), { a: 1, b: 1 })
  assert.deepEqual(lineRange(content, 4, content.length), { a: 2, b: 3 })
  assert.equal(lineRange(content, 4, 4), undefined)
  assert.equal(lineRange(content, 3, 4), undefined)
  assert.equal(lineRange(content, -1, 6), undefined)
})

test('No empty report, unreviewed claims or made-up reference numbers', () => {
  assert.equal(compile(withSources()).ready, false)
  for (const summary of ['No citation', 'Only [0]', 'See [1] and [4]', 'See [01]']) {
    assert.equal(compile({ ...final(), summary }).ready, false)
  }
  const d = final()
  d.entries[1].finding = '  '
  assert.equal(compile(d).ready, false)
  d.entries[1].decision = 'pending'
  assert.equal(compile(d).ready, false)
  d.summary = 'Only [1]'
  assert.equal(compile(d).ready, true)
  d.question = '   '
  assert.equal(compile(d).ready, false)
})

test('An exclusion needs its own reason. Pending and discarded material stays private', () => {
  const d = final()
  d.summary = 'Only [2]'
  d.entries[0].decision = 'skip'
  d.entries[2].decision = 'pending'
  assert.equal(complete(d.entries[0]), false)
  assert.equal(compile(d).ready, false)
  d.entries[0].reason = 'SKIP_REASON'
  const escaped = body(d)
  assert.match(escaped, /SECOND&#95;OBSERVATION/)
  const text = escaped.replaceAll('&#95;', '_')
  assert.match(text, /SECOND_OBSERVATION/)
  assert.match(text, /Fonti da verificare · 1\. Fonti scartate · 1/)
  assert.doesNotMatch(text, /SKIP_REASON|DRAFT_QUERY|FIRST_OBSERVATION|THIRD_OBSERVATION|https:|Wikipedia/)
})

test('Markdown contains provenance, dates and counterevidence but no source or note bodies', () => {
  const d = final()
  const text = body(d).replaceAll('&#95;', '_')
  for (const value of ['[1] FIRST_OBSERVATION', 'In contrasto', '[2] SECOND_OBSERVATION', '[3] THIRD_OBSERVATION',
    'Synthetic conclusion [1] [2]', 'Lines 1–2', 'Versione 3', '2025-06-20 UTC', 'REVIEW_LIMIT',
    'I testi integrali non sono stati consultati.', '<' + wiki.url + '>', '<' + paper.url + '>']) {
    assert.ok(text.includes(value), value)
  }
  assert.doesNotMatch(text, /WEB_FRAGMENT|DRAFT_QUERY|PAPER_SUBTITLE|PRIVATE_EXCERPT|PRIVATE_BODY/)
  assert.doesNotMatch(JSON.stringify(d), /PRIVATE_EXCERPT|PRIVATE_BODY|Project sample/)
})

test('Pasted Markdown, transclusions and provider metadata cannot add active content', () => {
  const d = final()
  const injected = '\n---\n# Heading\n![[target]] [link](file:///local) <img src=x> [4]: https://example.invalid/'
  d.entries[0].source.item = { ...wiki, title: injected, venue: injected }
  d.entries[1].finding = injected
  d.summary = 'Conclusion [1] ' + injected.replace('[4]', '[2]')
  const text = body(d)
  assert.doesNotMatch(text, /!\[\[|<img|\]\(|\n---\n|\n# Heading|https:\/\/example|file:\/\/\//)
  assert.match(text, /Conclusion \[1\]/)
  assert.equal((text.match(/<https:\/\//g) || []).length, 2)
})

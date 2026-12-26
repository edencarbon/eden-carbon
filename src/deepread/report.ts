import { author, labels, names } from '../research/sources.ts'
import { complete, decisions, localNotes, sameNote, validPlan } from './plan.ts'
import type { Draft, Evidence, NoteSummary, Source, Translate } from './plan.ts'

/** Treat provider metadata and pasted prose as text, including in an exported
 * Markdown note. The only active links are checked DOI and Wikipedia URLs. */
function literal(value: string) {
  return value.trim().replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]+/gu, ' ')
    .replace(/[\\<>&!#|~*_[\]()`@:^$]/gu, c => '&#' + c.charCodeAt(0) + ';')
    .replace(/^(?:[-+]|\d+[.)])(?=\s)/, mark => mark.slice(0, -1) + '&#' + mark.charCodeAt(mark.length - 1) + ';')
}

export function linkTitle(s: Source, notes: Map<string, NoteSummary>, t: Translate) {
  if (s.type === 'result') return s.item.title
  const note = notes.get(s.id)
  return sameNote(s, note) ? note.title : t('Nota da rivedere')
}

export function stale(row: Evidence, notes: Map<string, NoteSummary>) {
  return row.source.type === 'note' && !sameNote(row.source, notes.get(row.source.id))
}

function reference(row: Evidence, notes: Map<string, NoteSummary>, t: Translate) {
  const ref = row.source
  const header = '### [' + row.n + '] ' + literal(linkTitle(ref, notes, t))
  const place = row.location.trim() && '- ' + t('Punto di riferimento') + ' · ' + literal(row.location)
  if (ref.type === 'note') {
    return [header, '- ' + t('Nota') + ' · ' + t('Versione') + ' ' + ref.rev, place].filter(Boolean).join('\n')
  }
  const s = ref.item
  const when = s.published
    ? t(s.provider === 'wikipedia' ? 'Ultima modifica' : 'Pubblicazione') + ' · ' + literal(s.published)
    : t('Data non indicata')
  return [
    header,
    '- ' + [names[s.provider], t(labels[s.provider]), literal(s.venue)].filter(Boolean).join(' · '),
    '- ' + literal(author(s, t) || t('Autore non indicato')) + ' · ' + when,
    '- ' + t('Rilevato il') + ' ' + new Date(s.at).toISOString().slice(0, 10) + ' UTC',
    '- <' + s.url + '>',
    place,
  ].filter(Boolean).join('\n')
}

export type Result = { ready: false; reason: string } | { ready: true; body: string }

export function report(d: Draft, project: string, local: readonly NoteSummary[], t: Translate): Result {
  const stop = (key: string): Result => ({ ready: false, reason: t(key) })
  if (!validPlan(d, project)) return stop('Bozza non valida per questo progetto.')
  if (!d.question.trim()) return stop('Scrivi la domanda prima di preparare il report.')
  const notes = localNotes(local)
  const used = d.entries.filter(e => e.decision !== 'skip' && e.decision !== 'pending')
  if (d.entries.some(e => e.decision !== 'pending' && !complete(e))) {
    return stop('Completa le osservazioni e gli eventuali motivi di esclusione.')
  }
  if (!used.length) return stop('Esamina almeno una fonte e annota che cosa hai trovato.')
  if (used.some(e => stale(e, notes))) {
    return stop('Una nota è cambiata o non è disponibile. Rimuovi il riferimento e scegli di nuovo la fonte.')
  }

  const lines: string[] = []
  function section(heading: string, paragraphs: string[]) {
    lines.push('## ' + t(heading), '', ...paragraphs, '')
  }
  section('Domanda', [literal(d.question)])
  if (d.summary.trim()) {
    const included = new Set(used.map(e => String(e.n)))
    const cited = [...d.summary.matchAll(/\[(\d+)\]/gu)]
    if (!cited.length || cited.some(c => !included.has(c[1]))) {
      return stop('Cita almeno una fonte nella conclusione e controlla che i numeri rimandino a fonti incluse.')
    }
    // Keep verified [n] tokens legible in plain text and neutralize all other markup.
    section('La mia conclusione', [literal(d.summary).replace(/&#91;(\d+)&#93;/gu, '[$1]')])
  }
  for (const decision of ['support', 'challenge', 'background'] as const) {
    const group = used.filter(row => row.decision === decision)
    if (group.length) {
      section(decisions[decision], group.map(e => '- [' + e.n + '] ' + literal(e.finding)))
    }
  }
  if (d.uncertainty.trim()) section('Limiti e dubbi', [literal(d.uncertainty)])
  const notesOnScope: string[] = []
  if (used.some(e => e.source.type === 'result')) {
    notesOnScope.push(t('Riferimenti raccolti da risultati di ricerca. I testi integrali non sono stati consultati.'))
  }
  if (!used.some(e => e.decision === 'challenge')) notesOnScope.push(t('Nessuna fonte contraria inclusa.'))
  const pending = d.entries.filter(e => e.decision === 'pending').length
  const omitted = d.entries.length - used.length - pending
  if (pending || omitted) notesOnScope.push(t('Fonti da verificare · {pending}. Fonti scartate · {omitted}.', { pending, omitted }))
  if (notesOnScope.length) section('Ambito della verifica', [notesOnScope.join(' ')])
  section('Riferimenti', used.map(e => reference(e, notes, t) + '\n'))
  const body = lines.join('\n')
  if (new TextEncoder().encode(body).length > 2_000_000) {
    return stop('Il report è troppo lungo. Riduci il testo o dividi la ricerca.')
  }
  return { ready: true, body }
}

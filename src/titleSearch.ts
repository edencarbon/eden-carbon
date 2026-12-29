// Normalize only search keys. Keep the original display names, command
// arguments and punctuation such as C++ intact.
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/’/gu, "'").trim().replace(/\s+/gu, ' ')

export function titleSearch(query: string) {
  const term = fold(query)
  const words = term.split(' ')
  const multi = !term.startsWith('/') && words.length > 1
  function rank(title: string) {
    const key = fold(title)
    if (key === term) return 0
    if (key.startsWith(term)) return 1
    if (key.includes(term)) return 2
    if (multi && words.every(word => key.includes(word))) return 3
  }
  // Keep the snapshot's recency order for equally relevant titles.
  function matching<T>(items: readonly T[], label: (item: T) => string) {
    const hits: {item: T; title: string; score: number}[] = []
    for (const item of items) {
      const title = label(item)
      const score = rank(title)
      if (score !== undefined) hits.push({item, title, score})
    }
    return hits.sort((a, b) => a.score - b.score)
  }
  // Sidebar and History filter in place. Score zero means an exact match.
  function test(title: string) {
    return !term || rank(title) !== undefined
  }
  return {term, multi, rank, matching, test}
}

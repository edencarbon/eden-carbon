// Give long replies separate, user-controlled sections. Count code points
// so splitting between sections never creates an unpaired surrogate.
export function readingPages(text: string) {
  const clean = text.replace(/\s+/gu, ' ').trim()
  const chars = Array.from(clean), pages: string[] = []
  for (let start = 0; start < chars.length;) {
    let end = Math.min(start + 6000, chars.length)
    if (end < chars.length) {
      let word = 0
      for (let i = end - 1; i > start + 4500; --i) {
        if (chars[i] !== ' ') continue
        if (!word) word = i
        if (/[.!?。？！]/u.test(chars[i - 1])) {
          word = i
          break
        }
      }
      if (word) end = word
    }
    const page = chars.slice(start, end).join('').trim()
    if (page) pages.push(page)
    start = end + Number(chars[end] === ' ')
  }
  return pages
}

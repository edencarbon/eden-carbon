// Nominal tags from a file or model name only. The numeric scale below is
// for comparing labels, never for estimating a count from file size.
type Label = { total: string; active?: string }
const tag = /(?<![\p{L}\p{N}])(?<!\d[.,])(a?)(\d+(?:\.\d+)?)([mb])(?![\p{L}\p{N}])/giu
const product = /\d\s*[x×*]\s*\d+(?:\.\d+)?[mb]|\d[mb]\s*[x×*]\s*\d/i

export function parameterLabel(name: string): Label | undefined {
  // Expert multipliers do not declare a total or an active parameter count.
  if (product.test(name) || /(?:^|\s)[.,−-]\d+(?:\.\d+)?[mb]/i.test(name)) return
  let total: string | undefined, active: string | undefined
  let totalM = 0, activeM = 0, expectActiveAt = -1
  for (const match of name.matchAll(tag)) {
    const [raw, prefix, digits, unit] = match
    const millions = Number(digits) * (unit.toUpperCase() === 'B' ? 1000 : 1)
    if (/^0\d/.test(digits) || millions < 1 || millions > 10_000_000) return
    const label = digits + unit.toUpperCase()
    if (prefix) {
      if (match.index !== expectActiveAt || millions > totalM || (activeM && activeM !== millions)) return
      active ??= label
      activeM = millions
      expectActiveAt = -1
    } else {
      if (expectActiveAt !== -1 || (totalM && totalM !== millions)) return
      total ??= label
      totalM = millions
      // Only accept A immediately after the total and its separator.
      // A malformed suffix (e.g. 30B-A3GB) invalidates the whole label.
      const end = match.index + raw.length
      const gap = /^[-_. \u2010-\u2015]+(?=a\d)/i.exec(name.slice(end))
      if (gap) expectActiveAt = end + gap[0].length
    }
  }
  if (!total || expectActiveAt !== -1) return
  return active ? {total, active} : {total}
}

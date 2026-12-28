import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'

type Node = ReturnType<typeof fromMarkdown>['children'][number]
type SpokenReply = { text: string; skippedCode: boolean; truncated: boolean }

const voiceLimit = 3000
const sourceLimit = 24000
const voidTags = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))

// Bound work *before* feeding untrusted replies into the synchronous parser.
// Count individual characters only. Markdown syntax belongs to micromark.
function prefix(markdown: string) {
  let marks = 0, openers = 0, end = 0
  for (; end < Math.min(sourceLimit, markdown.length); end++) {
    const c = markdown[end]
    // Include potential list markers as well as brackets and blockquotes.
    const marker = '-+*.)'.includes(c) && (markdown[end + 1] === ' ' || markdown[end + 1] === '\t')
    if ((marker || '[<>'.includes(c)) && ++openers > 192) break
    if ('[]<>*~_`|\\\n\r'.includes(c) && ++marks > 1024) break
  }
  // With the Unicode flag, the surrogate range matches only unpaired halves.
  return markdown.slice(0, end).replace(/[\u0000\uD800-\uDFFF]/gu, ' ')
}

// Raw HTML is not enabled in chat. An inline pair can surround ordinary
// mdast text nodes, including script bodies or content with hidden styles.
// Suppress even harmless wrappers. Unmatched open tags fail closed.
function suppressHtml(raw: string, hidden: string[]) {
  const token = raw.trim().toLowerCase()
  const closing = token.startsWith('</')
  const name = token.slice(closing ? 2 : 1).split(/[\s/>]/u, 1)[0]
  if (!name || name[0] < 'a' || name[0] > 'z') return ''
  if (!closing && name === 'br' && !hidden.length) return '\n'
  if (closing) {
    if (hidden.at(-1) === name) hidden.pop()
  } else if (!voidTags.has(name) && !token.endsWith('/>') && !token.endsWith('</' + name + '>')) {
    hidden.push(name)
  }
  return ''
}

export function spokenReply(markdown: string): SpokenReply {
  const source = prefix(markdown)
  const clipped = source.length < markdown.length
  let skippedCode = false, ambiguousTail = false
  const hidden: string[] = []

  function read(node: Node): string {
    switch (node.type) {
      case 'code':
        skippedCode = true
        return ''
      case 'html':
        return ambiguousTail ? '' : suppressHtml(node.value, hidden)
      case 'text':
      case 'inlineCode':
        // A cut inside a link destination, tag or code span can make the
        // parser return literal text instead. Never speak that uncertain tail.
        if (clipped && node.type === 'text' && ['[', '<', '`', '~'].some(c => node.value.includes(c))) {
          ambiguousTail = true
        }
        return hidden.length || ambiguousTail ? '' : node.value.replace(/\s+/gu, ' ')
      case 'break':
        return hidden.length || ambiguousTail ? '' : '\n'
      case 'link':
        // Explicit links have a label. GFM bare links and CommonMark angle
        // autolinks have only an address, sometimes without a source offset.
        if (source[node.position?.start.offset ?? -1] !== '[') return ''
        return node.children.map(read).join('')
      case 'linkReference':
      case 'emphasis':
      case 'strong':
        return node.children.map(read).join('')
      case 'paragraph':
      case 'heading':
      case 'tableCell':
        return node.children.map(read).join('').replace(/ +/gu, ' ').replace(/ +([.,。])/gu, '$1').trim()
      case 'tableRow':
        return node.children.map(read).filter(Boolean).join(', ')
      case 'list':
      case 'table':
        return node.children.map(read).filter(Boolean).join('\n')
      case 'blockquote':
      case 'listItem':
        return node.children.map(read).filter(Boolean).join('\n\n')
      default:
        // Omit images, definitions, footnotes, deleted text and unknown
        // extensions. Never fall back to a node's raw source or URL.
        return ''
    }
  }

  try {
    const tree = fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })
    const text = tree.children.map(read).filter(Boolean).join('\n\n')
    if (text.length <= voiceLimit) return { text, skippedCode, truncated: clipped }
    // Keep an entire grapheme or none of it, including combining marks and
    // emoji joined with ZWJ. No synthesized ellipsis or other spoken notice.
    const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)
    let end = segments.containing(voiceLimit)?.index ?? 0
    const space = Math.max(text.lastIndexOf(' ', end), text.lastIndexOf('\n', end))
    if (space > 0 && end - space <= 120) end = space
    return { text: text.slice(0, end).trimEnd(), skippedCode, truncated: true }
  } catch {
    // A pathological parser input must never trigger reading raw Markdown.
    return { text: '', skippedCode, truncated: true }
  }
}

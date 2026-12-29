import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { accentId, accents } from '../src/accent.ts'

const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
const style = source('styles.css')
const graphite = source('graphite.css')
const themes = source('hud/themes.css')
const palette = source('accent.css')
const translations = new Map(['accent','hud-accents'].flatMap(file =>
  source('locales/'+file+'.txt').trim().split(/\r?\n/).map(line => [line.split('|')[0],line.split('|')])))
const themeLabels = source('locales/hud-themes.txt').trim().split(/\r?\n/).map(line => line.split('|'))

function values(css, selector) {
  const block = css.split(selector)[1]?.split('}')[0]
  assert.ok(block, 'Missing ' + selector)
  return Object.fromEntries([...block.matchAll(/--([a-z-]+)\s*:\s*#([\da-f]{3,6})\s*;/gi)]
    .map(([,name,hex]) => [name, hex.length === 3 ? hex.replace(/./g, c => c + c) : hex]))
}
const surfaces = {
  dark: values(style, ':root{'),
  graphite: values(graphite, ":root[data-theme='graphite'] {"),
  light: values(style, ':root[data-theme=light]'),
}
// System follows one of the two base palettes. Each extra palette is also
// used by its preview, even while the user is browsing a different theme.
const additional = ['midnight','nebula','alpine','cinder','forest','plum','ink','slate']
for (const id of additional) {
  const names = themeLabels.find(row => row[1]?.toLowerCase()===id)
  assert.equal(names?.length,5,'Missing translation for '+id)
  assert.ok(names.every(s => s.trim()))
  surfaces[id] = values(themes, ":root[data-theme='"+id+"'], .theme-window[data-look='"+id+"']")
}

function luminance(hex) {
  assert.match(hex, /^[\da-f]{6}$/i)
  const [r,g,b] = hex.match(/../g).map(pair => parseInt(pair,16) / 255)
    .map(v => v <= .04045 ? v / 12.92 : ((v+.055) / 1.055) ** 2.4)
  return .2126*r + .7152*g + .0722*b
}
function contrast(a, b, description) {
  const fg = luminance(a), bg = luminance(b)
  const ratio = (Math.max(fg,bg)+.05) / (Math.min(fg,bg)+.05)
  assert.ok(ratio >= 4.5, description + ' (' + ratio.toFixed(2) + ')')
}

assert.deepEqual(accents.map(([id])=>id), [
  'default','amethyst','ocean','amber','leaf','rose','iris','sky','cyan','jade','lime','lemon','coral','crimson','orchid','peach',
])
for (const id of additional) {
  const surface=surfaces[id]
  for (const text of ['ink','dim','eden-particle']) {
    for (const canvas of ['bg','panel','tile','hover','selection-bg']) {
      contrast(surface[text],surface[canvas],text+' on '+id+' '+canvas)
    }
  }
}
for (const malformed of [undefined, null, true, 1, [], {}, 'red', 'var(--ink)', 'LEAF', '#ff00ff']) {
  assert.equal(accentId(malformed), 'default')
}
for (const [id,label] of accents) {
  assert.equal(accentId(id), id)
  const names = translations.get(label)
  assert.equal(names?.length, 5)
  assert.ok(names.every(s => s.trim()))
  if (id === 'default') continue
  const colors = values(palette, ':root[data-accent="' + id + '"], .accent-choice[data-swatch="' + id + '"]')
  for (const [theme, surface] of Object.entries(surfaces)) {
    const suffix = theme === 'light' ? 'light' : 'dark'
    const tone = colors['tone-' + suffix], wash = colors['wash-' + suffix]
    for (const canvas of ['bg','panel','tile','soft','hover','over','darker','raised','inverse','muted-inverse']) {
      contrast(tone,surface[canvas],id+' on '+theme+' '+canvas)
    }
    for (const text of [tone, surface.ink, surface.dim]) contrast(text,wash,id+' selected in '+theme)
  }
}
console.log('PASS 16 localized accent choices, fallback and foreground contrast on 11 base palettes')

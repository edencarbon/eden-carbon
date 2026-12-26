// Static palette test. The browser case samples the applied cascade and picker.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css=readFileSync(new URL('../src/graphite.css',import.meta.url),'utf8')
const swatches=new Map([...css.matchAll(/--([a-z-]+)\s*:\s*#([0-9a-f]{6})\s*;/gi)].map(m=>[m[1],m[2]]))
function luminance(name){
  const hex=swatches.get(name)
  assert.ok(hex,'Missing --'+name)
  const [r,g,b]=hex.match(/../g).map(pair=>{
    const v=parseInt(pair,16)/255
    return v<=.04045?v/12.92:((v+.055)/1.055)**2.4
  })
  return .2126*r+.7152*g+.0722*b
}
function compare(foregrounds,backgrounds,minimum=4.5){
  for(const name of foregrounds)for(const surface of backgrounds){
    const fg=luminance(name),bg=luminance(surface)
    const ratio=(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)
    assert.ok(ratio>=minimum,name+' on '+surface+' '+ratio.toFixed(2)+' < '+minimum)
  }
}
const dark=['bg','panel','tile','darker','raised','soft','subtle','hover','over','graphite-active','graphite-agent']
const light=['ink','accent','silver','emphasis','graphite-cyan']
compare(['ink','slate','dim','quiet','silver','edge-strong','graphite-violet','graphite-cyan'],dark)
compare(['inverse','muted-inverse','track-on'],light)
compare(['inverse'],['track'])
compare(['silver'],['line'])
compare(['graphite-cyan','edge-strong','track'],dark,3)
compare(['ink'],['track'],3)
compare(['graphite-cyan'],['line'],3)
compare(['meter-on'],['meter-off'],3)
const localized=readFileSync(new URL('../src/locales/graphite.txt',import.meta.url),'utf8')
  .trim().split(/\r?\n/).map(line=>line.split('|'))
for(const row of localized){
  assert.equal(row.length,5)
  assert.ok(row.every(word=>word.trim().length))
}
assert.equal(localized.filter(row=>row[0].includes('OLED')&&row.every(text=>text.includes('OLED'))).length,1)
console.log('PASS Graphite text, controls, indicators and five language columns')

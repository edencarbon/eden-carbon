// Annotate only literal UI text in application source. Never walk rendered user content.
import {parse} from '@babel/parser'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import MagicString from 'magic-string'
const read=name=>readFileSync(name,'utf8')
const dictionary=new Map()
for(const file of readdirSync('src/locales').filter(x=>x.endsWith('.txt'))){
 for(const line of read('src/locales/'+file).split(/\r?\n/)){
 if(!line||line.startsWith('//'))continue
 const fields=line.split('|')
 if(fields.length!==5||fields.some(x=>!x)||dictionary.has(fields[0]))throw Error('Check locale row '+file+' / '+fields[0])
 dictionary.set(fields[0],fields)
 }
}
const missing=new Set()
const fields=new Set(['title','placeholder','hint','label','aria-label','info','aria-description','alt'])
let modified=0
for(const file of readdirSync('src').filter(x=>x.endsWith('.tsx'))){
 const path='src/'+file
 const code=read(path),edits=new MagicString(code)
 const ast=parse(code,{sourceType:'module',plugins:['typescript','jsx']})
 function translate(node,jsx=false){
 if(node.type==='ConditionalExpression'){translate(node.consequent);translate(node.alternate);return}
 if(node.type==='LogicalExpression'){translate(node.right);return}
 if(node.type!=='JSXText'&&node.type!=='StringLiteral')return
 const text=node.value.trim()
 if(!text||!/[A-Za-zÀ-ü]/.test(text))return
 if(!dictionary.has(text)){missing.add(text);return}
 const replacement='tr('+JSON.stringify(text)+')'
 const result=jsx?'{'+replacement+'}':replacement
 const prefix=node.value.startsWith(' ')?' ':'',suffix=node.value.endsWith(' ')?' ':''
 if(node.type==='JSXText')edits.overwrite(node.start,node.end,prefix+result+suffix)
 else edits.overwrite(node.start,node.end,result)
 }
 function scan(node,parent){
 if(!node||typeof node!=='object')return
 if(node.type==='JSXText')translate(node,true)
 if(node.type==='JSXAttribute'&&node.value&&fields.has(node.name.name)){
  if(node.value.type==='StringLiteral') translate(node.value,true)
  else if(node.value.type==='JSXExpressionContainer') translate(node.value.expression)
 }
 if(node.type==='JSXExpressionContainer'&&parent?.type!=='JSXAttribute')translate(node.expression)
 if(node.type==='CallExpression'&&node.callee?.name==='tr'&&node.arguments[0]?.type==='StringLiteral'&&!dictionary.has(node.arguments[0].value))missing.add(node.arguments[0].value)
 for(const [k,v] of Object.entries(node)){
  if(['loc','extra','comments','tokens'].includes(k))continue
  if(Array.isArray(v))v.forEach(x=>scan(x,node))
  else if(v&&typeof v==='object'&&v.type)scan(v,node)
 }
 }
 scan(ast)
 if(edits.hasChanged()&&process.argv.includes('--apply')){
 if(!/import\s*\{[^}]*\btr\b[^}]*\}\s*from\s*['"]\.\/i18n/.test(code))edits.prepend("import {tr} from './i18n'\n")
 writeFileSync(path,edits.toString())
 modified++
 }
}
console.log(dictionary.size+' multilingual rows, '+modified+' files updated, '+missing.size+' unclassified literals')
if(process.argv.includes('--report'))writeFileSync('.local/locale-review.txt',[...missing].join('\n')+'\n')

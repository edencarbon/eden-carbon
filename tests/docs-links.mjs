// Check the public guides with exact filename case, even on Windows. No HTTP requests.
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import {posix} from 'node:path'
import {test} from 'node:test'
import {fromMarkdown} from 'mdast-util-from-markdown'
import {gfmFromMarkdown} from 'mdast-util-gfm'
import {gfm} from 'micromark-extension-gfm'

const root=new URL('../',import.meta.url)
function* guides(parent){
  for(const entry of readdirSync(new URL(parent+'/',root),{withFileTypes:true})){
    const name=parent+'/'+entry.name
    if(entry.isDirectory())yield* guides(name)
    if(entry.isFile()&&name.endsWith('.md'))yield name
  }
}
function* nodes(item){
  yield item
  for(const child of item.children??[])yield* nodes(child)
}
function anchors(items){
  const found=new Set()
  for(const item of items){
    if(item.type!=='heading')continue
    const text=Array.from(nodes(item),n=>['text','inlineCode'].includes(n.type)?n.value:'').join('')
    const base=text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N} _-]/gu,'').replaceAll(' ','-')
    let slug=base
    for(let n=1;found.has(slug);n++)slug=base+'-'+n
    found.add(slug)
  }
  return found
}
const names=['README.md','README.it.md','CHANGELOG.md','CONTRIBUTING.md','PRIVACY.md','SECURITY.md',
  'THIRD_PARTY_NOTICES.md',...guides('docs')]
const directories=new Map()
function publishedPath(path){
  if(!path||path.startsWith('/')||path.includes('\\')||path.includes(':'))return false
  let folder=''
  for(const part of path.split('/')){
    if(!part||part.startsWith('.'))return false
    if(!directories.has(folder)){
      const entries=readdirSync(new URL(folder,root),{withFileTypes:true})
      directories.set(folder,new Set(entries.filter(e=>e.isFile()||e.isDirectory()).map(e=>e.name)))
    }
    if(!directories.get(folder).has(part))return false
    folder+=encodeURIComponent(part)+'/'
  }
  return true
}
test('Public guides link to existing source files, images and headings',()=>{
  const destinations=new Map(), links=[]
  for(const file of names){
    assert.ok(publishedPath(file),file)
    const markdown=readFileSync(new URL(file,root),'utf8')
    const tree=fromMarkdown(markdown,{extensions:[gfm()],mdastExtensions:[gfmFromMarkdown()]})
    destinations.set(file,anchors(nodes(tree)))
    for(const n of nodes(tree)){
      if(!['link','image','definition'].includes(n.type)||/^(https?:|mailto:)/i.test(n.url))continue
      links.push({file,url:n.url,line:n.position.start.line})
    }
  }
  const broken=[]
  for(const {file,url,line} of links){
    const [page,fragment]=url.split('#')
    const path=page?posix.join(posix.dirname(file),decodeURIComponent(page.split('?')[0])):file
    if(!url||url.startsWith('/')||!publishedPath(path)||
       (fragment&&!destinations.get(path)?.has(decodeURIComponent(fragment)))){
      broken.push(file+' line '+line+' → '+url)
    }
  }
  assert.deepEqual(broken,[])
  assert.ok(links.length>0)
  console.log(links.length+' local references checked across '+names.length+' files')
})

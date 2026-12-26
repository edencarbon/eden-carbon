import {strict as assert} from 'node:assert'
import {noteDrafts, forgetProjectDrafts} from '../src/library/drafts.ts'
import {pointAt,pointLimit} from '../src/library/geometry.ts'

const values=new Map()
let failNext=false
Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
  get length(){return values.size},
  key:i=>[...values.keys()][i]??null,
  getItem:key=>values.get(key)??null,
  setItem(key,val){
    if(failNext){failNext=false;throw new Error('test quota')}
    values.set(key,val)
  },
  removeItem:key=>values.delete(key),
}})
const existing=id=>({kind:'note',title:'Draft '+id,content:'changes',doc:{id,rev:3,title:'Title',content:'original'}})
const notes=noteDrafts('A',false), reports=noteDrafts('A',true), other=noteDrafts('AA',false)
const a=existing('x'), b=existing('y')
sessionStorage.setItem('eden.draft.A.note',JSON.stringify(a))
assert.equal(notes.last(),'x')
assert.deepEqual(notes.get('x'),a)
assert.equal(notes.get('y'),undefined)
notes.put(b)
assert.deepEqual(notes.get('x'),a)
assert.deepEqual(notes.get('y'),b)
assert.equal(notes.last(),'y')
assert.deepEqual(notes.ids(),new Set(['x','y']))
notes.remove('y')
assert.equal(notes.last(),'x')
assert.equal(notes.get('y'),undefined)
const fresh={...a,doc:null}
notes.put(fresh)
assert.deepEqual(notes.get('new'),fresh)
assert.deepEqual(notes.get('x'),a)
failNext=true
assert.throws(()=>notes.put({...a,content:'too big'}),/test quota/)
assert.deepEqual(notes.get('x'),a)
assert.deepEqual(notes.get('new'),fresh)
assert.equal(reports.last(),undefined)
reports.put({...b,kind:'report'})
other.put(a)
sessionStorage.setItem('eden.draft.A.home.mode','chat')
sessionStorage.setItem('eden.draft.A.report.broken','{}')
assert.equal(reports.get('broken'),undefined)
forgetProjectDrafts('A')
assert.deepEqual(notes.ids(),new Set())
assert.equal(reports.last(),undefined)
assert.equal(sessionStorage.getItem('eden.draft.A.home.mode'),null)
assert.equal(other.last(),'x')
assert.deepEqual(other.get('x'),a)
assert.equal(values.size,2)
assert.equal(pointLimit,120)
for(let count=1;count<=pointLimit;count++){
  const xy=Array.from({length:count},(_,i)=>pointAt(i,count))
  assert.equal(new Set(xy.map(p=>p.map(Math.round).join(','))).size,count)
  assert.ok(xy.every(([x,y])=>x>=83&&x<=1007&&y>=24&&y<=588))
}
console.log('PASS independent note sessions, legacy migration, quota failure, purge and 120 graph layouts')

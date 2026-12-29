import assert from 'node:assert/strict'
import {test} from 'node:test'
import {indexText,findOffsets,findQuery} from '../src/chat-layout/findText.ts'

function excerpts(text,query){
  const offsets=findOffsets(indexText(text),findQuery(query))
  return Array.from({length:offsets.length/2},(_,i)=>text.slice(offsets[2*i],offsets[2*i+1]))
}

test('Find preserves the original code unit offsets after spacing and accent folding',()=>{
  const text='📍 Caffè\tcentrale, caffe\u0300  centrale e CAFFE CENTRALE 🧭'
  assert.deepEqual(excerpts(text,' caffé CENTRALE '),['Caffè\tcentrale','caffe\u0300  centrale','CAFFE CENTRALE'])
  assert.deepEqual(excerpts(text,'caffe'),['Caffè','caffe\u0300','CAFFE'])
  assert.deepEqual(excerpts(text,'📍 caffe'),['📍 Caffè'])
  assert.deepEqual(excerpts(text,'🧭'),['🧭'])
  assert.deepEqual(excerpts('one\r\n  two\nthree','two three'),['two\nthree'])
  assert.deepEqual(excerpts('a\t \nb  \nc','b'),['b'])
  assert.deepEqual(excerpts('mañana · Öl · 𝛼 · 東京','MANANA · ol'),['mañana · Öl'])
  assert.deepEqual(excerpts('mañana · Öl · 𝛼 · 東京','東京'),['東京'])
})

test('Query is literal and non-overlapping, without changing code or matching empty searches',()=>{
  for(const term of ['.+','foo[2]','a/b','C++','\\','\\t','$&','🧪','{x}']){
    assert.deepEqual(excerpts('prefix '+term+' suffix',term),[term])
  }
  assert.deepEqual(excerpts('aaaaa','aa'),['aa','aa'])
  assert.deepEqual(excerpts('abcd','   '),[])
  assert.deepEqual(excerpts('abcd',''),[])
  assert.equal(findOffsets(indexText('x '.repeat(60_000)),findQuery('x')).length,120_000)
})

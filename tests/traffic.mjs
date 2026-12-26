import assert from 'node:assert/strict'
import test from 'node:test'
import {TrafficSeries,height} from '../src/traffic.ts'
for(const minutes of [1,5,15]){
 test(minutes+' min · settled transfer points retain byte counts and vertical positions',()=>{
  const stream=new TrafficSeries(minutes)
  const step=stream.seconds*1000
  stream.add({received:12e6,flushed:11e6},step*.03)
  stream.add({received:16e6,flushed:2e6},step*.99)
  assert.equal(stream.frame(step-1).total,0)
  const first=stream.frame(step)
  const last=first.points.at(-1)
  assert.equal(first.total,28e6)
  assert.equal(last.disk,13e6/stream.seconds)
  const y=height(last.disk,first.reference)
  for(const ms of [.03,.17,.19,.35,.99]){
   stream.add({received:1e9,flushed:5e9},step*(1+ms))
   assert.equal(stream.frame(step*(1+ms)),first)
  }
  const spike=stream.frame(step*2)
  assert.equal(spike.points.at(-2),last)
  assert.equal(height(last.disk,spike.reference),y)
  assert.ok(height(spike.points.at(-1).disk,spike.reference)<100)
  assert.equal(spike.total,5028e6)
  stream.add({received:7,flushed:3},0)
  assert.equal(stream.frame(step*2.7),spike)
  const after=stream.frame(step*3)
  assert.equal(after.points.at(-3),last)
  assert.equal(after.total,5028e6+7)
  const beforeDrop=stream.frame(stream.count*step+step-1)
  assert.equal(beforeDrop.points.at(0),last)
  const dropped=stream.frame((stream.count+1)*step)
  assert.equal(dropped.reference,first.reference)
  assert.equal(dropped.total,5e9+7)
  const empty=stream.frame((stream.count+3)*step)
  assert.equal(empty.total,0)
  assert.equal(empty.reference,0)
 })
 test(minutes+' min · parallel streams and partial writes cannot change completed values',()=>{
  const stream=new TrafficSeries(minutes)
  const old=new Map()
  for(let i=0;i<1200;i++){
   const now=i*stream.seconds*500
   stream.add({received:3e6+i*8161,flushed:i%3===0?8e6:0},now)
   stream.add({received:i%7?6e5:0,flushed:i%9===0?52e6:0},now+17)
   const frame=stream.frame(now+30)
   for(const p of frame.points){
    const value=[p.disk,p.net,height(p.disk,frame.reference),height(p.net,frame.reference)]
    if(old.has(p.slot))assert.deepEqual(value,old.get(p.slot))
    old.set(p.slot,value)
   }
  }
 })
}
test('Zero samples do not set a scale, sustained high speeds are not clipped',()=>{
 const stream=new TrafficSeries(1)
 stream.add({received:NaN,flushed:-1},10)
 assert.equal(stream.frame(1000).reference,0)
 for(const n of [1,1e3,1e8,1e11])assert.ok(height(n,10e6)>0&&height(n,10e6)<100)
})

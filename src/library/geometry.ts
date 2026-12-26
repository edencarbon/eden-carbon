// Coordinates depend on the *visible* slice, even in a vault with thousands of notes.
const positions=[[540,310],[240,160],[790,140],[222,435],[855,438],[540,520],[495,78]]
const capacities=[10,17,24,31,37]
export function pointAt(index:number,count:number){
  if(count<=7||index===0)return positions[index]
  let remaining=count-1, local=index-1, ring=0, rings=0
  for(const size of capacities){
    rings++
    if(remaining<=size)break
    remaining-=size
  }
  remaining=count-1
  while(ring<capacities.length-1&&local>=capacities[ring]){
    remaining-=capacities[ring]
    local-=capacities[ring++]
  }
  const theta=local*2*Math.PI/Math.min(remaining,capacities[ring])-Math.PI/2+.24*ring
  const radius=(ring+1)/rings
  return [540+Math.cos(theta)*420*radius,300+Math.sin(theta)*248*radius]
}
export const pointLimit=capacities.reduce((count,n)=>count+n,1)

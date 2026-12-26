import type { Message, System } from '../types'

type Recorded = Pick<Message, 'status'|'role'|'meta'>
export const readings = 90
export const responses = 30

export function contextHistory(messages: Recorded[]) {
  // The maximum belongs to the completed request. A later model change
  // must never resize old points, even when restoring a legacy chat.
  const values:{ used:number; limit:number; percent:number }[] = []
  for (let i=messages.length-1;i>=0 && values.length<responses;i--) {
    const {role,status,meta:{total,context}}=messages[i]
    if (role!=='assistant' || status!=='done' || total==null || context==null ||
        !Number.isFinite(context) || !Number.isFinite(total) || context<=0 || total<=0) continue
    values.push({used:total,limit:context,percent:100*total/context})
  }
  return values.reverse()
}

type Reading = Pick<System, 'cpu'|'gpu'|'used'|'total'|'diskTotal'|'diskFree'>

export function metricHistory(rows: Reading[], focus: number) {
  const active = rows.at(-1)?.gpu
  const values:number[]=[]
  for(let i=rows.length-1;i>=0 && values.length<readings;i--) {
    const row=rows[i]
    // Never join CPU readings to GPU activity when the adapter appears,
    // or connect a different device to the selected adapter's history.
    if(row.gpu?.name!==active?.name)break
    const amount=focus===0 ? row.gpu?.load ?? row.cpu :
      focus===1 ? row.gpu ? 100*row.gpu.used/row.gpu.total : 100*row.used/row.total :
      row.gpu ? 100*row.used/row.total : 100*(1-row.diskFree/row.diskTotal)
    if (amount==null || !Number.isFinite(amount)) break
    values.push(amount)
  }
  return values.reverse()
}

export function fixedPoints(series:number[], count:number, maximum=100) {
  const slots=Math.max(2,count)
  const data=series.slice(-slots)
  return data.map((y,i)=>[
    4+(slots-data.length+i)*512/(slots-1),
    143-Math.min(1,Math.max(0,y/Math.max(1,maximum)))*135
  ] as const)
}

import type {State} from '../types'

// Project memory is available in local chats and managed Basalt only.
// The component shortcut never disconnects a service or changes a draft.
export function memoryAccess(s:State){
 if(!s.notes.some(n=>!n.archived&&!n.excluded))return 'library'
 const service=s.connection?.active?s.connection:null
 if(service&&(!service.managed||service.cloud))return 'connections'
 const chat=s.chats.find(row=>row.id===s.chat)
 const pin=chat?.refs?.find(ref=>ref.type==='provider')
 if(!chat||pin&&(!service||pin.id!==service.id||pin.model!==service.model))return 'chat'
 return 'recall'
}

type Route={view:string;target?:string}
export const memoryRoute='project-memory'
const requests=new WeakMap<Route,string>()
const key=(s:State)=>JSON.stringify([s.profile.id,s.project,s.chat,s.settings.model,s.connection?.id,s.connection?.model])
const allowed=(page:Route,s:State)=>page.view==='chat'&&page.target===memoryRoute&&
 !s.stopped&&!s.paused&&memoryAccess(s)==='recall'

// Only an explicit navigation from Components can open the index panel.
// The route points to a single visit, with no text or permission to index.
export function offerMemory(page:Route,s:State){
 if(allowed(page,s))requests.set(page,key(s))
}
export function takeMemory(page:Route,s:State){
 const expected=requests.get(page)
 requests.delete(page)
 return !!expected&&allowed(page,s)&&expected===key(s)
}

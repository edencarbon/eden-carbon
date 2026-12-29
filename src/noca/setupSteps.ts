import { engineOf, managedTarget } from '../model-library/logic.ts'
import type { State, View } from '../types'

type Page = {view:View;target?:string}
type Owner = Pick<State,'profile'|'project'|'chat'|'personalProfile'|'portable'|'restored'>

export function setupOwner(s:Owner) {
  return JSON.stringify([s.profile.id,s.project,s.chat,!!s.personalProfile,!!s.portable,!!s.restored])
}

// Only buttons for the managed Basalt installation or its model can extend
// a plan. The generic catalogue, other engines and external servers cannot.
export function basaltStep(from:Page,to:Page,files:State['transfers']) {
  if (from.view==='components' && (from.target==='basalt' || from.target==='review:basalt')) {
    return (to.view==='components' && to.target==='review:basalt') ||
      (to.view==='connections' && to.target==='managed')
  }
  if (from.view==='connections' && (from.target==='managed' || managedTarget(from.target))) {
    if (to.view==='noca') return to.target===undefined
    if (to.view==='components') return to.target==='basalt'
    return to.view==='hub' && (to.target==='Basalt' || to.target==='installed')
  }
  if (from.view!=='hub' || !/^(?:Basalt|installed(?::[a-f0-9]{64})?)$/.test(from.target ?? '')) return false
  const id = to.view==='connections' ? managedTarget(to.target) :
    to.view==='hub' && to.target?.startsWith('installed:') ? to.target.slice(10) : undefined
  return !!id && /^[a-f0-9]{64}$/.test(id) && files.some(t=>t.id===id && engineOf(t)==='Basalt')
}

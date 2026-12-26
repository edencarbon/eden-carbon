import {dismiss, route, snapshot} from '../client'
import type {ActionTarget} from '../routines/handoff'
import {createOffers} from './logic'

export const offers = createOffers()

export function openAction(tab:ActionTarget,project:string,text:string,reviewed:boolean) {
  const page = {view:'extensions' as const,target:tab}
  if (!offers.give(page,snapshot.get(),project,tab,text,reviewed)) return false
  dismiss()
  route.set(page)
  window.scrollTo(0,0)
  return true
}

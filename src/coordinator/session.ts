import {snapshot} from '../client'
import {coordinatorOwner} from '../routines/handoff'
import {createNotebook} from './state'

// A handoff can stay open above a result as the active chat changes. Keep
// its original visit separate even if the same chat becomes active again.
export const book=createNotebook()
function visit(){ book.visit(coordinatorOwner(snapshot.get())) }
snapshot.subscribe(visit)
visit()

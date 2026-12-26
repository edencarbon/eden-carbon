// Optional host hook. Call deferRoutineExit *before* navigation changes the
// current project or closes editors. A true return means the guard owns the
// continuation, including explicit cancellation. No draft is retained here.
type Next = () => unknown
type Guard = (next:Next)=>boolean
let active:Guard|undefined
const approved = new Set<Guard>()

export function watchRoutineExit(guard:Guard) {
  active = guard
  return () => { if (active===guard) active = undefined }
}

export function deferRoutineExit(next:Next) {
  return !!active && !approved.has(active) && active(next)
}

export function exitRoutine(next:Next) {
  if (!deferRoutineExit(next)) return next()
}

export async function confirmedExit<T>(next:()=>T|Promise<T>):Promise<T> {
  const owner = active
  if (!owner || approved.has(owner)) return await next()
  approved.add(owner)
  try { return await next() }
  finally { approved.delete(owner) }
}

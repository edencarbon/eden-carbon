import type {Note, View} from '../types'
import type {Plan, Step} from '../routines/plan'
import type {Stamp} from '../routines/saved'
import type {Catalog, Draft, RecipeId} from '../studio/generation/recipe'
import type {Session} from '../studio/generation/session'

export type Page = {view:View; target?:string}
type NoteRef = Pick<Note,'id'|'rev'|'excluded'|'archived'>
type Routine = {
  kind:'routine'; project:string; goal:string; steps:Step[]; custom:boolean; baseline:string
  note:{id:string;rev:number}|null; stamp?:Stamp; unresolved:boolean
}
type Media = {
  kind:'image'|'video'; project:string; port:string; selected:RecipeId; version:string
  entries:{recipe:RecipeId; revision:string; fields:Draft; initialSeed?:string}[]
}
export type Card = Routine | Media

// Copy only editable values. A note remains a revision reference. No file
// contents, permissions, prompts from an agent profile or results travel here.
export function planCard(plan:Plan, source:NoteRef|undefined, baseline:string, custom:boolean, stamp?:Stamp,
  unresolved=false):Routine {
  return {
    kind:'routine', project:plan.project, goal:plan.goal, baseline, custom,
    steps:plan.steps.map(({agent,task})=>({agent,task})),
    note:plan.note ? {id:plan.note,rev:source?.id===plan.note ? source.rev : 0} : null, unresolved,
    stamp:stamp && stamp.project===plan.project
      ? {project:stamp.project,id:stamp.id,rev:stamp.rev,name:stamp.name} : undefined,
  }
}
export function recoverPlan(card:Card|undefined, project:string, notes:NoteRef[]) {
  if (!project || card?.kind!=='routine' || card.project!==project) return
  const ref = card.note
  const note = ref && ref.rev>0 && notes.some(n=>n.id===ref.id && n.rev===ref.rev && !n.archived && !n.excluded)
    ? ref.id : null
  const plan:Plan = {project,goal:card.goal,note,steps:card.steps.map(({agent,task})=>({agent,task})),saveNote:false}
  return {plan,missingNote:card.unresolved || !!ref && !note,custom:card.custom,stamp:card.stamp,baseline:card.baseline}
}

function fields({prompt,negative,width,height,frames,cfg,steps,seed}:Draft):Draft {
  return {prompt,negative,width,height,frames,cfg,steps,seed}
}
export function mediaCard(project:string, catalog:Catalog, selected:number, forms:Draft[], port:string,
  initial?:Draft[]):Media {
  const item = catalog.recipes[selected]
  return {
    kind:item.fps ? 'video' : 'image',project,selected:item.recipe,port,version:catalog.version,
    entries:catalog.recipes.map(({recipe,revision},i)=>({
      recipe,revision,fields:fields(forms[i]),initialSeed:initial?.[i]?.seed,
    })),
  }
}
export function recoverMedia(card:Card|undefined, project:string, catalog:Catalog) {
  if (!project || !card || card.project!==project || card.kind==='routine') return
  const selected = catalog.recipes.findIndex(item=>item.recipe===card.selected && !!item.fps===(card.kind==='video'))
  if (selected<0 || catalog.version!==card.version) return
  const entries = catalog.recipes.map(item=>card.entries.find(entry=>
    entry.recipe===item.recipe && entry.revision===item.revision))
  if (!entries[selected]) return
  return {selected,port:card.port,forms:entries.map(entry=>entry && fields(entry.fields)),
    seeds:entries.map(entry=>entry?.initialSeed)}
}

// When leaving the editor, protect both formats. A random seed is part
// of the baseline until the user edits it.
export type StudioExit = 'draft'|'preview'|'inspect'|'run'|'save'
export const studioExitWarning:Record<StudioExit,string>={
  draft:'Uscendo perderai le bozze di immagini e video, inclusi i prompt e le impostazioni.',
  preview:'Perderai le bozze e l’anteprima. Salva il risultato prima di uscire. Le copie già salvate restano sul PC.',
  inspect:'La verifica del modello si interromperà e perderai le bozze.',
  run:'Perderai le bozze e il risultato. Il lavoro potrebbe continuare in ComfyUI.',
  save:'Perderai le bozze e l’anteprima. Il salvataggio è in corso. Controlla la cartella di destinazione prima di riprovare.',
}
export function generationExit(state:ReturnType<Session['get']>, initial:Draft[], forms:Draft[],
  port:string):StudioExit|undefined {
  if (state.job) return state.job.method
  if (state.result) return 'preview'
  if (port!=='8188' || initial.length!==forms.length || forms.some((form,i)=>
    (Object.keys(fields(form)) as (keyof Draft)[]).some(key=>initial[i][key]!==form[key]))) return 'draft'
}

export function homeOf(card:Card):Page {
  return card.kind==='routine' ? {view:'automations'} : {view:'studio',target:'generate-'+card.kind}
}
function isReturn(card:Card, page:Page) {
  const home = homeOf(card)
  return page.view===home.view && (!page.target || page.target===home.target ||
    page.view==='studio' && page.target==='generation')
}
function setup(kind:Card['kind'], view:View) {
  return view==='downloads' || view===(kind==='routine' ? 'hub' : 'components')
}

type Source = {page:Page; project:string; kind:Card['kind']; capture:()=>Card|null; studioExit?:()=>StudioExit|undefined}
type Visit = 'normal'|'park'|'busy'|'discard'

// One short trip to setup. The return is bound to the exact route object and
// consumed on mount, including when a lazy editor takes time to load.
export function createContinuity() {
  let owner:Source|undefined
  let pending:Card|undefined
  let returning:Page|undefined
  const listeners = new Set<()=>void>()
  const changed = () => listeners.forEach(fn=>fn())
  function drop() {
    pending = undefined
    returning = undefined
    changed()
  }
  return {
    subscribe(fn:()=>void) {
      listeners.add(fn)
      return ()=>{listeners.delete(fn)}
    },
    current:()=>pending,
    beforeStudioTab(project:string, from:Page) {
      if (!project || from.view!=='studio' || !owner || owner.page!==from || owner.project!==project || owner.kind==='routine') return
      return owner.studioExit?.()
    },
    bind(source:Source) {
      owner = source
      if (source.page===returning && source.project===pending?.project) drop()
      return ()=>{if (owner===source) owner=undefined}
    },
    clear() {
      owner = undefined
      drop()
    },
    discard(card:Card) {
      if (card!==pending) return false
      drop()
      return true
    },
    offered(page:Page, project:string) {
      return project && returning===page && pending?.project===project ? pending : undefined
    },
    visit(project:string, from:Page, next:Page):Visit {
      if (!project || pending && pending.project!==project) {
        drop()
        return 'normal'
      }
      if (pending) {
        if (isReturn(pending,next)) returning = next
        else if (setup(pending.kind,next.view)) returning = undefined
        else return 'discard'
        return 'normal'
      }
      if (!owner || owner.page!==from || owner.project!==project || !setup(owner.kind,next.view)) return 'normal'
      const card = owner.capture()
      if (!card || card.project!==project || card.kind!==owner.kind) return 'busy'
      owner = undefined
      pending = card
      changed()
      return 'park'
    },
  }
}
export const continuity = createContinuity()

// Resolve this again after the native picker/import. Never downgrade a stale
// "use for routine" action to normal model.use, which would disconnect chat.
export function modelChoice(project:string, page:Page, expected:Card|undefined,
  currentProject:string, currentPage:Page, currentCard:Card|undefined, id:string) {
  if (!project || !id || project!==currentProject || page!==currentPage || expected!==currentCard) return
  if (!expected) return {project,id,default:true} as const
  if (expected.project===project && expected.kind==='routine' && setup('routine',page.view)) {
    return {project,id,scope:'routine'} as const
  }
}

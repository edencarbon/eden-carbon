// Deliberate list. Do not glob tests: opt-in suites may start services or use hardware.
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const groups=[
  'chat-find','chat-stream','reply-usage',
  'launch','natural-app','natural-noca','eden-tools','coordinator','coordinator-plan','coordinator-activity','automations','planner','routines','continuity','contextui','recovery','noca-status','actionbridge','comfypack','toolbridge',
  'weightkit','generation','delegation','liveview','remote','benchview','deepread',
  'traffic','note-drafts','modelcopies','canvas-data','canvas-session','nodes-data','desktop','voice','chat-voice','studio-media',
  'studio-three','pressure','catalog-advice','package-state','managed','managed-failure','basalt-progress','vision','graphite','accent','noca-models','parallel','managed-media','noca-plan','mcp-guided','agents-guide','agent-route-links','command-help','docs-links','service-limits','model-library','download-history','localization'
]
const flags = {desktop:'--unit', voice:'--unit', 'studio-media':'--unit', 'studio-three':'--core'}
for (const name of groups) {
  const args=['--v8-pool-size=1','--max-old-space-size=640','--experimental-strip-types',
    '--disable-warning=ExperimentalWarning','tests/'+name+'.mjs']
  if (flags[name]) args.push(flags[name])
  console.log('Checking '+name)
  const result=spawnSync(process.execPath,args,{
    cwd:root,windowsHide:true,stdio:['ignore','inherit','inherit'],timeout:150000,
    env:{...process.env,CI:'1',RAYON_NUM_THREADS:'1',UV_THREADPOOL_SIZE:'1'},
  })
  if (result.error) throw result.error
  if (result.status!==0) throw Error(name+' failed ('+(result.status??result.signal)+')')
}
console.log(groups.length+' offline groups passed')

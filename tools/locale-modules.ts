import {readFileSync,readdirSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import type {Plugin} from 'vite'

const prefix='virtual:eden-language/'
const languages=['it','en','es','fr','de']
const directory=resolve('src/locales')

// All columns share the same row order. Build them in a single pass so the
// client only reads the keys, English and the user's selected language.
function compile(watch:(path:string)=>void) {
 const rows:string[][]=[],spoken:string[][]=[]
 const seen=new Set<string>()
 watch(directory)
 for(const name of readdirSync(directory).filter(name=>name.endsWith('.txt')).sort()){
   const path=join(directory,name)
   watch(path)
   for(const line of readFileSync(path,'utf8').split(/\r?\n/)){
     if(!line.trim()||line.startsWith('//'))continue
     const row=line.split('|'),key=row[0]
     if(row.length!==languages.length||row.some(v=>!v.trim()))throw Error(name+': Invalid language row '+key)
     if(seen.has(key))throw Error(name+': Repeated language row '+key)
     seen.add(key)
     rows.push(row)
     if(name==='spoken-reply.txt')spoken.push(row)
   }
 }
 const modules=new Map<string,string>()
 for(const [column,code] of languages.entries()){
   modules.set('\0'+prefix+code,'export default '+JSON.stringify(rows.map(row=>row[column])))
 }
 modules.set('\0'+prefix+'spoken','export default '+JSON.stringify(spoken))
 return modules
}

export function localeModules():Plugin {
 let modules:ReturnType<typeof compile>|undefined
 return {
   name:'eden-languages',
   buildStart(){modules=undefined},
   resolveId(id){if(id.startsWith(prefix))return '\0'+id},
   load(id){
     if(!id.startsWith('\0'+prefix))return
     modules??=compile(path=>this.addWatchFile(path))
     return modules.get(id)
   },
   hotUpdate({file}){
     if(!file.endsWith('.txt')||dirname(resolve(file))!==directory||!modules)return
     // An insertion can move all subsequent rows, including in deferred modules.
     const graph=this.environment.moduleGraph
     for(const id of modules.keys()){
       const entry=graph.getModuleById(id)
       if(entry)graph.invalidateModule(entry)
     }
     modules=undefined
     this.environment.hot.send({type:'full-reload'})
     return []
   },
 }
}

import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {mkdirSync, writeFileSync} from 'node:fs'
import {relative} from 'node:path'
import {localeModules} from './tools/locale-modules.ts'

export default defineConfig({
  plugins:[react(),localeModules(), {
    name: 'eden-dependency-inventory',
    apply: 'build',
    generateBundle() {
      // Include every package seen by the bundler, even if an export was later removed.
      const modules = new Set<string>()
      for (const id of this.getModuleIds()) {
        const path = relative(process.cwd(), id.replace(/^\0/, '')).replaceAll('\\', '/')
        const match = /^(node_modules\/(?:.*\/node_modules\/)?(?:@[\w.-]+\/)?[\w.-]+)\//.exec(path)
        if (match) modules.add(match[1])
      }
      mkdirSync('.local', {recursive:true})
      writeFileSync('.local/web-dependencies.json', JSON.stringify([...modules].sort()) + '\n')
    },
  }], clearScreen:false, server:{port:1420,strictPort:true,host:'127.0.0.1'},
  build:{target:'es2022',assetsInlineLimit:0}
})

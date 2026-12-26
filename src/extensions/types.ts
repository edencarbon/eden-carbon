export type ExtensionKind = 'plugin' | 'skill'
export type TextOperation = 'statistics' | 'deduplicate' | 'checklist' | 'template'
export interface ExtensionManifest {
  schema: 1
  kind: ExtensionKind
  id: string
  name: string
  version: string
  minVersion: string
  description: string
  license: string
  origin: string
  permissions: Array<'text.transform' | 'chat.draft'>
  dependencies: []
  operation?: TextOperation
  instructions?: string
  sha256: string
}
export interface ExtensionRow {
  id: string
  rev: number
  enabled: boolean
  modified: number
  manifest: ExtensionManifest
  history: Array<Pick<ExtensionManifest, 'version' | 'name' | 'sha256'>>
}
export interface InvalidEntry {
  id: string
  rev: number
  name: string
}
export interface InstallPreview {
  action: 'install' | 'update' | 'rollback'
  manifest: ExtensionManifest
  previous: ExtensionRow | null
}
export interface SkillDraft {
  name: string
  description: string
  instructions: string
  id?: string
  rev?: number
}
export interface ToolResult {
  text: string
  statistics?: Record<'words' | 'lines' | 'characters' | 'bytes', number>
}
export interface CatalogEntry {
  manifest: ExtensionManifest
  installed?: ExtensionRow
}

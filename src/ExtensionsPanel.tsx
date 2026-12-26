import { useEffect, useRef, useState } from 'react'
import {
  BookOpenText,
  Check,
  ChevronRight,
  Copy,
  Download,
  FileUp,
  History,
  LockKeyhole,
  Pencil,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { api, exportText, fail, getProject, notify, refresh, useStateData } from './client'
import { localTitle, tr } from './i18n'
import { Button, Help, Select } from './ui'
import { descriptionOf, editorHelp, pluginHelp, titleOf, upload } from './extensions/content'
import { Editor, Instructions, Metadata, PackageDialog, Permissions, Remove } from './extensions/Dialogs'
import { Runner } from './extensions/Runner'
import { useIncoming } from './actionbridge/Incoming'
import type {
  CatalogEntry,
  ExtensionKind,
  ExtensionManifest,
  ExtensionRow,
  InstallPreview,
  InvalidEntry,
  SkillDraft,
} from './extensions/types'
import './extensions.css'

type Filter = 'all' | 'installed' | 'enabled' | 'catalog'
const stateLabel = (r?: ExtensionRow) =>
  tr(
    !r
      ? 'Catalogo locale'
      : r.enabled
        ? r.manifest.kind === 'plugin'
          ? 'Attivo'
          : 'Attiva'
        : r.manifest.kind === 'plugin'
          ? 'Disattivato'
          : 'Disattivata',
  )
const json = (manifest: ExtensionManifest) => JSON.stringify(manifest, null, 2)
type Mode = { kind: ExtensionKind }
export default function ExtensionsPanel({ kind }: Mode) {
  const s = useStateData()
  return <Panel key={s.project + kind} kind={kind} project={s.project} />
}

function Panel({ kind, project }: Mode & { project: string }) {
  const s = useStateData()
  const incoming = useIncoming()
  const skill = kind === 'skill'
  const Icon = skill ? BookOpenText : Puzzle
  const projectName = localTitle(getProject(s).name)
  const [filter, show] = useState<Filter>('all')
  const [text, search] = useState('')
  const [choice, choose] = useState('')
  const [installed, rows] = useState<ExtensionRow[]>([])
  const [invalid, broken] = useState<InvalidEntry[]>([])
  const [catalog, items] = useState<ExtensionManifest[]>([])
  const [pending, waiting] = useState(true)
  const [error, warn] = useState('')
  const [trial, preview] = useState<InstallPreview>()
  const [grant, permit] = useState(false)
  const [draft, editor] = useState<SkillDraft>()
  const [remove, askRemove] = useState<InvalidEntry>()
  const input = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  const generation = useRef(0)
  const source = { project, kind }
  const reload = async (select = '') => {
    const token = ++generation.current
    waiting(true)
    warn('')
    try {
      const [available, current, invalid] = await Promise.all([
        api<ExtensionManifest[]>('extension.catalog', source),
        api<ExtensionRow[]>('extension.list', source),
        api<InvalidEntry[]>('extension.invalid', source),
      ])
      if (!active.current || generation.current !== token) return
      items(available)
      rows(current)
      broken(invalid)
      if (select) {
        search('')
        show('all')
        choose(select)
      }
    } catch (e) {
      if (token === generation.current) warn(String(e))
    } finally {
      if (token === generation.current) waiting(false)
    }
  }
  useEffect(() => {
    active.current = true
    void reload()
    return () => {
      active.current = false
      generation.current++
    }
  }, [kind, project])
  const merged: CatalogEntry[] = [
    ...installed.map((item) => ({ manifest: item.manifest, installed: item })),
    ...catalog
      .filter((pkg) => !installed.some((row) => row.manifest.id === pkg.id))
      .map((manifest) => ({ manifest })),
  ]
  const visible = merged.filter(({ manifest: m, installed: r }) => {
    if ((filter === 'installed' && !r) || (filter === 'enabled' && !r?.enabled) || (filter === 'catalog' && r))
      return false
    return [titleOf(m), descriptionOf(m), m.name, m.id, m.origin]
      .join(' ')
      .toLowerCase()
      .includes(text.trim().toLowerCase())
  })
  const selected = visible.find((row) => row.manifest.id === choice) || visible[0]
  const m = selected?.manifest
  const row = selected?.installed
  const personal = skill && !!row && !!m?.id.startsWith('local.')
  const inspect = async (args: Record<string, unknown>) => {
    const next = await api<InstallPreview>('extension.preview', { ...source, ...args })
    if (active.current) {
      permit(false)
      preview(next)
    }
  }
  async function file(file: File) {
    if (file.size === 0) throw Error('Il file è vuoto.')
    const request = await upload(file, skill)
    if (active.current) await inspect(request)
  }
  function enable(r: ExtensionRow) {
    permit(true)
    preview({ action: 'install', manifest: r.manifest, previous: r })
  }
  async function update() {
    if (!trial) return
    const { manifest, previous, action } = trial
    if (previous && !grant) incoming?.discard()
    const args = {
      ...source,
      id: previous?.id ?? '',
      rev: previous?.rev ?? 0,
      consent: true,
      sha256: manifest.sha256,
    }
    const out = grant
      ? await api<ExtensionRow>('extension.enable', { ...args, enabled: true })
      : await api<ExtensionRow>('extension.install', { ...args, action, text: json(manifest) })
    if (!active.current) return
    preview(undefined)
    editor(undefined)
    permit(false)
    notify(grant ? 'Permesso attivato per questo progetto.' : 'Versione salvata. Attivala per usarla.')
    await reload(out.manifest.id)
    void refresh().catch(fail)
  }
  async function disable(r: ExtensionRow) {
    incoming?.discard()
    await api('extension.enable', { ...source, id: r.id, rev: r.rev, enabled: false })
    if (active.current) {
      notify('Permesso revocato.')
      await reload(r.manifest.id)
    }
    void refresh().catch(fail)
  }
  async function uninstall() {
    if (!remove) return
    incoming?.discard()
    await api('extension.remove', { project, id: remove.id, rev: remove.rev, consent: true })
    if (!active.current) return
    askRemove(undefined)
    notify('Estensione disinstallata.')
    await reload()
    void refresh().catch(fail)
  }
  function edit() {
    if (!m) return
    editor({
      name: m.name,
      description: m.description,
      instructions: m.instructions || '',
      ...(personal && row ? { id: row.id, rev: row.rev } : {}),
    })
  }
  const actionLabel = skill ? 'Nuova skill' : 'Importa plugin'
  return (
    <section className="ex-panel" data-testid="extensions-panel" data-kind={kind}>
      <input
        hidden
        ref={input}
        type="file"
        accept={skill ? '.json,.md' : '.json'}
        data-testid="extension-file"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (f) void file(f).catch(fail)
        }}
      />
      <div className="ex-tools">
        <div className="ex-search">
          <Search size={19} />
          <input
            autoComplete="off"
            type="text"
            aria-label={tr('Filtra estensioni')}
            value={text}
            onChange={(e) => search(e.target.value)}
            placeholder={tr(skill ? 'Cerca una skill…' : 'Cerca un plugin…')}
          />
          {text && (
            <Button className="icon plain" label={tr('Cancella filtro')} onClick={() => search('')}>
              <X size={16} />
            </Button>
          )}
        </div>
        <Select
          disabled={pending}
          label={tr('Stato estensione')}
          value={filter}
          onChange={(v) => show(v as Filter)}
          items={[
            ['all', tr('Tutte le estensioni')],
            ['installed', tr('Installate')],
            ['enabled', tr('Attivate')],
            ['catalog', tr('Da installare')],
          ]}
        />
        <div className="ex-row">
          <Button className="plain icon" label={tr('Aggiorna elenco')} disabled={pending} onClick={() => reload()}>
            <RefreshCw size={17} />
          </Button>
          <Help topic={tr(skill ? 'Skill' : 'Plugin')} text={tr(skill ? editorHelp : pluginHelp)} />
          {skill && (
            <Button className="small" onClick={() => input.current?.click()}>
              <FileUp size={17} />
              {tr('Importa skill')}
            </Button>
          )}
          <Button
            className="small"
            primary
            onClick={() =>
              skill ? editor({ name: '', description: '', instructions: '' }) : input.current?.click()
            }
          >
            {skill ? <Plus size={17} /> : <FileUp size={17} />}
            {tr(actionLabel)}
          </Button>
        </div>
      </div>
      {error && (
        <div className="ex-warning" role="alert">
          {tr(error)}
        </div>
      )}
      {invalid.map((r) => (
        <div key={r.id} className="ex-warning">
          <span>
            {tr('Estensione non valida, esecuzione bloccata.')} {r.name}
          </span>
          <Button className="small" onClick={() => askRemove(r)}>
            {tr('Disinstalla')}
          </Button>
        </div>
      ))}
      <div className="ex-grid">
        <aside className="ex-shelf panel">
          <header>
            <div>
              <h2>{tr(skill ? 'Le tue skill' : 'I tuoi plugin')}</h2>
              <small>
                {tr('Progetto')} · {projectName}
              </small>
            </div>
            <span>
              {tr(skill ? 'Attive' : 'Attivi')} · {installed.filter((r) => r.enabled).length}
            </span>
          </header>
          <div className="ex-list">
            {visible.map(({ manifest: pkg, installed: item }) => (
              <Button
                className="plain ex-item"
                key={pkg.id}
                data-extension={pkg.id}
                aria-pressed={pkg.id === m?.id}
                onClick={() => choose(pkg.id)}
              >
                <Icon size={20} />
                <span>
                  <strong dir="auto">{titleOf(pkg)}</strong>
                  <small>
                    {item?.enabled && <Check size={14} />} {stateLabel(item)} · v{pkg.version}
                  </small>
                </span>
                <ChevronRight size={17} />
              </Button>
            ))}
            {!visible.length && (
              <p role="status">{tr(pending ? 'Caricamento…' : 'Nessuna estensione corrispondente.')}</p>
            )}
          </div>
          <small>
            {tr(
              skill
                ? 'Importa un file JSON o SKILL.md. Viene letto solo il file scelto.'
                : 'Il catalogo incluso funziona anche senza connessione.',
            )}
          </small>
        </aside>
        {!!m && (
          <article className="ex-detail panel" data-selected={m.id} data-enabled={!!row?.enabled}>
            <header>
              <div>
                <small>
                  {stateLabel(row)} · v{m.version}
                </small>
                <h2 dir="auto">{titleOf(m)}</h2>
                <p dir="auto">{descriptionOf(m)}</p>
              </div>
              <div className="ex-row">
                {!row ? (
                  <Button className="small" primary onClick={() => inspect({ source: 'json', text: json(m) })}>
                    <Download size={17} />
                    {tr('Esamina e installa')}
                  </Button>
                ) : row.enabled ? (
                  <Button className="small" onClick={() => disable(row)}>
                    <LockKeyhole size={17} />
                    {tr('Revoca permesso')}
                  </Button>
                ) : (
                  <Button className="small" primary disabled={s.stopped || s.paused} onClick={() => enable(row)}>
                    <ShieldCheck size={18} />
                    {tr('Attiva estensione')}
                  </Button>
                )}
                {skill && (
                  <Button className="small" onClick={edit}>
                    {personal ? <Pencil size={16} /> : <Copy size={16} />}
                    {tr(personal ? 'Modifica skill' : 'Modifica una copia')}
                  </Button>
                )}
              </div>
            </header>
            <Permissions manifest={m} />
            <Instructions manifest={m} />
            {row?.enabled && <Runner key={row.id + ':' + row.rev} row={row} project={project} reloading={pending || !!error} />}
            <details key={m.id} className="ex-details">
              <summary>{tr('Dettagli e integrità')}</summary>
              <Metadata manifest={m} />
            </details>
            {row && row.history.length > 0 && (
              <details className="ex-details" key={m.id + '-history'}>
                <summary>
                  {tr('Versioni precedenti')} · {row.history.length}
                </summary>
                <div className="ex-history">
                  {row.history.map((previous) => (
                    <Button
                      key={previous.sha256}
                      className="small"
                      onClick={() =>
                        inspect({ source: 'rollback', id: row.id, rev: row.rev, sha256: previous.sha256 })
                      }
                    >
                      <History size={17} />
                      <span dir="auto">{previous.name}</span>
                      <b>v{previous.version}</b>
                      <ChevronRight size={16} />
                    </Button>
                  ))}
                </div>
              </details>
            )}
            <div className="ex-bottom">
              <Button className="small plain" onClick={() => exportText(json(m), 'json')}>
                <Download size={16} />
                {tr('Esporta manifest')}
              </Button>
              {row && (
                <Button
                  className="small plain"
                  onClick={() => askRemove({ id: row.id, rev: row.rev, name: titleOf(m) })}
                >
                  <Trash2 size={16} />
                  {tr('Disinstalla')}
                </Button>
              )}
            </div>
          </article>
        )}
      </div>
      {draft && !trial && (
        <Editor
          draft={draft}
          set={editor}
          close={() => editor(undefined)}
          inspect={() => inspect({ source: 'local', ...draft })}
        />
      )}
      {trial && (
        <PackageDialog
          trial={trial}
          grant={grant}
          projectName={projectName}
          apply={update}
          close={() => {
            preview(undefined)
            permit(false)
          }}
        />
      )}
      {remove && <Remove row={remove} close={() => askRemove(undefined)} apply={uninstall} />}
    </section>
  )
}

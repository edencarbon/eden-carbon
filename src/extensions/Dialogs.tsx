import { BookOpenText, Clipboard, FileCheck2, LockKeyhole, ShieldCheck, Trash2 } from 'lucide-react'
import { Button, Dialog } from '../ui'
import { tr } from '../i18n'
import { notify } from '../client'
import { descriptionOf, editorHelp, noAccess, permission, titleOf, tools } from './content'
import type { ExtensionManifest, InstallPreview, InvalidEntry, SkillDraft } from './types'

export async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    notify('Copiato')
  } catch {
    notify('Appunti non accessibili. Seleziona il testo e copialo manualmente.', true)
  }
}
export function Instructions({ manifest: m }: { manifest: ExtensionManifest }) {
  if (!m.instructions) return null
  return (
    <div className="ex-instructions">
      <strong>{tr(m.kind === 'skill' ? 'Istruzioni della skill' : 'Testo del modello')}</strong>
      <pre dir="auto">{m.instructions}</pre>
    </div>
  )
}
export function Permissions({ manifest: m }: { manifest: ExtensionManifest }) {
  return (
    <div className="ex-permissions">
      <LockKeyhole size={19} />
      <div>
        <strong>{permission(m)}</strong>
        <small>{tr(noAccess)}</small>
      </div>
    </div>
  )
}
export function Metadata({ manifest: m }: { manifest: ExtensionManifest }) {
  return (
    <div className="ex-info">
      <dl>
        <div>
          <dt>{tr('Identificatore')}</dt>
          <dd>{m.id}</dd>
        </div>
        <div>
          <dt>{tr('Origine dichiarata')}</dt>
          <dd dir="auto">{m.origin === 'Local' ? tr('Locale') : m.origin}</dd>
        </div>
        <div>
          <dt>{tr('Licenza dichiarata')}</dt>
          <dd dir="auto">{m.license === 'Not declared' ? tr('Non dichiarata') : m.license}</dd>
        </div>
        <div>
          <dt>{tr('Versione minima')}</dt>
          <dd>EDEN {m.minVersion}</dd>
        </div>
        <div>
          <dt>{tr('Permesso')}</dt>
          <dd>{m.permissions[0]}</dd>
        </div>
        {m.operation && (
          <div>
            <dt>{tr('Operazione')}</dt>
            <dd>{tr(tools[m.operation])}</dd>
          </div>
        )}
        <div>
          <dt>{tr('Dipendenze')}</dt>
          <dd>{tr('Nessuna')}</dd>
        </div>
      </dl>
      <div className="ex-checksum">
        <div>
          <small>SHA-256</small>
          <code dir="ltr">{m.sha256}</code>
        </div>
        <Button className="icon plain" label={tr('Copia SHA-256')} onClick={() => copy(m.sha256)}>
          <Clipboard size={17} />
        </Button>
      </div>
      <small>{tr('Il controllo SHA-256 verifica il contenuto. L’identità dell’autore non è certificata.')}</small>
    </div>
  )
}
type Decision = {
  trial: InstallPreview
  grant?: boolean
  projectName: string
  close: () => void
  apply: () => Promise<void>
}
export function PackageDialog({ trial, grant, projectName, close, apply }: Decision) {
  const { manifest: m, previous, action } = trial
  const title = grant
    ? 'Autorizza per questo progetto'
    : action === 'rollback'
      ? 'Ripristina versione locale'
      : action === 'update'
        ? 'Controlla aggiornamento'
        : 'Controlla estensione'
  const ok = grant
    ? 'Autorizza e attiva'
    : action === 'rollback'
      ? 'Ripristina e disattiva'
      : action === 'update'
        ? 'Aggiorna e disattiva'
        : 'Installa disattivata'
  return (
    <Dialog
      wide
      title={tr(title)}
      onClose={close}
      submit={apply}
      footer={
        <>
          <Button onClick={close}>{tr('Annulla')}</Button>
          <Button primary type="submit">
            {grant ? <ShieldCheck size={18} /> : <FileCheck2 size={18} />}
            {tr(ok)}
          </Button>
        </>
      }
    >
      <div className="ex-plan" data-testid="extension-preview">
        <div className="ex-plan-title">
          <strong>{titleOf(m)}</strong>
          <small>
            {previous && !grant ? 'v' + previous.manifest.version + ' → ' : ''}v{m.version}
          </small>
        </div>
        <p>{descriptionOf(m)}</p>
        <small>
          {tr('Progetto')} · {projectName}
        </small>
        <Permissions manifest={m} />
        <Instructions manifest={m} />
        {grant ? (
          <small>{tr('Puoi revocare il permesso in qualsiasi momento da questa pagina.')}</small>
        ) : (
          <p>{tr('La versione installata resterà disattivata finché non autorizzi il suo permesso.')}</p>
        )}
        <Metadata manifest={m} />
      </div>
    </Dialog>
  )
}
type EditorProps = {
  draft: SkillDraft
  set: (v: SkillDraft) => void
  close: () => void
  inspect: () => Promise<void>
}
export function Editor({ draft, set, close, inspect }: EditorProps) {
  const valid = draft.name.trim() && draft.description.trim() && draft.instructions.trim()
  const bytes = new TextEncoder().encode(draft.instructions).length
  return (
    <Dialog
      wide
      title={tr(draft.id ? 'Modifica skill' : 'Nuova skill')}
      onClose={close}
      submit={inspect}
      footer={
        <>
          <Button onClick={close}>{tr('Annulla')}</Button>
          <Button primary type="submit" disabled={!valid || bytes > 32768}>
            <BookOpenText size={18} />
            {tr('Rivedi skill')}
          </Button>
        </>
      }
    >
      <div className="ex-plan" data-testid="skill-editor">
        <label>
          {tr('Nome della skill')}
          <input
            data-focus
            required
            maxLength={96}
            value={draft.name}
            onChange={(e) => set({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
          {tr('Descrizione breve')}
          <input
            required
            maxLength={500}
            value={draft.description}
            onChange={(e) => set({ ...draft, description: e.target.value })}
          />
        </label>
        <label>
          {tr('Istruzioni della skill')}
          <textarea
            required
            spellCheck={false}
            rows={7}
            maxLength={32768}
            value={draft.instructions}
            onChange={(e) => set({ ...draft, instructions: e.target.value })}
          />
        </label>
        <small>{tr(editorHelp)}</small>
        <div className="ex-plan-title">
          <Button
            className="small"
            disabled={draft.instructions.includes('{{input}}')}
            onClick={() =>
              set({ ...draft, instructions: (draft.instructions.trimEnd() + '\n\n{{input}}').trimStart() })
            }
          >
            {tr('Inserisci segnaposto')}
          </Button>
          <small role="status">{bytes} / 32768 B</small>
        </div>
        {bytes > 32768 && <small role="alert">{tr('Inserisci istruzioni leggibili fino a 32 KiB.')}</small>}
      </div>
    </Dialog>
  )
}
export function Remove({ row, close, apply }: { row: InvalidEntry; close: () => void; apply: () => Promise<void> }) {
  return (
    <Dialog
      title={tr('Disinstallare l’estensione?')}
      onClose={close}
      submit={apply}
      footer={
        <>
          <Button onClick={close}>{tr('Annulla')}</Button>
          <Button primary type="submit">
            <Trash2 size={18} />
            {tr('Conferma disinstallazione')}
          </Button>
        </>
      }
    >
      <strong dir="auto">{row.name}</strong>
      <p>
        {tr('Verranno rimosse tutte le versioni da questo progetto. Le chat e i file originali resteranno intatti.')}
      </p>
    </Dialog>
  )
}

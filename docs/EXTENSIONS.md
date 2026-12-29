# EDEN Extensions SDK v1

EDEN Carbon 0.3.1 and later can import small, declarative extensions for one project at a time. This SDK describes the local Plugin and Skill panels. An extension contains text and a choice of built-in operation. The host never loads an interpreter, executable, library, shell command, web page or extra file from a manifest.

For a running tool server, see [Connect an MCP server](MCP.md). The MCP panel has separate project permissions and a review before each request.

## Try a local example

1. Open **Tools → Agents and tools → Plugins & skills → Plugins**. Select **Unique lines** in the local catalog or import [unique-lines.json](extensions/unique-lines.json).
2. Review the content, identity, version, declared license and permission. Install the package in its disabled state.
3. Choose **Enable extension** and approve its single permission for the active project.
4. Type three lines containing `A`, `B` and `A`. **Process text** returns two lines containing `A` and `B`. The plugin only receives what you entered.
5. Choose **Revoke permission** to stop further use. **Uninstall** removes the package, its grant and its local version history in the selected project.

For a reusable writing instruction, open **Skills** and choose **New skill** or import [SKILL.md](extensions/SKILL.md). Review, save and enable the skill. **Prepare draft** displays the exact result. **Open draft in chat** starts a conversation with editable text. Nothing is sent by these actions. Check the content and the selected chat provider before deciding whether to send it. Uninstalling a package leaves copies of its text in existing chats untouched.

These samples are included in the repository and used by the local catalog.

| Example | Capability |
| --- | --- |
| [Text statistics](extensions/text-statistics.json) | Counts whitespace-delimited words, lines, Unicode scalar values and UTF-8 bytes |
| [Unique lines](extensions/unique-lines.json) | Keeps the first instance of each line, matching case and spaces |
| [Markdown checklist](extensions/markdown-checklist.json) | Converts non-empty lines to tasks and retains checked items |
| [Review template](extensions/review-template.json) | Substitutes the text once into a fixed template |
| [Brief summary](extensions/brief-summary.json) | Drafts a request for a summary with uncertainties |
| [Code review](extensions/code-review.json) | Drafts a request for a review of a supplied code sample |

## JSON contract

Import one UTF-8 JSON object with the fields below. The package ID is separate from the internal database row ID. JSON field order on input is free. SHA-256 uses the exact order in this table.

| Field | Rule |
| --- | --- |
| `schema` | Integer 1 |
| `kind` | `plugin` or `skill` |
| `id` | 3–88 ASCII characters, lowercase dotted segments such as `example.word-count`. Each segment begins with a letter, continues with letters, digits or hyphens and ends with a letter or digit. The `eden.` prefix is reserved for the exact bundled examples. Use your own namespace for new packages. |
| `name` | Non-empty single line of up to 96 Unicode scalar values |
| `version` | Stable semantic version such as `1.0.0` |
| `minVersion` | Minimum compatible EDEN version such as `0.3.1` |
| `description` | Single line, 1–500 characters |
| `license` | Declared license, 1–96 characters. Use an accurate identifier where possible. |
| `origin` | Declared source, 1–156 characters, displayed as text only |
| `permissions` | Exactly `["text.transform"]` for a plugin or `["chat.draft"]` for a skill |
| `dependencies` | Empty array `[]`. v1 has no external dependencies. |
| `operation` | Required for a plugin. One of `statistics`, `deduplicate`, `checklist`, `template`. Omit for a skill. |
| `instructions` | Required for a skill or a template. Plain text, 1–32,768 UTF-8 bytes. Omit for all other operations. |
| `sha256` | 64 lowercase hexadecimal characters as described below |

Use three numeric version components. Pre-release suffixes, build metadata, unknown keys, duplicate keys, explicit null fields, extra permissions and incompatible versions are rejected. Keep descriptive fields on one line without leading or trailing whitespace. Use LF for line breaks in instructions. Do not include passwords, API keys, personal information or private content in manifests.

### Calculate integrity

Start with one of the JSON examples. Give a custom plugin its own ID, version, origin and license. Write a compact JSON object in the field order above, omitting `sha256` and absent optionals. Hash the exact UTF-8 bytes, without a BOM, newline or insignificant spaces. Unicode characters remain literal. Encode the digest as lowercase hexadecimal, then include it as `sha256`. The final file may be pretty printed.

The following JavaScript illustrates the calculation for an authoring tool. EDEN does not execute this example or any code supplied by a package.

```js
import {createHash} from 'node:crypto'

function seal(manifest) {
  const keys = [
    'schema', 'kind', 'id', 'name', 'version', 'minVersion',
    'description', 'license', 'origin', 'permissions',
    'dependencies', 'operation', 'instructions'
  ]
  const canonical = Object.fromEntries(
    keys.filter(key => Object.hasOwn(manifest, key)).map(key => [key, manifest[key]])
  )
  const bytes = JSON.stringify(canonical)
  const sha256 = createHash('sha256').update(bytes, 'utf8').digest('hex')
  return {...canonical, sha256}
}
```

The digest detects changes to covered content. A third party can also calculate a valid digest. Establish publisher identity and permission to use a package separately. EDEN displays the origin and license as declarations and makes no author certification.

### Literal substitution

A template must contain exactly one literal `{{input}}`. A skill may use it once or omit it. In the latter case the host appends the supplied text after a blank line. Substitution occurs once. Text such as a script, another placeholder or a URL inside the input stays text. The other tools reject any instructions field.

### SKILL.md subset

Select a single file named `SKILL.md`. Place exactly one simple `name` and one `description` between two `---` lines. Optional matching single or double quotes around a field are stripped. The remaining text contains the instructions. No full YAML parser, nested keys, imports, references, attachments or scripts are supported. The host reads only the file selected by the user. An import creates an independent local skill with version 1.0.0 and computes its initial integrity digest. Check all instructions before activation.

## Lifecycle and isolation

- The catalog ships with EDEN and needs no network. Installation and updates use a file selected by the owner or a built-in manifest.
- Each project has its own installation records. The same package in two projects requires two grants.
- **Update** imports the same ID and kind with a higher version. Editing a personal skill advances its patch version. Editing a bundled example creates a separate personal copy.
- **Previous versions** retains up to five manifests. A rollback can restore only a retained manifest, with its exact checksum. The current version moves into history.
- Installation, update, rollback and backup restore always disable the extension. Review its permission again before use.
- Each operation requires the current project, current installation ID and exact revision. Updates, revocation and uninstallation invalidate stale requests. Pausing or stopping blocks activation and execution. Removal and revocation remain available.
- Corrupt installation records are excluded from execution. The management panel can remove them.
- No background execution, remote catalog, network capability, credentials, file path, chat history or notebook permission is available to an extension. Copying, exporting and creating drafts are separate user actions in the host. This format does not run third-party code and does not provide a sandbox for running it.

## Resource limits

An imported file can be up to 96 KiB. Instructions are limited to 32 KiB. Each tool input is limited to 64 KiB of plain text. CRLF and CR are normalized to LF, and generated text is capped at 250,000 bytes. A project can hold 128 installations. v1 does not define executable plugins, themes, automatic workflows, arbitrary connectors or remote package updates.

## Development checks

Use a synthetic project and run the Rust tests matching `extensions::tests`. The Windows integration scenario runs with `node tests/extensions.mjs --fresh` after the QA build. It checks untrusted files, explicit permissions, local transformations, update and rollback, export, the skill editor, visible chat drafts, restart and removal. It never needs a model or a network connection.

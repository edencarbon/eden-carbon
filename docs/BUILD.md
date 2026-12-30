# Windows build and validation

Use Windows x64 with PowerShell, Git, the Python launcher with Python 3.13, Node.js 22.19 or a compatible later version, npm, Windows tar with 7-Zip support, Microsoft Edge WebView2 Runtime and Visual C++ x64 runtime. Work in a user-writable source checkout. Keep several gigabytes free for dependencies, Rust intermediates and test builds.

## Set up the local toolchain

Review the scripts before running them. The steps download a pinned Rust GNU toolchain, w64devkit, npm dependencies and the CPU and Vulkan runtime files. Build downloads are separate from in-app downloads. The scripts put tools under `.local` and set environment variables in the current shell. Use a fresh PowerShell session for each build.

The pinned Windows x64 GNU build uses Rust's bundled C runtime. Load `tools/env.ps1` before invoking Cargo directly. The script sets the linker option for the x64 time64 name expected by AWS-LC and defaults to two compiler jobs. Set `$env:CARGO_BUILD_JOBS = '1'` first to build serially. Avoid mixing a second winpthreads archive into this build.

```powershell
py -3.13 -B tools/native.py
py -3.13 -B tools/compiler.py
npm.cmd ci --ignore-scripts
py -3.13 -B tools/engine.py
. .\tools\env.ps1
cargo fetch --manifest-path src-tauri/Cargo.toml --locked --target x86_64-pc-windows-gnu
npm.cmd run release
if ($LASTEXITCODE -ne 0) { throw 'Build failed. Keep the previous preview separate.' }
```

The build uses the locked dependencies and the current source checkout. It runs TypeScript, Vite, offline UI fixtures, package checks, the normal Rust tests, a production build and the bundled license inventory test. NSIS, supplementary license texts and a Microsoft SDK archive may be retrieved with fixed hashes on first use. The command creates an unsigned test installer without running it.

Until all checks succeed, the new candidate stays under `.local\release-work`. An earlier build of the same version can still be present after an unsuccessful attempt. Successful replacements keep the old files under `.local\previous-builds`. If power is lost between the two directory moves, look there before rebuilding.

The output folder is `release\test-<version>`, using the version in `package.json`. After a successful build, run these commands from the repository root to locate the installer and compare its hash with the matching line in `SHA256SUMS`.

```powershell
$version = (Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json).version
$outputDir = Join-Path 'release' "test-$version"
$installer = Join-Path $outputDir "EDEN-Carbon-Setup-$version-x64.exe"
Get-FileHash -LiteralPath $installer -Algorithm SHA256
Get-Content -LiteralPath (Join-Path $outputDir 'SHA256SUMS')
```

Each package is staged separately. An unexpected file or directory in the final output folder stops packaging. On a successful local rebuild, the previous preview is retained in `.local/previous-builds/`. The final file list is limited to the setup program, license inventory and texts, payload manifest, release notes and build report.

The build report identifies the revision, local changes, tools, successful steps and signature status. `SHA256SUMS` covers the output files other than itself. A local checksum verifies consistency only. It does not authenticate a publisher.

For missing prerequisites consult the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) and [Microsoft C++ runtime](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) pages. Never bypass a failed hash check. Refresh the pinned version and review its license before rebuilding.

## Tests

```powershell
. .\tools\env.ps1
npm.cmd run check
npm.cmd run test:offline
py -3.13 -B tests/release_files.py
cargo test --manifest-path src-tauri/Cargo.toml --locked --release -- --test-threads=1
.\tools\ui-build.ps1
node tests/languages.mjs --fresh --languages
node tests/window.mjs --fresh
```

After `npm.cmd run build`, `npm.cmd run test:workspace` checks the production UI with synthetic data using a headless installation of Microsoft Edge. Use `node --experimental-strip-types tests/isolated-ui.mjs --headless --chromium` to use a preinstalled Playwright Chromium instead. The test intercepts all page requests, serves the local build in memory, and rejects unexpected host calls. It does not launch the desktop app. These checks complement the separate WebView2 tests.

Omit the scenario flag to check the default workspace, or run one of these scenarios per process. For example, use `npm.cmd run test:workspace -- --assistant-tools` with Edge, or append `--assistant-tools` after `--headless --chromium` in the Node command above.

To keep a separate test build, use `node node_modules/vite/bin/vite.js build --outDir .local/qa-ui/review/dist`. Set `$env:EDEN_TEST_OUTPUT = 'qa-ui/review'` for the test process. With `$env:EDEN_CAPTURE_FIXTURES = '1'`, screenshots of simulated data go to `.local/qa-ui/review/images`. Close the test shell afterwards to return to the default `dist` folder.

| Focus | Flags |
| --- | --- |
| First launch, language selection and loading views on demand | `--first-run`, `--locale-assets`, `--startup` |
| Home, light start and secondary displays | `--home-composition`, `--light-launch`, `--secondary` |
| Storage, draft recovery and switching projects during a reply | `--context`, `--recovery`, `--chat-draft`, `--chat-resume` |
| Find in chat, project search and gaps in older messages | `--chat-find`, `--chat-project-search` |
| Models, download history and connections | `--library-view`, `--history-view`, `--connection-guide`, `--managed` |
| Command search, chat actions and model suggestions | `--palette`, `--shortcuts`, `--assistant-tools` |
| Chat layout, reading during streaming, code blocks and project parameters | `--chat-layout`, `--chat-reading`, `--chat-code`, `--parameters` |
| Provider selection, usage and privacy | `--cloud`, `--vault`, `--activity` |
| Notes, agents and automations | `--coordinator`, `--coordinator-run`, `--notes`, `--librarytags`, `--flow`, `--teamusage`, `--daily`, `--desktop` |
| System metrics, memory and local engines | `--system-metrics`, `--pressure`, `--engineguide`, `--basalt-progress`, `--basalt-return`, `--benchguide` |
| Keyboard navigation, appearance, sidebar and removal of chats and agents | `--rowfit`, `--graphite`, `--rail-alignment`, `--organize` |
| Local speech, calls, setup and image analysis | `--voice`, `--chat-voice`, `--voice-kit`, `--vision` |
| Windows screens, NOCA and agent teams | `--screens`, `--nocachecks`, `--noca-screens`, `--parallelteam` |
| Generation, media services and semantic search | `--generation`, `--managed-media`, `--recall` |
| MCP and phone pairing | `--mcpguide`, `--phone` |

These scenarios use synthetic state and block outbound requests. They cannot validate paid provider accounts or GPU hardware.

For chat regressions, start with `node --experimental-strip-types tests/chat-stream.mjs` and `node --experimental-strip-types tests/chat-find.mjs`. These checks use strings and simulated events. The browser scenarios then cover a reply across project changes, a failed draft write, accented text in rendered Markdown and keyboard navigation through a gap in history. The Rust tests under `jobs::stream::tests` check the matching UTF-16 offsets and the last confirmed database write. They require no model files.

Use `--shortcuts` for direct requests and NOCA controls. Use `--assistant-tools` to check that “Show me my models” opens Installed without a model, stale or unknown suggestions have no controls, and accepting or declining a suggestion does not repeat the message. The offline unit tests cover phrases in five languages and the list of 41 allowed tools. For the Coordinator, `--coordinator` covers the draft and handoffs, while `--coordinator-run` covers a reviewed run with simulated results.

The separate Windows speech probes are ignored by default. They require a dedicated offline directory of approved files matching the names and digests in `src-tauri/components.json`. Set `EDEN_TEST_VOICE_ARCHIVES` in the test shell only. The Italian probe uses the seven runtime archives, the Kokoro model, its tokenizer and the Sara voice. The full installation probe needs all 18 files in the voice group. Run one at a time with sufficient memory for CPU inference. Both import into a temporary directory and check in-memory WAV data without opening a microphone or speaker. The smaller probe uses Sara in Italian. The full probe checks seven distinct voices sequentially in Italian, English, Spanish and French.

```powershell
cargo test --offline --locked --release --manifest-path src-tauri/Cargo.toml --bin eden-carbon --jobs 1 -- components::bundle::voice::tests::kokoro::kokoro_italian_offline_worker --ignored --exact --test-threads=1
cargo test --offline --locked --release --manifest-path src-tauri/Cargo.toml --bin eden-carbon --jobs 1 -- components::bundle::voice::tests::kokoro::kokoro_full_install_offline_worker --ignored --exact --test-threads=1
```

To test transcription, set `EDEN_TEST_PACKAGES` to an isolated directory containing the approved CLI archive and the corresponding Tiny or Turbo file. An installed English or Italian Windows voice supplies synthetic audio in memory. The checks run locally without a microphone.

```powershell
cargo test --offline --locked --release --manifest-path src-tauri/Cargo.toml --bin eden-carbon --jobs 1 -- voice::tests::voice_whisper_synthetic_roundtrip --ignored --exact --test-threads=1
cargo test --offline --locked --release --manifest-path src-tauri/Cargo.toml --bin eden-carbon --jobs 1 -- voice::tests::voice_turbo_synthetic_roundtrip --ignored --exact --test-threads=1
```

Confirm the output reports one test for each command. A filtered run with no matching tests provides no evidence.

Use `--first-run` for language choices and responsive sizing, `--context` for chat excerpts, revocation and delayed responses, `--notes` for revision review, drafts and a large graph, or `--secondary` for GGUF copy and return controls. The default suite exercises the main workspace and handoffs to tools.

The `--daily` scenario exercises summary permissions and report drafts. The `--desktop` scenario draws test pixels in memory, checks their redaction and simulates revocation. Neither test starts background tasks, takes a screenshot of the user’s desktop or calls an AI service.

Use `--flow` to test simulation, a one-use review, source and project changes, expiry and retries in both themes. Use `--recovery` to test restoring the latest failed local request without copying references, sending a message or replacing a draft.

Use `--pressure` for the memory panel and the GPU preference. The `--cloud`, `--vault` and `--activity` scenarios use synthetic providers, simulated credential metadata and offline chat usage, respectively. Their browser fixtures refuse unexpected native calls. No account or real key is required.

### Optional native CPU tests

These tests run actual inference on one CPU thread in a temporary workspace. Complete the build first. Use an authorized copy of `qwen2.5-0.5b-instruct-q4_k_m.gguf` or `smollm2-360m-instruct-q8_0.gguf` already inside the checkout’s `.local` folder. The checks in `src-tauri/src/routines/service_tests.rs` require a regular file, reject links and junctions, and check the model against the catalog.

Run one test per process. Use a fresh PowerShell session in the repository root, adjust the model path, and set `$probe` to one complete name from the table. Confirm that Cargo reports exactly one test passed. Close this session before running other tests so the model settings stay isolated.

| What the test exercises | Exact test name |
| --- | --- |
| Reviewed note-to-report workflow | `routines::service_tests::flow_probe::reviewed_note_to_report_cpu` |
| Two assignments with a dependency | `routines::service_tests::team_probe::reviewed_team_dependency_cpu` |
| Team budget before and after reopening | `routines::service_tests::team_probe::meter::shared_team_budget_cpu` |
| Serial team, interrupted work and recovery | `routines::service_tests::team_probe::soak::reviewed_team_recovery_cpu` |
| Reviewed Coordinator plan with three consecutive agents and result recovery | `routines::service_tests::coord_probe::reviewed_coordinator_plan_cpu` |
| Two tool suggestions in separate English chats, with no tool execution | `routines::service_tests::coord_probe::model_tool_cpu` |
| Unload a resident model and reload the same GGUF | `routines::service_tests::cpu_probe::release_resident_cpu` |
| Italian Windows speech, Tiny, one real chat turn and spoken reply | `routines::service_tests::cpu_probe::voice_call::italian_tiny_gguf_turn` |
| 512-token context overflow, recovery, cancellation and three restarts | `routines::service_tests::continuity::saturated_local_chat_cpu` |

```powershell
. .\tools\env.ps1
$env:EDEN_ROUTINE_CPU_TEST = '1'
$env:EDEN_TEST_MODEL = '.local\qwen2.5-0.5b-instruct-q4_k_m.gguf'
$probe = 'routines::service_tests::flow_probe::reviewed_note_to_report_cpu'
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --bin eden-carbon $probe -- --exact --ignored --test-threads=1
```

For the Coordinator, run `node --experimental-strip-types tests/coordinator-plan.mjs` as well. This reconstructs the reviewed plan from the shared sample. The native test checks the handoff between agents, the one-use approval and the result after reopening the project.

For the team budget test, set `$env:EDEN_TEAM_BUDGET_TEST = '1'` in that test shell before running Cargo. For the team recovery test, set `$env:EDEN_TEAM_SOAK_TEST = '1'` in its own shell. The recovery test interrupts real generation and checks that a dependent step cannot inherit a partial answer.

The optional `model_tool_cpu` probe asks about NOCA status and then, in a fresh chat, asks to see installed models. It expects exactly `noca_status` and `models` as suggestions. It never runs those tools. A plain reply, a truncated proposal or a different suggestion fails this probe. Record the model and outcome separately from the UI checks. A successful turn only covers that prompt and model.

The call test also requires `EDEN_VOICE_CALL_CPU_TEST=1`, a local Italian SAPI voice and `EDEN_TEST_PACKAGES` set to the absolute path of a separate directory containing the approved Whisper CLI and Tiny files. It generates an input phrase in memory, transcribes it, sends a single local turn, synthesizes the reply and revokes permission. No microphone or speaker is opened. Use these variables only in the test shell.

### Windows app and installer checks

The diagnostic build is a separate instrumented executable. It uses a temporary WebView debugging port bound to loopback. Run only on a trusted test account. Rebuild normally before packaging. The package script refuses the instrumented build.

On a dedicated Windows test machine, `.\tools\release.ps1 -TestLifecycle` also creates a separately named installer, checks refusal of an occupied folder and an in-use executable, repeats repairs, removes and reinstalls the test copy, and checks that synthetic user files remain. This changes per-user QA shortcuts and registration during the test.

After that build, run `tests\setup-cycle.ps1 -TestApp` from the repository root in an interactive Windows session to exercise the installed app in its own temporary profile. Set `EDEN_TEST_MODEL` to the absolute path of an authorized, small GGUF to include the native picker, an offline reply and saving a note. The test only removes its own separately named installation. The regular Start shortcut stays in place.

For a model-free pass on a second monitor, leave `EDEN_TEST_MODEL` unset and run `tests\setup-cycle.ps1 -TestAllRecovery -TestApp -RequireSecondary`. This variant starts hidden, requires a fresh profile and a second display, and requests software rendering in the isolated WebView2 instance. It pauses periodic GPU readings for that launch. It stops before interacting if the window is on the primary display.

## Interrupted setup and repair

If setup closed during a repair, close EDEN and start the same installer again. When the saved copies match the embedded file list and the registered installation, setup can put the verified copy back in place. It keeps a second verified copy under `app.pending` when one exists. Exit code 59 means recovery succeeded. Run setup again to complete the repair. Exit code 57 means it stopped to preserve files. Keep `app`, `app.old`, `app.new` and any backup folders in place for inspection. Different builds and partial first installations may require manual recovery.

A normal upgrade preserves the previous build in the next available `app.previous-N` folder. A modified installation may need a repair before uninstallation. These backups and user data remain on disk. After an uninstall, setup may reuse the same location if it contains only verified backups identical to this package. If it finds recognizable backups from a different build, interactive setup can offer an unused neighboring folder. The original copies remain in place. Silent setup never chooses a different folder on its own.

A temporary QA installer built with `--test-installation` uses its own registration. `tests/setup-cycle.ps1 -TestAllRecovery` adds interruption scenarios to its repair tests.

Tests marked ignored have specific prerequisites. Review each test before opting in. Some require an authorized local model, GPU libraries, approved package fixtures, or access to public metadata. Never point tests at a personal workspace, running model service or real API key. Live API billing, clean Windows, WSL2 and additional GPUs require separate testing.

## Preview and stable builds

Review the source, dependencies, licenses, payload, installation and checksum before creating a preview. Mark it as a GitHub pre-release and state clearly that the Windows x64 installer is **unsigned**. A new build needs a higher version number to trigger an update notice on PCs running the previous build.

### Prepare a public preview

Build from a clean Git checkout. After a successful build, check the candidate against that same checkout before copying files. The local check compares the version, commit, signature status and hashes. If the tag exists locally it must point to that commit. The check creates no tag and contacts no service. Stop if the build failed, even when retrying the same commit.

```powershell
py -3.13 -B tools/check_preview.py --tag v0.5.17
if ($LASTEXITCODE -ne 0) { throw 'Preview check failed. Stop before copying the installer.' }
```

1. Match the tag to the version in the project manifests. For example, a candidate for `v0.5.17` would use `EDEN-Carbon-Setup-0.5.17-x64.exe` and `SHA256SUMS.txt`. Keep them outside the source tree and use a separate folder for this review.
2. Copy the reviewed EXE into that folder. From the local `SHA256SUMS`, copy **only the line for this installer** into a plain ASCII file named `SHA256SUMS.txt`. Use the 64 lowercase hexadecimal characters, two spaces and the exact public filename. Omit all paths, other build entries and the checksum file’s own hash.
3. Put the same installer name and SHA-256 in the release notes. The public file is created separately from the local build inventory. Keep binaries and build reports out of source commits.

### Verify the two public files

In PowerShell, open the folder containing the two files. Change only the example installer name for another version. This check reads both files and rejects extra lines, paths or an incorrect digest. It neither runs the EXE nor publishes anything.

```powershell
$installerName = 'EDEN-Carbon-Setup-0.5.17-x64.exe'
$sumsName = 'SHA256SUMS.txt'
$installerHash = (Get-FileHash -LiteralPath $installerName -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
$lines = @(Get-Content -LiteralPath $sumsName -Encoding ASCII -ErrorAction Stop)
if ($lines.Count -ne 1 -or $lines[0] -cne "$installerHash  $installerName") {
    throw 'Check the public installer name and SHA-256 entry.'
}
$sumsHash = (Get-FileHash -LiteralPath $sumsName -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
[pscustomobject]@{ InstallerSHA256 = $installerHash; ChecksumFileSHA256 = $sumsHash } | Format-List
```

After an approved upload, compare each result with the `sha256:` digest of the corresponding asset in the [GitHub release metadata](https://api.github.com/repos/edencarbon/eden-carbon/releases). Require exactly one uploaded copy of each public file with the expected size. Repeat the check on fresh copies from the [release page](https://github.com/edencarbon/eden-carbon/releases) over HTTPS. Stop on any discrepancy.

**Settings → Updates** reads metadata for up to 30 releases from GitHub over HTTPS. A stable release or preview needs both assets with valid digests to appear as a downloadable installer. A newer release without the pair may appear under **Release notes only**. EDEN uses the installer’s API digest for local comparison. Maintainers must still check the contents of `SHA256SUMS.txt`. For files over **128 MiB** or without Web Crypto, use the [manual file check](FAQ.md#check-a-file-manually). A checksum does not authenticate the publisher.

### Before a stable release

Review dependency and data-flow changes, external terms, the notice inventory and source availability. Test clean installation, repair, rollback, uninstall and offline use on fresh supported machines. Obtain a suitable signing identity, check signatures and release hashes, and require a human release decision. This repository does not publish binaries automatically.

## Guida rapida in italiano

Usa un PC Windows x64 e una cartella scrivibile. Installa Git, Python 3.13 con launcher, Node.js e i prerequisiti Microsoft. Leggi i comandi del primo blocco e avviali dalla radice. Scaricano strumenti e dipendenze in cartelle locali. Il risultato è un setup di prova senza firma, senza pesi e senza pubblicazione. Non distribuire questa build come versione stabile. I test facoltativi usano profili isolati. Evita dati personali, modelli non autorizzati e chiavi API reali.

Dopo la compilazione del frontend esegui `npm.cmd run test:workspace` per lo scenario predefinito oppure scegli uno scenario per processo. Per esempio, `npm.cmd run test:workspace -- --assistant-tools` verifica le proposte simulate. Usa `--palette` per la ricerca, `--chat-code` per la copia dei blocchi, `--graphite` per la personalizzazione e `--engineguide` per la gestione di Basalt. La tabella sopra elenca gli altri scenari, inclusi `--coordinator` per preparare il piano e `--coordinator-run` per simularne l’esecuzione.

Le [prove facoltative su CPU](#optional-native-cpu-tests) caricano un modello reale. La prova `model_tool_cpu` verifica se il modello suggerisce di controllare lo stato di NOCA senza avviarlo o interrogarlo.

### Preparare e controllare un’anteprima pubblica

Compila da una copia Git senza modifiche locali. Interrompi la preparazione se la compilazione fallisce. Potresti trovare ancora la copia precedente, con lo stesso numero di versione. Dopo la compilazione riuscita, usa il tag della versione da controllare, per esempio `py -3.13 -B tools/check_preview.py --tag v0.5.17`. Il controllo verifica revisione, stato della firma e impronte dei file. Se il tag esiste già in locale, deve corrispondere alla revisione corrente. Un esito diverso da zero richiede una verifica prima della pubblicazione.

Prima di preparare un’anteprima controlla sorgenti, dipendenze, licenze, contenuto del pacchetto, installazione e codice SHA-256. Su GitHub usa una pre-release con l’avviso **Setup di anteprima senza firma digitale**. Per avvisare chi ha già installato la versione precedente serve un numero di versione più alto.

1. Controlla che il tag corrisponda ai manifesti del progetto. Per un’eventuale anteprima `v0.5.17` prepara in una cartella separata dai sorgenti soltanto `EDEN-Carbon-Setup-0.5.17-x64.exe` e `SHA256SUMS.txt`.
2. Dal file locale `SHA256SUMS` copia **solo la riga del Setup verificato**. Salvala in `SHA256SUMS.txt` come testo ASCII con 64 caratteri esadecimali minuscoli, due spazi e il nome pubblico esatto dell’EXE. Escludi percorsi, altre voci della build e il codice dello stesso file delle somme. Ripeti il nome del Setup e il suo codice nelle note di rilascio.
3. Apri PowerShell nella cartella dei due file e usa il [controllo dei file pubblici](#verify-the-two-public-files). Per un’altra versione modifica solo il nome dell’installer. Il comando legge entrambi i file, senza eseguirli o pubblicarli. `InstallerSHA256` identifica l’EXE, `ChecksumFileSHA256` identifica `SHA256SUMS.txt`.
4. Dopo il caricamento autorizzato, controlla nei [metadati GitHub](https://api.github.com/repos/edencarbon/eden-carbon/releases) che ciascun file compaia una sola volta, con stato `uploaded` e dimensione corretta. Confronta ciascun risultato con il relativo valore `sha256:`. Ripeti il controllo su copie scaricate dalla [pagina della versione](https://github.com/edencarbon/eden-carbon/releases) tramite HTTPS. Fermati se i dati differiscono.

**Impostazioni → Aggiornamenti** legge da GitHub tramite HTTPS i metadati di un massimo di 30 pubblicazioni. Sia le anteprime sia le versioni stabili richiedono entrambi i file con codici validi. Una pubblicazione più recente senza la coppia può comparire in **Solo note di rilascio**. Per il confronto locale EDEN usa il codice dell’EXE fornito dall’API. Chi pubblica deve verificare anche il contenuto di `SHA256SUMS.txt`. Oltre **128 MiB** o senza Web Crypto segui il [controllo manuale](FAQ.md#controllo-manuale). Il codice verifica l’integrità del file senza certificare l’identità dell’autore.

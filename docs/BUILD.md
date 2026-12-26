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
```

The build uses the locked dependencies and the current source checkout. It runs TypeScript, Vite, offline UI fixtures, package checks, the normal Rust tests, a production build and the bundled license inventory test. NSIS, supplementary license texts and a Microsoft SDK archive may be retrieved with fixed hashes on first use. Check the release script output and the files under `release\test-0.5.5`. The test installer is unsigned. No installer is launched by this command.

Each package is staged separately. An unexpected file or directory in the final output folder stops packaging. On a successful local rebuild, the previous preview is retained in `.local/previous-builds/`. The final file list is limited to the setup program, license inventory and texts, payload manifest, release notes and build report.

The build report identifies the revision, local changes, tools, successful steps and signature status. SHA256SUMS covers the output files other than itself. Compare a hash with `Get-FileHash -LiteralPath <file> -Algorithm SHA256`. A local checksum verifies consistency only. It does not authenticate a publisher.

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

Run one optional regression scenario at a time by appending its flag after `--headless` or `--headless --chromium`.

| Focus | Flags |
| --- | --- |
| First launch, storage and chat continuity | `--first-run`, `--secondary`, `--context`, `--recovery` |
| Provider selection, usage and privacy | `--cloud`, `--vault`, `--activity`, `--shortcuts` |
| Notes, agents and automations | `--notes`, `--librarytags`, `--flow`, `--teamusage`, `--daily`, `--desktop` |
| Memory and local engines | `--pressure`, `--engineguide`, `--benchguide` |
| Keyboard navigation and long lists | `--rowfit` |

These scenarios use synthetic state and block outbound requests. They cannot validate paid provider accounts or GPU hardware.

Run the same command with one extra flag at a time. Use `--first-run` for language choices and responsive sizing, `--context` for chat excerpts, revocation and delayed responses, `--notes` for revision review, drafts and a large graph, or `--secondary` for GGUF copy and return controls. Run each scenario in a fresh process. The default suite exercises the main workspace and handoffs to tools.

The `--daily` scenario exercises summary permissions and report drafts. The `--desktop` scenario draws test pixels in memory, checks their redaction and simulates revocation. Neither test starts background tasks, takes a screenshot of the user’s desktop or calls an AI service.

Use `--flow` to test simulation, a one-use review, source and project changes, expiry and retries in both themes. This UI fixture uses a synthetic service. The optional native probes `reviewed_note_to_report_cpu` and `reviewed_team_dependency_cpu` exercise actual local inference with an approved test model.

Use `--recovery` to test restoring the latest failed local request without copying references, sending a message or replacing a draft. The optional native probe `saturated_local_chat_cpu` uses a 512-token window and synthetic projects to exercise context overflow, transcript recovery, cancellation and three restarts. It rejects models outside the two pinned fixtures. Run one native probe per process, with `--exact --ignored --test-threads=1`. See `src-tauri/src/routines/service_tests.rs` for the expected environment and model paths.

Use `--pressure` for the memory panel and the GPU preference. The `--cloud`, `--vault` and `--activity` scenarios use synthetic providers, simulated credential metadata and offline chat usage, respectively. Their browser fixtures refuse unexpected native calls. No account or real key is required.

The diagnostic build is a separate instrumented executable. It uses a temporary WebView debugging port bound to loopback. Run only on a trusted test account. Rebuild normally before packaging. The package script refuses the instrumented build.

On a dedicated Windows test machine, `.\tools\release.ps1 -TestLifecycle` also creates a separately named installer, checks refusal of an occupied folder and an in-use executable, repeats repairs, removes and reinstalls the test copy, and checks that synthetic user files remain. This changes per-user QA shortcuts and registration during the test.

After that build, run `tests\setup-cycle.ps1 -TestApp` from the repository root in an interactive Windows session to exercise the installed app in its own temporary profile. Set `EDEN_TEST_MODEL` to the absolute path of an authorized, small GGUF to include the native picker, an offline reply and saving a note. The test only removes its own separately named installation. The regular Start shortcut stays in place.

For a model-free pass on a second monitor, leave `EDEN_TEST_MODEL` unset and run `tests\setup-cycle.ps1 -TestAllRecovery -TestApp -RequireSecondary`. This variant starts hidden, requires a fresh profile and a second display, and requests software rendering in the isolated WebView2 instance. It pauses periodic GPU readings for that launch. It stops before interacting if the window is on the primary display.

## Interrupted setup and repair

If setup closed during a repair, close EDEN and start the same installer again. When the saved copies match the embedded file list and the registered installation, setup can put the verified copy back in place. It keeps a second verified copy under `app.pending` when one exists. Exit code 59 means recovery succeeded. Run setup again to complete the repair. Exit code 57 means it stopped to preserve files. Keep `app`, `app.old`, `app.new` and any backup folders in place for inspection. Different builds and partial first installations may require manual recovery.

A normal upgrade preserves the previous build in the next available `app.previous-N` folder. A modified installation may need a repair before uninstallation. These backups and user data remain on disk. A temporary QA installer built with `--test-installation` uses its own registration. `tests/setup-cycle.ps1 -TestAllRecovery` adds interruption scenarios to its repair tests.

Tests marked ignored have specific prerequisites. Review each test before opting in. Some require an authorized local model, GPU libraries, approved package fixtures, or access to public metadata. Never point tests at a personal workspace, running model service or real API key. Live API billing, clean Windows, WSL2 and additional GPUs require separate testing.

## Before public binary distribution

Review dependency and data-flow changes, external terms, the notice inventory and source availability. Test clean installation, repair, rollback, uninstall and offline use on fresh supported machines. Obtain a suitable signing identity, check signatures and release hashes, and require a human release decision. This repository does not publish binaries automatically.

## Guida rapida in italiano

Usa un PC Windows x64 e una cartella scrivibile. Installa Git, Python 3.13 con launcher, Node.js e i prerequisiti Microsoft. Leggi i comandi del primo blocco e avviali dalla radice. Scaricano strumenti e dipendenze in cartelle locali. Il risultato è un setup di prova senza firma, senza pesi e senza pubblicazione. Non distribuire questa build come versione stabile. I test facoltativi usano profili isolati. Evita dati personali, modelli non autorizzati e chiavi API reali.

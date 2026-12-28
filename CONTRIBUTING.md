# Contributing to EDEN Carbon

EDEN Carbon is a Windows x64 development preview. This repository contains source and documentation. Unsigned preview installers and their SHA-256 checksums are kept separately in GitHub Releases.

## Pick a starting point

- **Report a bug.** Search existing issues first. Include the commit, Windows version, steps, expected result and what happened. Reproduce with sample data. For a suspected security problem, follow [SECURITY.md](SECURITY.md) before posting.
- **Improve a guide or translation.** Name the screen and language. Include the original wording, proposed wording and what was confusing. Check that placeholders still match in each language.
- **Change behavior.** Describe one user task and its acceptance criteria. For a new runtime or network integration, explain what it downloads, what it sends, how the user approves it and how to stop it.

## Make a small change

Work on a branch in your own checkout. The React and TypeScript interface lives in `src/`. The Tauri service, including permissions and storage, lives in `src-tauri/src/`. Look in `tests/` for a related example.

For example, if you change how Home recognizes an automation request, add a case to [the routing tests](tests/launch.mjs). Check both the intended route and a question containing the same words that should stay in Chat. Opening a draft must leave the user in control of sending it.

Keep sample projects separate from everyday data. Use invented text and dummy credentials. Keep model weights, executables, installers, local paths, private files and diagnostic output out of commits.

## Check the change

For interface work, use PowerShell in the repository root with Node.js 22.19 or a compatible later version and npm. Review the dependency changes first. The first command downloads the locked packages and skips install scripts. Run each line separately and stop on failure.

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run check
node --experimental-strip-types tests/launch.mjs
node --experimental-strip-types tests/routines.mjs
```

Pick additional checks relevant to the change.

| Area | Command |
| --- | --- |
| Creative generation requests | `node --experimental-strip-types tests/generation.mjs` |
| Remote session rules | `node --experimental-strip-types tests/remote.mjs` |
| Team handoffs | `node --experimental-strip-types tests/delegation.mjs` |
| Labels and rendering in five languages | `node tests/localization.mjs` |

These checks need no model or API key. For native changes, use the [Windows build and validation guide](docs/BUILD.md) for toolchain setup, Rust tests and isolated WebView checks. Some test scripts start native programs or change test installations. Review the prerequisites before running a script.

## Send a pull request

1. Explain the problem and how a reviewer can reproduce the change. Link an issue if available.
2. List commands run, results and any checks still pending. For a visual change, mention window size, zoom, mode and theme. Use synthetic data for screenshots.
3. Flag changes to permissions, connections, file formats, backups, dependencies or licenses. Update the [data guide](PRIVACY.md) and relevant user instructions when behavior changes.
4. Review the staged diff and filenames for unrelated changes or sensitive information. Keep the contribution limited to sources, tests and documentation.

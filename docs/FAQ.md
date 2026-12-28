# EDEN Carbon FAQ

[Windows setup](BUILD.md) · [First chat](../README.md#start-a-conversation) · [Data and network guide](../PRIVACY.md)

## Where is the Windows installer?

Open [GitHub Releases](https://github.com/edencarbon/eden-carbon/releases) and select the Windows x64 preview you want. Starting with 0.5.10 the two files under **Assets** are the installer and `SHA256SUMS.txt`. **Download ZIP** on the repository page gives you the source. You can also [build from source](BUILD.md).

**These preview installers are unsigned.** Windows may warn that the publisher is unknown. A matching checksum confirms that the file matches the published bytes. It does not prove who built the file. Check the repository owner and release tag. If you have doubts or the hashes differ, stop.

1. Save both files in the same folder and open PowerShell there.
2. Run `Get-FileHash -Algorithm SHA256 .\EDEN-Carbon-Setup-0.5.10-x64.exe` for this version. Replace the filename for a different version.
3. Compare all 64 characters of the hash with the entry for that filename in `SHA256SUMS.txt` and the release notes. The case of the letters does not matter.
4. Save your work, back up your projects and close EDEN Carbon before updating. Keep Windows security protections enabled.

## Verifica del download

In [Release](https://github.com/edencarbon/eden-carbon/releases) scegli una versione per Windows x64 e scarica il file EXE e `SHA256SUMS.txt`. Le anteprime sono **senza firma digitale** e Windows potrebbe mostrare un avviso. Apri PowerShell nella cartella dei file e usa il comando del punto 2 con il nome dell’installer. Confronta tutte le 64 cifre esadecimali con il file e con le note della stessa versione. Maiuscole e minuscole sono equivalenti. Se i valori differiscono o hai dubbi, fermati. Il controllo verifica l’integrità del file ma non certifica l’identità dell’autore. Salva il lavoro, esegui una copia di sicurezza dei progetti e chiudi EDEN prima di aggiornare.

## Does a new commit update my installed copy?

An installed copy keeps the code it was built from. Download and install the new preview or build it from source to update. **Settings → Updates** checks published GitHub releases, including previews that have an installer and a checksum file. EDEN never installs a commit or launches a downloaded installer for you.

## What do I need for offline chat?

Start with a small, compatible GGUF text model you have permission to use. Weights are separate. In **Model Hub**, import an existing file or review and approve a catalog download while connected. Select the local model in **Chat**, use a short context and send a simple question. The test package includes a CPU runtime. CUDA, PyTorch and a paid API are optional.

For offline use, enable **Local only** in your profile after obtaining the files you need. This setting also blocks some connections to other applications on the same PC. See the [network guide](../PRIVACY.md) for what each integration can receive.

## Why is my model missing or slow?

Check that the file finished downloading and that its format is supported by the selected runtime. A catalog match alone cannot confirm compatibility. If memory is tight, try a smaller model or reduce the context length.

EDEN checks available physical memory and the remaining Windows commit limit before launching its local GGUF server. An existing model can still occupy memory when you request a different configuration. If the check fails, the current server stays in place. You can unload an idle model in **System** and retry.

The check allows for model size, context and a reserve for the rest of the PC. EDEN also samples memory while loading and between streamed chunks. It can stop its own local server if the reserve disappears. These checks are estimates. Other programs, GPU memory, external services and periods without a response can affect the result.

In **Advanced** mode, open **Engines and GPU** and compare the devices available on your machine with the same model, prompt and context. Measurements describe that workload. For an existing Basalt, Strata or Ollama service, check the endpoint and model in **Connections**.

## Can I pause GPU monitoring?

In **Settings → Engines and components** turn **GPU monitoring** off. Home and System continue to show CPU and memory. To pause readings for a single launch, run `"EDEN Carbon.exe" --no-gpu-monitor` from the directory containing the application. This leaves your saved preference unchanged.

The setting controls periodic queries for GPU statistics. Engine discovery, benchmarks, rendering the window and GPU inference are independent. If you want CPU inference, choose CPU as the engine before loading a model.

## How can I try an automation without sharing my files?

Use the [sample meeting note](AUTOMATIONS.md). Save the note, choose **Automate**, set a goal and check **Preview and costs**. Select **Save the result as a new note** only if you want to keep a separate result. Review each step before starting the sequence.

If **Suggest steps with local AI** is unavailable, enter a goal, select an installed local model and check whether work is paused or stopped. Asking for a suggestion sends the goal to a local coordinator. Review the suggested steps before approving a run. You can also write the steps yourself.

## Do I need NOCA, an API or ComfyUI?

| Task | What to set up |
| --- | --- |
| Local chat or a text routine | A compatible local model and runtime. |
| Use a hosted model | Choose a service in **[Connections](CONNECTIONS.md)**, authorize a key and select a model. Review the content before each send. Account access and usage charges are separate. |
| Generate an image or short video | The experimental [Generate panel](GENERATION.md) needs a separate local ComfyUI service and matching weights. Check the service if a cancelled job still appears active. |
| Ask NOCA for a written plan | Set up the [dedicated WSL2 environment](NOCA.md) and connect a managed Basalt model. Enter `/noca plan` in **Chat**. You review the request and decide which steps to carry out. |
| Use a temporary Linux desktop | Start the NOCA session, enter `/noca screens` and [set up the desktops](NOCA-CONTROLS.md#use-a-temporary-linux-desktop). You can skip the model and the NVIDIA agent. Stopping a desktop, changing projects or exiting EDEN discards its temporary files. |
| Preview a Windows monitor | Enter `/screens` and choose [what to show](DESKTOP.md#screens). The preview needs no model or Linux installation. |

## Where are my projects and how do I protect them?

Open **Spaces** to select a project. Check its archive or trash if an item is missing. To recover a removed space, open **Deleted spaces**. Before a permanent deletion, confirm you have the right backup and a copy of any external media you still need.

Use **More → Backup** to create a project archive. Use **Library → Folders** for a readable exchange of notes and supported attachments. An export can include material excluded from AI memory. The workspace and these copies are unencrypted. Store them privately and keep separate copies of external files.

## How do I report a problem?

For ordinary bugs, see [Contributing](../CONTRIBUTING.md). Include the commit and a short example with invented data. If a problem could disclose data or bypass approval, use the [security reporting instructions](../SECURITY.md) before posting anything publicly.

# EDEN Carbon FAQ

[Windows setup](BUILD.md) · [First chat](../README.md#start-a-conversation) · [Data and network guide](../PRIVACY.md)

## Where is the Windows installer?

[Verifica del download in italiano](#verifica-del-download)

Open [GitHub Releases](https://github.com/edencarbon/eden-carbon/releases) over HTTPS. Check the owner `edencarbon`, repository `eden-carbon` and version tag. Under **Assets**, download the Windows x64 installer and `SHA256SUMS.txt` for that tag. **Download ZIP** gives you the [source code](BUILD.md).

**Preview installers are unsigned.** Windows may warn that the publisher is unknown. A matching SHA-256 confirms the bytes match the reference. It cannot identify the publisher. Keep Windows security protections enabled.

### Check a file in EDEN

1. In EDEN 0.5.11 or later, open **Settings → Updates → Check now** while online. EDEN reads public release information over HTTPS from `api.github.com`. **Release date** and **Last successful check** show different events.
2. Check **Published installer** for the version and the **Preview** or **Stable** label. **Release notes only** can show a newer version without a verifiable installer. The file check still applies to the installer named in the panel.
3. Expand **Verify downloaded installer**. If the version matches your download, select **Choose installer to verify**. EDEN reads the file on this PC and compares it with GitHub’s SHA-256 for the EXE, without uploading or running it. A saved result from the last successful release check also works offline.

The built-in comparison supports files up to **128 MiB**. Use the manual check for larger files, a first installation or another version. If Web Crypto is unavailable or EDEN cannot read the file, the panel shows a PowerShell command for the published installer.

### Check a file manually

1. Open PowerShell in the folder containing both downloads. For version 0.5.16, run `Get-FileHash -Algorithm SHA256 -LiteralPath '.\EDEN-Carbon-Setup-0.5.16-x64.exe'`. For another version, use its exact filename. This command only reads the file.
2. Compare all 64 hexadecimal characters with the line for that filename in `SHA256SUMS.txt` and the release notes. Letter case does not matter. **Stop if a reference is missing, the values differ or you have doubts about the source.**
3. Installation is a separate step. Save your work, back up your projects and close EDEN before starting the verified installer yourself. Check the file again if it changes.

## Verifica del download

Apri [GitHub Releases](https://github.com/edencarbon/eden-carbon/releases) tramite HTTPS. Controlla che il progetto sia `edencarbon/eden-carbon` e scegli il tag della versione desiderata. Da **Assets** scarica il Setup per Windows x64 e `SHA256SUMS.txt` della stessa versione. **Download ZIP** contiene i [sorgenti](BUILD.md#guida-rapida-in-italiano).

**I Setup di anteprima sono senza firma digitale.** Windows potrebbe segnalare un autore sconosciuto. La corrispondenza del codice SHA-256 conferma che i dati coincidono con il riferimento, senza certificare l’identità dell’autore. Mantieni attive le protezioni di Windows.

### Controllo in EDEN

1. Dalla versione 0.5.11, connettiti a Internet e apri **Impostazioni → Aggiornamenti → Controlla adesso**. EDEN legge le informazioni pubbliche da `api.github.com` tramite HTTPS. **Data di pubblicazione** e **Ultimo controllo riuscito** indicano due momenti distinti.
2. In **Setup pubblicato** controlla il numero della versione e la dicitura **Anteprima** o **Stabile**. **Solo note di rilascio** può indicare una versione più recente priva di un Setup verificabile. Il confronto riguarda sempre il file indicato nel pannello.
3. Apri **Verifica il Setup scaricato**. Se la versione corrisponde, premi **Scegli il Setup da verificare**. EDEN legge il file sul PC e confronta il codice SHA-256 dell’EXE con quello fornito da GitHub, senza inviare o eseguire il file. I dati salvati all’ultimo controllo riuscito consentono il confronto anche offline.

La verifica integrata funziona con file fino a **128 MiB**. Per file più grandi, la prima installazione o una versione diversa, usa la procedura manuale. Se Web Crypto non è disponibile o EDEN non riesce a leggere il file, il pannello mostra il comando PowerShell per il Setup pubblicato.

### Controllo manuale

1. Apri PowerShell nella cartella dei due file scaricati. Per la versione 0.5.16 esegui `Get-FileHash -Algorithm SHA256 -LiteralPath '.\EDEN-Carbon-Setup-0.5.16-x64.exe'`. Per un’altra versione usa il nome esatto del relativo file. Il comando legge soltanto il file.
2. Confronta tutti i 64 caratteri esadecimali con la riga dello stesso file in `SHA256SUMS.txt` e con le note della versione. Maiuscole e minuscole sono equivalenti. **Fermati se manca un riferimento, i valori differiscono o hai dubbi sull’origine del file.**
3. L’installazione è un passaggio separato. Salva il lavoro, esegui una copia di sicurezza dei progetti e chiudi EDEN prima di avviare il Setup verificato. Se il file cambia, ripeti il controllo.

Per iniziare dopo l’aggiornamento, vedi [Primi passi](FIRST-STEPS.it.md), [voce e visione](VOICE-AND-VISION.it.md) e [finestre di Windows](DESKTOP.md#schermi-in-italiano).

## Does a new commit update my installed copy?

An installed copy keeps the code it was built from. Download and install a newer verified preview or [build from source](BUILD.md). Reopening EDEN can check for updates if you enabled that option. Installation always requires a separate action.

## What do I need for offline chat?

Start with a small, compatible GGUF text model you have permission to use. Weights are separate. In **Model Hub**, import an existing file or review and approve a catalog download while connected. Select the local model in **Chat**, use a short context and send a simple question. The test package includes a CPU runtime. CUDA, PyTorch and a paid API are optional.

For offline use, enable **Local only** in your profile after obtaining the files you need. This setting also blocks some connections to other applications on the same PC. See the [network guide](../PRIVACY.md) for what each integration can receive.

## Can I give a service a bigger context than my GGUF?

Yes. Connect the service and open **Chat → Parameters → Project settings → Advanced settings**. Choose the context and response limit, then select **Apply**. The settings panel shows which model will use them. With Basalt, the context per request must fit the window of the running model. Reducing the context from the menu can lower the response limit too. The menu shows the new maximum before you select it.

The two limits apply to that connection. Save a preset to reuse them later. Disconnecting or switching to a different API model clears the override and restores the local defaults, capped by the new service's window if known. Your GGUF keeps its original limits. The project's token budget still applies to the whole chat. A token budget does not set a spending limit with the provider.

## Why does Basalt read from the SSD after startup?

A loaded model can still read parts of its file from storage when GPU memory and RAM cannot hold it all. This may slow replies even if the engine stays running. In the local 0.5.17 build, [Mistral 5 Nano](MODELS.md#mistral-5-nano-mxfp4-on-windows) uses one slot. If memory is tight, choose a smaller context before loading it. **Context per request** and **Response limit** adjust the current chat within the loaded window.

## Perché Basalt legge dall’SSD dopo l’avvio?

Se la memoria della GPU e la RAM non contengono tutto il modello, Basalt può continuare a leggerne alcune parti dal file. Le risposte possono rallentare anche se il motore resta attivo. Nella versione locale 0.5.17 [Mistral 5 Nano](MODELS.md#mistral-5-nano-mxfp4-su-windows) usa un solo slot. Se hai poca memoria, scegli un contesto più piccolo al caricamento. **Contesto per richiesta** e **Limite risposta** regolano la chat entro la finestra caricata.

## Why is my model missing or slow?

Check the active profile in **Model Hub → Installed**. Clear the search, choose **All** if shown and select **Check local files**. If your models belong to another profile, use **Switch profile**. [Find an existing model](FIRST-STEPS.md#already-have-a-model) before downloading it again.

Check that the download finished and the runtime supports the format. If memory is tight, try a smaller model or reduce the context length.

EDEN checks available memory and the Windows commit limit before launching a local GGUF server. If another model is still loaded and the check fails, the current server stays in place. Enter `/unload` in **Chat**, choose an idle model and select **Free VRAM** or **Free RAM**. The file and chats stay on disk.

The check allows for model size, context and a reserve for the rest of the PC. EDEN also samples memory while loading and between streamed chunks. It can stop its own local server if the reserve disappears. These checks are estimates. Other programs, GPU memory, external services and periods without a response can affect the result.

Open **Tools → Models and services → Engines and GPU → Comparison**. Compare devices with the same model, prompt and context. Measurements describe that workload. For an existing Basalt, Strata or Ollama service, check the endpoint and model in **Home → Connections → Manual server**.

## Can I pause GPU monitoring?

In **Settings → Engines and components** turn **GPU monitoring** off. To see CPU and memory readings, open **Tools → System** and select **System**.

For one launch in your usual profile, choose [EDEN Carbon (Light)](CHAT-AND-PROFILES.md#open-eden-without-starting-a-model) or run `& ".\EDEN Carbon.exe" --light` in PowerShell from the application folder. The older `--no-gpu-monitor` option on its own opens the standard profile and may still start a model. Neither option changes your preferences.

The setting controls periodic queries for GPU statistics. Engine discovery, benchmarks, rendering the window and GPU inference are independent. If you want CPU inference, choose CPU as the engine before loading a model.

## How can I try an automation without sharing my files?

Use the [sample meeting note](AUTOMATIONS.md). Save the note, choose **Automate** and set a goal. Select **Save the result as a new note** only if you want to keep a separate result. Choose **Review plan** and check each step before starting the sequence.

If **Suggest steps with local AI** is unavailable, enter a goal, select an installed local model and check whether work is paused or stopped. Asking for a suggestion sends the goal to a local coordinator. Review the suggested steps before approving a run. You can also write the steps yourself.

## Do I need NOCA, an API or ComfyUI?

| Task | What to set up |
| --- | --- |
| Local chat or a text routine | A compatible local model and runtime. |
| Dictate or speak to a local model | [Set up voice](VOICE-AND-VISION.md#set-up-voice) in **Components**. **Dictate** creates an editable draft. **Call** sends each phrase to a local GGUF or EDEN-managed Basalt. |
| Read or analyse one image | [Windows OCR](DESKTOP.md#read-a-screenshot) reads text. For descriptions or icons, check the [local vision files](VOICE-AND-VISION.md#analyse-one-image). |
| Use a hosted model | Choose a service in **[Connections](CONNECTIONS.md)**, authorize a key and select a model. Review the content before each send. Account access and usage charges are separate. |
| Generate an image or short video | The experimental [Generate panel](GENERATION.md) needs a separate local ComfyUI service and matching weights. Check the service if a cancelled job still appears active. |
| Ask NOCA for a written plan | Set up the [dedicated WSL2 environment](NOCA.md) and connect a managed Basalt model. Enter `/noca plan` in **Chat**. You review the request and decide which steps to carry out. |
| Use a temporary Linux desktop | Start the NOCA session, enter `/noca screens` and [set up the desktops](NOCA-CONTROLS.md#use-a-temporary-linux-desktop). You can skip the model and the NVIDIA agent. Stopping a desktop, changing projects or exiting EDEN discards its temporary files. |
| Arrange windows or preview a monitor | Enter `/noca pc`, then choose [Arrange windows](DESKTOP.md#arrange-windows-apps) or **Choose what to show**. Both work without Linux, a model or network access. |

## Where are my projects and how do I protect them?

Open **Spaces** to select a project. Check its archive or trash if an item is missing. To recover a removed space, open **Deleted spaces**. Before a permanent deletion, confirm you have the right backup and a copy of any external media you still need.

Use **Tools → System → Backup** to create a project archive. Use **Tools → Notes and research → Library → Folders** for a readable exchange of notes and supported attachments. An export can include material excluded from AI memory. The workspace and these copies are unencrypted. Store them privately and keep separate copies of external files.

## How do I report a problem?

For ordinary bugs, see [Contributing](../CONTRIBUTING.md). Include the commit and a short example with invented data. If a problem could disclose data or bypass approval, use the [security reporting instructions](../SECURITY.md) before posting anything publicly.

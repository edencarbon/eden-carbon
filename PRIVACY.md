# Data and network guide

This document describes the development preview. It helps you choose what to send or keep. It does not cover the separate policies of Windows, an API provider, a model publisher or a service you run yourself.

## On this computer

- EDEN has no developer analytics endpoint or EDEN user account. Its default workspace is under `%LOCALAPPDATA%\local.eden.carbon\Dati`. Other profiles and optional environments can have separate folders under the same application directory.
- Conversations, generated replies, project preferences, local names, saved notes, earlier versions, selected content, transfer status, jobs and measurements can persist on disk. Imported files, database journals, search indexes, archives and exports may contain private information. Windows and WebView2 may maintain additional caches.
- Workspace data is not encrypted by the app. A project boundary is an organizational feature within one Windows account. Protect that account, disk and backups. Never paste passwords or access tokens into a prompt, note or bug report.
- The managed llama.cpp runtime uses a local process and a loopback interface. Imported files are untrusted input. Verify the publisher and digest. A checksum alone cannot establish that a file is safe.
- Local service connections use a loopback address. A separate service can log or forward data under its own configuration. Confirm its behavior before sharing any content.
- A cloud API key stays in the running connector by default. EDEN keeps it out of the workspace database and backups. You can explicitly save a verified key in Windows Credential Manager for the current profile, project, provider and host. Selecting a saved key and authorizing the connection are separate steps. Disconnecting ends the session. Removing a saved key leaves an open session connected. A restored project on the same PC and Windows account may match the same credential. Remove saved keys before deleting your project or uninstalling the app. Entries left behind are manageable in Windows under `EDEN Carbon/API/v1/`. The app cannot control clipboard history, system memory, crash dumps or other applications. Revoke compromised keys with the provider.

Importing a folder reads supported local files, keeps a preview in memory, and writes a copy into a new project after confirmation. The report can contain relative filenames. Copied PDF and image files are stored as attachments and never sent to a text model. The exported folder includes all project attachments and active notes, including notes excluded from AI memory. Only save it to a destination you trust.

When you connect EDEN-managed Basalt, the profile keeps a pending model choice for that project. It contains a random identifier and, when available, the package digest. It does not store a server address, access key, prompt or recording. After disconnection EDEN checks this record before switching the chat to a local GGUF, including after a restart. Confirming the local choice clears it. Reconnecting replaces it. Permanently removing the project clears it. Project exports and EDEN Remote omit this record.

## Local chat history and Windows controls

Since 0.5.12, an ordinary text conversation with built-in GGUF or EDEN-managed Basalt includes recent completed exchanges in the same chat by default. EDEN reads the history from this profile's database. It includes earlier question and reply text, which may contain sensitive details. It does not retrieve the earlier attachments again. Turn off **Use chat history** for one send or start a new chat. This default does not apply to a cloud API, a manually configured service, a voice call or NOCA.

In the local 0.5.17 development build, **Send** or **Enter** sends an ordinary chat message directly to the connected Basalt model managed by EDEN on this PC. Check the selected model, text, attachments, references and history setting first. There is no second confirmation. A manual server, including Basalt on the same PC, or a cloud API still shows a preview and requires confirmation for each message.

**This PC** opens local Windows controls. The app list shows application names. Window changes require a selection and confirmation. Opening Notepad can restore your existing tabs. EDEN does not pass a filename or read those tabs. These controls do not give the chat model the contents of your screen or permission to operate other applications on its own.

## Chat actions and model suggestions

With the **Chat** task selected and no attachments or references, EDEN can recognize a direct request in English, Italian, Spanish, French or German. Check for **Local action** before sending. “Show me my models” opens Installed on this PC. “Start NOCA” opens local controls. EDEN handles the recognized action without sending the phrase to your chat provider. Text you type can still be saved as a local draft. Choosing **Send as text** puts the phrase back on the normal chat path.

For a relevant question about EDEN, the app may add instructions and a fixed list of [41 tool identifiers](src/assistant/actions.json) to the model request. The guide requires a context setting of at least 1,024 tokens and uses part of that space. It contains no inventory of your files, screens or installed models. A manual server or cloud API preview shows the added text before you approve sending it. A cloud provider may charge for those tokens even if you later decline a suggestion. The budget estimate in tokens is separate from the provider's final price.

The model may suggest a single tool or just reply. A suggestion can be wrong. EDEN displays it for your decision and keeps the existing review steps. NOCA can show local status before you decide whether to start or stop it. A suggestion cannot supply arbitrary commands, paths or tool arguments. Opening a chat from history does not restore permission to act on an old suggestion.

To turn off both natural language actions and model suggestions for this window, clear **Chat tools → EDEN actions in chat**. Explicit slash commands remain available.

## Project memory

Keyword search works without an additional model. If you choose semantic search, EDEN uses the optional E5 model on your CPU. Building the index stores numeric representations of passages, source identifiers, revisions, text positions and expiry times in the project database. Treat this index as private data. New entries can last 7, 30 or 90 days, or until you remove them. Editing, archiving or excluding a source makes the old passages unavailable to search.

Review a passage before copying it into a draft or an agent's context. Clearing an index leaves the original notes and any text already copied to drafts, conversations, completed runs, exports and backups in place. See [local assistant](docs/local-assistant.md) for controls.

## Desktop assistant

Opening **Screens** with `/screens` reads the positions and sizes of your Windows monitors. The display map contains no screenshots. **Show windows** requires confirmation and briefly lists eligible app names on the selected monitor. Windows process and window identity checks are local. EDEN keeps temporary identifiers in memory, reads no document titles and can bring a window to the front only when you select it. The Windows preview sends no simulated mouse clicks or keyboard input to other applications. With `/noca pc` you can also review a request to maximize, restore or tile a compatible window. Each placement needs its own Windows confirmation. EDEN keeps the recent action list only in memory. Agents receive no list of applications and cannot confirm these operations.

**Choose what to show** requests one silent preview through the Windows picker. Anyone looking at the Carbon window can see the chosen source. Hide notifications and sensitive information first. The preview stays on this PC and ends when you stop it, hide Carbon, leave the view, change chat or project, or reach ten minutes. Choosing **Read text**, **Ask a question** or **Find buttons** under **Use a still frame** stops the stream and copies one frame to the editor. Analysis requires separate approval. NOCA, agents and cloud services receive no live frames.

Changing focus alone can leave a preview running. Carbon stops sharing before its minimize button acts. While you are choosing or viewing a source, Carbon also checks whether Windows has minimized its window and stops sharing as soon as it detects this. A late picker result is discarded. Restoring the window does not restart the preview. The system may take a moment to release its indicator.

[Desktop assistant](docs/DESKTOP.md) reads one image at a time. Open a file, paste a screenshot, or use the optional Windows picker to choose a single window. The preview stays on this PC. Crop and redact sensitive areas before you approve a scan. Windows OCR receives the edited image in grayscale. You can stop a scan or dismiss the tool. A system picker may stay open after you stop, but EDEN discards its late result.

Review the recognized lines before adding them to a draft. That second confirmation saves the text in the project like any other unencrypted draft. Sending the message is a separate action. An image can contain misleading instructions. Check the text before sending it to a model or sharing it with a service.

[Local vision](docs/VOICE-AND-VISION.md) can offer a description or a list of detections for the current local chat. You can review this text and add it as a quote within two minutes. This saves the quote to the existing draft. The image stays out of the draft. The approval is valid once and expires on a chat or project change. Connected cloud and external endpoints are excluded.

## NOCA commands and temporary Linux desktops

The [NOCA commands](docs/NOCA-CONTROLS.md) open local controls. EDEN excludes the command and its goal from chat history and sends neither to the chat provider. **Review goal** prepares a local preview. Only **Generate a plan** sends the reviewed text and instructions through the NOCA router in WSL to the selected managed Basalt model. EDEN attaches no chat history, project files or screen images. The router and model service may have their own logs.

Enter `/noca screens` to open **NOCA virtual screens** and see the controls for temporary Linux desktops. Setup downloads files from Docker and Ubuntu to build a shared image. The running desktop containers share the WSL kernel and have no network connection or Windows drive mounts. The surrounding Linux services can still use the network. Avoid entering passwords or private data.

Starting a desktop, viewing it and enabling mouse and keyboard input are separate actions. Previews show Linux desktop images locally. When control is enabled, EDEN forwards supported input to that desktop only. Press **Esc** or click outside the desktop to release control. Windows and Linux clipboards stay separate. Opening a desktop gives agents no view or control of Linux or Windows.

**Hide previews** leaves desktops running. Stopping a desktop or NOCA, switching projects or closing EDEN discards the affected desktops’ files. The shared image and installed WSL environment can remain on disk. Treat temporary storage as unsuitable for secrets or anything you need to keep.

## Voice, plugins and skills

[Voice controls](docs/VOICE-AND-VISION.md) use Windows speech or optional CPU packages for Whisper Tiny, Whisper Large v3 Turbo and Kokoro. You can check the components before enabling a microphone. Windows manages device permissions. **Dictate** adds the recognized phrase to an editable draft. You decide when to send it. EDEN drops temporary audio after use.

**Call** requires a separate approval to reopen the microphone and send each recognized phrase automatically. Calls last up to 20 minutes in the foreground. Each turn allows 30 seconds of speech. GGUF uses the local chat context. EDEN-managed Basalt gets the latest phrase only. Neither external endpoints nor cloud models can take calls. Press **Esc** to end a call. Ending it does not erase the transcribed messages or replies already saved to chat.

A [plugin or skill](docs/EXTENSIONS.md) contains text and declares one of the supported operations. EDEN stores its definitions and revisions with the project. Restored packages require a fresh grant. Check the entire draft, including inserted instructions, before sharing it with a model or service.

## Teams and approvals

A local team plan records the objective, responsibilities and dependencies. A confirmed task stores an independent copy of the exact approved text, including any note or earlier result you chose. Editing a note later does not change that copy. Saving or restoring a plan never starts inference. The backup includes the plan and its history, without its running jobs or approvals.

## Local automations and creative generation

Drafts on Home can persist for the current app session, separately for each project. Routines keep the instructions, source material needed for the run, results and usage in the local workspace. A suggestion request uses the goal and coordinator instructions. A saved routine template contains a goal and agent tasks and may be included in a project backup. Never paste passwords or keys into those fields. Text copied from an external tool can include misleading instructions. Read it before using it as a new draft.

**Components → ComfyUI** optionally downloads a portable Windows archive from GitHub after approval. GitHub and its file hosts receive your IP address and the requested file. EDEN stores the archive locally, checks its SHA-256 against its built-in list and can copy it to a folder you choose. This exported copy remains when you remove the cached download. You extract the archive yourself. Review the external program’s network and data settings before use.

**Start from EDEN** is optional. The folder picker checks the portable Python executable and ComfyUI entry script. Only your separate confirmation starts Python. EDEN rechecks those files and supervises the process until you stop it, switch projects or exit EDEN. It runs with your Windows permissions and can access files and the network. Choose only a trusted installation. You can also start the service yourself and use **Service already running**.

The experimental [Generate](docs/GENERATION.md) panel can request specific model files from Hugging Face after approval. The service and its download hosts receive the file requests and the network address. Copies placed in the selected ComfyUI models folder are separate from EDEN's files. Connection checks use loopback on this PC. After approval, generation sends the prompt and settings to your separate ComfyUI process. That service may keep images and prompt history. Turning off metadata does not clear its history. Review that service’s configuration and storage separately.

## EDEN Remote

[EDEN Remote](docs/REMOTE.md) is optional and disabled on startup. A user must choose an address and certificate on the PC before an HTTPS listener can run. EDEN uses a native picker for the local PFX or P12 file and does not save the selected certificate or password in its workspace. This version requests a temporary key in memory and refuses to start if a supported key is unavailable. Older preview versions could leave an imported key in Windows. Use a dedicated certificate. A browser or operating system may retain an address or history even after a session closes.

A paired device can receive authorized task counts. A submitted question, queue action or completed answer needs its own review on the PC. A question approved for local chat becomes part of the project. Treat a shared answer as a copy outside your control. Device names are self-reported. Compare the verification code in person and revoke unexpected sessions. Ending a connection cannot erase anything already seen or saved on another device.

## When network contact occurs

| Action | Destination and data |
| --- | --- |
| Search or inspect a public model | Hugging Face receives the query, filters, repository or revision. File downloads can use the site's storage and delivery infrastructure. |
| Acquire optional software | The publisher or distributor shown on the component card receives a package request. See the [component manifest](src-tauri/components.json). CUDA backend packages use the llama.cpp release host. |
| Ask for a version check | The public GitHub release API receives a request for this repository. No conversation or local model inventory is required. The optional startup check is disabled by default. |
| Research a public topic | After review, Wikipedia and/or Crossref receive the search phrase, selected filters and headers. Search snippets and citations are untrusted. EDEN does not fetch the linked articles. Reviewed source notes are stored like other notes. |
| Connect an MCP server | The chosen server receives the protocol handshake and tool catalog request. An approved call sends the named tool and the reviewed arguments. An optional Bearer token is held in memory for that HTTPS session. A tool may contact other services or change data. Disconnecting ends the EDEN session and cannot undo actions already taken by the server. |
| Connect an API account | The chosen provider receives authentication and model-list requests. Sending a message transmits the selected model, request parameters, instructions and approved content. Review history, attachments and quoted notes before confirming. OpenRouter forwards requests to a provider for the chosen model. Azure uses the specific resource you enter. [Connection details](docs/CONNECTIONS.md) |
| Set up the experimental NOCA environment | Ubuntu package repositories, project release hosts and container registries may receive package requests. Services running inside Linux and any endpoint you configure have their own network behavior. The launcher stores component versions and past checks beside the dedicated WSL instance. The Linux keyring uses a host-bound systemd credential. The WSL disk and host account still need normal system protection. Stop NOCA before shutting down WSL. |
| Install missing prerequisites | With confirmation, the installer requests Microsoft's WebView2 or Visual C++ installer. The Microsoft setup program can make further requests. |

Network operators and providers can see connection metadata such as an IP address and time. Providers set their own usage, retention, billing and account rules. Check each provider's terms and your permission to transmit the material before connecting. Do not send sensitive content by default.

Use **Settings → Data and privacy** to restrict EDEN to local use. This setting is an application control, not a system firewall. It cannot retrieve data already sent, disable a third-party program or stop Windows networking.

## Retention and removal

Closing a chat or uninstalling the app keeps its data. A note can have older revisions, and copies can exist in reports and backups. To retire a workspace, first close EDEN, identify the correct profile, and review and export what you want to keep. Remove only that workspace's files and any copies you control. Do not remove a shared model directory or Linux distribution without checking ownership and backups. Provider-side deletion and API key revocation must be handled through the relevant provider.

For issues, use the [project tracker](https://github.com/edencarbon/eden-carbon/issues) with a minimal synthetic example. Reports are public. Do not attach real workspace files, personal paths or secrets.

## Sintesi in italiano

Con il compito **Chat** e senza allegati o riferimenti, EDEN riconosce le richieste dirette in italiano, inglese, spagnolo, francese e tedesco. Quando compare **Azione locale**, «Mostrami i modelli» apre Installati e «Avvia NOCA» mostra i controlli locali. La frase non va al servizio di chat. Il testo digitato può restare in una bozza locale. **Invia come testo** ripristina il normale invio in chat.

Per una domanda pertinente su EDEN, l’app può aggiungere alla richiesta una guida con i nomi dei [41 strumenti](src/assistant/actions.json). La guida richiede un contesto impostato ad almeno 1.024 token e occupa una parte dello spazio disponibile. Non contiene l’inventario dei file, degli schermi o dei modelli installati. Con un server manuale o un’API cloud puoi leggerla nell’anteprima di invio. Il fornitore può addebitare i token aggiuntivi anche se poi rifiuti la proposta. La stima del budget in token è distinta dal prezzo finale.

Il modello può suggerire uno strumento, sbagliare o rispondere solo con del testo. Puoi rifiutare la proposta. Restano valide le normali verifiche. NOCA può mostrare lo stato locale prima della conferma di avvio o arresto. Il modello non può specificare comandi arbitrari, percorsi o parametri degli strumenti. Riaprire una chat non riattiva le vecchie proposte. Da **Strumenti della chat → Azioni di EDEN nella chat** puoi disattivare la funzione per questa finestra. Restano disponibili i comandi che iniziano con `/`.

In **Chat**, `/schermi` mostra la mappa dei monitor Windows. Per vedere una finestra o uno schermo scegli la sorgente nel selettore di Windows. L’anteprima resta sul PC, senza audio, e non invia clic o tasti alle app. L’analisi di un fotogramma richiede una conferma separata.

I [comandi NOCA](docs/NOCA-CONTROLS.md#comandi-e-schermi-noca) aprono controlli locali. Comando e obiettivo restano fuori dalla cronologia e dal servizio della chat. **Esamina obiettivo** prepara l’anteprima. Solo **Genera un piano** invia testo e istruzioni al modello Basalt scelto tramite il router NOCA in WSL. EDEN esclude cronologia, file e immagini dello schermo. Router e servizio possono conservare registri propri.

Con `/noca schermi` puoi aprire i controlli dei desktop Linux temporanei. Durante la configurazione EDEN scarica da Docker e Ubuntu i file per l’immagine condivisa. I contenitori dei desktop condividono il kernel WSL e non hanno rete né dischi Windows montati. I servizi Linux circostanti possono usare la rete. Evita password e dati riservati.

Avvio, visualizzazione e controllo sono scelte separate. **Attiva controllo** inoltra clic e tasti supportati solo al desktop Linux selezionato. **Esc** o un clic all’esterno rilasciano il controllo. Gli appunti restano separati. Gli agenti non ricevono accesso a Linux o Windows. **Nascondi anteprime** lascia i desktop attivi. Perdi i file temporanei quando fermi il desktop o NOCA, cambi progetto o chiudi EDEN. L’immagine condivisa e l’ambiente WSL possono restare sul disco.

La ricerca per parole funziona senza un modello aggiuntivo. Se crei l’indice semantico, E5 usa la CPU e salva nel progetto rappresentazioni numeriche dei passaggi, riferimenti e scadenze. Puoi scegliere 7, 30 o 90 giorni oppure conservare i nuovi dati fino alla cancellazione. Le modifiche, l’archiviazione e le esclusioni rendono indisponibili i vecchi passaggi. Cancellare l’indice lascia intatte le note, le copie di sicurezza e le citazioni già inserite. Trovi i comandi nella [guida locale](docs/local-assistant.it.md).

Le squadre conservano il piano e una copia del testo confermato per ogni incarico. EDEN Remote è facoltativo e parte spento. Serve un certificato HTTPS dedicato e attendibile. Questa versione richiede una chiave temporanea in memoria. Le anteprime precedenti potevano lasciare una chiave importata in Windows. Verifica il codice sui due schermi e controlla ogni richiesta. Un dispositivo può conservare i contenuti che gli hai già inviato.

Dalla 0.5.12 le chat di testo con GGUF integrato e Basalt gestito includono automaticamente gli scambi completi recenti della stessa chat. Il testo può contenere dati sensibili. Gli allegati passati non vengono ricaricati. Puoi disattivare **Usa la cronologia** per un invio o iniziare una nuova chat. Questa impostazione automatica esclude API esterne, servizi manuali, chiamate vocali e NOCA.

Nella versione locale di sviluppo 0.5.17, se usi Basalt gestito da EDEN, premendo **Invia** o **Invio** mandi il messaggio di chat direttamente al modello collegato su questo PC. Controlla prima modello, testo, allegati, riferimenti e cronologia. Non c’è una seconda conferma. Con un server manuale, anche Basalt sullo stesso PC, o un’API cloud, ogni messaggio richiede ancora l’anteprima e la conferma.

**Questo PC** apre controlli Windows locali. L’elenco delle app mostra i nomi delle applicazioni. Per intervenire scegli le finestre e conferma. Blocco note può riaprire le sue schede. EDEN lo avvia senza passare file e senza leggere le schede. Il modello non ottiene il contenuto dello schermo né il controllo autonomo di altre app.

EDEN salva chat, note, versioni, modelli importati, preferenze e operazioni nell’account Windows. I dati non sono cifrati dall’app. La disinstallazione li conserva. Proteggi anche copie, cronologia degli appunti e file esportati.

La chat con il motore integrato usa il PC. Le ricerche nel catalogo, i download, i controlli aggiornamenti, i prerequisiti e i servizi API possono contattare servizi esterni. Per i server manuali e le API cloud, controlla nel riepilogo anche allegati, istruzioni e cronologia. Le chiavi API restano nella sessione, salvo salvataggio esplicito nel Gestore credenziali di Windows. Le chiavi salvate possono restare dopo la rimozione dell’app o il ripristino di un backup. Rimuovi quelle salvate prima di eliminare un progetto. La rimozione della chiave e la disconnessione sono separate. OpenRouter inoltra il testo a un fornitore del modello selezionato. Revoca le chiavi esposte presso il fornitore.

**Impostazioni → Dati e privacy → Solo locale** limita EDEN. I servizi separati, Windows e le applicazioni installate mantengono le proprie regole. Per cancellare dati chiudi prima l’app, verifica il profilo corretto e salva ciò che vuoi conservare. Le segnalazioni pubbliche devono usare esempi inventati e privi di dati personali.

Apri `/noca pc` per scegliere un monitor Windows. Ogni richiesta di ingrandire, ripristinare o affiancare una finestra richiede la tua conferma. L’elenco delle app e le operazioni recenti restano in memoria sul PC. Agenti e modelli non ricevono l’elenco. Puoi aggiungere un risultato di [visione locale](docs/VOICE-AND-VISION.it.md) alla bozza della chat locale dopo aver letto il testo. Hai due minuti per confermare. Si salva solo la citazione. L’invio è separato.

La voce usa Windows oppure i componenti facoltativi Whisper Tiny, Whisper Large v3 Turbo e Kokoro su CPU. **Detta** aggiunge il testo alla bozza. **Chiamata** richiede la conferma per riaprire il microfono e inviare ogni frase trascritta al modello locale per un massimo di 20 minuti. Ogni turno permette 30 secondi di parlato. GGUF usa il contesto della chat. Basalt gestito da EDEN riceve l’ultima frase. EDEN scarta l’audio e conserva i messaggi in chat. Premi **Esc** per chiudere.

Plugin e skill sono testi salvati nel progetto. Controlla le bozze prima dell’invio. La ricerca web trasmette termini e filtri solo dopo conferma a Wikipedia e/o Crossref. Un server MCP riceve i dati di connessione e gli argomenti delle chiamate confermate. La disconnessione non annulla le operazioni già effettuate sul server.

## Creative projects

Images and self-contained 3D sources can be embedded in local projects and their saved versions. Exports are separate files. The editor converts imported raster images to sRGB and omits the original metadata. Media editing uses a temporary local proxy and a waveform. Project versions retain edits, source name, fingerprint and subtitle text. You must reconnect the original clip after reopening. Saved versions can be included in a project backup. Temporary previews, recovery drafts and original video or audio files are excluded. Export work explicitly before deleting a project.

## Optional image and video generation

Opening **Creative studio → Generate** loads a built-in catalog. A separate check reads the model files you select and contacts the specified ComfyUI service on `127.0.0.1`. Local-only mode blocks that connection. A check expires after ten minutes and covers a single generation. Only after you review and approve the request does EDEN send the prompts, model filenames, settings and a fixed workflow to this service.

Choose an installation you trust. ComfyUI runs outside EDEN and can retain prompt history, files and previews. Its startup options do not guarantee isolation from other software or the network. Cancellation can leave a job running in ComfyUI. Check the service if you need to stop it. Closing EDEN or deleting a project does not remove copies stored by ComfyUI. Adding an image as a layer can save a local project draft. A video export is a separate file.

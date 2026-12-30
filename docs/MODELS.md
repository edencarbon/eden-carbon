# Local models

Open **Model Hub → Installed** in the profile that owns your files. **Library entries** counts rows, including support files such as a vision projector. With fewer results, `2 / 5` means two visible entries out of five. **Selected** marks the current choice. **In memory** means EDEN has loaded it.

Open **Choose a model** in a chat to check the same status on each GGUF. **In use** marks the loaded model attached to this chat. After a switch, the previous model can still show **In memory** while the next one shows **Selected**. For Basalt, **Not running** means the engine still needs to start.

1. Check the profile name. If the download belongs to a different profile, choose **Switch profile** and open that profile in a separate window. Restored backups keep their own profile and hide this action.
2. Search by model name, file, format, repository or quantization. For example, enter `Glimmer NVFP4`. Select a result to see its action and file details.
3. If an entry is missing, choose **Check local files**. This checks locations already known to this profile, including an active secondary GGUF location. Connect the drive before checking.
4. If EDEN finds a completed file with an incomplete registration, select **Verify and recover**. EDEN checks the full SHA-256 digest and, for chat models, the GGUF header. It leaves the original file and current chat selection intact. Use **Downloads** to resume a partial transfer.
5. To add your own single GGUF, choose **Import GGUF** and select it through Windows. EDEN reuses a matching managed copy after verification. A new file needs space for a managed copy. Keep the original.

**Two GGUF files with the same name?** Look for a label such as `#1234abcd · Local model` in **Installed** and the chat model picker. The prefix shows the first eight characters of the file’s SHA-256 fingerprint. EDEN extends it if needed. Type the full prefix in **Installed** or press **Ctrl+K** and paste it. Opening the result shows the file details and keeps your current chat model.

**Import succeeded but selection failed?** Choose **Retry selection** or **View in Installed**. The file is already registered. You can select it again without importing another copy.

**Moved a Basalt or Strata file?** In **Installed**, run **Check local files** and select the missing model. Choose **Choose local copy → Select and verify**. EDEN checks the SHA-256 digest and copies the matching file to this profile. Keep enough free space for the copy. This works offline and leaves your original and cleared history intact. If the file is absent and you have no copy, **Download again** lets you review the original repository, revision, file, size, license and digest before confirming. A locked file, a changed copy or a partial file blocks replacement.

**Interrupted during the last step?** In **Downloads**, choose **Resume** for a paused transfer or **Retry** after an error. EDEN checks for a completed model or a complete `.part` file before requesting more data. In offline mode, use **Check local copy** to verify a complete file without connecting. An incomplete transfer still needs the network to finish.

**Already cancelled?** Cancelling removes the partial file. Clearing history removes only the list entry. If the final model had already been saved before the interruption, use **Installed → Check local files → Verify and recover**. EDEN only restores the registration after a full content check. The cleared history stays empty.

**Check local files** checks availability and file size. For Whisper Tiny, Whisper Turbo, Kokoro, E5 and Studio it covers the copies managed by EDEN. It leaves external ComfyUI folders alone. **File not checked** means a transfer was busy or its registration could not be validated. Run the check again after downloads finish. Use **Verify file** for a full integrity check on a chat model.

If a GGUF uses the **second model folder**, reconnect its drive and check again. If you cannot reconnect it, choose **Tools → System → Storage → Switch back to originals…**. After you confirm, EDEN checks the originals for the whole group before switching. If a check fails, the second folder stays active. Models added after the move still use the original folder. For a missing file there, select **Select original GGUF**.

| What you have | Where to use it |
|---|---|
| Text GGUF | Choose **Use in chat**. A connected API or local chat service will be disconnected. In an automation setup, **Use in plan** keeps the chat connection. |
| Basalt managed by EDEN | Follow [Basalt setup](#set-up-basalt-in-eden). Stop the running Basalt model before switching. |
| External Basalt server | Choose **Components → Basalt → ZIP only**. Extract and configure it separately, load the model and start the server. Choose **Connect external server** and enter its port and model ID. |
| Strata | In **Components → Strata**, choose **Verify and show installer** after downloading. Open the EXE in Windows. Load a model and start the server in Strata, then choose **Connect Strata** in EDEN and enter the port and model ID. |
| Qwen3-VL and its matching projector | Choose **Describe the image** to open Local vision. Both files need the supported revision. |
| OmniParser V2 | The ONNX detector needs the OmniVision-2 CPU runtime. If it is missing, choose **Open OmniVision-2 in Components** to [set it up](DOWNLOADS.md#after-setup). Return to the model and choose **Detect icons and indicators** to review an image in Local vision. |
| Whisper Tiny or Whisper Turbo | Use **Chat → Dictate**. Both models need the shared Whisper engine. [Check voice setup](VOICE-AND-VISION.md#set-up-voice) if a file is missing. |
| Kokoro 82M | Choose **Read reply** under a saved answer. Reading requires the audio runtime and a voice for the selected language. For calls, add speech recognition in the same language. |
| Multilingual E5 | Open **Components** to manage note memory. E5 uses the GGUF format for note retrieval. |
| Studio image and video weights | Choose **Generate** to manage the recipe and check any exported copies in your selected ComfyUI folder. |
| Auxiliary file, split GGUF or another package | Check the file details. A separate application or the remaining files may be required. |

Installed files are separate from running services. Opening the list, checking local files and recovering a registration do not start a model, take screenshots or contact a provider.

## Free memory or delete a file

**Switch from managed Basalt to GGUF.** In **Chat**, open **Loaded models** or send `/unload` by itself. Choose **Free VRAM** next to Basalt. **Disconnect chat** alone leaves Basalt running. Wait for any jobs to finish and disconnect NOCA if prompted. Your files, chats and startup preferences stay in place.

Choose a GGUF with **Use in chat**. **Open chat** only opens the conversation. If EDEN asks before the first message, check the model name before choosing **Confirm send**.

To load the selected GGUF before sending, open **Tools → System**, select **System** and find **Local processes**. Use **Check memory again** if prompted. Once the previous model is unloaded, choose **Load model** or **Load GGUF**.

To switch back, choose **Return to Basalt** when available or open **Tools → Models and services → Connections → Basalt on this PC**. Unload the GGUF if prompted, then choose **Start and connect Basalt**.

**Delete a copy from disk.** In **Model Hub → Installed**, select the file and choose **Delete from PC**. If it is loaded, use **Free VRAM** or **Free RAM** in the dialog. For a chat GGUF, follow the action EDEN shows.

| Action | What to do |
|---|---|
| **Jobs** or **Downloads** | Finish or cancel the task using the file. Wait for any active transfer to finish. |
| **Storage** | For a second model folder, choose **Switch back to originals… → Verify and use originals**. This checks the whole group and keeps the secondary copies on disk. |
| **Agents** | Edit the agent, choose **Use project model** or a different GGUF, then **Save agent**. |
| **Node studio** | Select the **Model** node, choose **Inherit from project** or a different GGUF and wait for **Saved**. |
| **Unlink from …** | For a preset named Study, choose **Unlink from Study → Disconnect**. Repeat for each affected preset. The active preset stays selected. Each keeps its settings and uses the project’s model. The file stays on disk. |
| **Spaces** | Another project uses the file. Check **Archive** and **Trash** too. If the entire space is missing, check **Deleted spaces**. Restore the project if needed, open it and review the same file there. |

Choose **Retry** or reopen the file to check again. Review the name and size before confirming **Delete from PC**. This removes the EDEN copy. Imported originals and chats stay on your PC. [Clearing download history](DOWNLOADS.md) keeps the files.

## Set up Basalt in EDEN

The local EDEN Carbon 0.5.17 development build requires **Basalt 0.12.0**. Install it through **Components** even if you have the engine from EDEN 0.5.16. EDEN keeps the earlier installation separate. Your model files stay in **Model Hub → Installed**.

This Windows x64 build targets **NVIDIA Blackwell with Compute Capability 12.0**. Installing the files does not establish GPU compatibility. EDEN checks the GPU and available memory when you start the engine. Without a suitable GPU and driver, use a text GGUF with the CPU engine.

1. Open **Components → Engines → Basalt → Managed by EDEN**. Review the **19 archives** in **Details**. Choose **Download and set up** once. If you have the files already, use **Import folder** and **Verify and install**.
2. EDEN checks the SHA-256 digest of each archive and verifies the installed files against the manifest. The installation includes a separate Python interpreter, libraries, CUDA and FFmpeg DLLs for this profile. It leaves drivers unchanged and launches no model. Use **Verify** to recheck the installation later.
3. Choose **Manage Basalt** to open **Connections → Basalt on this PC**. Select a compatible model. If the list is empty, check the profile in **Model Hub → Installed** first. Use **Find Basalt models** if you need a download and online access is enabled. Check the memory estimate and select **Start and connect Basalt**.

If the engine fails verification at startup, follow the [Basalt recovery steps](local-assistant.md#if-basalt-verification-fails) before trying again.

The managed engine supports [local agents](AGENTS-GUIDE.md) and [NOCA planning](NOCA.md). [External servers](CONNECTIONS.md#set-up-a-local-service) connect to chat separately.

### Mistral 5 Nano MXFP4 on Windows

These steps cover **Mistral 5 Nano 95B Unbound MXFP4** in Basalt v2 format on Windows x64. The profile is still under validation. [Basalt 0.12.0](https://github.com/jesdga95/basalt/releases/tag/v0.12.0) fixes a crash that could occur while reading long prompts (#4180).

1. In **Model Hub → Installed**, select the `.basalt` file and choose **Open Basalt setup for this model**. If you need the file, use the **Basalt** filter in **Online catalog** and review the source, license and download size first. Switching from another loaded model requires a separate unload.
2. Expand **Memory and model details** and look for **GPU + RAM**. If the label is missing, check the file and engine version. Check available VRAM and RAM separately. If either is low, close unused apps and choose **Refresh Basalt status**.
3. Open **Reasoning and startup settings**. Choose the context before loading. Presets include **8K**, **16K**, **32K**, **64K**, **100,000 tokens**, **128K**, **256K**, **512K** and **1M**. Nano uses **one slot**. Start with 8K if memory is tight. Choose a reasoning level and select **Start and connect Basalt**. Once you see **Chat connected**, choose **Open chat**. Check your draft, attachments and history setting before pressing **Enter**. Ordinary chat messages go directly to the local model.
4. For an optional plan, choose **Open NOCA** in Basalt. Follow the [NOCA setup and connection steps](local-assistant.md#plan-a-task-with-noca). Opening the page keeps the model running and leaves the connection for you to approve.
5. To release memory, wait for requests to finish. If NOCA is connected, save any temporary desktop work and choose **Stop NOCA**. In Chat, enter `/unload` and choose **Free VRAM** beside Basalt. This unloads the model from GPU and system memory and keeps its file.

From **Home** or **Chat → Choose a model**, **Load** uses the last successful startup settings for that Basalt file in your profile. The arrow beside the button lets you choose tokens and reasoning before starting. Cancel or press **Esc** to keep your old settings. For the first manual Nano launch, EDEN suggests **100,000 tokens** by default. Existing automatic startup plans keep their settings.

**Which limit should I change?**

| What you need | Where to change it |
|---|---|
| More room for history, instructions and the reply | Unload the model and choose a larger window in **Reasoning and startup settings**. The **1M** preset uses **1,048,576 tokens**, the [Mistral 5 architecture limit](https://github.com/jesdga95/basalt/blob/v0.12.0/docs/models/mistral5.md). |
| Less context for a request | In **Chat → Parameters → Context per request**, choose a value within the loaded window. Instructions, history, attachments, your message and the reply share this space. |
| A shorter reply | Lower **Response limit**. This caps the reply and can leave more room for history. Changing either chat limit keeps the model loaded. |

Basalt can read parts of the model from its file on the SSD when they do not fit in GPU memory and RAM. These reads can slow down later replies even while the engine stays loaded. Disk activity alone does not mean Basalt restarts for each message.

## Missing a personal profile after an update?

If the profile is still on this PC, opening the updated app once with its personal shortcut can register it in the profile list. A regular launch may start Basalt if automatic startup is enabled for that project. [Light start](CHAT-AND-PROFILES.md#open-eden-without-starting-a-model) opens your verified default profile and skips automatic model loading.

If a shortcut with `--profile-id` fails, check the drive and [find the existing profile](CHAT-AND-PROFILES.md#find-a-personal-profile). Keep its window closed. From another profile choose **Profile → Switch profile → Find existing profiles → Find and register**. This optional check looks only in EDEN’s local `Profili` folder. It checks each eligible profile identifier and adds a small `.eden-personal` file to each recognized folder. It leaves databases, chat content and models untouched. Open profiles, restored copies, links and databases with pending changes are skipped.

# Modelli locali

Apri **Model Hub → Installati** nel profilo che contiene i file. **Voci in libreria** conta le righe, compresi i file di supporto come il proiettore per la visione. Se restringi la ricerca, `2 / 5` indica due voci visibili su cinque. **Selezionato** indica la scelta corrente. **In memoria** indica che EDEN ha caricato il modello.

Apri **Scegli modello** nella chat per vedere lo stesso stato su ogni GGUF. **In uso** identifica il modello caricato e collegato alla chat. Quando cambi modello, il precedente può restare **In memoria** mentre il nuovo è **Selezionato**. Per Basalt, **Da avviare** indica che il motore deve ancora partire.

1. Controlla il nome del profilo. Se hai scaricato il modello con un altro profilo, scegli **Cambia profilo** e aprilo in una finestra separata. Le copie ripristinate da un backup mantengono il proprio profilo e nascondono questo comando.
2. Cerca per nome, file, formato, repository o quantizzazione. Puoi provare `Glimmer NVFP4`. Seleziona un risultato per vedere come usarlo.
3. Se manca un modello, collega il disco e premi **Controlla i file locali**. EDEN controlla i percorsi già registrati nel profilo, compresa l’eventuale posizione secondaria dei GGUF.
4. Se il file è completo ma la registrazione è interrotta, premi **Verifica e recupera**. EDEN confronta l’impronta SHA-256 e controlla l’intestazione dei GGUF per la chat. Conserva il file originale e il modello selezionato. Per un trasferimento parziale usa **Download**.
5. Per un GGUF singolo già sul PC, scegli **Importa GGUF** e seleziona il file in Windows. Dopo la verifica EDEN riutilizza la copia gestita se è identica. Un file nuovo richiede spazio per la copia. Conserva l’originale.

**Due GGUF con lo stesso nome?** In **Installati** e nella scelta del modello in chat vedrai un’etichetta come `#1234abcd · Modello locale`. Il prefisso mostra i primi otto caratteri dell’impronta SHA-256 del file. EDEN lo allunga se necessario. Scrivilo per intero in **Installati** oppure premi **Ctrl+K** e incollalo. Aprendo il risultato puoi vedere i dettagli senza cambiare il modello della chat.

**Importazione riuscita ma selezione fallita?** Premi **Riprova selezione** o **Vedi in Installati**. Il file è già registrato. Puoi sceglierlo di nuovo senza importare un’altra copia.

**Hai spostato un file Basalt o Strata?** In **Installati**, premi **Controlla i file locali** e seleziona il modello mancante. Scegli **Scegli copia locale → Seleziona e verifica**. EDEN confronta l’impronta SHA-256 e salva una copia identica nel profilo. Serve spazio libero per la copia. Funziona anche offline, conserva il file originale e lascia vuota la cronologia già cancellata. Se il file manca e hai perso la copia, **Scarica di nuovo** ti mostra origine, revisione, nome del file, dimensione, licenza e impronta prima della conferma. Un file bloccato, modificato o parziale impedisce la sostituzione.

**Il download si è interrotto alla fine?** In **Download** premi **Riprendi** se il trasferimento è in pausa oppure **Riprova** dopo un errore. EDEN controlla se il modello o il file `.part` sono già completi prima di chiedere altri dati. In modalità **Solo locale** usa **Verifica copia locale** per verificare un file completo senza collegarti. Per terminare un trasferimento incompleto serve la rete.

**Hai già annullato?** L’annullamento elimina il file parziale. Cancellare la cronologia rimuove solo la voce dall’elenco. Se il modello finale era già sul disco prima dell’interruzione, usa **Installati → Controlla i file locali → Verifica e recupera**. EDEN ripristina la registrazione dopo il controllo completo del contenuto. La cronologia già cancellata resta vuota.

**Controlla i file locali** verifica la disponibilità e le dimensioni. Per Whisper Tiny, Whisper Turbo, Kokoro, E5 e Studio controlla le copie gestite da EDEN. Le cartelle esterne di ComfyUI restano escluse. **File non controllato** indica un trasferimento occupato o una registrazione che EDEN non riesce a convalidare. Riprova dopo i download. Per un controllo d’integrità completo di un modello di chat usa **Verifica file**.

Se un GGUF usa la **seconda cartella dei modelli**, ricollega il disco e ripeti il controllo. Se il disco resta indisponibile, scegli **Strumenti → Sistema → Archiviazione → Torna agli originali…**. Dopo la conferma EDEN verifica tutti gli originali del gruppo prima di cambiare cartella. Se la verifica fallisce, resta attiva la seconda cartella. I modelli aggiunti dopo lo spostamento usano ancora la cartella originale. Se lì manca un file, scegli **Seleziona il GGUF originale**.

| File | Come usarlo |
|---|---|
| GGUF di testo | Seleziona **Usa nella chat**. L’eventuale servizio locale o API si scollega. Durante la preparazione di un’automazione, **Usa nel piano** mantiene la connessione della chat. |
| Basalt gestito da EDEN | Segui la [configurazione di Basalt](#configurare-basalt-in-eden). Ferma il modello già avviato prima di cambiarlo. |
| Server Basalt esterno | Scegli **Componenti → Basalt → Solo ZIP**. Estrai e configura Basalt separatamente, carica il modello e avvia il server. Premi **Collega server esterno** e inserisci la porta e l’ID del modello. |
| Strata | Dopo il download scegli **Componenti → Strata → Verifica e mostra installer**. Apri il file EXE in Windows. Carica un modello e avvia il server in Strata, poi premi **Collega Strata** in EDEN e inserisci la porta e l’ID del modello. |
| Qwen3-VL con il proiettore corrispondente | Premi **Descrivi l’immagine** per aprire Visione locale. Servono entrambi i file della revisione supportata. |
| OmniParser V2 | Il rilevatore ONNX richiede il motore CPU OmniVision-2. Se manca, scegli **Apri OmniVision-2 in Componenti** per [configurarlo](DOWNLOADS.md#dopo-la-configurazione). Torna al modello e scegli **Rileva icone e indicatori** per controllare un’immagine in Visione locale. |
| Whisper Tiny o Whisper Turbo | Usa **Chat → Detta**. Entrambi i modelli richiedono il motore Whisper condiviso. Se manca un file, [controlla la configurazione della voce](VOICE-AND-VISION.it.md#configura-la-voce). |
| Kokoro 82M | Premi **Leggi risposta** sotto una risposta salvata. Servono il motore audio e una voce per la lingua scelta. Per le chiamate aggiungi il riconoscimento vocale nella stessa lingua. |
| Multilingual E5 | Apri **Componenti** per gestire la memoria delle note. E5 usa il formato GGUF per cercare nelle note. |
| Pesi per immagini e video di Studio | Apri **Genera** per gestire la ricetta e controllare le copie esportate nella cartella ComfyUI che hai scelto. |
| File ausiliario, GGUF suddiviso o altro pacchetto | Consulta i dettagli del file. Può servire un altro programma o il resto del pacchetto. |

I modelli installati e i servizi in esecuzione sono distinti. Consultare la lista, controllare i file e recuperare una registrazione non avvia modelli, non cattura lo schermo e non contatta fornitori.

## Liberare memoria o eliminare un file

**Passare da Basalt gestito a GGUF.** In **Chat** apri **Modelli in memoria** o invia solo `/libera`. Premi **Libera VRAM** accanto a Basalt. Con il solo comando **Scollega chat**, Basalt rimane in esecuzione. Attendi la fine dei lavori e scollega NOCA se richiesto. Conservi i file, le chat e le preferenze di avvio.

Scegli un GGUF con **Usa nella chat**. **Apri chat** apre solo la conversazione. Se EDEN chiede conferma al primo messaggio, controlla il nome del modello prima di premere **Conferma invio**.

Per caricare il GGUF selezionato prima di inviare, apri **Strumenti → Sistema**, scegli **Sistema** e cerca **Processi locali**. Se richiesto, premi **Ricontrolla la memoria**. Liberata la memoria del modello precedente, scegli **Carica modello** o **Carica GGUF**.

Per tornare indietro, premi **Torna a Basalt** quando disponibile oppure apri **Strumenti → Modelli e servizi → Connessioni → Basalt sul PC**. Se richiesto, libera la memoria del GGUF, poi premi **Avvia e collega Basalt**.

**Eliminare una copia dal disco.** In **Model Hub → Installati** seleziona il file e premi **Elimina dal PC**. Se è caricato, nella finestra premi **Libera VRAM** o **Libera RAM**. Per un GGUF di chat segui l’azione proposta da EDEN.

| Azione | Come procedere |
|---|---|
| **Lavori** o **Download** | Completa o annulla il lavoro che usa il file. Attendi la fine di eventuali trasferimenti attivi. |
| **Archiviazione** | Se usi una seconda cartella, scegli **Torna agli originali… → Verifica e torna agli originali**. EDEN controlla tutto il gruppo e conserva le copie sul secondo disco. |
| **Agenti** | Modifica l’agente, scegli **Eredita dal progetto** o un altro GGUF e premi **Salva agente**. |
| **Studio nodi** | Seleziona il nodo **Modello**, scegli **Dal progetto** o un altro GGUF e attendi **Salvato**. |
| **Scollega da …** | Per un preset chiamato Studio premi **Scollega da Studio → Scollega**. Ripeti per ogni preset indicato. Il preset attivo resta selezionato. Ciascuno conserva i parametri e userà il modello del progetto. Il file rimane sul disco. |
| **Spazi** | Il file serve a un altro progetto. Controlla anche **Archivio** e **Cestino**. Se manca tutto lo spazio, apri **Cestino spazi**. Se serve, ripristina il progetto, aprilo e ricontrolla lo stesso file. |

Premi **Riprova** o riapri la scheda del file. Verifica nome e dimensioni prima di confermare **Elimina dal PC**. EDEN elimina la propria copia. Gli originali importati e le chat restano sul PC. [Svuotare la cronologia dei download](DOWNLOADS.md#download-in-italiano) conserva i file.

## Configurare Basalt in EDEN

La versione locale di sviluppo EDEN Carbon 0.5.17 richiede **Basalt 0.12.0**. Installalo da **Componenti** anche se hai il motore di EDEN 0.5.16. La versione precedente resta separata. I modelli rimangono in **Model Hub → Installati**.

Questa versione per Windows x64 richiede una **GPU NVIDIA Blackwell con Compute Capability 12.0**. L’installazione dei file da sola non conferma la compatibilità. EDEN controlla la GPU e la memoria disponibile all’avvio del motore. Se non hai una GPU e un driver adatti, usa un GGUF di testo con il motore CPU.

1. Apri **Componenti → Motori → Basalt → Gestito da EDEN**. Controlla i **19 archivi** in **Dettagli**. Premi una volta **Scarica e configura**. Se hai già i file, scegli **Importa cartella** e **Verifica e installa**.
2. EDEN controlla l’impronta SHA-256 di ciascun archivio e confronta i file installati con il manifesto. L’installazione include un interprete Python separato, le librerie e le DLL CUDA e FFmpeg per questo profilo. Lascia invariati i driver e non avvia modelli. Puoi ripetere il controllo con **Verifica**.
3. Premi **Gestisci Basalt** per aprire **Connessioni → Basalt sul PC**. Seleziona un modello compatibile. Se la lista è vuota, controlla prima il profilo in **Model Hub → Installati**. Se ti serve un download e l’accesso online è attivo, scegli **Cerca modelli Basalt**. Controlla la stima della memoria e premi **Avvia e collega Basalt**.

Se la verifica del motore fallisce all’avvio, segui la [procedura di recupero di Basalt](local-assistant.it.md#se-la-verifica-di-basalt-fallisce) prima di riprovare.

Con il motore gestito puoi usare gli [agenti locali](AGENTS-GUIDE.md#il-tuo-primo-agente-locale) e i [piani di NOCA](NOCA.md). I [server esterni](CONNECTIONS.md#set-up-a-local-service) si collegano separatamente alla chat.

### Mistral 5 Nano MXFP4 su Windows

Questi passaggi riguardano **Mistral 5 Nano 95B Unbound MXFP4** in formato Basalt v2 su Windows x64. Il profilo è ancora in fase di verifica. [Basalt 0.12.0](https://github.com/jesdga95/basalt/releases/tag/v0.12.0) corregge un problema che poteva arrestare il motore durante la lettura di richieste lunghe (#4180).

1. In **Model Hub → Installati** seleziona il file `.basalt` e scegli **Apri Basalt con questo modello**. Se ti manca il file, usa il filtro **Basalt** in **Catalogo online** e controlla origine, licenza e dimensioni prima di scaricarlo. Se hai già un altro modello in memoria, liberala prima di passare a Mistral.
2. Apri **Memoria e dettagli del modello** e cerca la dicitura **GPU + RAM**. Se manca, controlla il file e la versione del motore. Verifica separatamente VRAM e RAM disponibili. Se una delle due è insufficiente, chiudi le app inutilizzate e premi **Aggiorna stato di Basalt**.
3. Apri **Ragionamento e impostazioni di avvio**. Prima di caricare il modello scegli tra **8K**, **16K**, **32K**, **64K**, **100.000 token**, **128K**, **256K**, **512K** e **1M**. Nano usa **un solo slot**. Se hai poca memoria, parti da 8K. Scegli il livello di ragionamento e premi **Avvia e collega Basalt**. Quando leggi **Chat collegata**, premi **Apri chat**. Controlla bozza, allegati e cronologia prima di premere **Invio**. I normali messaggi di chat arrivano direttamente al modello locale.
4. Se vuoi preparare un piano, premi **Apri NOCA** in Basalt. Segui i [passaggi per configurare e collegare NOCA](local-assistant.it.md#prepara-un-piano-con-noca). Aprire la pagina lascia il modello in esecuzione. Il collegamento richiede una conferma separata.
5. Per liberare memoria, attendi la fine delle richieste. Se NOCA è collegato, salva il lavoro dei desktop temporanei e premi **Ferma NOCA**. In Chat digita `/libera` e scegli **Libera VRAM** accanto a Basalt. Il comando libera la memoria della GPU e la RAM occupate dal modello e conserva il file.

Da **Home** o **Chat → Scegli modello**, **Carica** usa le impostazioni dell’ultimo avvio riuscito per quel file Basalt nel profilo. La freccia accanto al pulsante permette di scegliere token e ragionamento prima di partire. Annulla o premi **Esc** per mantenere le impostazioni precedenti. Al primo avvio manuale di Nano, EDEN propone **100.000 token** come valore predefinito. I piani di avvio automatico esistenti conservano le proprie impostazioni.

**Quale limite devo cambiare?**

| Obiettivo | Dove intervenire |
|---|---|
| Più spazio per cronologia, istruzioni e risposta | Libera il modello dalla memoria e scegli una finestra più ampia in **Ragionamento e impostazioni di avvio**. Con **1M** usi **1.048.576 token**, il [limite dell’architettura di Mistral 5](https://github.com/jesdga95/basalt/blob/v0.12.0/docs/models/mistral5.md). |
| Meno contesto per una richiesta | In **Chat → Parametri → Contesto per richiesta** scegli un valore entro la finestra caricata. Istruzioni, cronologia, allegati, messaggio e risposta condividono questo spazio. |
| Una risposta più breve | Riduci **Limite risposta** per fissare la lunghezza massima della risposta e lasciare più spazio alla cronologia. Puoi regolare entrambi i limiti della chat lasciando il modello in memoria. |

Quando la memoria della GPU e la RAM non bastano a contenere tutto il modello, Basalt può leggere alcune parti dal file sull’SSD. Queste letture possono rallentare anche le risposte successive mentre il motore resta in memoria. L’attività del disco da sola non indica un riavvio a ogni messaggio.

## Manca un profilo personale dopo l’aggiornamento?

Se il profilo è ancora sul PC, apri una volta la nuova versione dal suo collegamento personale. EDEN può così registrarlo nel selettore. L’avvio normale può caricare Basalt se avevi abilitato l’avvio automatico per quel progetto. L’[avvio leggero](CHAT-AND-PROFILES.it.md#apri-eden-senza-avviare-un-modello) apre il profilo predefinito verificato e salta il caricamento automatico dei modelli.

Se il collegamento con `--profile-id` non funziona, controlla il disco e segui i passaggi per [ritrovare il profilo](CHAT-AND-PROFILES.it.md#ritrova-un-profilo-personale). Tieni chiusa la sua finestra. Da un altro profilo scegli **Profilo → Cambia profilo → Cerca profili esistenti → Cerca e registra**. Questo controllo facoltativo si limita alla cartella locale `Profili` di EDEN. Verifica gli identificativi e aggiunge un piccolo file `.eden-personal` a ogni cartella riconosciuta. Lascia intatti database, chat e modelli. Salta profili aperti, copie ripristinate, collegamenti e archivi con modifiche in sospeso.

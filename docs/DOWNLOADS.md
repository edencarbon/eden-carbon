# Downloads

## Set up a tool

Open **Components** or search for it with **Ctrl+K**. Choose **Model Hub** to find models. Use the search field in **Components** to find Basalt, Strata, CUDA, Python, PyTorch, FFmpeg, OmniParser or a tool for voice, generation or automation.

1. Select **Details** to review the publisher, file sizes, licenses and SHA-256 hashes. **Download and set up** authorizes EDEN to retrieve missing files, check the entire group and install it. For files you already have, use **Import folder** or **Import both ZIP files** for CUDA. Review the button before selecting it. Some tools only provide an installer or archive.
2. Keep the same profile, project and chat open. You can visit other pages. The progress bar follows you. **Stop** pauses this setup’s active downloads and keeps the files you have. If the queue is paused or a file changes, return to **Components** and start setup again.
3. Use **[NVIDIA NOCA](NOCA.md)** for the optional Linux environment. It requires WSL2 and internet access. Windows prerequisites may need administrator confirmation and a restart. **ComfyUI** provides a portable archive with its own license review and an extraction guide.

### Choose what to prepare with NOCA

In **Components → NVIDIA NOCA**, both options start unchecked. Select either or both before you set up or start NOCA.

- **Prepare Linux desktops** downloads files from Docker and Ubuntu to build one shared image. Allow about 3 GB of free space. You decide when to start and view a desktop in NOCA.
- **Include the NVIDIA agent** downloads the official image from GHCR and checks its signature. Allow several GB. The registry may require authentication.

When both are selected, EDEN prepares the desktop image first and then checks the agent. If you stop the process or a step fails, check the session in **Components → NVIDIA NOCA**. You can finish the remaining steps manually. Opening the page again does not restart them.

### After setup

- **Windows** — Search for **WebView2** or **VCRuntime**. Select **Windows requirements → Check engine**. If a prerequisite is missing, close EDEN and run its installer again. You can also copy the Microsoft links for manual installation.
- **CUDA** — Open **CUDA · llama.cpp** to check whether the libraries are installed. Select **Detect devices** to test GPU availability and recheck the local archives. This check leaves the download queue unchanged.
- **Basalt** — In the local 0.5.17 development build, [**Managed by EDEN**](local-assistant.md#install-basalt) checks 19 archives for Basalt 0.12.0. The card shows the space needed for missing downloads and extraction. After installation, select **Manage Basalt** to choose a model. Choose **ZIP only** for a separate server.
- **[Voice and calls](VOICE-AND-VISION.md)** · Review the Whisper Turbo and Kokoro files in **Components**. The full set is about 963 MB before extraction. EDEN can reuse verified files. You can also install the lighter Whisper Tiny option and use a Windows voice.
- **OmniParser** — Search for **OmniVision-2** and select **Download and set up**. EDEN installs the CPU runtime in your current profile. It reuses verified Python and NumPy archives when available. The OmniParser V2 detector is a separate ONNX model. Select [Local vision](DESKTOP.md#restore-a-removed-vision-file) to check the required files or restore a removed detector. Opening the tool leaves screen capture off.
- **Project memory** — Search for **E5**. With an active note and a compatible chat, **Project memory** opens the semantic index settings. Select **Create local index** when you want to index the project's notes.

## Follow your downloads

The **Download queue** shows files waiting, transferring, being verified or paused. Move a waiting item with the arrows. Pause keeps the partial file. Resume continues the transfer. Cancel asks for confirmation before removing a partial copy.

Choose **Downloads** in the sidebar. If the queue is empty and there are past results, EDEN jumps to **History**. If there are both queued items and past results, choose **History** above the queue to jump to those results.

**History** shows the last result for each file. Search by name, filename or repository and filter by type and status.

If a transfer fails, select **Downloads** in the sidebar or **Show errors** above the queue. Both open **History** with the error filter applied. EDEN shows the cause and how much is saved. Check your connection or access to the original file, then choose **Retry**. If the source cannot continue from the saved position, EDEN reports that the download restarted from the beginning.

To keep bandwidth available for other apps, open **Limits**. For example, choose one simultaneous download, select **MB/s**, enter **2** and save. This sets a total average cap of about 16 Mbit/s. A value of **0** removes the cap. Pause individual transfers if you need to stop network traffic.

- On the row, select **Remove from history**. If a failed download left a partial file, select **Hide from history**. Check the filename in the dialog and select the same action to confirm.
- Choose **Clear history** to remove all displayed entries. With a search or filter active, use **Clear matching entries**. Clear the filters first to include everything.
- The confirmation names the file or counts the entries. A newer attempt is never included in an earlier confirmation.
- These actions keep files, installed models, components and downloads in progress. To free disk space, select the file in **Model Hub → Installed** and choose **Delete from PC**. [See how to resolve a blocked deletion](MODELS.md#free-memory-or-delete-a-file).

To discard the partial file, choose **Delete partial file** and confirm with **Cancel download**. If you already hid the entry, expand **Unfinished files** below the queue to retry or discard the partial download. Network limits and the speed unit are under **Limits**. In **Advanced** mode, if the network chart is hidden, choose **Show chart** above the queue to see traffic and confirmed writes.

If Windows cannot remove a partial file, close the app using it and try again. A folder import will stop at a package that still has a partial transfer. Finish or cancel that transfer in **Downloads**, then repeat the import.

## Download in italiano

Apri **Componenti** oppure cerca la sezione con **Ctrl+K**. Per i modelli usa **Model Hub**. Nella ricerca di **Componenti** puoi trovare Basalt, Strata, CUDA, Python, PyTorch, FFmpeg, OmniParser e gli strumenti per la voce, la generazione e le automazioni.

1. Apri **Dettagli** per controllare fonte, dimensioni, licenze e hash SHA-256. **Scarica e configura** autorizza EDEN a scaricare i file mancanti, verificare il gruppo e installarlo. Se hai già i file, scegli **Importa cartella** o **Importa due ZIP** per CUDA. Leggi il pulsante prima di premerlo. Alcuni strumenti offrono solo l’installer o l’archivio.
2. Resta nello stesso profilo, progetto e chat. Puoi cambiare pagina e seguire l’avanzamento. **Interrompi** mette in pausa i trasferimenti di questa configurazione e conserva i file già ottenuti. Se metti in pausa la coda o cambia un file, torna in **Componenti** e riavvia la configurazione.
3. Scegli **[NVIDIA NOCA](NOCA.md)** per l’ambiente Linux facoltativo. Servono WSL2 e Internet. Per i prerequisiti Windows potrebbe essere necessaria la conferma di un amministratore e un riavvio. Per **ComfyUI** trovi l’archivio portatile, le licenze e la guida per estrarlo.

### Scegli cosa preparare insieme a NOCA

In **Componenti → NVIDIA NOCA** entrambe le opzioni sono inizialmente disattivate. Puoi selezionarne una o entrambe prima di configurare o avviare NOCA.

- **Prepara i desktop Linux** scarica da Docker e Ubuntu i file per una sola immagine condivisa. Lascia circa 3 GB liberi. Decidi tu quando avviare e visualizzare un desktop da NOCA.
- **Includi l’agente NVIDIA** scarica l’immagine ufficiale da GHCR e ne verifica la firma. Servono diversi GB. Il registro può richiedere l’accesso.

Se selezioni entrambe le opzioni, EDEN prepara prima l’immagine dei desktop e poi verifica l’agente. Se interrompi la procedura o un passaggio fallisce, controlla la sessione in **Componenti → NVIDIA NOCA**. Puoi completare manualmente i passaggi rimasti. Riaprire la pagina non li riavvia.

### Dopo la configurazione

- **Windows** — Cerca **WebView2** o **VCRuntime**. Scegli **Requisiti Windows → Verifica motore**. Se manca un prerequisito, chiudi EDEN e riapri il programma di installazione. Puoi anche copiare i link di Microsoft per l’installazione manuale.
- **CUDA** — Apri **CUDA · llama.cpp** per vedere se le librerie sono installate. Premi **Rileva** per verificare la disponibilità della GPU e ricontrollare gli archivi locali. La verifica lascia invariata la coda dei download.
- **Basalt** — Nella versione locale di sviluppo 0.5.17, [**Gestito da EDEN**](local-assistant.it.md#installa-basalt) verifica 19 archivi per Basalt 0.12.0. La scheda indica lo spazio necessario per i download rimanenti e l’estrazione. Dopo l’installazione scegli **Gestisci Basalt** per selezionare un modello. Per un server esterno scegli **Solo ZIP**.
- **[Voce e chiamate](VOICE-AND-VISION.it.md)** · Controlla i file di Whisper Turbo e Kokoro in **Componenti**. Il pacchetto completo pesa circa 963 MB prima dell’estrazione. EDEN può riutilizzare i file verificati. Puoi anche installare Whisper Tiny e usare una voce Windows.
- **OmniParser** — Cerca **OmniVision-2** e premi **Scarica e configura**. EDEN installa il motore CPU nel profilo attivo e riutilizza gli archivi verificati di Python e NumPy se disponibili. Il rilevatore di OmniParser V2 è un modello ONNX separato. Apri [Visione locale](DESKTOP.md#ripristinare-un-file-di-visione) per controllare i file necessari o recuperare un rilevatore rimosso. L’acquisizione dello schermo resta spenta.
- **Memoria del progetto** — Cerca **E5**. Con una nota attiva e una chat compatibile, **Memoria del progetto** apre le impostazioni dell’indice semantico. Scegli **Crea indice locale** quando vuoi indicizzare le note del progetto.

### Segui i download

**Coda download** mostra le voci in attesa, in corso, in verifica e in pausa. Usa le frecce per cambiare l’ordine. **Pausa** conserva la copia parziale e **Riprendi** continua il download. **Annulla download** chiede conferma prima di scartare la copia parziale.

Scegli **Download** nella barra laterale. Se la coda è vuota e ci sono risultati precedenti, EDEN apre **Cronologia**. Se ci sono sia trasferimenti in coda sia risultati precedenti, premi **Cronologia** sopra la coda per raggiungere quei risultati.

**Cronologia** mostra l’ultimo esito di ciascun file. Puoi cercare per nome, file o repository e filtrare per tipo e stato.

Se un trasferimento fallisce, premi **Download** nella barra laterale oppure **Mostra errori** sopra la coda. Entrambi aprono **Cronologia** con il filtro sugli errori. Controlla il motivo e quanti dati sono rimasti sul PC. Verifica la connessione o l’accesso al file originale e scegli **Riprova**. Se il sito non supporta la ripresa, EDEN segnala che il download è ricominciato da zero.

Per limitare il traffico mentre giochi, apri **Limiti**, scegli un download alla volta, imposta **MB/s** come unità, digita **2** e salva. Il limite totale medio equivale a circa 16 Mbit/s. Con **0** togli il limite. Se hai diversi trasferimenti già avviati puoi metterli in pausa uno per volta.

- Sulla riga premi **Rimuovi dalla cronologia**. Se dopo un errore è rimasto un file parziale, premi **Nascondi dalla cronologia**. Nella finestra di conferma controlla il nome del file e ripeti la scelta.
- Usa **Svuota cronologia** per cancellare tutte le voci. Con una ricerca o un filtro attivo, **Rimuovi risultati** agisce solo sulle voci mostrate. Per includerle tutte scegli prima **Azzera filtri**.
- La conferma riporta il nome del file o il totale delle voci. Un nuovo tentativo resta visibile anche se parte mentre confermi la rimozione.
- I file restano sul PC e i modelli restano disponibili. La coda e i componenti rimangono invariati. Per liberare spazio seleziona il file in **Model Hub → Installati** e premi **Elimina dal PC**. [Scopri cosa fare se l’eliminazione è bloccata](MODELS.md#liberare-memoria-o-eliminare-un-file).

Per scartare la copia parziale premi **Elimina file parziale** e conferma con **Annulla download**. Se hai già nascosto la voce, apri **File parziali da recuperare** sotto la coda per riprendere il download o scartare la copia. **Limiti** regola le velocità e i download simultanei. In modalità **Avanzata**, se il grafico è nascosto, premi **Mostra grafico** sopra la coda per vedere il traffico di rete e le scritture confermate.

Se Windows non riesce a rimuovere un file parziale, chiudi l’app che lo sta usando e riprova. L’importazione da una cartella si ferma se trova un pacchetto con un trasferimento incompleto. Completa o annulla il trasferimento in **Download**, poi ripeti l’importazione.

## Storage and verification

EDEN keeps one operational record per transfer in SQLite. An installation or a partial file may need this metadata after history has been cleared. The separate history index stores only the entry number and transfer ID. Clearing history deletes index entries, including after a restart. It does not erase operational metadata, separate logs or backups.

The Rust tests under `src-tauri/src/downloads/history/tests.rs` use a temporary archive and an in-memory database. They cover upgrade, restart, installation records, stale confirmations, new attempts, malformed selections and queue preservation. `tests/download-history.mjs` uses in-memory fixtures for the list and filter rules.

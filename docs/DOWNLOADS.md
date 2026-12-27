# Downloads

The **Download queue** shows files waiting, transferring, being verified or paused. Move a waiting item with the arrows. Pause keeps the partial file. Resume continues the transfer. Cancel asks for confirmation before removing a partial copy.

**History** shows the last result for each file. Search by name, filename or repository and filter by type and status.

If a transfer stops, select **Downloads to review** at the bottom of EDEN or **Show errors** above the queue. Both open History with the error filter applied. EDEN shows the cause and how much is saved. Check your connection or access to the original file, then choose **Retry**. If the source cannot continue from the saved position, EDEN reports that the download restarted from the beginning.

To keep bandwidth available for other apps, open **Limits**. For example, choose one simultaneous download, select **MB/s**, enter **2** and save. This sets a total average cap of about 16 Mbit/s. A value of **0** removes the cap. Pause individual transfers if you need to stop network traffic.

- Choose **Remove** on a row, or **Hide** if a failed download left a partial file. Confirm with **Remove from history** to keep the file and clear the entry.
- Choose **Clear history** to remove all displayed entries. With a search or filter active, use **Clear matching entries**. Clear the filters first to include everything.
- The confirmation names the file or counts the entries. A newer attempt is never included in an earlier confirmation.
- These actions keep files, installed models, components and downloads in progress. They do not free disk space. Open **Model Hub → Installed** to manage files.

To discard the partial file, choose **Delete partial file** and confirm with **Cancel download**. If you already hid the entry, expand **Unfinished files** below the queue to retry or discard the partial download. Network limits and the speed unit are under **Limits**. Advanced mode also shows network traffic and confirmed writes.

## Download in italiano

**Coda download** mostra le voci in attesa, in corso, in verifica e in pausa. Usa le frecce per cambiare l’ordine. **Pausa** conserva la copia parziale e **Riprendi** continua il download. **Annulla download** chiede conferma prima di scartare la copia parziale.

**Cronologia** mostra l’ultimo esito di ciascun file. Puoi cercare per nome, file o repository e filtrare per tipo e stato.

Se un trasferimento si interrompe, premi **Download da controllare** in fondo alla finestra oppure **Mostra errori** sopra la coda. Entrambi aprono la cronologia filtrata sugli errori. Controlla il motivo e quanti dati sono rimasti sul PC. Verifica la connessione o l’accesso al file originale e scegli **Riprova**. Se il sito non supporta la ripresa, EDEN segnala che il download è ricominciato da zero.

Per limitare il traffico mentre giochi, apri **Limiti**, scegli un download alla volta, imposta **MB/s** come unità, digita **2** e salva. Il limite totale medio equivale a circa 16 Mbit/s. Con **0** togli il limite. Se hai diversi trasferimenti già avviati puoi metterli in pausa uno per volta.

- Premi **Rimuovi** sulla riga, oppure **Nascondi** se dopo un errore è rimasto un file parziale. Conferma con **Rimuovi dalla cronologia** per conservare il file e togliere solo la voce.
- Usa **Svuota cronologia** per cancellare tutte le voci. Con una ricerca o un filtro attivo, **Rimuovi risultati** agisce solo sulle voci mostrate. Per includerle tutte scegli prima **Azzera filtri**.
- La conferma riporta il nome del file o il totale delle voci. Un nuovo tentativo resta visibile anche se parte mentre confermi la rimozione.
- I file restano sul PC e i modelli restano disponibili. La coda e i componenti rimangono invariati. Per liberare spazio gestisci i file in **Model Hub → Installati**.

Per scartare la copia parziale premi **Elimina file parziale** e conferma con **Annulla download**. Se hai già nascosto la voce, apri **File parziali da recuperare** sotto la coda per riprendere il download o scartare la copia. **Limiti** regola le velocità e i download simultanei. La modalità Avanzata mostra anche il grafico di rete e delle scritture confermate.

## Storage and verification

EDEN keeps one operational record per transfer in SQLite. An installation or a partial file may need this metadata after history has been cleared. The separate history index stores only the entry number and transfer ID. Clearing history deletes index entries, including after a restart. It does not erase operational metadata, separate logs or backups.

The Rust tests under `src-tauri/src/downloads/history/tests.rs` use a temporary archive and an in-memory database. They cover upgrade, restart, installation records, stale confirmations, new attempts, malformed selections and queue preservation. `tests/download-history.mjs` uses in-memory fixtures for the list and filter rules.

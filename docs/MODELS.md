# Local models

Open **Model Hub → Installed**. The list belongs to the active EDEN profile. A project picks a model from that list. Clearing download history leaves the files and their registrations in place.

1. Check the profile name. If the download belongs to a different profile, choose **Switch profile** and open that profile in a separate window. Restored backups keep their own profile and hide this action.
2. Search by model name, file, format, repository or quantization. For example, enter `Glimmer NVFP4`. Select a result to see its action and file details.
3. If an entry is missing, choose **Check local files**. This checks locations already known to this profile, including an active secondary GGUF location. Connect the drive before checking.
4. If EDEN finds a completed file with an incomplete registration, select **Verify and recover**. EDEN checks the full SHA-256 digest and, for chat models, the GGUF header. It leaves the original file and current chat selection intact. Use **Downloads** to resume a partial transfer.
5. To add your own single GGUF, choose **Import GGUF** and select it through Windows. EDEN reuses a matching managed copy after verification. A new file needs space for a managed copy. Keep the original.

**Moved a Basalt or Strata file?** In **Installed**, run **Check local files** and select the missing model. Choose **Choose local copy → Select and verify**. EDEN checks the SHA-256 digest and copies the matching file to this profile. Keep enough free space for the copy. This works offline and leaves your original and cleared history intact. If the file is absent and you have no copy, **Download again** lets you review the original repository, revision, file, size, license and digest before confirming. A locked file, a changed copy or a partial file blocks replacement.

**Interrupted during the last step?** In **Downloads**, choose **Resume** for a paused transfer or **Retry** after an error. EDEN checks for a completed model or a complete `.part` file before requesting more data. In offline mode, use **Check local copy** to verify a complete file without connecting. An incomplete transfer still needs the network to finish.

**Already cancelled?** Cancelling removes the partial file. Clearing history removes only the list entry. If the final model had already been saved before the interruption, use **Installed → Check local files → Verify and recover**. EDEN only restores the registration after a full content check. The cleared history stays empty.

**Check local files** checks availability and file size. For Whisper Tiny, E5 and Studio it covers the copies managed by EDEN. It leaves external ComfyUI folders alone. **File not checked** means a transfer was busy or its registration could not be validated. Run the check again after downloads finish. Use **Verify file** for a full integrity check on a chat model.

If a GGUF uses the **second model folder**, reconnect its drive and check again. If you cannot reconnect it, choose **Storage → Switch back to originals…**. After you confirm, EDEN checks the originals for the whole group before switching. If a check fails, the second folder stays active. Models added after the move still use the original folder. For a missing file there, select **Select original GGUF**.

| What you have | Where to use it |
|---|---|
| Text GGUF | Choose **Use in chat**. A connected API or local chat service will be disconnected. In an automation setup, **Use in plan** keeps the chat connection. |
| Basalt | If this profile has the managed engine and recognizes the file, open its setup, review memory and choose **Start and connect Basalt**. Stop the currently running Basalt model before switching. |
| Strata or an externally managed Basalt file | Start the matching local service, then select **Set up Strata** or **Set up Basalt**. Use the model identifier configured on the server. |
| Qwen3-VL and its matching projector | Choose **Describe the image** to open Local vision. Both files need the supported revision. |
| OmniParser V2 | Choose **Detect icons and indicators** for interface analysis. You select the input and review it in Local vision. |
| Whisper Tiny | Open **Local voice** to use dictation. |
| Multilingual E5 | Open **Components** to manage note memory. E5 uses the GGUF format for note retrieval. |
| Studio image and video weights | Choose **Generate** to manage the recipe and check any exported copies in your selected ComfyUI folder. |
| Auxiliary file, split GGUF or another package | Check the file details. A separate application or the remaining files may be required. |

Installed files are separate from running services. Opening the list, checking local files and recovering a registration do not start a model, take screenshots or contact a provider.

## Missing a personal profile after an update?

Open the updated app once using that profile’s personal shortcut. This registers it in the profile switcher. A regular launch can start Basalt if you previously enabled automatic startup for that profile.

You can also close the missing profile and choose **Profile → Switch profile → Find existing profiles → Find and register**. This optional check looks only in EDEN’s local `Profili` folder. It checks each eligible profile identifier and adds a small `.eden-personal` file to each recognized folder. It leaves databases, chat content and models untouched. Open profiles, restored copies, links and databases with pending changes are skipped. The switcher opens a separate window without starting a model.

# Modelli locali

Apri **Model Hub → Installati**. La lista appartiene al profilo EDEN attivo. Ogni progetto sceglie un modello dalla lista. Cancellare la cronologia dei download conserva sia i file sia le registrazioni.

1. Controlla il nome del profilo. Se hai scaricato il modello con un altro profilo, scegli **Cambia profilo** e aprilo in una finestra separata. Le copie ripristinate da un backup mantengono il proprio profilo e nascondono questo comando.
2. Cerca per nome, file, formato, repository o quantizzazione. Puoi provare `Glimmer NVFP4`. Seleziona un risultato per vedere come usarlo.
3. Se manca un modello, collega il disco e premi **Controlla i file locali**. EDEN controlla i percorsi già registrati nel profilo, compresa l’eventuale posizione secondaria dei GGUF.
4. Se il file è completo ma la registrazione è interrotta, premi **Verifica e recupera**. EDEN confronta l’impronta SHA-256 e controlla l’intestazione dei GGUF per la chat. Conserva il file originale e il modello selezionato. Per un trasferimento parziale usa **Download**.
5. Per un GGUF singolo già sul PC, scegli **Importa GGUF** e seleziona il file in Windows. Dopo la verifica EDEN riutilizza la copia gestita se è identica. Un file nuovo richiede spazio per la copia. Conserva l’originale.

**Hai spostato un file Basalt o Strata?** In **Installati**, premi **Controlla i file locali** e seleziona il modello mancante. Scegli **Scegli copia locale → Seleziona e verifica**. EDEN confronta l’impronta SHA-256 e salva una copia identica nel profilo. Serve spazio libero per la copia. Funziona anche offline, conserva il file originale e lascia vuota la cronologia già cancellata. Se il file manca e hai perso la copia, **Scarica di nuovo** ti mostra origine, revisione, nome del file, dimensione, licenza e impronta prima della conferma. Un file bloccato, modificato o parziale impedisce la sostituzione.

**Il download si è interrotto alla fine?** In **Download** premi **Riprendi** se il trasferimento è in pausa oppure **Riprova** dopo un errore. EDEN controlla se il modello o il file `.part` sono già completi prima di chiedere altri dati. In modalità **Solo locale** usa **Verifica copia locale** per verificare un file completo senza collegarti. Per terminare un trasferimento incompleto serve la rete.

**Hai già annullato?** L’annullamento elimina il file parziale. Cancellare la cronologia rimuove solo la voce dall’elenco. Se il modello finale era già sul disco prima dell’interruzione, usa **Installati → Controlla i file locali → Verifica e recupera**. EDEN ripristina la registrazione dopo il controllo completo del contenuto. La cronologia già cancellata resta vuota.

**Controlla i file locali** verifica la disponibilità e le dimensioni. Per Whisper Tiny, E5 e Studio controlla le copie gestite da EDEN. Le cartelle esterne di ComfyUI restano escluse. **File non controllato** indica un trasferimento occupato o una registrazione che EDEN non riesce a convalidare. Riprova dopo i download. Per un controllo d’integrità completo di un modello di chat usa **Verifica file**.

Se un GGUF usa la **seconda cartella dei modelli**, ricollega il disco e ripeti il controllo. Se il disco resta indisponibile, scegli **Archiviazione → Torna agli originali…**. Dopo la conferma EDEN verifica tutti gli originali del gruppo prima di cambiare cartella. Se la verifica fallisce, resta attiva la seconda cartella. I modelli aggiunti dopo lo spostamento usano ancora la cartella originale. Se lì manca un file, scegli **Seleziona il GGUF originale**.

| File | Come usarlo |
|---|---|
| GGUF di testo | Seleziona **Usa nella chat**. L’eventuale servizio locale o API si scollega. Durante la preparazione di un’automazione, **Usa nel piano** mantiene la connessione della chat. |
| Basalt | Se il profilo ha il motore gestito e riconosce il file, apri la configurazione, controlla la memoria e scegli **Avvia e collega Basalt**. Ferma il modello già avviato prima di cambiarlo. |
| Strata o Basalt gestito da un servizio esterno | Avvia il servizio locale, poi premi **Configura Strata** o **Configura Basalt**. Usa l’identificatore del modello impostato nel server. |
| Qwen3-VL con il proiettore corrispondente | Premi **Descrivi l’immagine** per aprire Visione locale. Servono entrambi i file della revisione supportata. |
| OmniParser V2 | Scegli **Rileva icone e indicatori** per analizzare un’interfaccia. In Visione locale scegli e controlli l’immagine. |
| Whisper Tiny | Apri **Voce locale** per usare la dettatura. |
| Multilingual E5 | Apri **Componenti** per gestire la memoria delle note. E5 usa il formato GGUF per cercare nelle note. |
| Pesi per immagini e video di Studio | Apri **Genera** per gestire la ricetta e controllare le copie esportate nella cartella ComfyUI che hai scelto. |
| File ausiliario, GGUF suddiviso o altro pacchetto | Consulta i dettagli del file. Può servire un altro programma o il resto del pacchetto. |

I modelli installati e i servizi in esecuzione sono distinti. Consultare la lista, controllare i file e recuperare una registrazione non avvia modelli, non cattura lo schermo e non contatta fornitori.

## Manca un profilo personale dopo l’aggiornamento?

Apri una volta la nuova versione dal collegamento personale del profilo. EDEN lo registra nel selettore. L’avvio normale può caricare Basalt se avevi abilitato l’avvio automatico per quel profilo.

In alternativa, chiudi il profilo che manca e scegli **Profilo → Cambia profilo → Cerca profili esistenti → Cerca e registra**. Questo controllo facoltativo si limita alla cartella locale `Profili` di EDEN. Verifica gli identificativi e aggiunge un piccolo file `.eden-personal` a ogni cartella riconosciuta. Lascia intatti database, chat e modelli. Salta profili aperti, copie ripristinate, collegamenti e archivi con modifiche in sospeso. Dal selettore puoi aprire una finestra separata senza caricare un modello.

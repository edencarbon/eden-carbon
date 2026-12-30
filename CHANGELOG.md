# EDEN Carbon

[English](#version-history) · [Italiano](#cronologia-delle-versioni) · [Release notes](docs/RELEASE-NOTES.md)

## Version history

These are Windows x64 development previews. Starting with 0.5.10, [Releases](https://github.com/edencarbon/eden-carbon/releases) offers an unsigned test installer with a SHA-256 checksum. Back up your work before updating.

### 0.5.17

**[Windows x64 preview and SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.17)** · The installer is unsigned.

- Load a Basalt model with its last successful settings or use the arrow to change tokens and reasoning. The GGUF loader offers project limits alongside the load action.
- Mistral 5 Nano with Basalt 0.12.0 defaults to 100,000 tokens on the first manual launch. Choose up to 1M (1,048,576 tokens). Project settings show the loaded window, the model’s maximum context and the space available for the reply.
- Reuse the local process, size hybrid memory to the PC and keep more checkpoints. Reply details show reported cache reuse and thinking time.
- Ordinary chat messages go directly to EDEN-managed Basalt. Manual servers and cloud APIs still require a preview and confirmation for each message. Opening the sidebar and switching sections respect motion preferences.

### 0.5.16

**[Windows x64 preview and SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16)** · This release also includes the changes listed below for 0.5.12 through 0.5.15.

- **[Find a passage in chat](docs/CHAT-AND-PROFILES.md).** Select a phrase and press **Ctrl+F**, or type a search term. **F3** and **Shift+F3** move through matches. **Esc** closes Find while a reply continues. Project search takes you to the matching passage and offers **Back to results**.
- **Keep your draft.** You can choose a model in expanded chat. A reference search stays separate from the message. Opening a shortcut or changing chats keeps unfinished work with its original conversation.
- **Recover an unsaved message.** Chat keeps the latest text and references in this window after a failed write. Copy the text before reloading or closing EDEN. Choose **Retry** to save again.
- **Switch projects during a reply.** The part already saved stays visible on return. Late fragments from a previous attempt stay out of the new answer.
- **[Check long requests](docs/FIRST-STEPS.md).** Home and Coordinate keep the end of pasted text visible for editing. Home shows a counter near the limit and warns you if a draft can only stay in memory.
- **[Read model status](docs/MODELS.md).** The picker distinguishes a selected GGUF from one already in memory or in use. An idle Basalt model can show **Not running**.
- **Less work while idle.** The decorative dots behind other views settle when the pointer stops. Components pauses routine inventory checks in the background when no operation is active.

### 0.5.15

- **[First launch and system resources](docs/FIRST-STEPS.md).** Open **Help** with **F1** at either setup step. Home and chat controls adapt to narrow windows. In **Tools → System**, select a gauge for a graph and details. A dash marks an unavailable reading.
- **[Pause the Home wave](docs/HUD.md#english).** The control moved from Home to **Settings → General → Appearance → Home wave**. Press **Ctrl+K** and search for `Home wave` to jump there. Pausing the wave leaves menu animations unchanged.
- **[Find a chat and copy code](docs/CHAT-AND-PROFILES.md).** **Ctrl+K** matches words in any order, even if you leave out accents. Use **Copy code** on a single block to keep its indentation without copying the rest of the reply.
- **Read at your own pace.** Scroll up during a reply to keep your place. **Follow reply** takes you back to the incoming text. With **Conversation** focused, **Home** and **End** jump to the top and bottom of the loaded messages.
- **[Track Basalt startup](docs/local-assistant.md#connect-a-model).** EDEN shows elapsed time across four phases and bytes read during the model file check. **Parameters** shows the context limit for the selected model.
- **[Check Basalt after a failed launch](docs/local-assistant.md#if-basalt-verification-fails).** EDEN distinguishes the model you tried to start from the model selected for chat. If all original engine files pass verification and only recognized Python cache files are in the way, you can move those files aside, verify again and start Basalt manually.

### 0.5.14

- **Home and navigation.** The interactive logo gained a wave of moving dots. Profiles can follow Windows animation settings or choose their own. Sidebar icons stay in place when labels are hidden.
- **Project settings and Basalt.** **Parameters** on Home brings together presets, generation settings and model information. Basalt reports more specific launch failures and refreshes the service state after an interruption.

### 0.5.13

- **[Find a draft](docs/HUD.md#english).** Open Chat options (⋯) → History → Drafts, even in expanded chat. Check the date and position to distinguish conversations with identical titles.

- **Keep your layout.** Opening Studio, Chat or Spaces keeps the same sidebar choice. The conversation list has its own toggle. Pick a theme, accent and interactive, static or plain background in Settings.
- **Find a setting.** Press **Ctrl+K**, type “background”, “language” or “zoom” and press Enter to go to the current choice. You can also search all 30 destinations in Tools.
- **[Delete a conversation](docs/CHAT-AND-PROFILES.md).** Check the title, project and last edit before confirming. Independent notes, files, job records and backups remain. History keeps the title filter from the chat list.
- **[Manage agents](docs/AGENTS-GUIDE.md).** Remove custom agents or hide and restore built-in roles. If a team, job or saved plan needs an agent, open the relevant section to review it.
- **Recover a model.** A shortcut for a missing profile stops before creating an empty library. A disconnected chat offers a single way back to its known Basalt package.

### 0.5.12

- **[Chat memory](docs/CHAT-AND-PROFILES.md).** Local chat reuses recent complete exchanges. The project dialog puts thinking effort up front on managed Basalt and removes the budget field. Open **This PC** for Windows controls.
- **[Mistral 5 Nano MXFP4](docs/MODELS.md#mistral-5-nano-mxfp4-on-windows).** Select a compatible package in Model Hub to review the GPU and RAM requirements for managed Basalt 0.11.0. The hybrid profile uses an 8K context and one request at a time. Choose low or high reasoning.
- **From Basalt to NOCA.** Once chat is connected, **Open NOCA** shows the next setup step and preserves a pending NOCA plan draft. Starting NOCA requires separate confirmation. After use, stop NOCA and choose **Free VRAM** to unload the model while keeping the download.

### 0.5.11

- **[Open tools from Chat](README.md#open-tools-from-chat).** EDEN recognizes direct requests in five languages. “Show me my models” opens Installed locally. “Start NOCA” opens the controls for you to confirm or decline.
- **Review model suggestions.** For relevant requests a model can suggest one of 41 built-in tools. Choose whether to proceed. You can turn off **EDEN actions in chat** for this window. Connected services show any added tool guide in the request preview.
- **Plan a task from one place.** Use [Coordinate](docs/COORDINATOR.md) in Chat, Home, Agents or Ctrl+K. Edit a suggested sequence, hand a draft to A01 or review a Basalt team. Open project activity to find the right run. NOCA also explains the Docker Desktop integration warning.
- **Keep your draft.** Chat tools can open a copy in the Coordinator. Agents asks before replacing an unfinished assignment. Opening a previous team reply now leaves the editor and its limits intact.
- **Voice fixes.** Fixed blank Whisper transcripts and a startup error in the French Kokoro voice. If a completion event is missed, a call checks for the same reply again without repeating your message. Replies made up of symbols no longer stop a call.

- **Find your models.** Opening the profile picker refreshes the shortcuts to your personal libraries in the standard profile. Chats and projects stay in their own profiles.
- **Reinstall after removal.** Setup can reuse a folder containing only identical verified backups, or offer a new folder for a different build. It keeps existing copies in place.
- **Start without loading a model.** Choose the optional **EDEN Carbon (Light)** shortcut. The default profile and its saved projects stay the same. Add `--require-secondary` to `--light` to use only a second screen.
- **Resume a chat after freeing memory.** For Basalt connections made in this version, EDEN remembers the last package for each project. Reopen it or confirm the local GGUF before sending. Busy engines leave the draft intact. API and local service limits are now separate from GGUF settings.
- **[Dictate or start a local call](docs/VOICE-AND-VISION.md).** Edit dictation before sending. A call sends each spoken turn to local GGUF or EDEN-managed Basalt and reads the reply. Mute, show captions or press **Esc** to end. Use **Read reply** to listen to a previous answer without opening the microphone.
- **Set up voice and vision** in **Components**. Review the optional Whisper Turbo and Kokoro package, check Qwen3-VL and OmniParser files, or recover completed files locally after an interrupted installation. In Chat, use **+** to review one image and quote the result.
- **Choose a screen from Chat.** Use `/noca pc` to review an action on a supported Windows window. Use `/noca screens 2` to prepare just the second Linux desktop. Viewing a screen and controlling it require separate actions.
- **[Generate images or clips](docs/GENERATION.md).** The editor tabs now ask before discarding work in Generate. A folder check offers to copy missing Wan files already in EDEN. Return while FFmpeg finishes installing and **Save WebM** becomes available in the same workspace.
- **Check a download.** In **Settings → Updates**, compare a downloaded installer with the release checksum. In **Model Hub → Installed**, clearing history, freeing memory and deleting a local file are separate actions. File deletion now catches read-only copies and rolls back if the change cannot be saved.

### 0.5.10

**Windows x64 preview**

- Pick [a startup profile](docs/CHAT-AND-PROFILES.md) to open the right model library from the Start menu. Missing vision files have their own repair links.
- Use the project sidebar to filter chats. **Ctrl+Shift+F** expands the conversation without interrupting the draft. Five optional accent colors are available in Settings.
- Enter `/unload` to free memory. **Delete from PC** in Model Hub is a separate, confirmed operation that removes the local copy managed by EDEN. Clearing download history keeps the file.

### 0.5.9

**Windows x64 preview**

- **Models.** Short file IDs distinguish GGUF files with the same name in Chat, Model Hub and **Ctrl+K**. Importing the same content under a different name keeps the original model and context.
- **Components.** Set up Basalt in your profile or get just the ZIP for a separate server. If you have the OmniParser detector but need the OmniVision-2 runtime, the model library takes you to the right setup.
- **NOCA.** Enter [`/noca help`](docs/NOCA-CONTROLS.md) in Chat for examples you can edit. You can manually control up to eight temporary Linux desktops in Docker. Pausing keeps them running and revokes viewing and control. Project changes are blocked while desktops are active to protect temporary files. Agents have no desktop access.
- **Creative studio.** Review and start an extracted copy of ComfyUI Windows Portable from **Generate**. A trip to Components now preserves your video draft.

### 0.5.8

- Fixed a narrow-window layout that hid part of the download history cleanup button. Failed transfers show the reason and how much data is already on disk.
- Added recovery for the Qwen image projector and OmniParser detector when the profile has a matching download record. Review each file before downloading it again.

### 0.5.7

- Clearing completed downloads keeps installed models visible. The model library can check known downloads and recover a missing entry after verification.
- If another profile is busy, the profile picker stays open so you can retry. Wide windows use the available width when you zoom out.

### 0.5.6

- Fixed a window that could disappear when maximized. Maximize, restore and full screen were checked on landscape and portrait displays.
- Fixed indexing failures caused by characters outside the local E5 model’s vocabulary. The adjustment applies only during indexing. Original notes stay intact.

### 0.5.5

- Several agent roles can share one managed Basalt model. You can review a local image or short video before submitting a question.
- NOCA can request a written plan through Basalt. You decide which steps to carry out.

### 0.5.4

- Keyboard navigation keeps selected results visible in long project and chat lists.
- Performance comparisons use matching measurements and show ties. A changed device list requires a fresh selection.

### 0.5.3

- Pin a draft to its current chat session and model to prevent accidental rerouting. Chat and Arena usage can be reviewed separately.

### 0.5.2

- Turn off periodic GPU monitoring while keeping CPU and memory readings. Project usage totals include interrupted API requests.

### 0.5.1

- Failed API exchanges stay out of attached chat history. You can keep keys in memory or save a verified key in Windows Credential Manager.

### 0.5.0

- EDEN checks memory before loading a model and during generation. It can stop its own local server under memory pressure.
- Recover a stopped or failed request into an empty draft. You review it before sending again.

## Cronologia delle versioni

Queste versioni sono anteprime per Windows x64. Dalla 0.5.10 trovi in [Release](https://github.com/edencarbon/eden-carbon/releases) un installer di prova senza firma e il codice SHA-256. Prima di aggiornare, salva una copia del tuo lavoro.

### Versione 0.5.17

**[Anteprima Windows x64 e SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.17)** · Il programma di installazione è senza firma digitale.

- Carica un modello Basalt con le ultime impostazioni riuscite o usa la freccia per scegliere token e ragionamento. La freccia per GGUF modifica i limiti del progetto.
- Al primo avvio manuale di Mistral 5 Nano con Basalt 0.12.0, EDEN propone 100.000 token. Puoi scegliere fino a 1M (1.048.576 token). Nei parametri vedi la finestra caricata, il contesto massimo del modello e lo spazio disponibile per la risposta.
- Il motore ibrido adatta il limite di memoria alle risorse del PC e riserva più spazio per riutilizzare i turni. La chat mostra i secondi di ragionamento e i token recuperati dalla cache quando il motore li comunica.
- I messaggi di chat arrivano direttamente a Basalt gestito da EDEN. Con server manuali e API cloud controlli l’anteprima e confermi ogni invio. Le animazioni della barra laterale e del cambio di sezione rispettano le preferenze di movimento.

### Versione 0.5.16

**[Anteprima Windows x64 e SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16)** · Questa versione include anche le modifiche descritte qui sotto dalla 0.5.12 alla 0.5.15.

- **[Trova un passaggio nella chat](docs/CHAT-AND-PROFILES.it.md).** Seleziona una frase e premi **Ctrl+F** oppure digita il testo da cercare. **F3** e **Maiusc+F3** scorrono i risultati. **Esc** chiude la ricerca e lascia proseguire la risposta. La ricerca nel progetto porta alla frase e offre **Torna ai risultati**.
- **Conserva la bozza.** Puoi scegliere un modello anche con la chat espansa. La ricerca di un riferimento resta separata dal messaggio. Se apri un comando o cambi chat, il lavoro in corso resta nella conversazione di partenza.
- **Recupera un messaggio non salvato.** Se il salvataggio fallisce, la chat conserva testo e riferimenti nella finestra. Copia il testo prima di ricaricare o chiudere EDEN. Scegli **Riprova** per salvare di nuovo.
- **Cambia progetto mentre EDEN risponde.** Al ritorno resta visibile la parte già salvata. Un nuovo tentativo ignora i frammenti arrivati in ritardo da quello precedente.
- **[Controlla i testi lunghi](docs/FIRST-STEPS.it.md).** Home e Coordina mantengono modificabile anche la parte finale del testo incollato. La Home mostra un contatore vicino al limite e avvisa se può tenere la bozza solo in memoria.
- **[Leggi lo stato del modello](docs/MODELS.md).** Il selettore distingue un GGUF selezionato da uno già in memoria o in uso. Per un modello Basalt inattivo può comparire **Da avviare**.
- **Meno lavoro a riposo.** I punti sullo sfondo delle altre viste si fermano quando il puntatore resta immobile. In secondo piano, Componenti sospende i controlli periodici se non ci sono operazioni in corso.

### Versione 0.5.15

- **[Primo avvio e risorse di sistema](docs/FIRST-STEPS.it.md).** Apri **Aiuto** con **F1** in entrambi i passaggi della configurazione. I comandi della Home e della chat si adattano alle finestre strette. In **Strumenti → Sistema** seleziona un indicatore per vedere grafico e dettagli. Un trattino segnala un dato mancante.
- **[Metti in pausa l’onda della Home](docs/HUD.md#italiano).** Il comando si è spostato dalla Home a **Impostazioni → Generali → Aspetto → Onda della Home**. Per raggiungerlo premi **Ctrl+K** e cerca `onda`. La pausa lascia invariate le animazioni dei menu.
- **[Trova una chat e copia il codice](docs/CHAT-AND-PROFILES.it.md).** Con **Ctrl+K** puoi cercare più parole in qualsiasi ordine, anche senza accenti. **Copia codice** copia un singolo blocco mantenendo i rientri, senza il resto della risposta.
- **Leggi al tuo ritmo.** Scorri indietro mentre EDEN risponde per mantenere il punto di lettura. **Segui risposta** ti riporta al testo in arrivo. Nel pannello **Conversazione**, **Inizio** e **Fine** portano in cima e in fondo ai messaggi caricati.
- **[Segui l’avvio di Basalt](docs/local-assistant.it.md#collega-il-modello).** EDEN mostra il tempo trascorso nelle quattro fasi e i byte letti durante la verifica del file del modello. **Parametri** mostra il limite di contesto del modello selezionato.
- **[Controlla Basalt dopo un avvio fallito](docs/local-assistant.it.md#se-la-verifica-di-basalt-fallisce).** EDEN distingue il modello che hai provato ad avviare da quello selezionato per la chat. Se tutti i file originali del motore superano la verifica e l’unico ostacolo sono i file riconosciuti della cache di Python, puoi spostarli, ripetere la verifica e avviare Basalt manualmente.

### Versione 0.5.14

- **Home e navigazione.** Il logo interattivo mostra un’onda di puntini in movimento. Ogni profilo può seguire le impostazioni di Windows per le animazioni o usare le proprie. Le icone della barra restano allineate quando nascondi le etichette.
- **Impostazioni del progetto e Basalt.** **Parametri** nella Home riunisce preset, impostazioni di generazione e informazioni sul modello. Basalt distingue le cause degli errori di avvio e aggiorna lo stato del servizio dopo un’interruzione.

### Versione 0.5.13

- **[Ritrova una bozza](docs/HUD.md#italiano).** Apri Opzioni della chat (⋯) → Cronologia → Bozze anche nella vista espansa. Confronta data e posizione per distinguere le conversazioni con lo stesso titolo.

- **Mantieni la disposizione scelta.** La barra laterale resta uguale quando apri Studio, Chat o Spazi. L’elenco delle conversazioni ha un pulsante separato. Nelle impostazioni puoi scegliere tema, colore e sfondo interattivo, statico o spento.
- **Trova un’impostazione.** Premi **Ctrl+K**, scrivi “sfondo”, “lingua” o “zoom” e premi Invio per raggiungere la scelta attuale. Da Strumenti puoi cercare in tutte le 30 sezioni.
- **[Elimina una conversazione](docs/CHAT-AND-PROFILES.it.md).** Controlla titolo, progetto e ultima modifica prima di confermare. Restano le note separate, i file, i registri dei lavori e le copie di backup. La cronologia conserva il filtro applicato ai titoli.
- **[Gestisci gli agenti](docs/AGENTS-GUIDE.md#il-tuo-primo-agente-locale).** Puoi eliminare gli agenti personalizzati e nascondere o ripristinare quelli integrati. Se un agente serve ancora a una squadra, a un lavoro o a un piano salvato, puoi aprire la sezione corrispondente.
- **Ritrova il modello.** Se il collegamento punta a un profilo mancante, l’avvio si ferma prima di creare una libreria vuota. Una chat scollegata mostra un solo comando per tornare al pacchetto Basalt già usato.

### Versione 0.5.12

- **[Memoria della chat](docs/CHAT-AND-PROFILES.it.md).** La chat locale recupera gli ultimi scambi completi. I parametri del progetto mostrano il ragionamento con Basalt gestito ed eliminano il campo del budget. Apri **Questo PC** per usare i controlli Windows.
- **[Mistral 5 Nano MXFP4](docs/MODELS.md#mistral-5-nano-mxfp4-su-windows).** Seleziona un pacchetto compatibile in Model Hub per controllare i requisiti di GPU e RAM di Basalt 0.11.0 gestito da EDEN. Il profilo ibrido usa un contesto di 8K e gestisce una richiesta alla volta. Puoi scegliere il ragionamento basso o alto.
- **Da Basalt a NOCA.** Dopo aver collegato la chat, premi **Apri NOCA** per vedere il prossimo passaggio e conservare l’eventuale bozza del piano NOCA. L’avvio di NOCA richiede una conferma separata. Dopo l’uso, ferma NOCA e scegli **Libera VRAM** per liberare la memoria conservando il file scaricato.

### Versione 0.5.11

- **[Apri gli strumenti dalla chat](README.it.md#apri-gli-strumenti-dalla-chat).** EDEN riconosce le richieste dirette in cinque lingue. «Mostrami i modelli» apre Installati in locale. «Avvia NOCA» mostra i controlli per confermare o rifiutare.
- **Esamina le proposte del modello.** Per le richieste pertinenti il modello può suggerire uno dei 41 strumenti integrati. Decidi tu se procedere. Puoi disattivare **Azioni di EDEN nella chat** per la finestra corrente. Se usi un servizio collegato, l’eventuale guida agli strumenti compare nell’anteprima della richiesta.
- **Organizza un lavoro da un solo punto.** Apri [Coordina](docs/COORDINATOR.it.md) da Chat, Home, Agenti o Ctrl+K. Modifica i passaggi, passa una bozza ad A01 o prepara la squadra Basalt. Ritrova l’esecuzione in Attività del progetto. La guida di NOCA spiega anche l’avviso di Docker Desktop.
- **Riprendi la bozza.** Da Strumenti della chat puoi aprire una copia nel Coordinatore. Agenti chiede conferma prima di sostituire un incarico in sospeso. Dopo aver consultato una risposta precedente della squadra ritrovi il piano e i limiti impostati.
- **Correzioni alla voce.** Ripristinate la trascrizione con Whisper e la voce francese di Kokoro. Se si perde la notifica di fine risposta, la chiamata ricontrolla la stessa risposta senza ripetere il messaggio. Le risposte di soli simboli non interrompono più la chiamata.

- **Ritrova i modelli.** Aprendo il selettore dei profili si aggiornano i collegamenti alle librerie personali nel profilo standard. Chat e progetti restano nel rispettivo profilo.
- **Reinstalla dopo la rimozione.** Se la cartella contiene solo copie verificate della stessa versione, il Setup può riutilizzarla. Per copie diverse può proporti una cartella libera. I file precedenti rimangono al loro posto.
- **Apri EDEN senza caricare un modello.** Scegli il collegamento facoltativo **EDEN Carbon (Light)**. Ritrovi il profilo predefinito e i progetti salvati. Usa `--light --require-secondary` per aprire EDEN solo sul secondo schermo.
- **Riprendi la chat dopo aver liberato memoria.** Dal primo collegamento con questa versione, EDEN ricorda l’ultimo pacchetto Basalt per ogni progetto. Puoi riaprirlo o confermare il GGUF locale prima dell’invio. Se il motore è occupato, la bozza rimane al suo posto. Le connessioni API e i servizi locali hanno limiti separati dalle impostazioni GGUF.
- **[Detta o avvia una chiamata locale](docs/VOICE-AND-VISION.it.md).** Puoi correggere il dettato prima di inviarlo. In chiamata ogni frase va al GGUF locale o a Basalt gestito da EDEN e ascolti la risposta. Puoi disattivare il microfono, mostrare i sottotitoli o chiudere con **Esc**. Con **Leggi risposta** puoi ascoltare anche una risposta precedente senza attivare il microfono.
- **Configura voce e visione** in **Componenti**. Puoi scegliere il pacchetto facoltativo con Whisper Turbo e Kokoro, controllare i file di Qwen3-VL e OmniParser o recuperare i file già completi dopo un’interruzione. In Chat premi **+** per esaminare un’immagine e citare il risultato.
- **Scegli uno schermo dalla chat.** Con `/noca pc` puoi rivedere e confermare un’azione su una finestra compatibile di Windows. Con `/noca schermi 2` prepari solo il secondo desktop Linux. La visualizzazione e il controllo richiedono due azioni separate.
- **[Genera immagini o clip](docs/GENERATION.md).** Prima di passare agli editor puoi confermare se scartare il lavoro in Genera. Dopo il controllo della cartella, EDEN propone di copiare i file Wan mancanti già sul PC. Se torni prima che finisca l’installazione di FFmpeg, **Salva WebM** si attiva appena il componente è pronto.
- **Verifica un download.** In **Impostazioni → Aggiornamenti** confronta il codice di controllo del Setup con quello della versione pubblicata. Cancellare la cronologia, liberare memoria ed eliminare un file locale restano azioni separate. Se il file è di sola lettura o la modifica non viene salvata, la rimozione viene annullata.

### Versione 0.5.10

**Anteprima Windows x64**

- Scegli [il profilo di avvio](docs/CHAT-AND-PROFILES.it.md) per ritrovare i modelli dal menu Start. Se mancano file per la visione, la libreria propone il ripristino.
- Filtra le chat del progetto nella barra laterale. **Ctrl+Maiusc+F** espande la conversazione e conserva la bozza. In Impostazioni puoi scegliere fra cinque colori in evidenza oltre al colore del tema.
- Digita `/libera` per liberare memoria. In Model Hub, **Elimina dal PC** richiede una conferma separata e rimuove la copia gestita da EDEN. La pulizia della cronologia dei download conserva il file.

### Versione 0.5.9

**Anteprima Windows x64**

- **Modelli.** Un codice breve distingue i GGUF con lo stesso nome in Chat, Model Hub e **Ctrl+K**. Se reimporti lo stesso file con un altro nome, EDEN conserva il modello e il contesto originali.
- **Componenti.** Puoi configurare Basalt nel profilo o scaricare solo lo ZIP per un server separato. Se hai il rilevatore OmniParser e manca il motore OmniVision-2, la libreria ti porta alla configurazione corretta.
- **NOCA.** In Chat digita [`/noca aiuto`](docs/NOCA-CONTROLS.md#comandi-e-schermi-noca) per scegliere un esempio modificabile. Puoi controllare manualmente fino a otto desktop Linux temporanei in Docker. La pausa li lascia accesi e revoca visualizzazione e controllo. EDEN blocca il cambio di progetto quando sono attivi per proteggere i file temporanei. Gli agenti non hanno accesso ai desktop.
- **Studio creativo.** Da **Genera** puoi controllare e avviare una copia già estratta di ComfyUI Windows Portable. Se passi da Componenti, ritrovi la bozza video al ritorno.

### Versione 0.5.8

- Nelle finestre strette il pulsante per pulire la cronologia dei download torna interamente visibile. I trasferimenti falliti mostrano il motivo e la quantità di dati già salvata.
- Puoi recuperare il proiettore visivo di Qwen e il rilevatore OmniParser se il profilo conserva la registrazione del download. Ogni file richiede una nuova conferma.

### Versione 0.5.7

- I modelli installati restano visibili dopo la pulizia della cronologia. La libreria può verificare i download conosciuti e recuperare una voce mancante.
- Se un profilo è occupato, la finestra di selezione resta aperta per riprovare. Quando riduci lo zoom, l’interfaccia sfrutta la larghezza disponibile.

### Versione 0.5.6

- Risolto il problema che poteva far sparire la finestra quando la ingrandivi. Ingrandimento, ripristino e schermo intero sono stati verificati su monitor orizzontale e verticale.
- Corretti gli errori di indicizzazione dovuti a caratteri assenti dal vocabolario del modello E5 locale. Il filtro si applica solo durante l’indicizzazione. Le note originali restano intatte.

### Versione 0.5.5

- Più agenti possono condividere un modello Basalt gestito da EDEN. Puoi controllare un’immagine o un breve video locale prima di inviare una domanda.
- NOCA può chiedere a Basalt un piano scritto. Decidi tu quali passaggi eseguire.

### Versione 0.5.4

- Quando usi la tastiera negli elenchi lunghi di progetti e chat, il risultato selezionato resta visibile.
- Il confronto delle prestazioni usa misure compatibili e segnala i pareggi. Se cambia l’elenco dei dispositivi, EDEN chiede di ripetere la scelta.

### Versione 0.5.3

- Puoi vincolare una bozza alla sessione e al modello correnti per evitare invii alla destinazione sbagliata. I consumi di Chat e Arena si possono consultare separatamente.

### Versione 0.5.2

- Puoi disattivare il monitoraggio periodico della GPU mantenendo i dati di CPU e memoria. I consumi del progetto includono le richieste API interrotte.

### Versione 0.5.1

- Le richieste API fallite restano fuori dalla cronologia allegata. Puoi tenere le chiavi in memoria o salvare una chiave verificata in Gestione credenziali di Windows.

### Versione 0.5.0

- EDEN controlla la memoria prima del caricamento e durante la generazione. Se la memoria scarseggia, può fermare il proprio server locale.
- Puoi recuperare una richiesta interrotta o fallita in una bozza vuota e rileggerla prima di inviarla di nuovo.

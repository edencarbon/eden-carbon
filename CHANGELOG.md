# EDEN Carbon

[English](#version-history) · [Italiano](#cronologia-delle-versioni) · [Release notes](docs/RELEASE-NOTES.md)

## Version history

These are Windows x64 development previews. Starting with 0.5.10, [Releases](https://github.com/edencarbon/eden-carbon/releases) offers an unsigned test installer with a SHA-256 checksum. Back up your work before updating.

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

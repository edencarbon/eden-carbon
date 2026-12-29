# NOCA commands and screens

[Italiano](#comandi-e-schermi-noca) · [First steps](FIRST-STEPS.md) · [NOCA setup](NOCA.md)

**Experimental · Windows x64**. Type a command in **Chat** and press **Enter**. Try `/noca pc` for your Windows monitor, `/noca screens` for temporary Linux desktops or `/noca status` for the session. Opening a page leaves downloads, screen sharing and remote input off.

## Pick a command

Choose **NOCA commands** in an empty chat, or enter `/noca help` and press **Enter**. Pick a number from 1 to 8 if you want a specific desktop. Click an example to put it in the chat box. Edit it if needed, then press **Enter** to open its controls. **Esc** closes the guide. From Home or Ctrl+K, help explains how to open the examples in Chat and leaves your chat draft untouched.

| Type this | What opens |
| --- | --- |
| `/noca` or `/noca help` | The NVIDIA NOCA page or a short command guide. |
| `/noca status` | Session status and the Basalt connection in Chat. |
| `/noca setup` or `/noca start` | A first start may require a download and setup. Once ready, “Start NOCA” in Chat offers **Yes, start** and **No**. |
| `/noca plan List three checks for a sign-in form` | A goal to edit and review. Omit the text to start with a blank goal. |
| `/noca pc` or `/noca windows` | **This PC** opens the [Windows monitor map](DESKTOP.md#screens). Select a display, then **Arrange windows → Show available apps**. Choose **Place two windows side by side** or **Maximize**. Confirm each operation in Windows. |
| `/noca screens` or `/noca screens 2` | All eight Linux desktop slots or the controls for slot 2. A number alone selects the desktop without starting or viewing it. |
| `/noca screens 3 start` | Choose **Set up and start desktop 3** if files are missing, or **Start desktop 3** if ready. Leave this card open until startup completes. No agent or screen access is requested. |
| `/noca screens 3 stop` | A card to stop desktop 3 only. Confirming discards its temporary files and leaves other desktops running. |
| `/noca stop` | Choose **Yes, stop** to end the current session and delete temporary desktop files. Choose **No** to keep it running. |
| `/components` or `/setup` | Components for the whole app. Select **NVIDIA NOCA** for Windows requirements and installation. |
| `/screens` | The same Windows map. **Choose what to show** opens a read-only preview picker. **Show windows** lets you switch apps. |

Use the command at the start of the field. Type `/noca screens 3` in Chat to see the choices. Press **Enter** to select desktop 3, or use the arrow keys to choose a start or stop card first. Check the number on the card before confirming. Viewing and keyboard control are separate choices.

EDEN keeps the command out of chat history and sends no text or attachments to the chat provider. A goal stays in memory while its card is open. Leave out passwords and keys. Use `/noca stop` to stop the session and all its desktops. The separate `/stop` command opens **Stop all** for the whole app.

## Other shortcuts in Chat and Home

Type one of these commands on its own. Each opens a screen for you to review. Opening it does not install a component, start a model, assign work or make a backup.

| Command | Destination |
| --- | --- |
| `/basalt` | **Connections → Basalt on this PC**. If the managed engine is missing, EDEN opens its setup page in **Components**. |
| `/team` | **Agents → Team** for an ordered set of steps with GGUF models. |
| `/parallel` | **Agents → Parallel team** for concurrent roles on managed Basalt. If Basalt is missing, EDEN opens its setup page. |
| `/jobs` | **Agents → Jobs** for results and pending approvals. Use `/live` for current activity. |
| `/voice` | [Local voice](VOICE-AND-VISION.md#set-up-voice) for speech and playback settings. Start dictation or a call from **Chat**. |
| `/vision` | [Local vision](VOICE-AND-VISION.md#analyse-one-image) to review one image. Open **Components → Local vision** to check required files. |
| `/unload` | Choose a model to release from memory. Its file stays on disk. |
| `/history` | The current project’s chat history. |
| `/backup` | Backup and restore options. |
| `/compare` | **Model Arena** to set up a comparison. |

If you are in the middle of a message, press **Ctrl+K** and enter the shortcut there to keep your text in place.

## Get a written plan

1. Follow [Basalt for NOCA](NOCA.md#basalt-for-noca-on-windows) to start a compatible model managed by EDEN. If a manual session is open, finish any work in its desktops before choosing **Stop NOCA**.
2. Enter `/noca plan`. If prompted, use **Review connection → Connect and start NOCA**. Check the model, then enter your goal.
3. Select **Review goal**. Read the request and choose **Generate a plan** to send it once through the local NOCA router to Basalt. The result is a list of steps for you to evaluate. The model cannot see a desktop or carry out the steps.

If the plan asks you to configure Basalt or NOCA, follow its setup link and use **Back to NOCA plan**. The goal stays in memory during that visit. Going back never sends it. Changing chat, project or profile clears this temporary copy. While the chat is connecting, **Ctrl+K** and `/stop` offer a global stop. Check the confirmation carefully because this also interrupts other work and pauses downloads.

If you selected a Linux desktop before setup, **Back to desktop 2** returns to the selected number. You still decide when to start, view and control it. If **Arrange windows** on Windows finds no compatible window, try leaving one window visible per app and request an updated list. Some protected applications are unavailable.

## Check Windows before setting up NOCA

Open **Components → NVIDIA NOCA**. Select the missing requirement, review the system prompt and finish that step in Windows. EDEN checks again when you return and for up to two minutes while the page is open. If Windows is still busy, wait for it to finish and select **Check Windows**. If a restart is pending, save your work and restart Windows when convenient.

If **Install WSL** is missing, open **Windows Features** and look for **Windows Subsystem for Linux** and **Virtual Machine Platform**. Microsoft provides [WSL installation instructions](https://learn.microsoft.com/en-us/windows/wsl/install) and [manual steps for older Windows versions](https://learn.microsoft.com/en-us/windows/wsl/install-manual). EDEN uses the [option to install WSL without a distribution](https://learn.microsoft.com/en-us/windows/wsl/basic-commands) and prepares its own environment separately.

## Use a temporary Linux desktop

1. Open **Components → NVIDIA NOCA**. Check WSL2. On first setup, you can select **Prepare Linux desktops**. Leave **Include the NVIDIA agent** off unless you want the separate connection test. Start the session with the button shown. Setup and startup need network access.
2. Enter `/noca screens 2` or choose **NVIDIA NOCA → NOCA virtual screens** and select a desktop from 1 to 8. If setup is incomplete, choose **Set up and start desktop 2** and confirm. Reserve about 3 GB for the shared image in addition to the NOCA installation. Keep the page open and visible. Leaving or minimizing it cancels a pending start, even if the files finish downloading. Select **Do not start a desktop** to prepare the files only.
3. If the desktop is stopped, choose **Start desktop 2** and confirm. Select **View desktop 2** separately. The initial view is read-only. Choose **Enable control** to click, drag, scroll or type. Press **Esc** or click outside the desktop to release control. Windows and Linux clipboards stay separate.
4. Choose **All desktops → Show previews** to check running desktops. Thumbnails update in turn, about every eight seconds each. **Hide previews** leaves the desktops running. **Stop desktop 2** or **Stop all desktops** discards their temporary data after confirmation.

**Keep important work elsewhere.** Stop active desktops before changing projects. Stopping NOCA or closing EDEN also discards temporary desktop files. Each desktop can use up to 384 MiB of RAM and a quarter of one logical CPU. If **Start all desktops** stops early, check which desktops are still running.

If the controls are unavailable, check `/noca status` and resume a paused queue. **Local only** blocks NOCA startup. Turn it off under **Settings → Connections** only if you want to allow network access.

EDEN runs these desktops alongside NOCA in Docker containers that share the WSL kernel. They have no network connection or Windows file mounts. They do not connect to external virtual machines. Setup and NOCA services can use the network. Only you control the selected desktop. Opening it gives agents no access to Linux or Windows.

---

## Comandi e schermi NOCA

[Primi passi](FIRST-STEPS.it.md) · [Configurazione di NOCA in inglese](NOCA.md)

**Funzione sperimentale · Windows x64**. Digita un comando in **Chat** e premi **Invio**. Prova `/noca pc` per il monitor Windows, `/noca schermi` per i desktop Linux temporanei o `/noca stato` per la sessione. Aprire una pagina non avvia download, condivisione dello schermo o controllo a distanza.

### Scegli un comando

In una chat vuota scegli **Comandi NOCA**, oppure scrivi `/noca aiuto` e premi **Invio**. Se vuoi un desktop specifico, scegli un numero da 1 a 8. Fai clic su un esempio per inserirlo nella casella di testo. Puoi modificarlo prima di premere **Invio** per aprire i controlli. **Esc** chiude la guida. Dalla Home o da Ctrl+K l’aiuto spiega come trovare gli esempi in Chat e lascia intatta la bozza.

| Scrivi | Cosa si apre |
| --- | --- |
| `/noca` oppure `/noca aiuto` | La pagina NVIDIA NOCA oppure la guida rapida. |
| `/noca stato` | Lo stato della sessione e del collegamento a Basalt in Chat. |
| `/noca setup` oppure `/noca avvia` | Al primo avvio può servire il download con configurazione. Quando l’ambiente è pronto, «Avvia NOCA» in chat offre **Sì, avvia** e **No**. |
| `/noca piano Elenca tre controlli per una pagina di accesso` | Un obiettivo da modificare e rivedere. Puoi omettere il testo per partire dal campo vuoto. |
| `/noca pc` oppure `/noca windows` | **Questo PC** apre la [mappa dei monitor Windows](DESKTOP.md#schermi-in-italiano). Scegli un monitor, poi **Organizza finestre → Mostra app disponibili**. Premi **Affianca due finestre** oppure **Massimizza**. Conferma ogni operazione in Windows. |
| `/noca schermi` oppure `/noca schermi 2` | L’elenco degli otto desktop Linux o i controlli del secondo. Il numero da solo seleziona il desktop senza avviarlo o mostrarlo. |
| `/noca schermi 3 avvia` | Se mancano i file, scegli **Prepara e avvia desktop 3**. Se è tutto pronto, scegli **Avvia desktop 3**. Lascia aperta la scheda fino all’avvio. L’agente e la visualizzazione restano disattivati. |
| `/noca schermi 3 ferma` | Una scheda per fermare solo il desktop 3. La conferma elimina i suoi file temporanei e lascia attivi gli altri desktop. |
| `/noca ferma` | Scegli **Sì, arresta** per chiudere la sessione ed eliminare i file temporanei dei desktop. **No** lascia la sessione attiva. |
| `/componenti` oppure `/setup` | I componenti dell’app. Seleziona **NVIDIA NOCA** per i requisiti di Windows e l’installazione. |
| `/schermi` | La stessa mappa di Windows. **Scegli cosa mostrare** apre il selettore per l’anteprima in sola lettura. **Mostra finestre** permette di passare a un’app. |

Scrivi il comando all’inizio del campo. In Chat digita `/noca schermi 3` per vedere le opzioni. Premi **Invio** per selezionare il desktop 3 oppure usa prima le frecce per scegliere la scheda di avvio o arresto. Controlla il numero sulla scheda prima di confermare. Visualizzazione e controllo della tastiera si attivano a parte.

EDEN esclude il comando dalla cronologia e non invia testo o allegati al servizio della chat. L’obiettivo resta in memoria mentre la scheda è aperta. Evita password e chiavi. Usa `/noca ferma` per chiudere la sessione con tutti i suoi desktop. Il comando `/stop` apre **Arresta tutto** per l’intera app.

### Altre scorciatoie in Chat e Home

Scrivi il comando da solo. Si apre la schermata in cui scegliere cosa fare. L’apertura non installa componenti, non avvia modelli, non assegna incarichi e non crea copie di backup.

| Comando | Dove arrivi |
| --- | --- |
| `/basalt` | **Connessioni → Basalt sul PC**. Se manca il motore gestito, EDEN apre la scheda di installazione in **Componenti**. |
| `/squadra` | **Agenti → Squadra** per scegliere l’ordine dei passaggi con modelli GGUF. |
| `/parallela` | **Agenti → Squadra parallela** per più ruoli simultanei su Basalt gestito. Se manca Basalt, EDEN apre la scheda di installazione. |
| `/incarichi` | **Agenti → Lavori** per i risultati e le approvazioni in attesa. Per vedere l’attività in corso usa `/live`. |
| `/voce` | [Voce locale](VOICE-AND-VISION.it.md#configura-la-voce) per regolare riconoscimento e lettura. Avvia la dettatura o la chiamata dalla **Chat**. |
| `/visione` | [Visione locale](VOICE-AND-VISION.it.md#analizza-una-sola-immagine) per esaminare una sola immagine. Per controllare i file necessari apri **Componenti → Visione locale**. |
| `/libera` | Scegli un modello da togliere dalla memoria. Il file rimane sul disco. |
| `/storia` | La cronologia delle chat del progetto corrente. |
| `/backup` | Le opzioni di backup e ripristino. |
| `/confronta` | **Model Arena** per preparare un confronto. |

Se stai scrivendo un messaggio, premi **Ctrl+K** e digita il comando nella ricerca per lasciare il testo al suo posto.

### Ottieni un piano scritto

1. In **Strumenti → Modelli e servizi → Connessioni → Basalt sul PC** scegli un modello compatibile gestito da EDEN e premi **Avvia e collega Basalt**. Se hai una sessione manuale aperta, finisci il lavoro nei desktop prima di premere **Ferma NOCA**.
2. Scrivi `/noca piano`. Se richiesto, scegli **Esamina collegamento → Collega e avvia NOCA**. Controlla il modello e scrivi l’obiettivo.
3. Premi **Esamina obiettivo**. Rileggi la richiesta e premi **Genera un piano** per inviarla una volta a Basalt tramite il router locale di NOCA. Valuta tu i passaggi proposti. Il modello non vede il desktop e non esegue le azioni.

Se il piano richiede di configurare Basalt o NOCA, segui il collegamento e scegli **Torna al piano NOCA**. L’obiettivo resta in memoria durante questa visita. Il ritorno non invia il testo. Cambiando chat, progetto o profilo elimini questa copia temporanea. Se devi fermare tutto durante il collegamento dalla chat, premi **Ctrl+K** e cerca `/stop`. Leggi la conferma perché interrompe anche gli altri lavori e mette in pausa i download.

Se prima della configurazione avevi scelto il desktop Linux 2, **Torna al desktop 2** ti riporta a quella selezione. Decidi tu quando avviarlo, vederlo e controllarlo. Se **Organizza finestre** di Windows non trova finestre compatibili, prova a lasciare visibile una sola finestra per app e richiedi l’elenco aggiornato. Alcune applicazioni protette restano escluse.

### Controlla Windows prima di configurare NOCA

Apri **Componenti → NVIDIA NOCA**. Scegli il prerequisito mancante, controlla la richiesta di sistema e completa la procedura in Windows. EDEN ricontrolla i requisiti quando torni e per due minuti mentre la pagina è aperta. Se Windows è ancora occupato, attendi la fine e premi **Verifica Windows**. In caso di riavvio richiesto, salva il lavoro e riavvia il PC quando preferisci.

Se manca **Installa WSL**, apri **Funzionalità Windows** e cerca **Sottosistema Windows per Linux** e **Piattaforma macchina virtuale**. Microsoft spiega [come installare WSL](https://learn.microsoft.com/it-it/windows/wsl/install) e [come procedere sulle versioni precedenti di Windows](https://learn.microsoft.com/it-it/windows/wsl/install-manual). EDEN usa [l’opzione per installare WSL senza una distribuzione](https://learn.microsoft.com/it-it/windows/wsl/basic-commands) e prepara il suo ambiente a parte.

### Usa un desktop Linux temporaneo

1. Apri **Componenti → NVIDIA NOCA** e verifica WSL2. Alla prima configurazione puoi selezionare **Prepara i desktop Linux**. Lascia disattivata l’opzione **Includi l’agente NVIDIA** se non ti serve la prova di collegamento separata. Avvia la sessione con il pulsante indicato. Configurazione e avvio richiedono la rete.
2. Scrivi `/noca schermi 2` oppure scegli **NVIDIA NOCA → Schermi virtuali NOCA** e seleziona un desktop da 1 a 8. Se mancano dei file, premi **Prepara e avvia desktop 2** e conferma. Lascia circa 3 GB liberi per l’immagine condivisa, oltre allo spazio richiesto da NOCA. Mantieni la pagina aperta e visibile. Se cambi pagina o riduci la finestra a icona, l’avvio in attesa viene annullato anche se il download prosegue. Scegli **Nessun avvio** per preparare solo i file.
3. Se il desktop è fermo, premi **Avvia desktop 2** e conferma. Scegli separatamente **Mostra desktop 2**. All’inizio puoi solo guardare. Premi **Attiva controllo** per usare clic, trascinamento, rotellina e tastiera. Premi **Esc** o fai clic fuori dal desktop per rilasciare il controllo. Gli appunti di Linux e Windows restano separati.
4. Scegli **Tutti i desktop → Mostra anteprime** per vedere i desktop attivi. Le miniature si aggiornano a turno, circa ogni otto secondi ciascuna. **Nascondi anteprime** lascia i desktop attivi. **Ferma desktop 2** e **Ferma tutti i desktop** eliminano i relativi dati temporanei dopo la conferma.

**Conserva altrove il lavoro importante.** Ferma i desktop attivi prima di cambiare progetto. Perdi i file temporanei dei desktop anche quando fermi NOCA o chiudi EDEN. Ogni desktop può usare fino a 384 MiB di RAM e un quarto di CPU logica. Se **Avvia tutti i desktop** si interrompe, controlla quali sono rimasti attivi.

Se i comandi sono disattivati, verifica `/noca stato` e riattiva la coda se è in pausa. **Solo locale** blocca l’avvio di NOCA. Disattivalo in **Impostazioni → Connessioni** solo se vuoi consentire l’accesso alla rete.

EDEN esegue questi desktop accanto a NOCA in contenitori Docker che condividono il kernel di WSL. I desktop non hanno connessione di rete né accesso ai dischi Windows. Non si collegano a macchine virtuali esterne. La configurazione e i servizi NOCA possono usare la rete. Solo tu controlli il desktop selezionato. Aprirlo non concede agli agenti accesso a Linux o Windows.

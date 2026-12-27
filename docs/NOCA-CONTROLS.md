# NOCA commands and screens

[Italiano](#comandi-e-schermi-noca) · [First steps](FIRST-STEPS.md) · [NOCA setup](NOCA.md)

**Experimental · Windows x64**. Start in **Chat** with `/noca status` and press **Enter**. You can also use **Home** or **Ctrl+K**. The command opens a local control. Starting Linux, downloading files, stopping a session and asking a model for a plan each require a separate choice.

## Pick a command

Choose **NOCA commands** in an empty chat, or enter `/noca help` and press **Enter**. Pick a number from 1 to 8 if you want a specific desktop. Click an example to put it in the chat box. Edit it if needed, then press **Enter** to open its controls. **Esc** closes the guide. From Home or Ctrl+K, help explains how to open the examples in Chat and leaves your chat draft untouched.

| Type this | What opens |
| --- | --- |
| `/noca` or `/noca help` | The NVIDIA NOCA page or a short command guide. |
| `/noca status` | Session status and the Basalt connection in Chat. |
| `/noca setup` or `/noca start` | The next available action. Check the button before pressing it. A first start may require a download and setup. |
| `/noca plan List three checks for a sign-in form` | A goal to edit and review. Omit the text to start with a blank goal. |
| `/noca screens` or `/noca screens 2` | All eight Linux desktop slots or the controls for slot 2. A number alone selects the desktop without starting or viewing it. |
| `/noca screens 3 start` | Choose **Set up and start desktop 3** if files are missing, or **Start desktop 3** if ready. Leave this card open until startup completes. No agent or screen access is requested. |
| `/noca screens 3 stop` | A card to stop desktop 3 only. Confirming discards its temporary files and leaves other desktops running. |
| `/noca stop` | The **Stop NOCA** button for the current session. Stopping the session deletes temporary desktop files. |
| `/components` or `/setup` | Components for the whole app. Select **NVIDIA NOCA** for Windows requirements and installation. |
| `/screens` | The [Windows monitor map](DESKTOP.md#screens). **Choose what to show** opens the Windows picker. **Show windows** lets you switch to an app. |

Use the command at the start of the field. Type `/noca screens 3` in Chat to see the choices. Press **Enter** to select desktop 3, or use the arrow keys to choose a start or stop card first. Check the number on the card before confirming. Viewing and keyboard control are separate choices.

EDEN keeps the command out of chat history and sends no text or attachments to the chat provider. A goal stays in memory while its card is open. Leave out passwords and keys. Use `/noca stop` to stop the session and all its desktops. The separate `/stop` command opens **Stop all** for the whole app.

## Other shortcuts in Chat and Home

Type one of these commands on its own. Each opens a screen for you to review. Opening it does not install a component, start a model, assign work or make a backup.

| Command | Destination |
| --- | --- |
| `/basalt` | **Connections → Basalt**. If the managed engine is missing, EDEN opens its setup page in **Components**. |
| `/team` | **Agents → Team** for an ordered set of steps with GGUF models. |
| `/parallel` | **Agents → Parallel team** for concurrent roles on managed Basalt. If Basalt is missing, EDEN opens its setup page. |
| `/jobs` | **Agents → Jobs** for results and pending approvals. Use `/live` for current activity. |
| `/history` | The current project’s chat history. |
| `/backup` | Backup and restore options. |
| `/compare` | **Model Arena** to set up a comparison. |

If you are in the middle of a message, press **Ctrl+K** and enter the shortcut there to keep your text in place.

## Get a written plan

1. Follow [Basalt for NOCA](NOCA.md#basalt-for-noca-on-windows) to start a compatible model managed by EDEN. If a manual session is open, finish any work in its desktops before choosing **Stop NOCA**.
2. Enter `/noca plan`. If prompted, use **Review connection → Connect and start NOCA**. Check the model, then enter your goal.
3. Select **Review goal**. Read the request and choose **Generate a plan** to send it once through the local NOCA router to Basalt. The result is a list of steps for you to evaluate. The model cannot see a desktop or carry out the steps.

## Use a temporary Linux desktop

1. Open **Components → NVIDIA NOCA**. Check WSL2. On first setup, you can select **Prepare Linux desktops**. Leave **Include the NVIDIA agent** off unless you want the separate connection test. Start the session with the button shown. Setup and startup need network access.
2. Enter `/noca screens 2` or choose **NVIDIA NOCA → NOCA virtual screens**. If the desktops are not ready, select **Set up desktops** and confirm the download. Allow about 3 GB of free disk space for one shared image in addition to the NOCA installation.
3. Choose **Start desktop 2** and confirm, then **View desktop 2**. The initial view is read-only. Choose **Enable control** to click, drag, scroll or type. Press **Esc** or click outside the desktop to release control. Windows and Linux clipboards stay separate.
4. Choose **All desktops → Show previews** to check running desktops. Thumbnails update in turn, about every eight seconds each. **Hide previews** leaves the desktops running. **Stop desktop 2** or **Stop all desktops** discards their temporary data after confirmation.

**Keep important work elsewhere.** Stop active desktops before changing projects. Stopping NOCA or closing EDEN also discards temporary desktop files. Each desktop can use up to 384 MiB of RAM and a quarter of one logical CPU. If **Start all desktops** stops early, check which desktops are still running.

If the controls are unavailable, check `/noca status` and resume a paused queue. **Local only** blocks NOCA startup. Turn it off under **Settings → Connections** only if you want to allow network access.

EDEN runs these desktops alongside NOCA in Docker containers that share the WSL kernel. They have no network connection or Windows file mounts. They do not connect to external virtual machines. Setup and NOCA services can use the network. Only you control the selected desktop. Opening it gives agents no access to Linux or Windows.

---

## Comandi e schermi NOCA

[Primi passi](FIRST-STEPS.it.md) · [Configurazione di NOCA in inglese](NOCA.md)

**Funzione sperimentale · Windows x64**. In **Chat** scrivi `/noca stato` e premi **Invio**. Puoi usare anche la **Home** o **Ctrl+K**. Il comando apre i controlli locali. Per avviare Linux, scaricare file, fermare una sessione o chiedere un piano al modello devi scegliere l’azione corrispondente.

### Scegli un comando

In una chat vuota scegli **Comandi NOCA**, oppure scrivi `/noca aiuto` e premi **Invio**. Se vuoi un desktop specifico, scegli un numero da 1 a 8. Fai clic su un esempio per inserirlo nella casella di testo. Puoi modificarlo prima di premere **Invio** per aprire i controlli. **Esc** chiude la guida. Dalla Home o da Ctrl+K l’aiuto spiega come trovare gli esempi in Chat e lascia intatta la bozza.

| Scrivi | Cosa si apre |
| --- | --- |
| `/noca` oppure `/noca aiuto` | La pagina NVIDIA NOCA oppure la guida rapida. |
| `/noca stato` | Lo stato della sessione e del collegamento a Basalt in Chat. |
| `/noca setup` oppure `/noca avvia` | La prossima azione disponibile. Leggi il pulsante prima di premerlo. Al primo avvio può servire il download con configurazione. |
| `/noca piano Elenca tre controlli per una pagina di accesso` | Un obiettivo da modificare e rivedere. Puoi omettere il testo per partire dal campo vuoto. |
| `/noca schermi` oppure `/noca schermi 2` | L’elenco degli otto desktop Linux o i controlli del secondo. Il numero da solo seleziona il desktop senza avviarlo o mostrarlo. |
| `/noca schermi 3 avvia` | Se mancano i file, scegli **Prepara e avvia desktop 3**. Se è tutto pronto, scegli **Avvia desktop 3**. Lascia aperta la scheda fino all’avvio. L’agente e la visualizzazione restano disattivati. |
| `/noca schermi 3 ferma` | Una scheda per fermare solo il desktop 3. La conferma elimina i suoi file temporanei e lascia attivi gli altri desktop. |
| `/noca ferma` | Il pulsante **Ferma NOCA** per la sessione attiva. L’arresto elimina i file temporanei dei desktop. |
| `/componenti` oppure `/setup` | I componenti dell’app. Seleziona **NVIDIA NOCA** per i requisiti di Windows e l’installazione. |
| `/schermi` | La [mappa dei monitor Windows](DESKTOP.md#schermi-in-italiano). **Scegli cosa mostrare** apre il selettore di Windows. **Mostra finestre** permette di passare a un’app. |

Scrivi il comando all’inizio del campo. In Chat digita `/noca schermi 3` per vedere le opzioni. Premi **Invio** per selezionare il desktop 3 oppure usa prima le frecce per scegliere la scheda di avvio o arresto. Controlla il numero sulla scheda prima di confermare. Visualizzazione e controllo della tastiera si attivano a parte.

EDEN esclude il comando dalla cronologia e non invia testo o allegati al servizio della chat. L’obiettivo resta in memoria mentre la scheda è aperta. Evita password e chiavi. Usa `/noca ferma` per chiudere la sessione con tutti i suoi desktop. Il comando `/stop` apre **Arresta tutto** per l’intera app.

### Altre scorciatoie in Chat e Home

Scrivi il comando da solo. Si apre la schermata in cui scegliere cosa fare. L’apertura non installa componenti, non avvia modelli, non assegna incarichi e non crea copie di backup.

| Comando | Dove arrivi |
| --- | --- |
| `/basalt` | **Connessioni → Basalt**. Se manca il motore gestito, EDEN apre la scheda di installazione in **Componenti**. |
| `/squadra` | **Agenti → Squadra** per scegliere l’ordine dei passaggi con modelli GGUF. |
| `/parallela` | **Agenti → Squadra parallela** per più ruoli simultanei su Basalt gestito. Se manca Basalt, EDEN apre la scheda di installazione. |
| `/incarichi` | **Agenti → Lavori** per i risultati e le approvazioni in attesa. Per vedere l’attività in corso usa `/live`. |
| `/storia` | La cronologia delle chat del progetto corrente. |
| `/backup` | Le opzioni di backup e ripristino. |
| `/confronta` | **Model Arena** per preparare un confronto. |

Se stai scrivendo un messaggio, premi **Ctrl+K** e digita il comando nella ricerca per lasciare il testo al suo posto.

### Ottieni un piano scritto

1. In **Connessioni → Basalt** scegli un modello compatibile gestito da EDEN e premi **Avvia e collega Basalt**. Se hai una sessione manuale aperta, finisci il lavoro nei desktop prima di premere **Ferma NOCA**.
2. Scrivi `/noca piano`. Se richiesto, scegli **Esamina collegamento → Collega e avvia NOCA**. Controlla il modello e scrivi l’obiettivo.
3. Premi **Esamina obiettivo**. Rileggi la richiesta e premi **Genera un piano** per inviarla una volta a Basalt tramite il router locale di NOCA. Valuta tu i passaggi proposti. Il modello non vede il desktop e non esegue le azioni.

### Usa un desktop Linux temporaneo

1. Apri **Componenti → NVIDIA NOCA** e verifica WSL2. Alla prima configurazione puoi selezionare **Prepara i desktop Linux**. Lascia disattivata l’opzione **Includi l’agente NVIDIA** se non ti serve la prova di collegamento separata. Avvia la sessione con il pulsante indicato. Configurazione e avvio richiedono la rete.
2. Scrivi `/noca schermi 2` oppure scegli **NVIDIA NOCA → Schermi virtuali NOCA**. Se i desktop non sono ancora pronti, premi **Prepara i desktop** e conferma il download. Lascia circa 3 GB liberi per l’immagine condivisa, oltre allo spazio richiesto da NOCA.
3. Premi **Avvia desktop 2** e conferma, poi scegli **Mostra desktop 2**. All’inizio puoi solo guardare. Premi **Attiva controllo** per usare clic, trascinamento, rotellina e tastiera. Premi **Esc** o fai clic fuori dal desktop per rilasciare il controllo. Gli appunti di Linux e Windows restano separati.
4. Scegli **Tutti i desktop → Mostra anteprime** per vedere i desktop attivi. Le miniature si aggiornano a turno, circa ogni otto secondi ciascuna. **Nascondi anteprime** lascia i desktop attivi. **Ferma desktop 2** e **Ferma tutti i desktop** eliminano i relativi dati temporanei dopo la conferma.

**Conserva altrove il lavoro importante.** Ferma i desktop attivi prima di cambiare progetto. Perdi i file temporanei dei desktop anche quando fermi NOCA o chiudi EDEN. Ogni desktop può usare fino a 384 MiB di RAM e un quarto di CPU logica. Se **Avvia tutti i desktop** si interrompe, controlla quali sono rimasti attivi.

Se i comandi sono disattivati, verifica `/noca stato` e riattiva la coda se è in pausa. **Solo locale** blocca l’avvio di NOCA. Disattivalo in **Impostazioni → Connessioni** solo se vuoi consentire l’accesso alla rete.

EDEN esegue questi desktop accanto a NOCA in contenitori Docker che condividono il kernel di WSL. I desktop non hanno connessione di rete né accesso ai dischi Windows. Non si collegano a macchine virtuali esterne. La configurazione e i servizi NOCA possono usare la rete. Solo tu controlli il desktop selezionato. Aprirlo non concede agli agenti accesso a Linux o Windows.

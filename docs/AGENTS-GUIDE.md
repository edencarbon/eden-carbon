# Your first local agent

[Italiano](#il-tuo-primo-agente-locale) · [Team plans](TEAMS.md) · [Privacy](../PRIVACY.md)

Open **Agents → Profiles** and check the project name at the top. Select it to change projects. For one reply, start with the first panel. You can use a local agent without setting up NVIDIA NOCA.

| What you see | What to do |
| --- | --- |
| **Resume task** | Reopen the goal or references you left in this chat. **Discard draft** removes this temporary copy. |
| **Open Model Hub** | Choose **Import GGUF → Import for agents** for a local file. After a download, choose **Use for agents** in **Downloads** or **Installed**. Your chat service stays connected. |
| **Choose a model** with a list | Select a GGUF for this project. A chat service such as Strata stays connected. |
| **Install Basalt** | For NVIDIA Blackwell (Compute 12.0), choose **Managed by EDEN**. Review the [engine and dependencies](local-assistant.md#install-basalt), then choose **Download and set up** or **Verify and install** if all the files are ready. Choose a model separately. |
| **Connect Basalt** | Choose a verified model. Select **Start and connect Basalt** or **Connect to chat** if it is already running. The task opens for review. |
| **Start with the Coordinator** | Choose **New task**. To use a different role, select **Assign** beside it in the list. |

If work is paused, use **Resume queue** in the top bar when you are ready.

## Try one task

With **Coordinator** selected, choose **Insert example**. Edit the five-step launch request in **Goal**. Check the selection under **Model** before sending.

- With **Basalt**, choose **Review request**, read the text and select **Confirm and run**. If Basalt is installed and a GGUF is selected for the project, you can also choose **Connect Basalt** inside a text-only task.
- With **GGUF**, add a note or text file under **Project references** if needed. Choose **Save draft** to run it later or **Run** to start.

**Need to leave setup?** If Basalt has no verified model, choose **Find Basalt models**. If another chat service is connected, choose **Manage connection** and decide whether to disconnect it. You can also keep that service and use a GGUF.

When you follow a setup link from a task with a goal or references, EDEN keeps that task in memory. Choosing a GGUF for agents reopens the task for review. If you leave setup early, choose **Agents → Profiles → Resume task** in the same chat. Switching chats, projects or profiles, pausing globally, stopping all work or closing EDEN clears the temporary copy. A GGUF draft saved with **Save draft** stays in **Jobs**.

| What you used | Where to find the reply |
| --- | --- |
| GGUF | **Agents → Jobs**. Select the task, then **Save report** to keep a note. |
| Managed Basalt | **Agents → Profiles → Basalt replies**. Select a run, then **Save report** after it finishes. Single-agent replies and parallel runs share this history. |

Managed Basalt receives the reviewed text. A manual endpoint or cloud API is a separate chat connection. Use GGUF for project attachments. To use Basalt with an agent pinned to a GGUF, edit the agent and select **Use project model**.

## Start a team from Home

Choose **Home → Automate** and describe your goal. When managed Basalt is connected and the project has no GGUF selected, **Set up team** opens **Parallel team** with your goal filled in. Pick the roles, select **Review requests**, then **Confirm and start team**. Pausing or switching chats interrupts the run.

For steps that depend on each other, select **Sequential plan with GGUF** or **Build a plan**. You can draft the plan now and select a GGUF before running it.

## Choose the right workspace

- **Team** lets you save a [work plan](TEAMS.md) and start each assignment separately.
- **Live View** shows the project job queue. **Desktop access** takes you to the screen selector, with separate permissions. A text agent cannot see the screen or control the pointer.
- **[NVIDIA NOCA](NOCA.md)** uses a separate environment. Follow **Next step**. If **Local only** blocks setup, **Settings** opens **Connections**. To allow network access, turn off **Local only**. Return to NOCA and review the Basalt connection. Confirm the goal separately to generate a written plan. You decide which steps to carry out.

In **Chat**, enter `/noca status` to check the session or `/noca plan` to prepare a goal. To use a temporary Linux desktop yourself, enter `/noca screens 2`. Start it, view it and enable control separately. Use `/screens` for Windows monitors. Neither command gives an agent control. Stopping a desktop or NOCA, switching projects or closing EDEN discards temporary desktop files. [Commands and screen controls](NOCA-CONTROLS.md)

## Il tuo primo agente locale

Apri **Agenti → Profili** e controlla il nome del progetto in alto. Premilo per cambiare progetto. Per ottenere una risposta da un agente locale parti dal primo riquadro. Puoi usarlo anche senza configurare NVIDIA NOCA.

| Cosa vedi | Cosa fare |
| --- | --- |
| **Riprendi incarico** | Riapri l’obiettivo o i riferimenti lasciati in questa chat. **Scarta bozza** elimina la copia temporanea. |
| **Apri Model Hub** | Per un file locale scegli **Importa GGUF → Importa per gli agenti**. Dopo un download premi **Usa per gli agenti** in **Download** o **Installati**. Il servizio della chat resta collegato. |
| **Scegli un modello** con un elenco | Scegli un GGUF per questo progetto. Se usi Strata o un altro servizio in chat, rimane collegato. |
| **Installa Basalt** | Per NVIDIA Blackwell (Compute 12.0) scegli **Gestito da EDEN**. Controlla [motore e dipendenze](local-assistant.it.md#installa-basalt), poi premi **Scarica e configura** o **Verifica e installa** se i file sono già disponibili. Il modello si sceglie separatamente. |
| **Collega Basalt** | Scegli un modello verificato. Premi **Avvia e collega Basalt** oppure **Collega alla chat** se il motore è già attivo. Si apre l’incarico da controllare. |
| **Inizia con il Coordinatore** | Premi **Nuovo lavoro**. Per affidarlo a un altro ruolo, premi **Assegna** accanto al suo nome nell’elenco. |

Se la coda è in pausa, premi **Riattiva coda** nella barra in alto quando vuoi proseguire.

### Prova un incarico

Con **Coordinatore** selezionato, premi **Inserisci esempio**. Modifica la richiesta del piano di lancio in cinque passaggi nel campo **Obiettivo**. Controlla la scelta in **Modello** prima di inviare.

- Con **Basalt** premi **Controlla la richiesta**, rileggi il testo e scegli **Conferma e avvia**. Se Basalt è installato e hai scelto un GGUF per il progetto, puoi anche premere **Collega Basalt** in un incarico di solo testo.
- Con **GGUF** puoi aggiungere una nota o un file di testo in **Riferimenti al progetto**. Premi **Salva bozza** per avviare il lavoro in seguito oppure **Avvia** per iniziare.

**Devi uscire dalla configurazione?** Se manca un modello verificato premi **Cerca modelli Basalt**. Se la chat usa un altro servizio, scegli **Gestisci connessione** e decidi se scollegarlo. Puoi anche lasciarlo collegato e usare un GGUF.

Quando apri la configurazione da un incarico con un obiettivo o riferimenti, EDEN lo conserva in memoria. Dopo la scelta del GGUF per gli agenti, l’incarico si riapre per la verifica. Se esci prima, torna nella stessa chat e scegli **Agenti → Profili → Riprendi incarico**. Cambiare chat, progetto o profilo, attivare la pausa o l’arresto globale oppure chiudere EDEN elimina la copia temporanea. Le bozze GGUF salvate con **Salva bozza** restano in **Lavori**.

| Modello | Dove trovi il risultato |
| --- | --- |
| GGUF | **Agenti → Lavori**. Seleziona il lavoro e premi **Salva report** per creare una nota. |
| Basalt gestito | **Agenti → Profili → Risposte Basalt**. Scegli un’esecuzione, poi **Salva report** quando termina. Qui trovi sia gli agenti singoli sia le squadre parallele. |

Basalt gestito riceve il testo dell’anteprima. I servizi manuali e le API cloud restano separati. Per allegare documenti del progetto usa un GGUF. Se hai fissato un GGUF per un agente personalizzato, scegli **Modifica agente → Eredita dal progetto** per poter usare Basalt.

### Prepara una squadra dalla Home

Scegli **Home → Automatizza** e scrivi l’obiettivo. Se Basalt è collegato da EDEN e nel progetto non hai selezionato un GGUF, **Prepara la squadra** apre **Squadra parallela** con il testo già inserito. Scegli i ruoli, premi **Rivedi le richieste**, poi **Conferma e avvia la squadra**. La pausa o il cambio di chat interrompono l’esecuzione.

Per passaggi che dipendono tra loro, scegli **Piano in sequenza con GGUF** oppure **Prepara il piano**. Puoi creare il piano subito e scegliere un GGUF prima di eseguirlo.

### Quando usare le altre sezioni

- **Squadra** permette di salvare un [piano di lavoro](DELEGATION.md) e avviare un incarico alla volta.
- **Live View** mostra la coda del progetto. **Accesso al desktop** apre la scelta dello schermo e dei relativi permessi. Un agente testuale non vede lo schermo e non controlla il puntatore.
- **[NVIDIA NOCA](NOCA.md)** usa un ambiente separato. Segui **Prossima azione**. Se **Solo locale** blocca la configurazione, **Impostazioni** apre **Connessioni**. Disattiva **Solo locale** se vuoi consentire l’accesso alla rete. Torna in NOCA e controlla il collegamento a Basalt. Conferma l’obiettivo separatamente per ottenere un piano scritto. I passaggi restano da eseguire.

In **Chat** scrivi `/noca stato` per controllare la sessione o `/noca piano` per preparare un obiettivo. Per usare un desktop Linux temporaneo digita `/noca schermi 2`. Avvio, visualizzazione e controllo si scelgono separatamente. Per i monitor Windows usa `/schermi`. Nessuno dei due comandi dà il controllo a un agente. Perdi i file temporanei quando fermi il desktop o NOCA, cambi progetto o chiudi EDEN. [Comandi e schermi](NOCA-CONTROLS.md#comandi-e-schermi-noca)

# Your first local agent

[Italiano](#il-tuo-primo-agente-locale) · [Team plans](TEAMS.md) · [Privacy](../PRIVACY.md)

Open **Home → Agents → Profiles** and check the project beside the tabs. Start with one agent for one reply. Use a parallel team for several opinions on the same question.

## Try one task

Select **Assign** beside **Coordinator**, then **Insert example**. Edit the five-step launch plan request. Next, choose a model.

- **Basalt**. If EDEN has Basalt installed and no GGUF, use **Connect Basalt** inside the task. Select a verified model and press **Start and connect Basalt** or **Connect to chat** if already running. Once connected, select **Review request**, read your original goal and choose **Confirm and run**.
- **GGUF**. Choose a file under **Agent model**. Use **Open Model Hub** to import or download one if needed. Choose **Save draft** or **Run**. This model choice applies to the project and leaves your chat service connected.

**Need to leave setup?** If Basalt has no verified model, choose **Find Basalt models**. If another chat service is connected, use **Manage connection**. After either detour, return to **Agents → Profiles → Resume task** in the same chat. The unfinished text stays in memory. Switching chats, projects or profiles, pausing globally or closing EDEN clears it.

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

## Il tuo primo agente locale

Apri **Home → Agenti → Profili** e controlla il progetto accanto alle schede. Inizia con un agente per ottenere una risposta. Per avere più pareri sulla stessa domanda, scegli una squadra parallela.

Premi **Assegna** accanto a **Coordinatore**, poi **Inserisci esempio**. Modifica la richiesta del piano di lancio in cinque passaggi e scegli il modello.

- **Basalt**. Se hai installato Basalt e non hai GGUF, premi **Collega Basalt** dentro l’incarico. Scegli un modello verificato e premi **Avvia e collega Basalt** oppure **Collega alla chat** se il motore è già attivo. Una volta collegato, premi **Controlla la richiesta**, rileggi l’obiettivo e scegli **Conferma e avvia**.
- **GGUF**. Scegli un file in **Modello agente**. Se manca, usa **Apri Model Hub** per importarlo o scaricarlo. Premi **Salva bozza** oppure **Avvia**. La scelta del modello vale per il progetto e lascia attivo il servizio collegato alla chat.

**Devi uscire dalla configurazione?** Se manca un modello verificato premi **Cerca modelli Basalt**. Se la chat usa un altro servizio, scegli **Gestisci connessione**. Al ritorno, nella stessa chat, apri **Agenti → Profili → Riprendi incarico**. Il testo resta in memoria. Cambiare chat, progetto o profilo, attivare la pausa globale o chiudere EDEN lo cancella.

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

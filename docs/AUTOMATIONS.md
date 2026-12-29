# From meeting notes to an action plan

[Italiano](#dalla-riunione-al-piano-di-lavoro) · [Local models](../README.md#start-a-conversation) · [Data and network guide](../PRIVACY.md)

With a local GGUF model selected, EDEN Carbon can pass work from one agent to the next. A routine runs one to eight steps in order, within the project’s token budget. Each agent writes text. A saved template lets you repeat the same process with different material.

## Try it with a sample note

1. Open **Tools → Notes and research → Library**, create a note named **Launch** and save the following text.

   > Friday at 09:00 Alex runs the demo. Sam publishes the page at 10:00. We still need someone to cover support. The test build is unsigned.

2. Choose **Automate** on that saved note. Check that the selected note is **Launch**. You can also use **Home → Automate** and pick the note in the plan editor.
3. Enter **Turn the meeting notes into a launch plan. Flag any missing owner.**
4. Choose the three-step report template. Try these tasks in order.

   | Role | Task |
   | --- | --- |
   | Research | Extract times, tasks, people and unresolved questions. Use only the note. |
   | Review | Check each task for an owner. Keep unresolved items and preserve the original times. |
   | Documentation | Write a short schedule. Mark missing owners as unassigned. |

5. For a permanent result, select **Save the result as a new note**. Choose **Review plan**. Check the note, agent instructions, local models, limits and sharing between steps. If you approve, tick the box and choose **Run and create note**.
6. Choose **History and results** to see recent runs or **Agents → Live View** to track the queue. Check the final text against the source. It should leave support unassigned. The actual words and accuracy depend on the model.

The first agent receives the selected note. Each later agent receives the previous result. A detail lost in the first step may be missing from the final note. The original source stays unchanged. After a failure or stop, check the last completed result and review a new run.

## Ask for a plan

**Suggest steps with local AI** uses one local coordinator. Review the goal and its instructions before requesting the suggestion. That request does not attach the selected note or conversation history. It consumes tokens. Small models can return incomplete or invalid plans.

Check every proposed step before replacing the draft. After applying a proposal, select the source note and saving option again. Preview and approve the new plan separately. A proposal alone cannot authorize further jobs.

## Keep a plan for later

Use **Save as…** to store the goal and tasks under a project name. Leave private text out of reusable instructions. A template excludes note selections, previous results, model settings and permission grants. If a custom agent is missing, choose a replacement before starting.

**Open as draft** lets you review text from a reply, a report or an eligible tool result before carrying it to a new destination. A request to a server, media generation or another run needs its own review. The handoff does not give a model access to the computer or authorize a tool call.

## Use an agent’s result in another tool

Open a completed step in **Recent runs** or a finished agent job. Select **Open as draft**. Choose the part of the text you want, review it and choose a destination. Editing the text or switching the destination clears your confirmation.

- **Skill or plugin** opens the enabled extensions in this project. Choose one and use **Insert here** to fill an empty input. Review it before processing it.
- **MCP** lets you choose an allowed tool and an empty text field that accepts the result. You can inspect the parameters before deciding whether to send the request. Local-only mode blocks MCP.
- **Image or video** opens the prompt in the [generation panel](GENERATION.md). Model downloads, the connection check and generation are separate steps.

Opening a draft never submits the text to a tool. Changing projects or discarding the text cancels the transfer. To keep the original, save a note before leaving.

## Daily summary

Open **Automations → Daily summary** in a project. **Run now** calculates yesterday’s activity after confirmation, even with scheduling off. To repeat it, choose a local time and time zone, review the permission and turn on the schedule. The default time zone is Europe/Rome. The summary uses local counts only. No language model runs, no message content is read and no request leaves the PC.

The summary counts finished jobs by their last update, completed user messages, new attachments, and the most recent save of eligible notes and reports. Archived or excluded notes stay out of the totals. Counts reflect the stored state when the summary is calculated. EDEN keeps the last 30 entries and reuses an existing entry for the same date. You can open a note draft from an entry and choose whether to save it.

The worker checks when EDEN is running and the queue is free. After downtime it catches up only the latest due summary. The clock follows daylight saving changes. On a skipped time it takes the next valid minute, and on a repeated time it runs once. Archiving the project switches off scheduling. The permission and local history stay out of exported backups.

## Dalla riunione al piano di lavoro

1. Scegli un modello GGUF locale. In **Strumenti → Note e ricerca → Biblioteca** salva una nota di esempio con due appuntamenti e un compito senza responsabile.
2. Premi **Automatizza** sulla nota salvata e verifica la nota di partenza. Scrivi «Trasforma gli appunti in una scaletta di lancio. Segnala i compiti senza responsabile».
3. In **Analisi e report** chiedi al primo agente di estrarre i fatti, al secondo di verificare le assegnazioni e al terzo di preparare la scaletta. Il primo legge la nota. Gli altri lavorano sul risultato del passaggio precedente.
4. Per conservare il risultato seleziona **Salva il risultato come nuova nota**. Premi **Rivedi il piano** e controlla ogni passaggio. Se approvi, spunta la casella e premi **Avvia e crea nota**. Segui il lavoro in **Agenti → Live View** e confronta il risultato con la nota originale.
5. Con **Salva come…** puoi riusare i passaggi nel progetto. Per ogni nuova esecuzione scegli di nuovo la nota e autorizza il piano.

Puoi anche usare **Suggerisci passaggi con l’IA locale**. Il coordinatore riceve l’obiettivo e le istruzioni mostrate in anteprima. La richiesta consuma token e non condivide la nota o la cronologia della chat. Rivedi la proposta e applicala solo se va bene. Per eseguire il piano servirà una nuova conferma.

Con **Apri come bozza** puoi trasferire una parte del risultato a una skill, a un plugin, a uno strumento MCP o alla generazione di un’immagine o un video. Controlla il testo e scegli un campo vuoto. L’inserimento lascia lo strumento inattivo finché decidi di utilizzarlo. In modalità Solo locale le chiamate MCP sono bloccate.

### Riepilogo giornaliero

Apri **Automazioni → Riepilogo giornaliero** nel progetto. Con **Esegui ora** puoi confermare il calcolo di ieri anche se la programmazione è spenta. Per ripeterlo scegli ora e fuso orario, controlla il permesso e attiva la programmazione. Il fuso iniziale è Europe/Rome. EDEN usa solo conteggi locali. Nessun modello viene avviato e il testo dei messaggi rimane escluso.

Trovi i lavori conclusi per stato e ultima modifica, i messaggi utente completati, gli allegati creati e l’ultimo salvataggio di note e report. Le note archiviate o escluse restano fuori dai conteggi. Ogni data conserva il risultato calcolato la prima volta. Dalle ultime 30 giornate puoi preparare una nota da salvare a tua scelta.

Il controllo avviene a programma aperto con la coda libera. Dopo una pausa viene recuperato solo l’ultimo riepilogo dovuto. Nei cambi dell’ora legale EDEN usa il primo minuto valido ed evita i duplicati. L’archiviazione del progetto disattiva la programmazione. Permesso e storico locale rimangono esclusi dai backup esportati.

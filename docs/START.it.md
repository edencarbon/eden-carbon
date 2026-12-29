# Il tuo primo progetto in EDEN Carbon

Puoi iniziare con [un agente](AGENTS-GUIDE.md#il-tuo-primo-agente-locale) o [l’anteprima di uno schermo](DESKTOP.md#schermi-in-italiano). Entrambi funzionano anche senza configurare NVIDIA NOCA.

[English](START.md) · [Installazione su Windows](BUILD.md) · [Modelli locali](MODELS.md#modelli-locali) · [Cronologia dei download](DOWNLOADS.md#download-in-italiano) · [Domande frequenti](FAQ.md)

**Hai già scaricato un modello?** Apri **Model Hub → Installati**. Se manca, premi **Profilo** in fondo alla barra laterale, poi **Cambia profilo → Apri** accanto al profilo che hai usato. EDEN mostra la sua finestra senza avviare nuovi modelli. La finestra corrente e i lavori restano aperti. Il collegamento standard di Windows e quello personale possono aprire librerie diverse.

EDEN si apre in inglese. Scegli **Italiano** e il tema, premi **Continua** e prova la modalità **Essenziale**.

Nelle finestre larghe almeno 1110 px la barra laterale è estesa per impostazione predefinita in tutte le sezioni, comprese **Chat** e **Studio creativo**. Il pulsante in alto a sinistra alterna **Riduci navigazione** ed **Espandi navigazione**. Il profilo ricorda la scelta quando cambi sezione e quando riapri EDEN. Nelle finestre più strette o con la chat espansa usa **Apri navigazione** per vedere il menu.

Nella barra laterale apri **Strumenti** per consultare le sezioni o cercare uno strumento. Con **Ctrl+K** cerca per nome una sezione come **Visione locale** o un modello installato nel profilo attivo. **Ctrl+,** apre le **Impostazioni**.

Puoi scegliere **Descrivi il tuo obiettivo** prima di installare un modello. Prova *Trasforma gli appunti in una lista di cose da fare* e controlla i passaggi proposti. Per eseguirli serve un modello locale. Dalla Chat digita `/immagine una serra all’alba` o `/video una barca di carta sul lago` e premi Invio per aprire il prompt modificabile. Gli allegati restano nella chat. [Configurazione della generazione](GENERATION.md)

Se un’automazione richiede un modello locale, apri **Model Hub** dal piano. Con **Usa nel piano** l’API della chat resta collegata. Per preparare un’immagine o un video puoi passare a **Componenti** o **Download** e poi usare il pulsante di ritorno. EDEN conserva la bozza in memoria durante la configurazione. Al ritorno, verifica di nuovo le impostazioni.

## Avvia una chat locale

Apri **Model Hub** nella barra laterale.

- Per scaricare un modello, prova **Consigliati → Qwen2.5 0.5B Instruct**. Controlla origine, licenza e RAM stimata. Premi **Scarica modello** e conferma. Dopo la verifica scegli **Download → Usa nella chat**.
- Se hai già un modello di testo compatibile, premi **Importa GGUF**, scegli il file e premi **Importa e usa**.

In **Chat** verifica il modello, scrivi questo messaggio e premi **Invio**.

> Venerdì la sala apre alle 9. La demo inizia alle 10. Nessuno è stato assegnato all’accoglienza. Quale attività resta scoperta?

Il modello installato lavora sul PC. **Impostazioni → Dati e privacy → Solo locale** lascia attiva questa chat e blocca download, connessioni API e alcuni servizi sul PC, tra cui ComfyUI. [Dati e rete](../PRIVACY.md#sintesi-in-italiano)

Se interrompi una risposta locale o si verifica un errore, scegli **Modifica richiesta** sull’ultima domanda. Controlla il testo e premi **Usa solo il testo**. Il recupero richiede una bozza vuota. Prima di inviare puoi accorciare la domanda e scegliere quali file allegare di nuovo.

## Controlla la memoria prima del caricamento

Il **Model Hub** stima un nuovo caricamento GGUF con 4.096 token. Dopo aver scelto il modello locale, apri **Strumenti → Sistema**, scegli **Sistema** e controlla la stima per il tuo contesto in **Memoria di Windows**. Sia la RAM disponibile sia il margine di commit devono superarla. Se uno dei due è basso, chiudi le app inutilizzate, riduci **Contesto** in **Impostazioni → Chat e risposte → Impostazioni avanzate** o scegli un modello più piccolo. La memoria video è indicata a parte.

Per confrontare i dispositivi compatibili apri **Strumenti → Modelli e servizi → Motori e GPU → Confronto**. Il consiglio vale per il modello e la configurazione provati. Se li cambi, può servire un nuovo confronto. Il consumo reale può superare la stima.

## Dai fatti a una lista di attività

1. In **Strumenti → Note e ricerca → Biblioteca → Nuova nota** incolla le prime tre frasi dell’esempio. Chiamala *Venerdì*. Premi **Salva**, poi **Automatizza**.
2. Scrivi *Ordina le attività per orario. Segnala quelle senza responsabile.* Controlla la **Nota di partenza** e adatta i passaggi di **Analisi e report**. Solo il primo agente riceve la nota intera. Gli altri ricevono il risultato precedente.
3. Premi **Rivedi il piano**, controlla i passaggi, autorizza il piano e premi **Avvia una volta**. In **Esecuzioni recenti** verifica che l’accoglienza risulti ancora scoperta.

Puoi anche scrivere un obiettivo in **Home → Automatizza**, premere **Prepara il piano** e scegliere lì la nota. [Salvare un report separato e riusare una routine](AUTOMATIONS.md#dalla-riunione-al-piano-di-lavoro)

## Riprendi il lavoro

Quando una risposta locale usa almeno il 75% del contesto, apri **Riepilogo locale** per leggere gli estratti e i messaggi originali. Con **Apri come bozza** puoi modificare il testo prima di copiarlo in una nuova conversazione. La chat originale rimane disponibile. Controlla il destinatario e il testo prima dell’invio. Puoi scegliere **Disattiva per questa chat**.

Per [eliminare una chat](CHAT-AND-PROFILES.it.md#elimina-una-chat), premi il cestino accanto al titolo nell’elenco delle chat del progetto oppure scegli **Opzioni della chat (⋯) → Elimina chat** nella conversazione aperta. Controlla il titolo prima di confermare. Le note salvate separatamente e i backup esistenti restano invariati.

In **Biblioteca** le bozze rimangono separate anche se cambi nota o segui un collegamento. Durano per la sessione corrente. Salva prima di chiudere l’app. **Cronologia versioni → Ripristina in bozza** recupera titolo e testo di una versione precedente. Salva per creare una nuova versione. Se la rinomina cambia la destinazione di alcuni collegamenti, l’anteprima mostra le fonti interessate, comprese le note archiviate. Per mantenere il riferimento alla stessa nota, copia il suo collegamento stabile e incollalo nella nota di origine prima di rinominarla.

## Trova le note per argomento

Inserisci una breve intestazione all’inizio di una nota Markdown e salvala.

```markdown
---
tags: [design, progetto/lancio]
---

Rivedere la bozza entro venerdì.
```

In **Biblioteca** apri **Tag**, seleziona **progetto/lancio** e scrivi *venerdì* per cercare nel gruppo. Puoi combinare un tag con **Preferite**, passare ai report o togliere il filtro senza chiudere la bozza. Nell’archivio la ricerca riguarda i titoli. La ricerca globale e l’elenco della Biblioteca hanno limiti diversi.

Quando apri Tag, EDEN legge le revisioni salvate in piccoli gruppi. Puoi interrompere la lettura e aggiornare i risultati dopo aver modificato l’intestazione. È supportato anche un elenco con un elemento per riga sotto `tags:`. Il lettore riconosce fino a 32 tag da 64 caratteri nei primi 8 KiB e lascia inalterati gli altri metadati. I tag non concedono agli agenti l’accesso alla nota.

## Controlla un flusso locale

Apri **Strumenti → Agenti e strumenti → Studio nodi** e collega un modello locale a un flusso di testo. Con **Simulazione** puoi seguire i collegamenti senza inviare richieste. Se un nodo funziona solo in simulazione, lo studio lo segnala prima dell’avvio.

1. Scegli le note o i file di testo. Per esempio, chiedi al modello di elencare le decisioni in un verbale. Come destinazione scegli un report Markdown per conservare le fonti accanto alla risposta.
2. Seleziona **Rivedi avvio**. Controlla progetto, modello, destinazione, richiesta, versioni delle fonti, istruzioni e limiti. I token in ingresso sono una stima. Il motore locale effettua il conteggio effettivo durante l’elaborazione.
3. Conferma una sola volta entro cinque minuti. Se una fonte o un’impostazione cambia, rivedi l’avvio. Anche i lavori in coda ricontrollano le fonti al proprio turno.
4. Leggi il risultato prima di salvarlo. Una seconda conferma crea una nuova nota o chat nel progetto. Il report riporta la richiesta e la risposta come citazioni. I collegamenti alle fonti puntano alle note selezionate, anche quando due note hanno lo stesso titolo.

## Usa un altro disco locale

Apri **Strumenti → Sistema → Archiviazione → Seconda cartella dei modelli**. Scarica il modello dalla memoria e attendi la fine di lavori e trasferimenti. Scegli una cartella, controlla l’elenco dei GGUF e lo spazio necessario, poi premi **Copia e verifica**. EDEN usa la seconda cartella dopo aver verificato tutte le copie. Gli originali rimangono al loro posto, quindi serve spazio aggiuntivo. I nuovi download continuano ad arrivare nella cartella originale.

Torna agli originali prima di rimuovere un modello copiato o di aprire il profilo con una versione precedente. Puoi farlo anche se il secondo disco è scollegato, purché gli originali superino la verifica. Dopo il rientro o un’interruzione, dimenticare il riferimento lascia sul disco anche le eventuali copie parziali.

## Prova un altro strumento

- In **Strumenti → Modelli e servizi → Connessioni → API cloud** scegli Anthropic, OpenAI, Google Gemini, OpenRouter o Azure OpenAI. Inserisci una chiave autorizzata. **Carica modelli** invia la chiave al fornitore. Per Azure scrivi il nome della risorsa e del deployment, poi premi **Verifica accesso**. Premi **Usa nella chat** e rileggi il testo prima di **Conferma invio**. Il servizio può essere a pagamento.
- **Salva la chiave in Windows** è facoltativo e vale solo per il profilo, progetto e servizio corrente. Al collegamento successivo scegli esplicitamente se riusarla. Con **Scollega servizio** chiudi la sessione. Con **Rimuovi la chiave da Windows** elimini la copia salvata. Se la chiave è stata esposta, revocala presso il fornitore.
- Il budget è espresso in token. EDEN stima quanto spazio riservare al messaggio, ai riferimenti e alla risposta. Se la richiesta supera il budget o il contesto, puoi modificare la bozza. A risposta ricevuta, le metriche distinguono i token dichiarati dal servizio dalle stime. Controlla la spesa effettiva presso il fornitore.
- In **Studio creativo → Genera** scegli **Immagine** o **Video**. Premi **Prima volta** per [preparare ComfyUI e i file dei modelli](GENERATION.md). Avvia ComfyUI manualmente, poi premi **Verifica ComfyUI**. Se è già in esecuzione, premi **Servizio già avviato** per passare direttamente alla verifica. La generazione è sperimentale.
- In **Strumenti → Agenti e strumenti → Plugin e skill** installa e attiva [Righe uniche](EXTENSIONS.md) per eliminare i duplicati. Le **Skill** preparano bozze modificabili. In **MCP** collega un server fidato, abilita uno strumento e premi **Rivedi chiamata**. Gli strumenti possono modificare dati.

**Problemi?** Controlla **Model Hub → Installati**. Se sei in pausa, premi **Riattiva coda**. Se manca una nota, verifica il progetto e salva le modifiche.

## Aggiorna EDEN e ritrova i tuoi progetti

**Impostazioni → Aggiornamenti → Controlla adesso** cerca le versioni pubblicate su GitHub. EDEN non si aggiorna automaticamente alla riapertura.

1. Salva le modifiche. Per una copia di sicurezza, cerca **Backup** con **Ctrl+K**, seleziona i progetti e premi **Calcola dimensioni → Salva backup ZIP**. Custodisci lo ZIP in un luogo sicuro perché non è cifrato.
2. Chiudi tutte le finestre di EDEN. Con lo stesso account Windows, avvia il nuovo programma di installazione e mantieni la cartella esistente. EDEN conserva i profili separatamente.
3. Apri **EDEN Carbon** dal menu Start. Il collegamento normale segue la scelta fatta con **Usa all’avvio**. Senza una preferenza si apre il profilo standard. Se EDEN non riesce a verificare la preferenza, mostra un avviso e prova ad aprire il profilo standard. L’[avvio leggero](CHAT-AND-PROFILES.it.md#apri-eden-senza-avviare-un-modello) e i collegamenti con `--profile-id` si fermano se il profilo richiesto non è disponibile.
4. Se la libreria sembra vuota, controlla il profilo indicato in **Model Hub → Installati** prima di scaricare di nuovo i modelli. In **Profilo → Cambia profilo** premi **Apri** accanto al profilo che usavi. Se manca, segui la guida per [ritrovare un profilo personale](CHAT-AND-PROFILES.it.md#ritrova-un-profilo-personale). Quando ritrovi i progetti e i modelli, premi **Usa all’avvio** nell’elenco dei profili.

# Il tuo assistente locale

[English](local-assistant.md) · [Primi passi](START.it.md) · [Connessioni](CONNECTIONS.md)

Apri il progetto in cui vuoi lavorare. Per gestire Basalt da EDEN servono il motore verificato e un modello compatibile nel profilo corrente. Entrambi sono download facoltativi. Puoi usare anche la [chat GGUF locale](START.it.md) con la memoria del progetto o collegare un [servizio manuale](CONNECTIONS.md).

## Installa Basalt

La versione locale di sviluppo EDEN Carbon 0.5.17 richiede **Basalt 0.12.0**. Le versioni precedenti restano nelle loro cartelle. Installa il nuovo motore da **Componenti**. I file dei modelli rimangono nel profilo corrente.

Il motore gestito richiede Windows x64 e una GPU NVIDIA Blackwell con Compute 12.0. EDEN controlla i requisiti hardware quando avvii il motore.

1. Apri **Componenti → Motori → Basalt**. Per chat, agenti e NOCA lascia selezionato **Gestito da EDEN**.
2. Apri **Dettagli** per controllare dimensioni, origine, licenza e impronta SHA-256 dei **19 archivi**. Il gruppo comprende le librerie CUDA e FFmpeg. Driver e modelli sono separati. Se hai già i file originali, scegli **Importa cartella**.
3. Premi **Scarica e configura**. Con un solo clic autorizzi EDEN a scaricare i file mancanti, verificare tutti i pacchetti e installare Basalt nel profilo corrente. Se tutti i file sono già presenti, premi **Verifica e installa**. Il motore resta spento. Puoi cambiare pagina restando nel progetto e nella chat correnti. **Interrompi** ferma la configurazione e conserva i file completati.
4. Scegli **Gestisci Basalt**. Se l’elenco è vuoto, con la rete abilitata scegli **Cerca modelli Basalt**. Leggi la scheda del modello e la licenza prima di scaricarlo.

**Hai già installato Basalt?** Puoi scegliere **Verifica** anche se hai eliminato gli archivi. Quando il motore è verificato puoi aprire **Gestisci Basalt**. **Solo ZIP** recupera il singolo archivio per un server esterno. Il collegamento manuale al server è disponibile solo per la chat.

## Se la verifica di Basalt fallisce

Se nella Home compare **Modello da avviare**, il nome indicato è quello scelto per Basalt. Quello selezionato per la chat può essere diverso. Se l’errore riguarda il file del modello, controllalo in **Model Hub → Installati** nel profilo corrente. Se riguarda il motore, segui questi passaggi.

1. Scegli **Apri Componenti** oppure vai a **Componenti → Motori → Basalt**. Seleziona **Gestito da EDEN** e premi **Verifica**.
2. **Ripara file temporanei** compare solo se tutti i file originali del motore superano la verifica e gli unici file in più sono file `.pyc` riconosciuti della cache di Python. Se il comando manca, controlla il messaggio di verifica e la cartella del motore.
3. Con Basalt fermo, scegli **Ripara file temporanei → Sposta e verifica**. EDEN sposta quei file in una cartella separata sotto `Componenti`, poi ricontrolla il motore. Il nome della cartella inizia con `Basalt-cache-`. EDEN non cancella né scarica file e lascia intatti i modelli.
4. Se la verifica riesce, apri **Gestisci Basalt**. Controlla il progetto e il modello, poi premi **Avvia e collega Basalt**. La riparazione lascia il motore spento.

Se EDEN segnala un’installazione incompleta, premi **Apri cartella Componenti** e sposta al sicuro la cartella `Basalt-0.12.0` e il file `Basalt-0.12.0.manifest.json`, se presenti. Premi **Aggiorna** e ricontrolla i dettagli dell’installazione. Lascia al loro posto le versioni precedenti.

## Collega il modello

1. Apri **Strumenti → Modelli e servizi → Connessioni → Basalt sul PC** e seleziona un modello. Puoi anche selezionare un file in **Model Hub → Installati** e scegliere **Apri Basalt con questo modello**. Apri **Ragionamento e impostazioni di avvio** per controllare contesto, richieste parallele e ragionamento.
   - Per [Mistral 5 Nano MXFP4](MODELS.md#mistral-5-nano-mxfp4-su-windows) apri **Memoria e dettagli del modello** e verifica RAM e VRAM disponibili. Il profilo **GPU + RAM** gestisce una richiesta alla volta. Scegli il contesto prima del caricamento. All’avvio manuale EDEN propone **100.000 token**. Il massimo selezionabile è **1M** (1.048.576 token). In Chat puoi ridurre il contesto per richiesta mantenendo il modello in memoria.
2. Scegli **Avvia e collega Basalt**. EDEN verifica motore, modello, memoria disponibile e temperatura della GPU. Mantieni aperto il progetto fino a quando leggi **Chat collegata**. Se la memoria non basta, chiudi le app inutilizzate e aggiorna lo stato di Basalt. Per i modelli con parametri regolabili puoi anche ridurre il contesto o le richieste parallele.
   - Durante l’avvio EDEN mostra il tempo trascorso e la fase corrente. Le quattro fasi sono **Verifica del motore**, **Verifica del file del modello**, **Caricamento del modello** e **Attesa della connessione**.
   - Solo durante la verifica del file del modello, la barra mostra i byte effettivamente letti rispetto alla dimensione del file. Quando la barra è piena, restano il caricamento e la connessione.
3. Scegli **Apri chat**. Prova a scrivere “Suggeriscimi due modi per organizzare gli appunti di studio”. Controlla bozza e allegati prima di premere **Invio**. Nella versione locale 0.5.17, i normali messaggi di chat arrivano direttamente al modello collegato e gestito da EDEN. **Usa la cronologia** include gli scambi recenti che entrano nel contesto. Per escluderli puoi disattivarla per un invio. I server manuali e le API cloud richiedono ancora anteprima e conferma.
4. Per ritrovare il modello pronto, torna in **Connessioni → Basalt sul PC**. In **Avvio automatico e altre azioni** attiva **Carica il modello quando apri EDEN con questo progetto**. L’opzione usa la GPU all’apertura. Parte disattivata, vale per il progetto selezionato e si disattiva se il caricamento automatico fallisce. Le copie ripristinate non avviano il modello da sole.

Se un tentativo manuale fallisce e vedi **Avvio automatico con la configurazione precedente**, EDEN conserva le impostazioni già approvate. Per sostituirle, carica il modello con le opzioni desiderate e riattiva l’avvio automatico.

**Scollega chat** lascia il modello in memoria. Per [liberare memoria](MODELS.md#liberare-memoria-o-eliminare-un-file) al termine delle richieste, digita `/libera` in Chat e scegli **Libera VRAM** accanto a Basalt. **Ferma Basalt** interrompe le richieste attive. Durante il cambio di modello questo comando si chiama **Ferma anche i lavori**. Se vuoi che il modello resti fermo anche alla prossima apertura, disattiva il caricamento automatico.

## Cerca nelle note del progetto

Salva una nota con del testo in **Strumenti → Note e ricerca → Biblioteca**. Apri **Chat → Memoria** con un GGUF locale o con Basalt gestito da EDEN. Con Basalt collegato trovi **Memoria** anche in **Agenti → Squadra parallela**, accanto all’obiettivo comune. Scrivi una domanda e scegli **Cerca nelle note**. La ricerca per parole funziona senza scaricare nulla.

La ricerca riguarda le note e i report attivi del progetto corrente. Ignora gli elementi archiviati o esclusi. Apri una nota e scegli **Escludi dalla memoria** per tenerla fuori dalle ricerche o **Riammetti in memoria** per includerla di nuovo.

Per trovare concetti simili anche in un’altra lingua, puoi usare **Multilingual E5 Small · Q8_0**. E5 lavora sulla CPU e salva sul PC un indice numerico dei passaggi delle note.

1. In **Memoria → Indice semantico** scegli **Scarica**. Trovi E5 anche in **Componenti → Ambienti**. Con **Solo locale** attivo, scegli **Importa cartella** e indica la cartella che contiene `multilingual-e5-small-q8_0.gguf`. EDEN copia e verifica il file.
2. Torna a **Indice semantico**. Imposta **Durata dei nuovi dati** su 7, 30 o 90 giorni oppure **Fino alla cancellazione**. Scegli **Crea indice locale**. Puoi usare **Interrompi** e poi **Completa indice**. Dopo una modifica, indicizza di nuovo la nota per ritrovarla per significato.
3. Lascia attivo **Cerca anche per significato** e ripeti la ricerca. Se il motore è occupato, disattiva questa opzione per cercare solo per parole.

Con entrambi i tipi di ricerca, leggi gli estratti e scegli **Aggiungi alla bozza**. In squadra seleziona un ruolo o **Tutta la squadra**, poi **Aggiungi al contesto**. Controlla il testo prima di inviarlo.

Per cancellare i dati dell’indice di questo progetto, scegli **Indice semantico → Elimina indice** e conferma. Le note, i report e le citazioni già copiate rimangono al loro posto.

## Detta una domanda

Apri **Strumenti → Agenti e strumenti → Voce locale**, scegli dettatura o lettura e autorizza la sessione. Scegli il microfono e le cuffie. Se un dispositivo si scollega, ricollegalo o seleziona un’altra uscita. Il permesso di EDEN dura per la sessione. Windows può chiederti un’autorizzazione separata.

Avvia la dettatura, fermala e correggi il testo. Con un modello GGUF locale o con Basalt avviato da EDEN scegli **Invia alla chat locale**. Controlla testo, chat e modello prima di confermare. Su Basalt viene inviato solo il testo rivisto, senza audio, allegati o messaggi precedenti. Se nel frattempo cambi servizio, riapri la conferma. Per i servizi esterni inserisci la domanda direttamente nella chat.

Se cambi finestra mentre registri, EDEN scarta la registrazione in corso. **Revoca sessione** interrompe la riproduzione, chiude il microfono e rimuove la bozza vocale. I messaggi già inviati rimangono nella chat.

## Fai una domanda su una foto o un breve filmato

In una chat collegata seleziona **Foto o video**. Scegli un JPEG o PNG fino a 8 MiB oppure un MP4 fino a 16 MiB, 10 secondi e 1920 × 1080 pixel, anche verticale. Per i video servono FFmpeg verificato in **Componenti** e un modello capace di leggerli.

Controlla la selezione, scrivi la domanda e conferma una singola analisi. Prova “Che cosa cambia tra il primo e l’ultimo fotogramma?”. Il modello riceve la domanda e l’immagine elaborata oppure fino a due fotogrammi al secondo, senza audio e senza cronologia. Gli eventi molto brevi possono sfuggire. Copia la risposta prima di uscire dalla schermata. La domanda non viene salvata in chat. Per creare nuovi contenuti consulta la [guida alla generazione](GENERATION.md).

## Leggi un’area dello schermo

Apri **Strumenti → Agenti e strumenti → Assistente desktop** e segui la [guida al ritaglio](DESKTOP.md). Per il testo puoi usare il riconoscimento di Windows. Per l’analisi con un modello, scegli **Visione locale** e verifica i componenti.

- **Descrivi l’immagine** usa il modello visivo locale e il suo proiettore compatibile. Puoi porre una domanda su un dettaglio.
- **Rileva icone e indicatori** traccia dei riquadri intorno ai possibili controlli. Confrontali con l’immagine, perché il rilevatore può saltare o duplicare degli elementi.

Gli strumenti visivi facoltativi lavorano sulla CPU. Controlla l’area visibile e la domanda, quindi approva una sola analisi. Gli strumenti non fanno clic e non sorvegliano altre finestre.

## Confronta più ruoli

Per [una risposta](AGENTS-GUIDE.md#il-tuo-primo-agente-locale), apri **Agenti → Profili** e premi **Assegna** accanto a un ruolo. Per confrontare più risposte, collega Basalt tramite EDEN e apri **Agenti → Squadra parallela**. La squadra usa un solo modello e ogni ruolo riceve una richiesta separata. NOCA è facoltativo.

1. Scrivi l’**Obiettivo comune**. Scegli **Tutti i ruoli** per usare i sei ruoli predefiniti oppure seleziona un gruppo più piccolo. Modifica le istruzioni se serve.
2. Apri **Sessioni e limiti di risposta**. Alla voce **In parallelo** scegli quanti ruoli lavorano contemporaneamente. Puoi usare tutti e sei i ruoli anche con meno sessioni disponibili. Il budget del progetto deve coprire ogni richiesta e il relativo limite di risposta.
3. Premi **Rivedi le richieste**. Espandi ogni ruolo per leggere il testo che riceverà. I ruoli non leggono i file o la cronologia della chat. Scegli **Modifica** o **Conferma e avvia la squadra**.

Trovi le risposte completate in **Esecuzioni recenti**. La pausa e il cambio di chat interrompono i lavori in corso. Puoi riaprire un’esecuzione per confrontare i risultati o salvare un report.

## Prepara un piano con NOCA

Scegli **NVIDIA NOCA** nella barra laterale. Dopo aver collegato la chat, puoi anche scegliere **Apri NOCA** in **Connessioni → Basalt sul PC**. Segui **Prossima azione** per preparare l’[ambiente Linux dedicato](NOCA.md) e, se necessario, avviare un modello Basalt da EDEN. Scegli **Esamina collegamento** e controlla il modello.

Solo un profilo personale senza un’installazione propria può chiedere di usare l’ambiente standard. Le copie ripristinate non possono farlo. Se compare **Usa l’ambiente NOCA del profilo standard per questa sessione**, spunta la casella solo se vuoi riservare quell’ambiente. Se preferisci crearne uno per il tuo profilo, scegli **Annulla** e apri **Componenti → NVIDIA NOCA**.

Per procedere con il collegamento scegli **Collega e avvia NOCA**. Se manca l’ambiente, scrivi `/noca setup` in **Chat** e controlla il pulsante di configurazione. La configurazione apre una sessione manuale. Finisci il lavoro nei desktop Linux temporanei e premi **Ferma NOCA** prima di riesaminare il collegamento a Basalt.

Premi **Scrivi un obiettivo** oppure digita `/noca piano` in **Chat**. Inserisci una richiesta breve e scegli **Esamina obiettivo → Genera un piano**. Decidi tu quali passaggi eseguire. Il modello non vede né controlla il desktop. Le prove facoltative dei modelli usano dati sintetici. **Ferma NOCA** libera l’ambiente, elimina i file dei [desktop Linux temporanei](NOCA-CONTROLS.md#usa-un-desktop-linux-temporaneo) e lascia attivo il modello su Windows.

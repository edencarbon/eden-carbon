# Il tuo assistente locale

[English](local-assistant.md) · [Primi passi](START.it.md) · [Connessioni](CONNECTIONS.md)

Apri il progetto in cui vuoi lavorare. Questa guida riguarda i profili con il motore Basalt verificato e un modello compatibile già presenti. Entrambi sono separati dall’installer. Se **Gestisci Basalt** non compare, puoi usare la [chat GGUF locale](START.it.md) o collegare un [servizio manuale](CONNECTIONS.md). Il solo collegamento manuale non abilita questi comandi.

## Collega il modello

1. Dalla **Home** scegli **Gestisci Basalt**. Seleziona modello, contesto, numero di richieste parallele e ragionamento. Lascia memoria video libera per Windows e le altre applicazioni.
2. Scegli **Avvia e collega Basalt**. EDEN verifica motore, modello, memoria disponibile e temperatura della GPU. Mantieni aperto il progetto fino a quando leggi **Chat collegata**. Se la memoria non basta, chiudi le applicazioni che impegnano la GPU oppure riduci il contesto o le richieste parallele.
3. Scegli **Apri chat**. Prova a scrivere “Suggeriscimi due modi per organizzare gli appunti di studio”. Controlla l’anteprima prima dell’invio. Puoi includere fino a otto messaggi completati. L’anteprima mostra il testo che riceve il modello.
4. Per ritrovare il modello pronto, in **Gestisci Basalt** attiva **Carica il modello quando apri EDEN con questo progetto**. L’opzione usa la GPU all’apertura. Parte disattivata, vale per il progetto selezionato e si azzera dopo una modifica dei parametri di avvio o un caricamento automatico fallito. Le copie ripristinate non avviano il modello da sole.

**Scollega chat** lascia il modello in memoria. **Ferma Basalt** lo scarica dalla memoria e interrompe le richieste attive. Se vuoi che resti fermo anche alla prossima apertura, disattiva il caricamento automatico.

## Detta una domanda

Apri **Voce locale**, scegli dettatura o lettura e autorizza la sessione. Scegli il microfono e le cuffie. Se un dispositivo si scollega, ricollegalo o seleziona un’altra uscita. Il permesso di EDEN dura per la sessione. Windows può chiederti un’autorizzazione separata.

Avvia la dettatura, fermala e correggi il testo. Con un modello GGUF locale o con Basalt avviato da EDEN scegli **Invia alla chat locale**. Controlla testo, chat e modello prima di confermare. Su Basalt viene inviato solo il testo rivisto, senza audio, allegati o messaggi precedenti. Se nel frattempo cambi servizio, riapri la conferma. Per i servizi esterni inserisci la domanda direttamente nella chat.

Se cambi finestra mentre registri, EDEN scarta la registrazione in corso. **Revoca sessione** interrompe la riproduzione, chiude il microfono e rimuove la bozza vocale. I messaggi già inviati rimangono nella chat.

## Fai una domanda su una foto o un breve filmato

In una chat collegata seleziona **Foto o video**. Scegli un JPEG o PNG fino a 8 MiB oppure un MP4 fino a 16 MiB, 10 secondi e 1920 × 1080 pixel, anche verticale. Per i video servono FFmpeg verificato in **Componenti** e un modello capace di leggerli.

Controlla la selezione, scrivi la domanda e conferma una singola analisi. Prova “Che cosa cambia tra il primo e l’ultimo fotogramma?”. Il modello riceve la domanda e l’immagine elaborata oppure fino a due fotogrammi al secondo, senza audio e senza cronologia. Gli eventi molto brevi possono sfuggire. Copia la risposta prima di uscire dalla schermata. La domanda non viene salvata in chat. Per creare nuovi contenuti consulta la [guida alla generazione](GENERATION.md).

## Leggi un’area dello schermo

Apri **Altro → Assistente desktop** e segui la [guida al ritaglio](DESKTOP.md). Per il testo puoi usare il riconoscimento di Windows. Per l’analisi con un modello, scegli **Visione locale** e verifica i componenti.

- **Descrivi l’immagine** usa il modello visivo locale e il suo proiettore compatibile. Puoi porre una domanda su un dettaglio.
- **Rileva icone e indicatori** traccia dei riquadri intorno ai possibili controlli. Confrontali con l’immagine, perché il rilevatore può saltare o duplicare degli elementi.

Gli strumenti visivi facoltativi lavorano sulla CPU. Controlla l’area visibile e la domanda, quindi approva una sola analisi. Gli strumenti non fanno clic e non sorvegliano altre finestre.

## Confronta più ruoli

Con Basalt collegato, vai in **Agenti → Squadra parallela**. Indica un obiettivo, modifica ruoli e istruzioni e scegli quanti agenti lavorano contemporaneamente. I ruoli condividono una sola copia del modello e ricevono richieste separate. Il budget del progetto deve coprire tutte le richieste e i rispettivi limiti di risposta.

Controlla le richieste prima di avviare la squadra. I ruoli non leggono i file o la cronologia della chat. La pausa e il cambio di chat interrompono i lavori in corso. Le risposte completate restano nel progetto. Puoi riaprire un’esecuzione per consultare i risultati o salvare un report.

## Prepara un piano con NOCA

L’[ambiente NVIDIA NOCA](NOCA.md) è facoltativo e separato. Quando l’ambiente Linux dedicato è pronto, apri **Componenti → NVIDIA NOCA → Basalt per NOCA**. Controlla il collegamento e scegli **Collega e avvia NOCA**. Se l’ambiente appartiene a un altro profilo, verifica prima l’accesso temporaneo esclusivo.

In **Piano di lavoro con NOCA** scrivi un obiettivo breve, scegli **Esamina obiettivo** e conferma. Leggi il testo ottenuto prima di agire. La pianificazione produce solo una proposta. Le prove facoltative dei modelli usano dati sintetici. **Ferma NOCA** libera il collegamento temporaneo. Puoi continuare a usare il modello su Windows.

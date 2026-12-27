# Il tuo assistente locale

[English](local-assistant.md) · [Primi passi](START.it.md) · [Connessioni](CONNECTIONS.md)

Apri il progetto in cui vuoi lavorare. Per gestire Basalt da EDEN servono il motore verificato e un modello compatibile nel profilo corrente. Entrambi sono separati dall’installer. Se **Gestisci Basalt** non compare, puoi usare la [chat GGUF locale](START.it.md), anche con la memoria del progetto, o collegare un [servizio manuale](CONNECTIONS.md). Il solo collegamento manuale non abilita i comandi di Basalt.

## Collega il modello

1. Dalla **Home** scegli **Gestisci Basalt**. Seleziona modello, contesto, numero di richieste parallele e ragionamento. Lascia memoria video libera per Windows e le altre applicazioni.
2. Scegli **Avvia e collega Basalt**. EDEN verifica motore, modello, memoria disponibile e temperatura della GPU. Mantieni aperto il progetto fino a quando leggi **Chat collegata**. Se la memoria non basta, chiudi le applicazioni che impegnano la GPU oppure riduci il contesto o le richieste parallele.
3. Scegli **Apri chat**. Prova a scrivere “Suggeriscimi due modi per organizzare gli appunti di studio”. Controlla l’anteprima prima dell’invio. Puoi includere fino a otto messaggi completati. L’anteprima mostra il testo che riceve il modello.
4. Per ritrovare il modello pronto, in **Gestisci Basalt** attiva **Carica il modello quando apri EDEN con questo progetto**. L’opzione usa la GPU all’apertura. Parte disattivata, vale per il progetto selezionato e si azzera dopo una modifica dei parametri di avvio o un caricamento automatico fallito. Le copie ripristinate non avviano il modello da sole.

**Scollega chat** lascia il modello in memoria. **Ferma Basalt** lo scarica dalla memoria e interrompe le richieste attive. Se vuoi che resti fermo anche alla prossima apertura, disattiva il caricamento automatico.

## Cerca nelle note del progetto

Salva una nota con del testo in **Biblioteca**. Apri **Chat → Memoria** con un GGUF locale o con Basalt gestito da EDEN. Con Basalt collegato trovi **Memoria** anche in **Agenti → Squadra parallela**, accanto all’obiettivo comune. Scrivi una domanda e scegli **Cerca nelle note**. La ricerca per parole funziona senza scaricare nulla.

La ricerca riguarda le note e i report attivi del progetto corrente. Ignora gli elementi archiviati o esclusi. Apri una nota e scegli **Escludi dalla memoria** per tenerla fuori dalle ricerche o **Riammetti in memoria** per includerla di nuovo.

Per trovare concetti simili anche in un’altra lingua, puoi usare **Multilingual E5 Small · Q8_0**. E5 lavora sulla CPU e salva sul PC un indice numerico dei passaggi delle note.

1. In **Memoria → Indice semantico** scegli **Scarica**. Trovi E5 anche in **Componenti → Ambienti**. Con **Solo locale** attivo, scegli **Importa cartella** e indica la cartella che contiene `multilingual-e5-small-q8_0.gguf`. EDEN copia e verifica il file.
2. Torna a **Indice semantico**. Imposta **Durata dei nuovi dati** su 7, 30 o 90 giorni oppure **Fino alla cancellazione**. Scegli **Crea indice locale**. Puoi usare **Interrompi** e poi **Completa indice**. Dopo una modifica, indicizza di nuovo la nota per ritrovarla per significato.
3. Lascia attivo **Cerca anche per significato** e ripeti la ricerca. Se il motore è occupato, disattiva questa opzione per cercare solo per parole.

Con entrambi i tipi di ricerca, leggi gli estratti e scegli **Aggiungi alla bozza**. In squadra seleziona un ruolo o **Tutta la squadra**, poi **Aggiungi al contesto**. Controlla il testo prima di inviarlo.

Per cancellare i dati dell’indice di questo progetto, scegli **Indice semantico → Elimina indice** e conferma. Le note, i report e le citazioni già copiate rimangono al loro posto.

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

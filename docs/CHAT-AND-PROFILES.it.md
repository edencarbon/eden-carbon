# Chat, profili e modelli locali

EDEN Carbon 0.5.17 · [English](CHAT-AND-PROFILES.md) · [Primi passi](FIRST-STEPS.it.md) · [Guida ai comandi](HUD.md#italiano)

## Apri EDEN senza avviare un modello

Durante l’installazione puoi selezionare **Avvio leggero in Start**. Completa la configurazione una volta con il collegamento normale. Se il profilo predefinito è aperto, salva il lavoro e premi **Chiudi EDEN Carbon** (× in alto a destra) nella sua finestra. Ridurla a icona lascia il profilo in uso. Poi scegli **EDEN Carbon (Light)** dal menu Start.

L’avvio leggero apre Home nel profilo predefinito verificato. Nella barra laterale premi **Avvio leggero** (icona della piuma) e scegli **Modelli locali** per trovare i file. In questa finestra EDEN salta il caricamento automatico dei modelli, il monitoraggio periodico della GPU e il controllo automatico degli aggiornamenti. Le tue preferenze restano invariate. Le operazioni che avvii possono usare la GPU.

Per lasciare libero lo schermo principale usa `& ".\EDEN Carbon.exe" --light --require-secondary` in PowerShell dalla cartella dell’app. Serve un secondo schermo disponibile. Se il profilo è già aperto o manca lo schermo, il comando termina senza portare altre finestre in primo piano. Per l’avvio leggero sullo schermo abituale usa `& ".\EDEN Carbon.exe" --light`.

Se cambi profilo da una finestra con avvio leggero, la nuova finestra mantiene le stesse limitazioni e l’eventuale vincolo del secondo schermo. Si apre il profilo che hai scelto. Il profilo predefinito resta invariato.

## Dove sono i miei modelli?

Se manca Glimmer o un modello di visione, controlla il profilo prima di scaricarlo di nuovo. Ogni profilo ha i suoi modelli, le sue chat e i suoi progetti.

1. In **Chat** digita `/modelli` per aprire **Model Hub → Installati**. Verifica il nome del profilo. Premi **Cambia profilo** e cerca **In uso qui** accanto al profilo attivo. Vedrai quante voci contiene la sua libreria. Il contenuto degli altri profili resta privato.
2. Premi **Apri** accanto al profilo usato per il download oppure **Apri profilo personale**, se disponibile. Controlla **Installati** nella finestra di quel profilo. La scelta per l’avvio resta invariata.
3. Per ritrovare quel profilo ogni volta, premi **Cambia profilo → Usa all’avvio**. L’etichetta **All’avvio** indica la scelta per l’icona EDEN Carbon e per l’eseguibile avviato senza argomenti. I collegamenti personali mantengono la propria destinazione.

Manca ancora un file? Ricollega il disco e premi **Controlla i file locali**. Per un download completato scegli **Verifica e recupera**, se disponibile. Se hai spostato un file Basalt o Strata, selezionalo e premi **Scegli copia locale → Seleziona e verifica**.

## Ritrova un profilo personale

Seleziona l’avatar con il tuo nome in fondo alla barra laterale e scegli **Cambia profilo**. Se la barra è nascosta premi **Apri navigazione** in alto a sinistra. Il cambio di profilo è disponibile dalle finestre standard e personali. Le copie ripristinate restano separate.

- **Profilo già aperto.** Da una finestra normale, **Apri** porta in primo piano la finestra del profilo se disponibile. Con l’avvio leggero o il vincolo del secondo schermo, passa tu alla finestra già aperta. Per riavviare il profilo salva il lavoro e chiudi quella finestra con **Chiudi EDEN Carbon**.
- **Collegamento personale non disponibile.** Un collegamento con `--profile-id` richiede un profilo esistente. Se EDEN non riesce a verificarlo, l’avvio si ferma senza creare un profilo vuoto. Controlla che il disco sia collegato e apri **EDEN Carbon** dal menu Start con lo stesso account Windows.
- **Profilo assente dall’elenco.** Tieni chiusa la finestra del profilo da recuperare. Da un altro profilo scegli **Avatar del profilo → Cambia profilo → Cerca profili esistenti**, leggi la spiegazione e premi **Cerca e registra**. EDEN cerca i profili chiusi nella cartella locale `Profili` e registra quelli che riconosce. Se il profilo compare, premi **Apri** e verifica **Model Hub → Installati**. Per recuperare dati eliminati usa una copia di sicurezza.

## Quale strumento per le immagini?

Premi **Ctrl+K** e cerca **Visione locale**. Verifica il nome del profilo prima di scaricare i file.

- **Descrivi l’immagine** usa Qwen3-VL. Servono il modello GGUF e il proiettore per le immagini (`mmproj`) della stessa revisione.
- **Rileva icone e indicatori** usa OmniParser V2 per trovare i comandi nelle schermate. Installa anche il runtime CPU OmniVision-2 da **Componenti**.

## Più spazio per la chat

Nelle finestre larghe almeno 1110 px la barra di navigazione è estesa per impostazione predefinita in tutte le sezioni, comprese **Chat** e **Studio creativo**. Premi il pulsante in alto a sinistra o **Ctrl+Maiusc+B** per ridurre o espandere la barra. La scelta vale per tutte le sezioni del profilo e resta attiva quando riapri EDEN.

Da 820 a 1109 px la barra mostra solo le icone. Sotto gli 820 px o con la chat espansa, la barra si nasconde. Premi **Apri navigazione** in alto a sinistra per vedere il menu. Questi cambiamenti temporanei conservano la preferenza del profilo.

Da 1080 px in su, il pulsante accanto al titolo della conversazione alterna **Mostra elenco chat** e **Nascondi elenco chat**. EDEN ricorda la scelta per il profilo. Aprire **Dettagli** lascia l’elenco al suo posto. Il menu principale e l’elenco chat hanno pulsanti indipendenti. **Ripristina aspetto** riapre entrambi quando la finestra è abbastanza larga.

**Filtra le chat** cerca nei titoli del progetto. **Tutte le chat** apre la cronologia mantenendo la ricerca. Se l’elenco è nascosto scegli **Cronologia**. Quando esistono messaggi o allegati non inviati, scegli **Bozze** per mostrare solo quelle conversazioni. Per rivederle tutte, disattiva **Bozze** e premi **Pulisci ricerca** se c’è del testo. Le chat con lo stesso titolo hanno anche una posizione, per esempio “2 di 3”.

Premi **Espandi chat** o **Ctrl+Maiusc+F** per nascondere i pannelli. Apri **Opzioni della chat (⋯) → Scegli modello** per cambiare modello restando nella vista espansa. Dallo stesso menu puoi trovare un passaggio, iniziare una chat, aprire la cronologia o eliminare la conversazione. Ripeti la scorciatoia o premi **Ripristina vista chat** per rivedere i pannelli.

Per aggiungere un riferimento mentre scrivi, scegli **Strumenti della chat → Riferimenti**. Digita un nome e premi **Invio** o **Tab** per scegliere la voce evidenziata. **Esc** chiude il filtro e conserva il messaggio originale. Puoi anche digitare **@** direttamente nel messaggio.

In **Impostazioni → Generali → Aspetto**, scegli il **Colore in evidenza** per il profilo. **Del tema** ripristina il colore originale. Per comandi più piccoli, espandi **Densità e avvio** e scegli **Densità → Compatta**.

## Se la bozza non si salva

La chat conserva insieme testo e riferimenti. Se compare **Bozza non salvata**, puoi cambiare chat e tornare nella stessa finestra. **Riprova** tenta un nuovo salvataggio senza inviare il messaggio. Con **Copia** prendi solo il testo. Conserva una copia prima di ricaricare o chiudere EDEN, perché nel frattempo le modifiche sono solo in memoria.

Il limite della bozza in chat è di 256.000 byte UTF-8. Alcuni caratteri, come le emoji, occupano più byte. Se compare **Bozza troppo lunga**, accorcia il testo fino a far scomparire l’avviso. Se l’avviso riguarda i riferimenti, rimuovine alcuni. EDEN blocca l’invio finché non hai risolto il problema.

## Leggi ed esporta una chat lunga

Premi **Ctrl+F** nella chat oppure scegli **Opzioni della chat (⋯) → Trova nella chat**. Seleziona prima una frase per partire da quel punto. La ricerca considera il testo visibile dei messaggi caricati, compresi codice e celle delle tabelle. Esclude bozze, pulsanti e indirizzi nascosti dei link.

- Premi **Invio** nel campo di ricerca oppure **F3** da qualsiasi punto della chat per avanzare. Tieni premuto **Maiusc** per tornare indietro. Puoi digitare `caffe` per trovare “caffè”.
- Scegli **Cerca nei messaggi precedenti** per includere un’altra pagina. Leggere i messaggi precedenti lascia invariato il contesto del modello.
- Premi **Esc** per chiudere la ricerca. Se EDEN sta scrivendo, la risposta prosegue. Scegli **Segui risposta** per tornare al testo più recente.

Per cercare in più conversazioni, apri **Ricerca** nel progetto. Ogni chat ha un risultato. **Vai al messaggio corrispondente** porta al messaggio più recente che contiene la frase e la evidenzia quando compare nel testo visualizzato. Per rivedere la ricerca, premi **Torna ai risultati**, la freccia accanto al titolo della chat. Se il messaggio manca, **Cerca di nuovo** riprende le parole digitate.

Con **Ctrl+K**, **Filtra le chat** e **Cronologia** puoi cercare un titolo scrivendo le parole in qualsiasi ordine, anche senza accenti. Per esempio, `citta viaggio` trova “Viaggio in città”. L’elenco laterale e la cronologia mantengono le chat in ordine di data.

Riapri la chat nello stesso profilo e progetto. EDEN mostra subito gli ultimi 200 messaggi. Con **Tab** raggiungi il pannello **Conversazione**. **Inizio** porta in cima ai messaggi già caricati e **Fine** in fondo. In alto, **Carica messaggi precedenti** mostra fino a 48 messaggi in più alla volta.

Se apri un risultato molto vecchio, tra quel passaggio e i messaggi recenti può comparire **Carica messaggi intermedi**. Premilo per leggere il tratto mancante. Puoi ripetere l’azione finché le due parti della conversazione si ricongiungono.

Se scorri verso l’alto mentre EDEN risponde, puoi continuare a leggere nello stesso punto. Premi **Segui risposta** per tornare al testo in arrivo. A risposta conclusa il pulsante diventa **Vai all’ultimo messaggio**.

Se cambi progetto e torni mentre la risposta è in corso, EDEN mostra la parte già salvata. Potresti vedere una breve pausa mentre recupera il testo mancante. Se metti il lavoro in pausa e lo riavvii, la risposta ricomincia da capo.

Per copiare un solo blocco di codice, premi **Copia codice** sul blocco che ti interessa. **Copiato** conferma che il codice è negli appunti, con i rientri e le interruzioni di riga. Se gli appunti non sono accessibili, seleziona il codice e copialo manualmente.

Per salvare una copia, attendi la fine della risposta. Premi **Opzioni della chat (⋯) → Esporta chat** e scegli dove salvare il file Markdown. Se le opzioni sono nascoste, premi **Ctrl+Shift+F** per ripristinare la vista normale.

EDEN recupera automaticamente le pagine precedenti. Il file contiene il titolo e il testo dei messaggi in ordine, segnala quelli incompleti ed esclude le bozze e i file allegati. Se la chat cambia durante la lettura, ripeti l’esportazione dalla stessa chat. Oltre **16 MB** EDEN si ferma prima di salvare. Per una conversazione più grande puoi copiare i passaggi che ti servono. Conserva i file esportati in una cartella privata.

## Elimina una chat

Se nella chat c’è una richiesta in corso, attendi che finisca oppure interrompila. Prima di eliminare la chat puoi [esportarne una copia](#leggi-ed-esporta-una-chat-lunga).

- Nell’elenco delle chat del progetto, a sinistra, premi il cestino accanto al titolo della conversazione da eliminare.
- Per la conversazione aperta, scegli **Opzioni della chat (⋯) → Elimina chat**. Se il menu è nascosto, premi prima **Ripristina vista chat** o **Ctrl+Shift+F**.

Controlla il titolo, il progetto e l’ultima modifica. Se una risposta è in corso, premi **Apri chat** per seguirla. Al termine, scegli di nuovo **Elimina chat** se vuoi ancora cancellarla.

La conferma elimina definitivamente la conversazione, i messaggi e la bozza. File, note in **Biblioteca**, registro dei lavori e backup esistenti restano separati.

Se elimini la chat attiva, EDEN apre la conversazione aggiornata più di recente tra quelle rimaste nel progetto. Se elimini l’ultima, EDEN apre una nuova chat vuota.

## Che cosa riceve il modello?

Quando scrivi, la scelta sulla cronologia vale per **un solo invio**. Dopo l’invio torna al valore predefinito. EDEN conserva la conversazione sul disco. Una richiesta successiva può includere testi precedenti della stessa chat anche dopo un cambio di modello. Usa **Nuova chat** per iniziare una conversazione separata.

| Destinazione | Messaggi precedenti |
|---|---|
| GGUF integrato | **Usa la cronologia** è selezionato per impostazione predefinita. EDEN include gli scambi completi più recenti che entrano nel contesto. |
| Basalt gestito da EDEN | La cronologia è già attiva. Nella versione locale di sviluppo 0.5.17, **Invia** manda il messaggio direttamente al modello sul PC. Controlla prima bozza, allegati e **Usa la cronologia**. La 0.5.16 mostra un’anteprima. |
| Servizio collegato manualmente, incluso Basalt | La cronologia automatica è disattivata. Controlla messaggio e allegati nell’anteprima e conferma ogni invio. |
| API cloud | La cronologia è disattivata per impostazione predefinita. **Includi fino a 8 messaggi precedenti** aggiunge fino a quattro scambi completi. Prima di confermare, controlla il testo e le eventuali risposte dei modelli locali. |

La cronologia usa domande e risposte completate ed esclude i file allegati in passato. Gli allegati scelti per la richiesta corrente entrano nel contesto anche con la cronologia disattivata. Se alleghi una nota invii il suo testo. Se alleghi una chat dello stesso progetto invii fino a otto scambi recenti. Per richiamare un dettaglio lontano, citalo nel messaggio.

## Regola contesto e ragionamento

In **Chat** apri **Parametri → Parametri del progetto → Impostazioni avanzate**. Il **Contesto** è lo spazio condiviso fra istruzioni, scambi precedenti, messaggio, allegati e risposta. Ridurre il **Limite risposta** può lasciare più spazio alla cronologia. Basalt usa una stima prudente della dimensione del testo, quindi può includere meno scambi di un GGUF a parità di contesto.

Con Basalt gestito, **Contesto per richiesta** può arrivare fino alla finestra scelta al caricamento. **Limite risposta** stabilisce quanto può occupare la risposta in quello spazio. Puoi regolare entrambi in Chat lasciando il modello in memoria. Se usi [Mistral 5 Nano](MODELS.md#mistral-5-nano-mxfp4-su-windows), trovi nella guida del modello i passaggi per caricarlo con una finestra più ampia.

Se il modello Basalt gestito da EDEN lo supporta, premi **Ragionamento** vicino al campo del messaggio, scegli un livello e premi **Applica**. **Basso** privilegia la rapidità. I livelli più alti possono richiedere più tempo. **Massimo** compare solo con i modelli compatibili.

Per trovare il programma apri **Componenti → Motori → Basalt → Mostra Basalt in Esplora file**. I modelli scaricati si gestiscono da **Model Hub → Installati**. Se il controllo del motore fallisce, segui la [procedura di verifica di Basalt](local-assistant.it.md#se-la-verifica-di-basalt-fallisce).

## Usa Windows dalla chat

Apri **Strumenti** accanto al campo del messaggio e scegli **Schermi e attività → Questo PC · Windows**. Puoi anche scrivere «Mostrami le finestre aperte», «Affianca due finestre» oppure «Apri Blocco note». Scegli le finestre e conferma l’operazione richiesta. Per visualizzare lo schermo usa **Anteprima dal vivo**. Gli **Schermi virtuali NOCA** si aprono separatamente. Una risposta del modello non può impartire comandi arbitrari a Windows.

## Vuoi liberare memoria o spazio sul disco?

**Memoria** — In **Chat** invia solo `/libera` o `/unload`. In **Modelli in memoria** premi **Libera VRAM** o **Libera RAM** accanto al modello. Conservi file, chat e preferenze di caricamento automatico.

EDEN può chiudere solo i modelli che ha avviato. Se Basalt è occupato, attendi la fine delle richieste e scollega gli altri progetti o le sessioni NOCA che lo usano. Per un server esterno, libera la memoria dal server. **Scollega chat** chiude solo il collegamento.

**Ritorno alla conversazione**

- Se hai premuto **Scollega chat** e il modello è ancora in memoria, digita `/connessioni` in chat e scegli **Basalt sul PC → Collega alla chat**.
- Per usare un GGUF mentre Basalt è caricato, apri **Modelli in memoria** e scegli **Libera VRAM** accanto a Basalt. La bozza resta in chat. Scegli il GGUF oppure conferma il suo nome al primo invio.
- Se hai già liberato la memoria e vuoi riavviare lo stesso modello, premi **Torna a Basalt** quando disponibile. Controlla il modello e premi **Avvia e collega Basalt**. **Apri chat** apre solo la conversazione. Anche per una chiamata scegli il modello prima di consentire l’accesso al microfono.

EDEN conserva il promemoria per progetto dal primo collegamento a Basalt con la versione 0.5.11 o successiva. I collegamenti delle versioni precedenti non sono identificabili. Il promemoria resta disponibile dopo la chiusura dell’app o il cambio di profilo e non contiene conversazioni o indirizzi del servizio.

**Disco** — Se il modello è in uso, libera prima la memoria. In **Model Hub → Installati** seleziona il file, controlla nome e dimensioni, poi conferma **Elimina dal PC**. Elimini solo la copia di EDEN. Le chat e gli originali importati restano disponibili. Svuotare la cronologia dei download conserva i file.

# Primi passi con EDEN Carbon

[English](FIRST-STEPS.md) · [Primo progetto guidato](START.it.md) · [Voce e visione](VOICE-AND-VISION.it.md) · [Guida ai comandi](HUD.md#italiano)

> Nell’[anteprima 0.5.16](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16) puoi cambiare schermata dalla barra laterale. Premi **Ctrl+K** per cercare un comando per nome.

## Primo avvio

1. La lingua iniziale è l’inglese. Scegli **Italiano**, seleziona il tema e premi **Continua**.
2. Scegli **Essenziale** per vedere meno comandi sotto le risposte o **Avanzata** per vedere anche i dati delle risposte e delegare dalla chat. Il nome visualizzato è facoltativo.
3. Premi **Descrivi il tuo obiettivo** per scrivere subito nella Home. Se vuoi preparare prima il modello, premi **Scegli modello** o **Importa GGUF**. Con **Salta per ora** apri la Home senza avviare download.

In entrambi i passaggi puoi premere **F1** o scegliere **Aiuto**. Per cercare un comando apri **Guida offline**. **Esc** chiude la finestra in primo piano e ti riporta alla schermata precedente.

### Come orientarti

- In **Impostazioni → Generali** puoi cambiare lingua, tema e colore. Per passare da **Essenziale** ad **Avanzata** usa il selettore in alto o nel menu delle finestre strette.
- **Barra laterale**. Apri **Chat**, **Spazi**, **Model Hub**, **Componenti** o **Download** a sinistra. Da 1110 px di larghezza la barra è estesa per impostazione predefinita in tutte le sezioni, comprese **Chat** e **Studio creativo**. Usa il pulsante in alto a sinistra o **Ctrl+Maiusc+B** per ridurla o espanderla. Ogni profilo ricorda la scelta quando cambi sezione o riapri EDEN.
- **Apri navigazione**. Nelle finestre più strette la barra mostra solo le icone oppure si nasconde. Il pulsante in alto a sinistra apre il menu anche quando espandi la chat.
- **Strumenti** nella barra laterale. Cerca una funzione per nome o per attività, per esempio *leggi lo schermo*. Trovi **Connessioni** in **Modelli e servizi**. Il pulsante **Strumenti** accanto al messaggio riguarda la chat corrente.
- **Strumenti → Sistema**. Seleziona un indicatore per vedere il grafico e i dettagli della risorsa. Per la memoria EDEN mostra quanto spazio usi sul totale e quanto ne resta. Un trattino (—) indica che il dato non è disponibile.
- **Ctrl+K**. Cerca un modello, un comando, una chat o un progetto. Puoi scrivere più parole in qualsiasi ordine, anche senza accenti. Scegli con le frecce e premi **Invio**. Un risultato relativo a un modello apre la sua scheda in **Installati**. **Esc** chiude la ricerca.

### Regola le animazioni e lo sfondo

Apri **Impostazioni → Generali → Aspetto**. Puoi anche premere **Ctrl+K**, cercare `animazioni` o `sfondo EDEN` e aprire il risultato **Impostazioni**.

In **Animazioni**, la scelta predefinita **Come Windows** segue la preferenza di sistema. Scegli **Attive** per vedere gli effetti in EDEN anche quando Windows riduce il movimento. La scelta vale solo per EDEN e lascia invariate le impostazioni di Windows. Con **Disattivate** i puntini restano fermi e le brevi transizioni di menu e schede si interrompono.

In **Sfondo EDEN** scegli **Interattivo** con le animazioni attive per vedere l’onda nella Home e nell’anteprima. Passa il mouse sul logo per allontanare i puntini. Quando sposti il puntatore, tornano al loro posto. Scegli **Statico** per mantenere il logo fermo oppure **Spento** per vedere solo il colore del tema.

Per fermare solo l’onda e mantenere le animazioni dei menu, in **Aspetto → Onda della Home** scegli **Metti in pausa l’onda**. Per ritrovare il comando premi **Ctrl+K**, cerca `onda` e apri **Impostazioni**. Premi **Riprendi l’onda** per riattivarla.

## Hai già un modello?

Apri **Model Hub → Installati** e controlla il profilo indicato. Cerca il nome del modello e apri il risultato. Se la Home mostra **Ho già un modello**, puoi partire anche da lì.

- **GGUF per il testo**. Premi **Usa nella chat** per passare da un servizio collegato al GGUF. **Apri chat** apre la conversazione con la scelta corrente. Se Basalt è ancora caricato, apri **Modelli in memoria** e premi **Libera VRAM** accanto a Basalt. Se compare **Conferma invio**, controlla prima il nome del GGUF.
- **Basalt**. **Apri Basalt con questo modello** apre la configurazione in **Connessioni** senza avviare il motore. Controlla la memoria video e segui le indicazioni qui sotto. Se il modello è già collegato, premi **Apri chat**.

**Manca un modello?** Cancella la ricerca e scegli **Tutti** se disponibile. **Visione** e **Voce locale** raggruppano i rispettivi file. Se hai scaricato il modello in un altro profilo, scegli **Cambia profilo → Apri** accanto al suo nome. Per impostarlo come predefinito premi **Usa all’avvio**. Se manca il profilo, tienilo chiuso e scegli **Cerca profili esistenti → Cerca e registra**. [Ritrova un profilo personale](CHAT-AND-PROFILES.it.md#ritrova-un-profilo-personale)

Nel profilo giusto, ricollega eventuali dischi esterni e premi **Controlla i file locali**.

- Per un download completo da registrare, premi **Verifica e recupera**.
- Se hai spostato un file Basalt o Strata, seleziona la voce mancante e premi **Scegli copia locale → Seleziona e verifica**. EDEN verifica il file e ne salva una copia nel profilo senza riscaricarlo.
- Per un GGUF esterno scegli **Importa GGUF → Importa e usa**. Se il file è stato salvato ma il servizio della chat è occupato, attendi la fine della richiesta e premi **Riprova selezione**. Trovi la copia anche in **Installati**.

## Primo modello e prima chat

1. In **Model Hub → Consigliati** scegli un modello di testo GGUF compatibile con la memoria del PC. Leggi la licenza e la dimensione del file. Premi **Scarica modello** e conferma.
2. Segui il trasferimento in **Download**. Dopo la verifica apri **Model Hub → Installati**, scegli il modello e premi **Usa nella chat** se compare. Per la chat GGUF su CPU bastano i componenti inclusi.
3. Nella **Home** scegli **Chat**, controlla il modello sotto il campo di testo e scrivi *Prepara una lista di tre cose da portare in viaggio*. **Nuova chat** apre una conversazione separata con il testo in bozza.
4. In **Chat** premi **Invio**. Se compare un’anteprima, controlla il destinatario e i dati prima di premere **Conferma invio**. **Maiusc+Invio** va a capo.

Per proseguire una conversazione, scegli il titolo nei **Recenti** della Home. **Riprendi chat**, quando visibile, torna alla chat attiva. In **Chat**, apri **Tutte le chat** dall’elenco del progetto o **Cronologia** se l’elenco è nascosto. Il filtro **Bozze** compare quando hai messaggi o allegati da inviare.

**Ctrl+F** cerca nella conversazione aperta. Premi **F3** per andare al risultato successivo o **Esc** per chiudere la ricerca. **Ctrl+Maiusc+F** espande la chat o ripristina la vista precedente. Nella vista espansa apri **Opzioni della chat (⋯)** per scegliere un modello, vedere la cronologia o iniziare una nuova chat.

Se una richiesta supera il limite, Home e Coordina mantengono tutto il testo nel campo per permetterti di accorciarlo. Il contatore della Home appare vicino al limite dell’azione scelta. Se la Home avvisa che la bozza è solo in memoria, copiala prima di ricaricare o chiudere EDEN.

Per eliminare una conversazione, premi il cestino accanto al titolo nell’elenco delle chat del progetto. Per la chat aperta puoi anche scegliere **Opzioni della chat (⋯) → Elimina chat**. Controlla il titolo nella finestra di conferma prima di procedere. Le note salvate separatamente e i backup esistenti restano invariati.

Con un GGUF o Basalt gestito da EDEN, **Usa la cronologia** include gli scambi recenti che entrano nel contesto. I messaggi precedenti restano nella conversazione. [Chat, profili e memoria](CHAT-AND-PROFILES.it.md) · [Guida ai modelli](MODELS.md#modelli-locali)

## Componenti e connessioni

In **Componenti → Tutti** cerca ciò che ti serve, per esempio *CUDA*, *Basalt*, *Visione locale* o *Dettatura e lettura*. Apri la scheda, controlla requisiti, dimensioni e licenze, poi scegli se installare. Trovi i modelli di chat nel **Model Hub**.

Nella versione locale di sviluppo 0.5.17 i normali messaggi di chat arrivano direttamente a Basalt gestito da EDEN su questo PC. Controlla bozza, allegati e cronologia prima di premere **Invio**. Se usi un server manuale o un’API cloud, controlla l’anteprima e premi **Conferma invio** per ogni messaggio.

Per usare un servizio, apri **Home → Connessioni**. Se compare un servizio già collegato, premi **Scegli un servizio** per tornare all’elenco. Prima di scollegarlo concludi le richieste in corso.

| Per usare | Cosa fare |
| --- | --- |
| **Installa Basalt** | Su Windows x64 con NVIDIA Blackwell (Compute 12.0) scegli **Gestito da EDEN**. Leggi i **Dettagli** e premi **Scarica e configura**. Se tutti i file sono già presenti, premi **Verifica e installa**. Prosegui con **Gestisci Basalt**. [Dettagli di installazione](local-assistant.it.md#installa-basalt) |
| **Basalt sul PC** | Seleziona un modello verificato e controlla RAM e memoria video disponibili. Premi **Avvia e collega Basalt** oppure **Collega alla chat** se il modello è già in memoria. Con **Avvio leggero** il caricamento è manuale. Attendi il collegamento prima di cambiare chat. [Se la verifica di Basalt fallisce](local-assistant.it.md#se-la-verifica-di-basalt-fallisce) |
| **API cloud** | Scegli il fornitore, inserisci la chiave e leggi le condizioni. Per Azure OpenAI inserisci anche **Nome risorsa Azure** e **Nome del deployment**. Se accetti, premi **Verifica accesso** per Azure o **Carica modelli** per gli altri fornitori. Controlla il modello selezionato e premi **Usa nella chat**. Controlla i dati prima dell’invio. Il servizio può addebitare costi. |
| **Server manuale** | In **Componenti → Motori → Strata**, **Installer scaricato** indica che hai l’EXE di Strata. Per installarlo, premi **Verifica e mostra installer** e apri il file. In Strata carica un modello e avvia il server. Torna in **Connessioni → Server manuale**, scegli Strata e inserisci porta e ID del modello. Premi **Prova collegamento**, controlla indirizzo e richiesta, poi scegli **Invia prova → Usa nella chat**. Il server può inoltrare il testo o addebitare costi. |
| **Strumenti MCP** | Premi **Aggiungi server MCP**, inserisci nome e indirizzo di un server fidato già avviato. Scegli **Rivedi connessione → Connetti e leggi strumenti**. Abilita solo gli strumenti necessari. |

Se **Solo locale** blocca una connessione, apri **Impostazioni → Connessioni**. Disattivalo solo se vuoi consentire la rete. [Dettagli sulle connessioni](CONNECTIONS.md) · [MCP](MCP.md)

## Parla invece di scrivere

- **Chat → Detta** aggiunge una frase alla bozza. Puoi correggerla prima di inviarla.
- **Chat → Chiamata** invia ogni frase automaticamente al GGUF locale o a Basalt gestito da EDEN. Parti da una bozza vuota, senza allegati. **Esc** termina la chiamata.

Per le chiamate offline apri **Componenti → Ambienti → Dettatura e lettura → Configura audio**. Il pacchetto installa Whisper Large v3 Turbo per il riconoscimento e Kokoro per la lettura. Il tedesco usa una voce di Windows. **Whisper Tiny · dettatura leggera** è un download più piccolo e facoltativo per la dettatura. Digita `/voce` per controllare la configurazione senza registrare. [Configurazione e limiti della voce](VOICE-AND-VISION.it.md#configura-la-voce)

Per voci di Windows, lingue OCR, WebView2 o Visual C++ x64 vedi **Componenti → Necessari**. Le funzioni della lingua si gestiscono in Windows. Se manca WebView2 o Visual C++, chiudi EDEN e riapri il programma di installazione per autorizzare il download da Microsoft.

## Genera immagini e video

Nella **Home** scegli **Immagine** o **Video**, descrivi la scena e premi **Prepara immagine** o **Prepara video**. La descrizione si apre nello Studio, dove puoi modificarla prima di generare.

- In **Studio creativo → Genera → Prima volta** segui i passaggi per scaricare ed estrarre ComfyUI e copiare i file del modello. Premi **Avvia da EDEN**, poi **Verifica ComfyUI** quando il servizio è pronto.
- Se ComfyUI è in esecuzione, scegli **Servizio già avviato**. Per l’avvio manuale su GPU, in **Prima volta** espandi **Comando per il pacchetto Windows · GPU**, inserisci una porta valida (1024–65535) e premi **Copia comando**. Esegui il comando in PowerShell dalla cartella `ComfyUI_windows_portable`.

ComfyUI è un processo separato con accesso autonomo alla rete. Controlla il destinatario e il testo prima dell’invio. Salva il lavoro che vuoi conservare prima di uscire dallo Studio.

## Affida un compito

Per preparare un piano scegli **Automatizza** nella Home, scrivi l’obiettivo e rivedi i passaggi in **Automazioni** o i ruoli della squadra. **Coordina** ti aiuta a scegliere il percorso.

Per un singolo incarico apri **Agenti → Profili**. Accanto a **Coordinatore** premi **Assegna → Inserisci esempio**. Modifica l’obiettivo e scegli uno dei due percorsi.

- Con un **GGUF** scegli il file in **Modello**. Premi **Salva bozza** per rimandare oppure **Avvia** e leggi la risposta in **Agenti → Lavori**. L’eventuale API della chat resta collegata.
- Con **Basalt** gestito da EDEN usa **Collega Basalt** se richiesto. Premi **Controlla la richiesta → Conferma e avvia**. Trovi il risultato in **Agenti → Profili → Risposte Basalt**.

Dall’incarico scegli **Apri Model Hub → Importa GGUF → Importa per gli agenti** per un file locale, oppure **Usa per gli agenti** dopo un download. L’incarico si riapre per la verifica. Se esci prima, tieni aperta la stessa chat e torna in **Agenti → Profili → Riprendi incarico**. [Agenti e squadre](AGENTS-GUIDE.md#il-tuo-primo-agente-locale)

### Quando serve NVIDIA NOCA?

Per un piano scritto o un desktop Linux temporaneo, controlla `/noca stato` in **Chat**. Digita `/noca setup` oppure apri **Componenti → NVIDIA NOCA** per verificare WSL2. Se Windows chiede un riavvio, salva il lavoro e riavvia quando vuoi. [Configurazione di NOCA in inglese](NOCA.md)

Per un piano scritto apri **NVIDIA NOCA** nella barra laterale e segui **Prossima azione**. Quando Basalt gestito da EDEN è pronto, scegli **Esamina collegamento**. Controlla l’accesso prima di premere **Collega e avvia NOCA**. In **Chat** scrivi `/noca piano Elenca tre controlli per una pagina di accesso`, poi premi **Esamina obiettivo → Genera un piano**. Decidi tu quali passaggi eseguire.

Per usare un desktop Linux seleziona **Prepara i desktop Linux** durante la configurazione e avvia NOCA quando richiesto. Digita `/noca schermi 2` per scegliere il desktop 2. Conferma **Avvia desktop 2**, poi premi **Mostra desktop 2**. La vista iniziale è in sola lettura. Premi **Attiva controllo** per interagire ed **Esc** per rilasciare il controllo. Gli agenti non vedono il desktop e non lo usano.

In Chat, `/noca schermi 2 avvia` e `/noca schermi 2 ferma` aprono la scheda di conferma per il solo desktop 2. Perdi i file temporanei quando fermi il desktop o NOCA, cambi progetto o chiudi EDEN. [Comandi e schermi NOCA](NOCA-CONTROLS.md#comandi-e-schermi-noca)

## Guarda uno schermo o passa a una finestra

In **Chat** digita `/noca pc` oppure `/schermi` per vedere la mappa dei monitor Windows senza acquisire immagini. Puoi lasciare NOCA spento. **Agenti → Live View** mostra lo stato dei lavori del progetto.

- Scegli un altro monitor e premi **Sposta EDEN qui → Sposta EDEN**. Si sposta solo la finestra di EDEN.
- Per [affiancare due app](DESKTOP.md#organizza-le-app-di-windows) scegli il monitor e premi **Organizza finestre → Mostra app disponibili → Affianca due finestre**. Conferma l’app a sinistra, poi scegli e conferma quella a destra. Per una sola finestra usa **Massimizza**.
- Per vedere un’anteprima, nascondi i dati privati e premi **Scegli cosa mostrare**. Scegli una finestra o uno schermo nel selettore di Windows, anche se hai già selezionato un monitor sulla mappa. L’anteprima resta sul PC, senza audio. Gli agenti non ricevono il video.
- Per passare a un’app, scegli il monitor, premi **Mostra finestre** e conferma l’apertura dell’elenco. Selezionando una finestra la porti subito in primo piano. **Passa a un’app…** ferma l’anteprima e riapre la mappa.
- Premi **Interrompi** o **Esc** per chiudere l’anteprima. Se il selettore è ancora aperto, annulla anche lì.

Per una sola immagine scegli un’azione sotto **Usa un fotogramma** nell’anteprima o digita `/visione` per aprire un file. Windows legge il testo, Qwen3-VL risponde alle domande e OmniParser trova le icone. Copri i dati privati prima di confermare l’analisi. [Configura Visione locale](VOICE-AND-VISION.it.md#analizza-una-sola-immagine) · [Guida Schermi](DESKTOP.md#schermi-in-italiano)

## Pulisci la cronologia dei download

Apri **Download** nella barra laterale. **Coda download** mostra le operazioni attive o in pausa. Se è disponibile, premi **Cronologia** per passare alle voci precedenti.

Se un download si interrompe, apri **Download** e premi **Mostra errori** se gli errori non sono già visibili. Controlla il motivo e premi **Riprova**. Per un trasferimento in pausa premi **Riprendi**. Se hai già il file completo, usa **Verifica copia locale** quando disponibile.

Scegli quali voci togliere dalla cronologia.

- Per una voce, premi **Rimuovi dalla cronologia**. Se resta un file parziale, premi **Nascondi dalla cronologia**. Ripeti la scelta per confermare.
- Per le sole voci visibili, cerca un nome o applica un filtro, poi premi **Rimuovi risultati** e conferma.
- Per l’intera lista, premi **Azzera filtri** se visibile, poi **Svuota cronologia** e conferma.

Quando pulisci la cronologia, file e modelli restano sul PC. I download in corso o in pausa rimangono in coda. Scegli **Elimina file parziale** solo se vuoi scartare la parte già scaricata. [Dettagli](DOWNLOADS.md#download-in-italiano)

Per liberare memoria, invia `/libera` in **Chat** e premi **Libera VRAM** o **Libera RAM** accanto al modello. Per liberare spazio sul disco, scegli **Model Hub → Installati → Elimina dal PC**. Prima di confermare, [controlla cosa blocca l’eliminazione](MODELS.md#liberare-memoria-o-eliminare-un-file).

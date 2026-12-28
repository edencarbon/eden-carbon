# Chat, profili e modelli locali

[English](CHAT-AND-PROFILES.md) · [Primi passi](FIRST-STEPS.it.md)

## Apri EDEN senza avviare un modello

Durante l’installazione puoi selezionare **Avvio leggero in Start**. Completa la configurazione una volta con il collegamento normale. Chiudi il profilo prima di aprire **EDEN Carbon (Light)** dal menu Start.

L’avvio leggero apre Home nel profilo predefinito verificato. Premi la piuma in basso e scegli **Modelli locali** per trovare i file. In questa finestra EDEN salta il caricamento automatico dei modelli, il monitoraggio periodico della GPU e il controllo automatico degli aggiornamenti. Le tue preferenze restano invariate. Le operazioni che avvii possono usare la GPU.

Per lasciare libero lo schermo principale usa `& ".\EDEN Carbon.exe" --light --require-secondary` in PowerShell dalla cartella dell’app. Serve un secondo schermo disponibile. Se il profilo è già aperto o manca lo schermo, il comando termina senza portare altre finestre in primo piano. Per l’avvio leggero sullo schermo abituale usa `& ".\EDEN Carbon.exe" --light`.

Se cambi profilo da una finestra con avvio leggero, la nuova finestra mantiene le stesse limitazioni e l’eventuale vincolo del secondo schermo. Si apre il profilo che hai scelto. Il profilo predefinito resta invariato.

## Dove sono i miei modelli?

Digita `/modelli` in **Chat** per aprire **Model Hub → Installati**. Se manca Glimmer, controlla il profilo prima di scaricarlo di nuovo. Ogni profilo ha i suoi modelli, le sue chat e i suoi progetti.

1. Premi **Apri profilo personale** se disponibile, oppure **Cambia profilo → Apri** accanto al profilo desiderato. Se manca, assicurati che sia chiuso e scegli **Cerca profili esistenti → Cerca e registra**.
2. Controlla **Installati** nella sua finestra. Con **Cambia profilo → Usa all’avvio** imposti il profilo per il prossimo avvio dall’icona EDEN Carbon o dall’eseguibile. I collegamenti personali aprono sempre il proprio profilo.

Se nel profilo in uso mancano modelli selezionabili, controlla **Scegli modello** in modalità Essenziale o Avanzata. Trovi un collegamento agli altri profili registrati quando puoi cambiare profilo. Se l’elenco di Basalt è vuoto, **I miei modelli**, quando disponibile, apre **Installati**. In **Componenti → Visione locale**, verifica il nome del profilo prima di confermare i download di Qwen3-VL o OmniParser. Anche un profilo registrato potrebbe avere file mancanti. Aprirlo lascia invariata la scelta per l’avvio.

Manca ancora un file? Ricollega il disco e premi **Controlla i file locali**. Per un download completato scegli **Verifica e recupera**, se disponibile. Se hai spostato un file Basalt o Strata, selezionalo e premi **Scegli copia locale → Seleziona e verifica**.

## Quale strumento per le immagini?

Premi **Ctrl+K** e cerca **Visione locale**.

- **Descrivi l’immagine** usa Qwen3-VL. Servono il modello GGUF e il proiettore per le immagini (`mmproj`) della stessa revisione.
- **Rileva icone e indicatori** usa OmniParser V2 per trovare i comandi nelle schermate. Installa anche il runtime CPU OmniVision-2 da **Componenti**.

## Più spazio per la chat

Nella barra laterale di **Chat**, usa **Filtra le chat** per cercare un titolo nel progetto attivo. Per l’elenco completo premi **Tutte le chat** oppure **Cronologia** nelle finestre strette.

Premi **Espandi chat** o **Ctrl+Shift+F** per nascondere pannelli e opzioni. Ripeti la scorciatoia o premi **Ripristina vista chat** per rivederli.

In **Impostazioni → Generali → Aspetto**, scegli il **Colore in evidenza** per il profilo. **Del tema** ripristina il colore originale. Per comandi più piccoli, scegli **Densità → Compatta**.

## Vuoi liberare memoria o spazio sul disco?

**Memoria** — In **Chat** invia solo `/libera` o `/unload`. In **Modelli in memoria** premi **Libera VRAM** o **Libera RAM** accanto al modello. Conservi file, chat e preferenze di caricamento automatico.

EDEN può chiudere solo i modelli che ha avviato. Se Basalt è occupato, attendi la fine delle richieste e scollega gli altri progetti o le sessioni NOCA che lo usano. Per un server esterno, libera la memoria dal server. **Scollega chat** chiude solo il collegamento.

**Ritorno alla conversazione**

- Se hai premuto **Scollega chat** e il modello è ancora in memoria, digita `/connessioni` in chat e scegli **Basalt sul PC → Collega alla chat**.
- Per usare un GGUF mentre Basalt è caricato, apri **Modelli in memoria** e scegli **Libera VRAM** accanto a Basalt. La bozza resta in chat. Scegli il GGUF oppure conferma il suo nome al primo invio.
- Se hai già liberato la memoria e vuoi riavviare lo stesso modello, premi **Torna a Basalt** quando disponibile. Controlla il modello e premi **Avvia e collega Basalt**. **Apri chat** apre solo la conversazione. Anche per una chiamata scegli il modello prima di consentire l’accesso al microfono.

EDEN conserva il promemoria per progetto dal primo collegamento a Basalt con la versione 0.5.11 o successiva. I collegamenti delle versioni precedenti non sono identificabili. Il promemoria resta disponibile dopo la chiusura dell’app o il cambio di profilo e non contiene conversazioni o indirizzi del servizio.

**Disco** — Se il modello è in uso, libera prima la memoria. In **Model Hub → Installati** seleziona il file, controlla nome e dimensioni, poi conferma **Elimina dal PC**. Elimini solo la copia di EDEN. Le chat e gli originali importati restano disponibili. Svuotare la cronologia dei download conserva i file.

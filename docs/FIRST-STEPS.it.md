# Primi passi con EDEN Carbon

[English](FIRST-STEPS.md) · [Primo progetto guidato](START.it.md)

Al primo avvio scegli **Italiano** e il tema, poi premi **Continua**. Scegli **Essenziale → Salta per ora** per aprire la Home. Puoi cambiare lingua e modalità nelle **Impostazioni**. Con **Ctrl+K** cerca per nome una sezione come **Visione locale** o un modello installato nel profilo attivo.

## Hai già un modello?

Dalla Home premi **I miei modelli** o **Ho già un modello**. In **Model Hub → Installati** cerca il nome, per esempio `Glimmer`, e seleziona il risultato.

- **GGUF per il testo**. Premi **Usa nella chat** oppure **Apri chat** se è già selezionato. Passare alla chat GGUF scollega il servizio chat del progetto.
- **Basalt**. **Apri Basalt con questo modello** apre la configurazione in **Connessioni** senza avviare il motore. Controlla la memoria video e segui le indicazioni qui sotto. Se il modello è già collegato, premi **Apri chat**.

**Manca un modello?** Vedi solo i file del profilo attivo. In **Cambia profilo** premi **Apri** accanto al profilo usato per il download. Se manca anche il profilo, tienilo chiuso e scegli **Cerca profili esistenti → Cerca e registra**.

Nel profilo giusto, ricollega eventuali dischi esterni e premi **Controlla i file locali**.

- Per un download completo da registrare, premi **Verifica e recupera**.
- Se hai spostato un file Basalt o Strata, seleziona la voce mancante e premi **Scegli copia locale → Seleziona e verifica**. EDEN verifica il file e ne salva una copia nel profilo senza riscaricarlo.
- Per un GGUF esterno scegli **Importa GGUF → Importa e usa**. Se il file è stato salvato ma il servizio della chat è occupato, attendi la fine della richiesta e premi **Riprova selezione**. Trovi la copia anche in **Installati**.

Per scaricare il primo modello apri **Model Hub → Consigliati**. Scegli un modello, controlla licenza e memoria, poi premi **Scarica modello** e conferma. Dopo la verifica lo trovi in **I miei modelli**. [Guida ai modelli](MODELS.md#modelli-locali)

## Che cosa vuoi collegare?

In **Home → Connessioni** scegli una delle opzioni.

| Per usare | Cosa fare |
| --- | --- |
| **Installa Basalt** | Su Windows x64 con NVIDIA Blackwell (Compute 12.0) scegli **Gestito da EDEN**. Leggi i **Dettagli** e premi **Scarica e configura**. Se tutti i file sono già presenti, premi **Verifica e installa**. Prosegui con **Gestisci Basalt**. [Dettagli di installazione](local-assistant.it.md#installa-basalt) |
| **Basalt sul PC** | Seleziona un modello verificato e controlla la memoria video. Premi **Avvia e collega Basalt** oppure **Collega alla chat** se è già avviato. |
| **Chiavi API** | Scegli il fornitore, inserisci la chiave e leggi le condizioni. Se accetti, premi **Carica modelli**, scegli il modello e premi **Usa nella chat**. Controlla i dati prima dell’invio. Il servizio può addebitare costi. |
| **Servizi locali** | In **Componenti → Motori**, **Installer scaricato** indica che hai l’EXE di Strata. Per installarlo, premi **Verifica e mostra installer** e apri il file. In Strata carica un modello e avvia il server. In EDEN inserisci porta e ID del modello, poi scegli **Prova collegamento → Invia prova → Usa nella chat**. |
| **Strumenti MCP** | Premi **Aggiungi server MCP**, inserisci nome e indirizzo di un server fidato già avviato. Scegli **Rivedi connessione → Connetti e leggi strumenti**. Abilita solo gli strumenti necessari. |

Se **Solo locale** blocca una connessione, apri **Impostazioni → Connessioni**. Disattivalo solo se vuoi consentire la rete. [Dettagli sulle connessioni](CONNECTIONS.md) · [MCP](MCP.md)

Per provare la chat, controlla il nome del modello in **Chat**, scrivi *Prepara una lista di tre cose da portare in viaggio* e premi **Invio**. Se appare un’anteprima, controlla il destinatario e premi **Conferma invio**.

## Genera immagini e video

Apri **Studio creativo → Genera → Prima volta** e prepara ComfyUI e i pesi. In **Comando per il pacchetto Windows · GPU**, con una porta valida (1024–65535), puoi usare **Copia comando**. Esegui il comando in PowerShell dalla cartella `ComfyUI_windows_portable`, poi premi **Verifica ComfyUI**.

## Affida un compito

Apri **Home → Agenti → Profili**. Accanto a **Coordinatore** premi **Assegna → Inserisci esempio**. Modifica l’obiettivo e scegli uno dei due percorsi.

- Con un **GGUF** scegli il file in **Modello**. Premi **Salva bozza** per rimandare oppure **Avvia** e leggi la risposta in **Agenti → Lavori**. L’eventuale API della chat resta collegata.
- Con **Basalt** gestito da EDEN usa **Collega Basalt** se richiesto. Premi **Controlla la richiesta → Conferma e avvia**. Trovi il risultato in **Agenti → Profili → Risposte Basalt**.

Dall’incarico scegli **Apri Model Hub → Importa GGUF → Importa per gli agenti** per un file locale, oppure **Usa per gli agenti** dopo un download. L’incarico si riapre per la verifica. Se esci prima, tieni aperta la stessa chat e torna in **Agenti → Profili → Riprendi incarico**. [Agenti e squadre](AGENTS-GUIDE.md#il-tuo-primo-agente-locale)

### Quando serve NVIDIA NOCA?

In **Chat** scrivi `/noca stato` per controllare la sessione. Per configurarla digita `/noca setup` oppure apri **Componenti → NVIDIA NOCA**. Se Windows richiede una modifica, controlla la richiesta prima di approvarla. [Configurazione di NOCA in inglese](NOCA.md)

Per un piano scritto apri **Agenti → Profili → NVIDIA NOCA** e segui **Prossima azione** per collegare Basalt gestito da EDEN. In **Chat** scrivi `/noca piano Elenca tre controlli per una pagina di accesso`, poi premi **Esamina obiettivo → Genera un piano**. Decidi tu quali passaggi eseguire.

Per usare un desktop Linux temporaneo digita `/noca schermi 2`. Dopo la prima configurazione scegli **Avvia desktop 2 → Mostra desktop 2 → Attiva controllo**. **Esc** rilascia il controllo. Gli agenti non vedono il desktop e non lo usano.

In Chat, `/noca schermi 2 avvia` e `/noca schermi 2 ferma` aprono la scheda di conferma per il solo desktop 2. Perdi i file temporanei quando fermi il desktop o NOCA, cambi progetto o chiudi EDEN. [Comandi e schermi NOCA](NOCA-CONTROLS.md#comandi-e-schermi-noca)

## Guarda uno schermo o passa a una finestra

In **Chat** scrivi `/schermi` oppure apri **Home → Schermi** per vedere la mappa dei monitor Windows senza acquisire immagini. Puoi lasciare NOCA spento. **Agenti → Live View** mostra lo stato dei lavori del progetto.

- Scegli un altro monitor e conferma **Sposta EDEN qui** per spostare solo EDEN.
- Per vedere un’anteprima, nascondi i dati privati e premi **Scegli cosa mostrare**. Scegli una finestra o uno schermo nel selettore di Windows, anche se hai già selezionato un monitor sulla mappa. L’anteprima resta sul PC, senza audio. Gli agenti non ricevono il video.
- Per usare un’app in Windows, scegli il monitor sulla mappa e conferma **Mostra finestre**. Hai un minuto per selezionare l’app. Se stai guardando l’anteprima, **Passa a un’app…** ferma il video e riapre la mappa.
- Premi **Interrompi** o **Esc** per chiudere l’anteprima. Se il selettore è ancora aperto, annulla anche lì.

Per lavorare su una sola immagine, durante l’anteprima vai sotto **Usa un fotogramma**. Scegli **Leggi il testo** per il riconoscimento di Windows, **Fai una domanda** per Qwen3-VL o **Trova pulsanti** per OmniParser. La scelta ferma il video. Ritaglia l’immagine o copri i dati privati prima di confermare l’analisi sul PC. **Cancella e torna a Schermi** elimina l’immagine e lascia l’anteprima spenta. [Guida Schermi](DESKTOP.md#schermi-in-italiano)

## Pulisci la cronologia dei download

Apri **Download** e scorri fino a **Cronologia**, sotto **Coda download**. In fondo alla finestra puoi anche premere **Cronologia download** se compare. Se la lista è vuota il pulsante si chiama **Apri download**.

Se un download si interrompe, premi **Download da controllare** in fondo alla finestra o apri **Download → Mostra errori**. Controlla il motivo e premi **Riprova**. Per un trasferimento in pausa premi **Riprendi**. Se hai già il file completo, usa **Verifica copia locale** quando disponibile.

Scegli quali voci togliere dalla cronologia.

- Per una voce, premi **Rimuovi** oppure **Nascondi** se è rimasto un file parziale. Conferma con **Rimuovi dalla cronologia**.
- Per le sole voci visibili, cerca un nome o applica un filtro, poi premi **Rimuovi risultati** e conferma.
- Per l’intera lista, premi **Azzera filtri** se visibile, poi **Svuota cronologia** e conferma.

Quando pulisci la cronologia, file e modelli restano sul PC. I download in corso o in pausa rimangono in coda. Scegli **Elimina file parziale** solo se vuoi scartare la parte già scaricata. [Dettagli](DOWNLOADS.md#download-in-italiano)

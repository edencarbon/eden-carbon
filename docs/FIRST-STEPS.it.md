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
- Per un GGUF esterno scegli **Importa GGUF → Importa e usa**.

Per scaricare il primo modello apri **Model Hub → Consigliati**. Scegli un modello, controlla licenza e memoria, poi premi **Scarica modello** e conferma. Dopo la verifica lo trovi in **I miei modelli**. [Guida ai modelli](MODELS.md#modelli-locali)

## Che cosa vuoi collegare?

In **Home → Connessioni** scegli una delle opzioni.

| Per usare | Cosa fare |
| --- | --- |
| **Basalt sul PC** | Seleziona un modello verificato e controlla la memoria video. Premi **Avvia e collega Basalt** oppure **Collega alla chat** se è già avviato. Se manca il motore, apri **Agenti → Profili → Installa Basalt**. |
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

Per configurare il modello dall’incarico usa **Apri Model Hub**, **Cerca modelli Basalt** o **Gestisci connessione**. La bozza è temporanea. Tieni aperta la stessa chat e torna in **Agenti → Profili → Riprendi incarico**. [Agenti e squadre](AGENTS-GUIDE.md#il-tuo-primo-agente-locale)

### Quando serve NVIDIA NOCA?

Per un piano scritto nell’ambiente Linux dedicato apri **Agenti → Profili → NVIDIA NOCA** e segui **Prossima azione**. Quando è pronto, scegli **Esamina collegamento → Collega e avvia NOCA**. Poi **Scrivi un obiettivo → Esamina obiettivo → Genera un piano**. I passaggi restano da eseguire. **Ferma NOCA** chiude il collegamento e lascia Basalt attivo. [Guida NOCA](NOCA.md)

## Guarda uno schermo o passa a una finestra

**Home → Schermi** apre la mappa senza acquisire immagini. Puoi lasciare NOCA spento. **Agenti → Live View** mostra invece lo stato dei lavori del progetto.

- Scegli un altro monitor e conferma **Sposta EDEN qui** per spostare solo EDEN.
- Per vedere un’anteprima, nascondi i dati privati e premi **Scegli cosa mostrare**. Scegli una finestra o uno schermo nel selettore di Windows, anche se hai già selezionato un monitor sulla mappa. L’anteprima resta sul PC, senza audio. Gli agenti non ricevono il video.
- Per usare un’app in Windows, scegli il monitor sulla mappa e conferma **Mostra finestre**. Hai un minuto per selezionare l’app. Se stai guardando l’anteprima, **Passa a un’app…** ferma il video e riapre la mappa.
- Premi **Interrompi** o **Esc** per chiudere l’anteprima. Se il selettore è ancora aperto, annulla anche lì. Per analizzare un’immagine, premi invece **Usa un fotogramma**. Il video si ferma e puoi ritagliare l’immagine o coprire i dati privati prima dell’analisi. [Guida Schermi](DESKTOP.md#schermi-in-italiano)

## Pulisci la cronologia dei download

Apri **Download** e scorri fino a **Cronologia**, sotto **Coda download**. In fondo alla finestra puoi anche premere **Cronologia download** se compare. Se la lista è vuota il pulsante si chiama **Apri download**.

Se un download si interrompe, premi **Download da controllare** in fondo alla finestra o apri **Download → Mostra errori**. Controlla il motivo e premi **Riprova**. Per un trasferimento in pausa premi **Riprendi**. Se hai già il file completo, usa **Verifica copia locale** quando disponibile.

Scegli quali voci togliere dalla cronologia.

- Per una voce, premi **Rimuovi** oppure **Nascondi** se è rimasto un file parziale. Conferma con **Rimuovi dalla cronologia**.
- Per le sole voci visibili, cerca un nome o applica un filtro, poi premi **Rimuovi risultati** e conferma.
- Per l’intera lista, premi **Azzera filtri** se visibile, poi **Svuota cronologia** e conferma.

Quando pulisci la cronologia, file e modelli restano sul PC. I download in corso o in pausa rimangono in coda. Scegli **Elimina file parziale** solo se vuoi scartare la parte già scaricata. [Dettagli](DOWNLOADS.md#download-in-italiano)

# Primi passi con EDEN Carbon

[English](FIRST-STEPS.md) · [Primo progetto guidato](START.it.md) · [Voce e visione](VOICE-AND-VISION.it.md)

Al primo avvio scegli **Italiano** e il tema, poi premi **Continua**. Scegli **Essenziale → Salta per ora** per aprire la Home. Puoi cambiare lingua e modalità nelle **Impostazioni**. Con **Ctrl+K** cerca per nome una sezione come **Visione locale** o un modello installato nel profilo attivo.

## Hai già un modello?

Dalla Home premi **I miei modelli** o **Ho già un modello**. In **Model Hub → Installati** cerca il nome, per esempio `Glimmer`, e seleziona il risultato.

- **GGUF per il testo**. Premi **Usa nella chat** per passare da un servizio collegato al GGUF. **Apri chat** apre la conversazione con la scelta corrente. Se Basalt è ancora caricato, apri **Modelli in memoria** e premi **Libera VRAM** accanto a Basalt. Se compare **Conferma invio**, controlla prima il nome del GGUF.
- **Basalt**. **Apri Basalt con questo modello** apre la configurazione in **Connessioni** senza avviare il motore. Controlla la memoria video e segui le indicazioni qui sotto. Se il modello è già collegato, premi **Apri chat**.

**Manca un modello?** Cancella la ricerca e scegli **Tutti** se disponibile. **Visione** e **Voce locale** raggruppano i rispettivi file. Se hai scaricato il modello in un altro profilo, scegli **Cambia profilo → Apri** accanto al suo nome. Per impostarlo come predefinito premi **Usa all’avvio**. Se manca il profilo, tienilo chiuso e scegli **Cerca profili esistenti → Cerca e registra**.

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
| **Chiavi API** | Scegli il fornitore, inserisci la chiave e leggi le condizioni. Per Azure OpenAI inserisci anche **Nome risorsa Azure** e **Nome del deployment**. Se accetti, premi **Verifica accesso** per Azure o **Carica modelli** per gli altri fornitori. Controlla il modello selezionato e premi **Usa nella chat**. Controlla i dati prima dell’invio. Il servizio può addebitare costi. |
| **Servizi locali** | In **Componenti → Motori**, **Installer scaricato** indica che hai l’EXE di Strata. Per installarlo, premi **Verifica e mostra installer** e apri il file. In Strata carica un modello e avvia il server. In EDEN inserisci porta e ID del modello, poi scegli **Prova collegamento → Invia prova → Usa nella chat**. |
| **Strumenti MCP** | Premi **Aggiungi server MCP**, inserisci nome e indirizzo di un server fidato già avviato. Scegli **Rivedi connessione → Connetti e leggi strumenti**. Abilita solo gli strumenti necessari. |

Se **Solo locale** blocca una connessione, apri **Impostazioni → Connessioni**. Disattivalo solo se vuoi consentire la rete. [Dettagli sulle connessioni](CONNECTIONS.md) · [MCP](MCP.md)

Per provare la chat, controlla il nome del modello in **Chat**, scrivi *Prepara una lista di tre cose da portare in viaggio* e premi **Invio**. Se appare un’anteprima, controlla il destinatario e premi **Conferma invio**.

### Parla invece di scrivere

- **Chat → Detta** aggiunge una frase alla bozza. Puoi correggerla prima di inviarla.
- **Chat → Chiamata** invia ogni frase automaticamente al GGUF locale o a Basalt gestito da EDEN. Parti da una bozza vuota, senza allegati. **Esc** termina la chiamata.

Se manca il riconoscimento vocale, scegli **Whisper Tiny · dettatura leggera**. Per la chiamata serve anche una voce di lettura. Per averli entrambi apri **Componenti → Ambienti → Dettatura e lettura → Configura audio**. Il tedesco usa una voce di Windows. Digita `/voce` per una prova senza registrare. [Configurazione e limiti della voce](VOICE-AND-VISION.it.md#configura-la-voce)

Per voci di Windows, lingue OCR, WebView2 o Visual C++ x64 vedi **Componenti → Necessari**. Le funzioni della lingua si gestiscono in Windows. Se manca WebView2 o Visual C++, chiudi EDEN e riapri il programma di installazione per autorizzare il download da Microsoft.

## Genera immagini e video

Apri **Studio creativo → Genera → Prima volta** e prepara ComfyUI e i pesi. In **Comando per il pacchetto Windows · GPU**, con una porta valida (1024–65535), puoi usare **Copia comando**. Esegui il comando in PowerShell dalla cartella `ComfyUI_windows_portable`, poi premi **Verifica ComfyUI**.

## Affida un compito

Apri **Home → Agenti → Profili**. Accanto a **Coordinatore** premi **Assegna → Inserisci esempio**. Modifica l’obiettivo e scegli uno dei due percorsi.

- Con un **GGUF** scegli il file in **Modello**. Premi **Salva bozza** per rimandare oppure **Avvia** e leggi la risposta in **Agenti → Lavori**. L’eventuale API della chat resta collegata.
- Con **Basalt** gestito da EDEN usa **Collega Basalt** se richiesto. Premi **Controlla la richiesta → Conferma e avvia**. Trovi il risultato in **Agenti → Profili → Risposte Basalt**.

Dall’incarico scegli **Apri Model Hub → Importa GGUF → Importa per gli agenti** per un file locale, oppure **Usa per gli agenti** dopo un download. L’incarico si riapre per la verifica. Se esci prima, tieni aperta la stessa chat e torna in **Agenti → Profili → Riprendi incarico**. [Agenti e squadre](AGENTS-GUIDE.md#il-tuo-primo-agente-locale)

### Quando serve NVIDIA NOCA?

Per un piano scritto o un desktop Linux temporaneo, controlla `/noca stato` in **Chat**. Digita `/noca setup` oppure apri **Componenti → NVIDIA NOCA** per verificare WSL2. Se Windows chiede un riavvio, salva il lavoro e riavvia quando vuoi. [Configurazione di NOCA in inglese](NOCA.md)

Per un piano scritto apri **Agenti → Profili → NVIDIA NOCA** e segui **Prossima azione** per collegare Basalt gestito da EDEN. In **Chat** scrivi `/noca piano Elenca tre controlli per una pagina di accesso`, poi premi **Esamina obiettivo → Genera un piano**. Decidi tu quali passaggi eseguire.

Per usare un desktop Linux seleziona **Prepara i desktop Linux** durante la configurazione e avvia NOCA quando richiesto. Digita `/noca schermi 2` per scegliere il desktop 2. Conferma **Avvia desktop 2**, poi premi **Mostra desktop 2**. La vista iniziale è in sola lettura. Premi **Attiva controllo** per interagire ed **Esc** per rilasciare il controllo. Gli agenti non vedono il desktop e non lo usano.

In Chat, `/noca schermi 2 avvia` e `/noca schermi 2 ferma` aprono la scheda di conferma per il solo desktop 2. Perdi i file temporanei quando fermi il desktop o NOCA, cambi progetto o chiudi EDEN. [Comandi e schermi NOCA](NOCA-CONTROLS.md#comandi-e-schermi-noca)

## Guarda uno schermo o passa a una finestra

In **Chat** digita `/noca pc` oppure `/schermi` per vedere la mappa dei monitor Windows senza acquisire immagini. Puoi lasciare NOCA spento. **Agenti → Live View** mostra lo stato dei lavori del progetto.

- Scegli un altro monitor e conferma **Sposta EDEN qui** per spostare solo EDEN.
- Per [affiancare due app](DESKTOP.md#organizza-le-app-di-windows) scegli il monitor e premi **Organizza finestre → Mostra app disponibili → Affianca due finestre**. Conferma l’app a sinistra, poi scegli e conferma quella a destra. Per una sola finestra usa **Massimizza**.
- Per vedere un’anteprima, nascondi i dati privati e premi **Scegli cosa mostrare**. Scegli una finestra o uno schermo nel selettore di Windows, anche se hai già selezionato un monitor sulla mappa. L’anteprima resta sul PC, senza audio. Gli agenti non ricevono il video.
- Per passare a un’app, scegli il monitor, premi **Mostra finestre** e conferma l’app in Windows. **Passa a un’app…** ferma l’anteprima e riapre la mappa.
- Premi **Interrompi** o **Esc** per chiudere l’anteprima. Se il selettore è ancora aperto, annulla anche lì.

Per una sola immagine scegli un’azione sotto **Usa un fotogramma** nell’anteprima o digita `/visione` per aprire un file. Windows legge il testo, Qwen3-VL risponde alle domande e OmniParser trova le icone. Copri i dati privati prima di confermare l’analisi. [Configura Visione locale](VOICE-AND-VISION.it.md#analizza-una-sola-immagine) · [Guida Schermi](DESKTOP.md#schermi-in-italiano)

## Pulisci la cronologia dei download

Apri **Download** e scorri fino a **Cronologia**, sotto **Coda download**. In fondo alla finestra puoi anche premere **Cronologia download** se compare. Se la lista è vuota il pulsante si chiama **Apri download**.

Se un download si interrompe, premi **Download da controllare** in fondo alla finestra o apri **Download → Mostra errori**. Controlla il motivo e premi **Riprova**. Per un trasferimento in pausa premi **Riprendi**. Se hai già il file completo, usa **Verifica copia locale** quando disponibile.

Scegli quali voci togliere dalla cronologia.

- Per una voce, premi **Rimuovi dalla cronologia**. Se resta un file parziale, premi **Nascondi dalla cronologia**. Ripeti la scelta per confermare.
- Per le sole voci visibili, cerca un nome o applica un filtro, poi premi **Rimuovi risultati** e conferma.
- Per l’intera lista, premi **Azzera filtri** se visibile, poi **Svuota cronologia** e conferma.

Quando pulisci la cronologia, file e modelli restano sul PC. I download in corso o in pausa rimangono in coda. Scegli **Elimina file parziale** solo se vuoi scartare la parte già scaricata. [Dettagli](DOWNLOADS.md#download-in-italiano)

Per liberare memoria, invia `/libera` in **Chat** e premi **Libera VRAM** o **Libera RAM** accanto al modello. Per liberare spazio sul disco, scegli **Model Hub → Installati → Elimina dal PC**. Prima di confermare, [controlla cosa blocca l’eliminazione](MODELS.md#liberare-memoria-o-eliminare-un-file).

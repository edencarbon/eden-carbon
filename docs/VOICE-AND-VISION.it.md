# Voce, visione e schermi in EDEN Carbon 0.5.17

[English](VOICE-AND-VISION.md) · [Primi passi](FIRST-STEPS.it.md) · [Chat e profili](CHAT-AND-PROFILES.it.md)

> [Anteprima pubblicata 0.5.16 per Windows x64 e SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16) · L’installer è senza firma digitale.

In **Chat** digita `/voce` per aprire **Voce locale**, `/visione` per un’immagine o `/noca pc` per Windows. Premi **Invio**. Aprire una pagina non avvia download, registrazioni o catture dello schermo. Per una conversazione a voce scegli **Chiamata** in Chat.

## Configura la voce

Apri **Chat → Detta** o **Chat → Chiamata** e controlla **Lingua della dettatura**. Se i comandi che ti servono sono disponibili, salta la configurazione. Per la chiamata servono sia il riconoscimento vocale sia una voce di lettura nella stessa lingua.

| Cosa ti serve | Cosa scegliere |
| --- | --- |
| Solo il riconoscimento vocale | **Whisper Tiny · dettatura leggera** apre **Whisper · CPU x64**. Premi **Scarica**, controlla i file e conferma. Se hai già una voce di lettura, puoi usare Tiny anche in chiamata. |
| Riconoscimento e voce di lettura | **Whisper Turbo e Kokoro · pacchetto completo** apre **Componenti → Ambienti → Dettatura e lettura**. Premi **Configura audio**, controlla licenze e spazio richiesto, poi **Scarica e configura**. Il pacchetto include Whisper Large v3 Turbo e Kokoro 82M. |
| Una voce di lettura tedesca | Aggiungi una voce tedesca nelle impostazioni vocali di Windows o cambia lingua. Kokoro legge in italiano, inglese, francese e spagnolo. |

Per Tiny scarichi circa 87 MB, per il pacchetto completo circa 963 MB. EDEN riutilizza i file verificati. Hai già i pacchetti originali? Usa **Importa cartella** nella scheda del componente. Quando hai tutti i file del pacchetto completo, premi **Configura audio → Verifica e installa**. Al termine torna in Chat. La configurazione lascia spento il microfono.

Se hai già Whisper Turbo funzionante, premi **Apri chat → Detta**. Whisper Tiny è facoltativo. Se manca il motore, scegli **Controlla il motore Whisper** per ripristinarlo. Se avevi scaricato i file in un altro profilo, scegli **Cambia profilo** prima di scaricarli di nuovo.

**Prova senza registrare.** Digita `/voce`. In **Dispositivi e lingua** scegli la stessa lingua per dettatura e lettura. Attiva **Riconoscimento audio locale** e **Lettura a voce alta**. Premi **Autorizza sessione → Prova senza microfono**. Confronta la frase di esempio con la trascrizione. La prova è silenziosa e funziona anche senza un modello di chat.

Se Turbo è sul PC e manca il motore condiviso, scegli **Controlla il motore Whisper**. Rivedi l’archivio del motore e conferma solo quel file. Se una verifica della voce fallisce, la scheda conserva l’avviso anche cambiando filtro. Se per ripristinare Python serve il suo archivio, EDEN mostra prima provenienza e dimensioni.

Se Windows ha interrotto l’app alla fine di un download ufficiale, apri **Componenti → Verifica pacchetti**. L’opzione compare per i pacchetti in pausa o in errore che puoi controllare, anche dopo averne cancellato la cronologia. Premi **Verifica copia locale** accanto al file. EDEN controlla la copia completa sul disco senza scaricare o installare nulla. I file parziali e la cronologia cancellata rimangono intatti. In modalità **Solo locale** puoi fare la stessa verifica dalla voce in **Download**.

**La lingua che vuoi non compare tra le voci di Windows?** In **Voce locale** scegli la lingua della dettatura anche se manca un motore adatto. Puoi controllare i componenti disponibili per quella lingua. EDEN mantiene la scelta anche se Windows ha solo voci in un’altra lingua.

**Verifica del pacchetto non riuscita?** Da Chat scegli **Verifica pacchetto voce** e poi **Verifica** in Componenti. Durante questa sessione EDEN esclude Whisper Turbo e Kokoro fino a un controllo riuscito. Whisper Tiny e i motori di Windows restano disponibili se funzionanti. La verifica non accende il microfono.

## Detta una bozza o parla con il modello

Per ascoltare una risposta della cronologia, premi l’altoparlante **Leggi risposta** sotto il messaggio. Controlla il testo, scegli lingua e voce e premi **Avvia la lettura**. Per i messaggi lunghi scegli la parte da leggere. Il microfono resta spento e la bozza rimane al suo posto. Premi **Interrompi**, poi **Riprendi** per riascoltare l’ultima frase iniziata oppure **Da capo** per ricominciare la parte corrente. Se chiudi il lettore con **Esc**, la posizione viene cancellata. La lettura riparte solo su richiesta.

**Chat → Detta → Avvia dettatura** registra una frase di massimo 30 secondi. Fai una pausa o premi **Termina e trascrivi**. Per scartare la frase in corso scegli **Annulla** o premi **Esc**. Puoi correggere la bozza prima di inviarla.

**Voce locale** permette anche di registrare tenendo premuto un pulsante. Digita `/voce` in chat, attiva **Riconoscimento audio locale** e premi **Autorizza sessione**.

- Per usare il mouse, tieni premuto il pulsante **Tieni premuto per parlare**. Da tastiera, raggiungilo con **Tab** e tieni premuto **Spazio** o **Invio**.
- Attendi **Microfono attivo**, parla e rilascia per trascrivere. Controlla la frase in **Testo da rivedere**.
- Per interrompere l’attività scegli **Ferma tutto** o premi **Esc**. **Revoca sessione** toglie l’autorizzazione e cancella il testo temporaneo del pannello.
- Se passi a un’altra finestra, la lettura si ferma anche quando EDEN resta visibile sul secondo schermo. Per riascoltare il testo, torna a **Voce locale** e premi **Leggi testo**.

**Chat → Chiamata** invia ogni frase trascritta in automatico dopo che avvii la chiamata.

1. Nella finestra principale scegli un GGUF locale o Basalt gestito da EDEN. Se richiesto, premi **Scegli un modello locale** o **Apri Model Hub**. Se appare **Vedi i consigliati**, controlla il [profilo attivo](CHAT-AND-PROFILES.it.md) prima di scaricare. Se hai scollegato Basalt, conferma il nome del modello che vuoi usare in chat o premi **Torna a Basalt** se disponibile.
2. Attendi la fine delle richieste in corso. Parti da una bozza vuota, senza allegati. Verifica modello, lingua e **Voce di lettura**, poi premi **Consenti e avvia la chiamata**. La chiamata usa i dispositivi audio predefiniti di Windows.
3. Attendi **Microfono attivo** e parla per un massimo di 30 secondi. Puoi concludere prima con **Fine frase**. Per scartare la frase, premi **Spegni microfono** durante la registrazione o **Scarta frase e silenzia** durante la trascrizione.
4. Dopo l’invio, **Tieni spento il microfono** permette di ascoltare la risposta senza riaprire il microfono. Altrimenti EDEN torna in ascolto a fine lettura.
5. Per interrompere la risposta a voce scegli **Interrompi e parla** e attendi **Microfono attivo**. Se hai silenziato il microfono, **Interrompi lettura** lo lascia spento. Premi **Riattiva microfono** quando vuoi riprendere.
6. Premi **Termina chiamata** o **Esc**. La chiamata termina anche se esci dalla chat, cambi finestra o dispositivo audio. Dura al massimo 20 minuti.

Mentre EDEN prepara una risposta vocale, i controlli del modello e del contesto in Chat sono temporaneamente disattivati. Puoi sempre terminare la chiamata. Se sei a schermo intero, il primo **Esc** termina la voce e mantiene la finestra a schermo intero.

Prima di chiamare e nel lettore delle risposte trovi **Velocità e volume**. EDEN ricorda voce, velocità e volume per il profilo e la lingua scelti fino alla chiusura dell’app. **Mostra i sottotitoli per questa chiamata** visualizza la frase pronunciata e si disattiva a fine chiamata.

Quando un sottotitolo supera lo spazio disponibile, raggiungilo con **Tab** e usa le frecce per scorrere il testo. Con **Fine** vai all’ultima riga.

Nella chiamata e nel pannello Voce, EDEN legge le etichette visibili dei link e salta i blocchi di codice nelle risposte del modello. Se il testo è lungo, la lettura termina con un avviso. La risposta completa rimane nella chat. Per riascoltarla, apri il lettore del messaggio e scegli la parte da leggere.

GGUF usa il contesto della chat. Basalt riceve solo l’ultima frase. EDEN conserva il testo in Chat e scarta l’audio.

Per risposte a voce più brevi o più lunghe, modifica il limite di risposta in **Chat** prima della chiamata. Con Basalt puoi scegliere il contesto per richiesta e il limite di risposta per la sola connessione attiva. Salva un preset per riutilizzarli in futuro. Quando scolleghi Basalt ritrovi i limiti del GGUF. Entrambi usano il budget di token residuo della chat.

**Token insufficienti?** Prova una nuova chat. Apri **Impostazioni → Chat e risposte → Impostazioni avanzate**, riduci il **Limite risposta** e premi **Applica**.

## Analizza una sola immagine

In **Chat** premi **Allega file** (+), scegli un’azione e premi **Apri immagine**. Ritaglia l’immagine o copri i dettagli sensibili prima di proseguire. L’immagine resta fuori dalla conversazione.

| Azione | Passaggio successivo |
| --- | --- |
| **Leggi il testo da un’immagine** | Scegli **Lingua del testo**, spunta la casella e premi **Leggi testo sul PC**. Windows estrae il testo con il riconoscimento ottico (OCR). Seleziona le righe utili. |
| **Descrivi l’immagine** | Puoi fare una domanda a Qwen3-VL sull’immagine. Spunta la casella e premi **Rivedi analisi → Analizza una volta**. |
| **Rileva icone e indicatori** | OmniParser individua i comandi in una singola immagine. Spunta la casella e premi **Rivedi analisi → Analizza una volta**. Selezionare un risultato lo evidenzia nell’anteprima senza fare clic nell’app. |

In una chat locale libera, premi **Rivedi bozza** e controlla testo e destinazione. Per l’OCR spunta la casella per confermare di aver rimosso i dati sensibili. Per i risultati dei modelli completa il passaggio entro due minuti. Il cambio di chat o una nuova analisi annullano l’autorizzazione. **Aggiungi alla bozza** salva il testo senza inviarlo.

**Manca un’opzione?** Scegli **Configura Visione locale** in Chat oppure apri **Componenti → Visione locale**. **Controlla i file locali** funziona senza rete e non acquisisce immagini.

- Qwen3-VL 4B richiede il GGUF e il file per le immagini `mmproj` della stessa revisione. OmniParser V2 richiede il rilevatore ONNX e un motore separato.
- **Qwen risponde in chat ma manca in Visione?** Se un download si è interrotto o hai reimportato lo stesso GGUF scaricato con EDEN, cerca **Chat locale · Da verificare** in **Model Hub → Installati**. Seleziona Qwen e premi **Controlla i file locali**. Se appare **Verifica e recupera**, conferma il controllo. EDEN può completare la registrazione della copia ufficiale sul disco mantenendo le chat e la cronologia già pulita. Poi ricontrolla il file per le immagini in **Visione locale**.
- Per i nuovi file premi **Rivedi download**, leggi le licenze, spunta il consenso e premi **Scarica**. Ricontrolla i file dopo il trasferimento o se il riepilogo scade. Per OmniParser, se compare **Apri OmniVision-2 in Componenti**, premilo e conferma lì la configurazione.
- Per un file rimosso scegli [Ripristina in Visione locale](DESKTOP.md#ripristinare-un-file-di-visione). Se mancano entrambi i file di Qwen, recupera prima il GGUF. Al termine riapri `/visione` e premi **Verifica i componenti di visione**.
- Se manca una lingua OCR, installa la funzione OCR per quella lingua in Windows e premi **Rileva lingue OCR** in EDEN.

## Scegli uno schermo

**Windows** · Digita `/noca pc` o `/noca windows`. In **Schermi** scegli **Principale** o un altro monitor. Puoi lasciare NOCA spento.

- **Organizza finestre → Mostra app disponibili** elenca i nomi delle app. Premi **Massimizza** per una finestra o **Affianca due finestre** per due app diverse sullo stesso monitor. Conferma l’app a sinistra in Windows. Entro un minuto premi **Scegli la seconda finestra**, autorizza un nuovo elenco e conferma separatamente l’app a destra. [Organizza le app di Windows](DESKTOP.md#organizza-le-app-di-windows)
- Per un’anteprima in sola lettura premi **Scegli cosa mostrare** e seleziona la finestra o lo schermo in Windows. **Esc** ferma l’anteprima.

**Desktop Linux temporanei** · [Configura NVIDIA NOCA](NOCA-CONTROLS.md#usa-un-desktop-linux-temporaneo) in **Componenti → NVIDIA NOCA**. Controlla WSL2. Se Windows chiede un riavvio, salva il lavoro e riavvia quando vuoi. Seleziona **Prepara i desktop Linux** durante la configurazione e avvia NOCA quando richiesto. Per il controllo manuale lascia disattivata l’opzione **Includi l’agente NVIDIA**.

Digita `/noca schermi 2` per scegliere uno degli otto desktop Linux. Se richiesto, premi **Prepara i desktop** e controlla il download. Conferma **Avvia desktop 2** e premi **Mostra desktop 2**. La vista iniziale è in sola lettura. **Attiva controllo** consente di usare mouse e tastiera al suo interno. **Esc** rilascia il controllo. Gli agenti non possono usare il desktop. Fermarlo o chiudere EDEN elimina i suoi file temporanei.

## Lavora senza rete e libera spazio

Con i file installati, **Impostazioni → Connessioni → Solo locale** permette di usare voce, chiamate locali, analisi di immagini e controlli Windows. Download, servizi cloud e avvio di NOCA richiedono una connessione.

- **Voce mancante.** In **Componenti → Ambienti → Dettatura e lettura**, **Installazione parziale** indica che puoi usare le voci rimaste. Premi **Ripristina file audio**, controlla i file mancanti e conferma. Per Tiny apri **Whisper · CPU x64**.
- **Motore vocale danneggiato.** Se disponibile, scegli **Ripara il motore vocale → Ripristina il file mancante**. Se richiesto, usa prima **Importa cartella** per l’archivio indicato. Se la verifica fallisce, premi **Apri cartella** e conserva una copia prima di spostare i file. Premi **Aggiorna** per ricontrollare.
- **Memoria.** Digita `/libera` per scegliere quale modello togliere dalla memoria. Il file rimane sul disco.
- **Spazio su disco.** In **Model Hub → Installati** premi **Elimina dal PC** se disponibile e conferma nome e dimensioni. Le chat restano salvate. Verifica i **File audio di supporto** prima di eliminare un file condiviso da Whisper Tiny e Turbo.
- In **Download → Cronologia** puoi [rimuovere una voce dalla cronologia](DOWNLOADS.md#download-in-italiano) e conservare il file.

# Dall’obiettivo al piano

[English](COORDINATOR.md) · [Modelli locali](MODELS.md#modelli-locali) · [Automazioni](AUTOMATIONS.md#dalla-riunione-al-piano-di-lavoro)

Scegli **Coordina** dalla **Home**, in **Agenti** o accanto al campo vuoto della **Chat**. Il **Coordinatore** suggerisce come procedere direttamente sul PC. Puoi esaminare la proposta anche senza un modello. Nessun lavoro parte in automatico.

Hai già iniziato un messaggio? Apri **Strumenti** accanto al campo del messaggio e scegli **Chat → Coordina** per lavorare su una copia del testo. Allegati e riferimenti rimangono in chat. Puoi anche premere **Ctrl+K** e digitare `/coordina` seguito dall’obiettivo.

## Parla con EDEN

In **Chat** lascia il compito su **Chat** e scrivi una richiesta alla volta. Prova con **Mostrami i modelli**, **Apri le impostazioni**, **Avvia NOCA** o **Genera un’immagine di un lago alpino**. Puoi anche dettare la frase, rileggerla e premere **Invio**.

Se riconosce l’azione, EDEN la mostra sopra il messaggio. Funziona anche senza un modello caricato. Se vuoi discutere della frase, scegli **Invia come testo** prima di premere **Invio**. Per avviare NOCA controlla lo stato e scegli **Sì, avvia** oppure **No**. Se l’installazione è incompleta, EDEN mostra prima i componenti mancanti. Per un’immagine o un video puoi rivedere la bozza prima di avviare la generazione.

Per le altre richieste, i modelli compatibili possono proporre uno strumento da un elenco predefinito. Solo una risposta completa nella chat corrente può offrire pulsanti attivi. EDEN controlla la destinazione, mostra lo stato locale e gestisce le conferme. Il modello non può indicare programmi, indirizzi o credenziali da utilizzare. Le proposte dipendono dal modello. Controlla sempre lo stato mostrato dall’app per sapere se il lavoro è riuscito.

Apri **Strumenti** accanto al campo del messaggio. Nella scheda **Chat** puoi disattivare **Azioni di EDEN nella chat** per questa finestra. La guida per il modello è esclusa con allegati, contesti molto piccoli, messaggi lunghi, compiti diversi da Chat e chiamate vocali continue. Se usi un server manuale o un’API cloud, puoi leggere nell’anteprima la guida esatta quando viene inclusa. Occupa una parte del contesto e può incidere sui costi delle API.

## Prova con un report sulle vendite

In **Chat** scrivi questo comando e premi **Invio**.

```text
/coordina Analizza questi dati e scrivi un report di due frasi. Gli ordini sono passati da 80 ad aprile a 100 a maggio. Indica l’aumento in ordini e in percentuale rispetto ad aprile.
```

1. In **Scegli come procedere** seleziona **Piano in sequenza con GGUF**. Controlla i tre passaggi. A02 confronta i dati, A05 verifica le cifre e A06 scrive il report. **Chiedi un piano ad A01** apre un incarico separato per un solo agente.
2. Premi **Modifica il piano**. In **Automazioni** puoi correggere i compiti. Per eseguirli seleziona un modello GGUF installato e verifica che la coda sia attiva. Ogni agente riceve l’obiettivo e il proprio compito. Solo il primo riceve l’eventuale **Nota di partenza**. I successivi ricevono il risultato precedente.
3. Premi **Rivedi il piano**. Controlla modello, budget di token e istruzioni. Se approvi i passaggi e la condivisione dei risultati, spunta la casella e premi **Avvia una volta**. Verifica il risultato in **Esecuzioni recenti**. L’aumento atteso è di **20 ordini (25%)**.

## Prepara un’attività NOCA

- Scegli **Piano NOCA → Rivedi piano NOCA**. L’obiettivo si apre in una scheda modificabile della Chat. Puoi controllare i requisiti locali prima di chiedere un’anteprima. Dopo la configurazione usa **Torna al piano NOCA**. Evita di inserire credenziali nell’obiettivo.
- Scegli **Schermi virtuali NOCA → Apri gli schermi** per vedere lo stato degli otto desktop. Aprire la griglia lascia i desktop spenti se erano fermi. La visualizzazione in diretta e l’invio dei comandi si attivano separatamente dal singolo desktop. Vedi i [controlli di NOCA](NOCA-CONTROLS.md).

## Riparti da un risultato

Scegli **Apri come bozza** sotto una risposta completa in **Chat**, un risultato testuale di un agente locale in **Agenti → Lavori** o un passaggio completato in **Automazioni → Cronologia e risultati → Esecuzioni recenti**.

Seleziona **Coordinatore**, modifica il testo e aggiungi la prossima richiesta. Per esempio, chiedi una didascalia per un grafico. Spunta **Ho verificato il testo e la destinazione della bozza.** Poi premi **Apri nel Coordinatore**. Passa solo il testo rivisto. La pagina di partenza resta aperta e nessun messaggio viene inviato.

L’**Obiettivo** è una bozza temporanea di questa chat. Se ne esiste già una, scegli **Riprendi la bozza** o **Usa il nuovo testo**. Cambiando chat o progetto la bozza si cancella. Espandi **Attività del progetto** per controllare i lavori esistenti. Premi **Aggiorna** per vedere i progressi della squadra Basalt.

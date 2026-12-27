# Squadre locali

[English](TEAMS.md) · [Dati e riservatezza](../PRIVACY.md)

Apri **Agenti → Squadra** per gli incarichi che dipendono l’uno dall’altro. Scegli quale avviare, controlla il testo e decidi quali risultati passare agli altri agenti. Per una sola risposta parti da [Agenti → Profili](AGENTS-GUIDE.md#il-tuo-primo-agente-locale). Entrambe le opzioni funzionano anche senza NVIDIA NOCA.

In **Piano di lavoro** scegli un GGUF per il progetto. Il servizio della chat rimane collegato. Puoi salvare il piano anche prima di scegliere un modello. Premi **Nuova squadra** per creare il piano. **Nuovo lavoro** apre un incarico separato.

## Prima prova

1. Scrivi un obiettivo, per esempio «Prepara un itinerario a piedi di due ore usando i tempi della mia nota». Il piano iniziale propone una ricerca, una verifica e un coordinatore che riassume i contributi.
2. Seleziona un incarico nell'albero. Cambia il profilo e descrivi la sua responsabilità. **Aggiungi collaboratore** inserisce un incarico sotto quello selezionato. Due incarichi possono usare lo stesso profilo. I numeri nell'albero distinguono gli incarichi.
3. Apri **Dipendenze**. In modalità Avanzata questa sezione è già aperta. **Risponde a** definisce il coordinatore. **Attendi il completamento di** stabilisce quali lavori devono finire. Il coordinatore può quindi aspettare gli altri per redigere la sintesi. Le scelte che formerebbero un ciclo sono escluse o disattivate.
4. Seleziona **Salva piano**. Il salvataggio conserva la bozza senza avviare l'inferenza. Prima di cambiare scheda salva anche le modifiche successive.
5. Seleziona l'incarico pronto. Per allegare una nota del progetto, sceglila nel campo facoltativo. Controlla in **Anteprima incarico** il progetto, il modello locale, i permessi, le istruzioni e il testo completo. **Conferma e avvia** mette in coda questo solo incarico.
6. Dopo il completamento apri l'incarico di verifica. Espandi ogni risultato che vuoi leggere, poi usa **Includi questo risultato** per i contributi utili. Puoi anche lasciare tutte le caselle vuote. Ripeti l'anteprima e la conferma per la verifica e per la sintesi.
7. Nel lavoro completato usa **Salva report** per preparare una nota. Verifica il testo prima di salvarla. Le note usate come fonti rimangono inalterate.

## Impostare un budget di squadra

Quando crei una squadra, il campo **Budget di squadra in token** parte dal valore del progetto. Puoi cambiarlo prima di salvare. Il totale comprende le domande e le risposte di tutti gli incarichi, inclusi i nuovi tentativi. Ogni incarico conserva anche il proprio limite.

Apri il riepilogo per distinguere i token misurati dal modello, quelli prenotati dai lavori in coda o in corso e quelli trattenuti in caso di conteggio incompleto o incoerente. Per esempio, con un budget di 900 token, 603 misurati e 167 trattenuti, ne restano 130.

Prima di generare, il motore conta il testo completo e controlla che ci sia spazio anche per la risposta massima. Se mancano token, attendi la fine di un altro lavoro oppure scegli **Aumenta budget** e salva. Per riavviare un incarico in pausa scegli **Riprendi**. Per ridurre il limite a lavori avviati, crea una copia. Le squadre esistenti senza budget condiviso conservano i limiti per incarico. Se hanno già eseguito lavori, creane una copia per iniziare un conteggio nuovo.

## Controllo e riservatezza

- **Pausa**, **Riprendi** e **Interrompi** agiscono sulla voce selezionata della coda. La ripresa rigenera la risposta dalla richiesta salvata. Restano validi il limite nativo di tre tentativi e l'arresto globale dalla barra o con **Ctrl+Maiusc+X**. Il registro del lavoro riporta gli eventi del servizio.
- Le attività seguono la coda locale seriale. Il completamento di una dipendenza sblocca la revisione del passo successivo. Solo la tua conferma avvia un altro lavoro. Un risultato parziale, annullato o in errore non è condivisibile.
- Il piano memorizza incarichi e relazioni. La coda conserva una copia del testo autorizzato, inclusi gli eventuali risultati o il contenuto della nota selezionata. Una nuova revisione della nota o dei dati prima dell'avvio richiede un'altra anteprima se cambia il testo. Dopo l'avvio, modificare o escludere la nota lascia intatta la copia già autorizzata.
- La squadra usa il modello locale del profilo oppure quello del progetto. Ogni incarico resta testuale. Nessun accesso a servizi esterni, shell, strumenti, fotocamera o desktop. Se manca un modello, sceglilo esplicitamente. Per un profilo personalizzato con modello assente, modifica il profilo o assegna un altro agente.
- **Modifica** permette di riassegnare incarichi ancora liberi. Con il primo avvio si bloccano l'obiettivo e gli incarichi già assegnati. Se un lavoro viene annullato, modifica le dipendenze in attesa oppure prepara una nuova copia. **Crea copia** conserva le istruzioni e scarta ogni collegamento a lavori precedenti. Il ripristino da backup conserva il piano senza riprodurre le esecuzioni.

## Limiti e verifiche previste

Questa modalità è manuale. Un profilo non crea subagenti autonomamente. L'albero, i collegamenti numerati e il registro descrivono i lavori. Gli incarichi vengono eseguiti uno alla volta. La cronologia resta organizzata per incarico. Per evitare richieste troppo grandi, il servizio limita il documento a 512.000 byte e il testo in coda a 256.000 byte. Il contesto del modello può imporre un limite inferiore.

Per verificare l'integrazione usare un progetto temporaneo con dati sintetici e inferenza locale autorizzata.

| Prova | Risultato atteso |
|---|---|
| Salvare e riaprire un piano, passare da Essenziale ad Avanzata | Stesso albero e stesse dipendenze, zero lavori avviati |
| Aggiungere un subagente, spostarlo e tentare due cicli, gerarchico e di dipendenza | Rifiuto dei cicli, salvataggio degli spostamenti validi |
| Selezionare una nota e modificarla dopo l'anteprima | Conferma respinta se il contenuto è cambiato |
| Avviare due incarichi indipendenti e uno dipendente | Coda seriale, terzo bloccato fino al completamento, nessun invio automatico |
| Condividere un solo risultato tra due disponibili | Solo il testo selezionato compare in anteprima. Le scelte si azzerano cambiando incarico |
| Ripetere l'avvio, interrompere, riaprire e riprendere | Una voce per incarico, tentativi e stati nativi, nessun avvio all'apertura |
| Cambiare progetto, provare un modello assente, ripristinare il backup | Nessuno scambio tra progetti, nessun download implicito, piano ripristinato senza lavori |
| Provare larghezze ridotte, zoom, entrambe le modalità e cinque lingue | Campi e stato leggibili, navigazione da tastiera, conferma e arresto raggiungibili |

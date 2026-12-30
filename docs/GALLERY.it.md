# Terra · EDEN Carbon in 10 schermate

[EDEN Carbon](../README.it.md) · [English](GALLERY.md) · [Primi passi](FIRST-STEPS.it.md) · [Versione 0.5.17](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.17)

[Chat locale](#chat-locale) · [Model Hub](#model-hub) · [Contesto](#contesto) · [Arena](#arena) · [Flussi](#flussi) · [Studio](#studio)

**Terra** è un progetto fotografico di esempio. Si parte da una domanda su un faro al tramonto e si arriva alla locandina della mostra. Le schermate mostrano l’interfaccia della 0.5.17 con il colore Lime. Conversazioni, stato dei modelli, tempi e conteggi dei token sono dimostrativi.

## Chat locale

**01 / Ora blu.** Il sole tramonta alle 19:35. Il fotografo vuole raccontare un faro in tre scatti prima che faccia buio. La chat organizza gli orari in una tabella e mostra i secondi di ragionamento accanto alla risposta. La domanda sulla nebbia è ancora in bozza.

![Piano per tre scatti nell’ora blu con elenco delle chat, tempo di ragionamento e bozza](gallery/chat-it.png)

**02 / Time-lapse.** Quante foto servono per un video di 15 secondi a 24 fotogrammi al secondo? La funzione Python calcola l’intervallo tra gli scatti per una ripresa di mezz’ora. Con **Copia codice** puoi riusarla nel tuo progetto.

![Risposta con una funzione Python che calcola 360 foto a intervalli di cinque secondi](gallery/code-it.png)

[Chat, profili e memoria](CHAT-AND-PROFILES.it.md) · [Torna alla galleria](#terra--eden-carbon-in-10-schermate)

## Model Hub

**03 / Home.** Apri una nuova conversazione in Terra. Il selettore mostra il GGUF scelto. Subito sotto, il pulsante di Basalt indica i token di contesto per il prossimo avvio.

![Home con l’onda lime, il progetto Terra e l’avvio di Basalt a 100.000 token](gallery/home-it.png)

**04 / File locali.** Per lavorare su una fotografia, filtra la libreria per trovare i modelli con visione. Selezionane uno per leggere la dimensione, aprire una chat o verificare il file.

![Model Hub con quattro voci locali e un modello con visione selezionato](gallery/hub-it.png)

[Primo modello](FIRST-STEPS.it.md) · [Voce e visione](VOICE-AND-VISION.it.md)

## Contesto

**05 / Prima del caricamento.** Premi **Carica** per riusare le impostazioni dell’ultimo avvio riuscito di Basalt. Apri la freccia per cambiare i token e il livello di ragionamento. Qui il fotografo sceglie **128K** e controlla la stima di memoria prima di procedere.

![Menu Carica aperto con 128K token all’avvio e ragionamento alto](gallery/picker-it.png)

**06 / Dopo il caricamento.** La finestra da 128K contiene **131.072 token**. Con 4.096 riservati alla risposta, ne rimangono fino a 126.976 per testo e cronologia. **1.048.576** è il massimo del modello in questo esempio. La finestra che puoi caricare dipende dal tuo hardware.

![Parametri del progetto con contesto caricato, massimo del modello e spazio per la risposta](gallery/parameters-it.png)

[Impostazioni dell’assistente locale](local-assistant.it.md) · [Novità della 0.5.17](../CHANGELOG.md#versione-0517)

## Arena

**07 / Confronto alla cieca.** Due modelli ricevono la stessa richiesta per scrivere l’apertura di una guida al cielo notturno. Vota le due proposte, poi scopri chi ha scritto ciascuna risposta.

![Model Arena con due risposte anonime valutate quattro e cinque stelle](gallery/arena-it.png)

[Confronti e backup](../README.it.md#confronti-e-backup)

## Flussi

**08 / Ricerca con fonti.** In Studio nodi l’agente di ricerca può consultare le note selezionate e usare uno strumento di ricerca. Prima del resoconto Markdown ci sono un controllo delle fonti e una pausa per la revisione umana.

![Otto nodi collegati con l’agente di ricerca selezionato e le sue impostazioni sulla destra](gallery/flows-it.png)

[Crea un flusso di lavoro](AUTOMATIONS.md#dalla-riunione-al-piano-di-lavoro)

## Studio

**09 / Sequenza fotografica.** Su Canvas le note sul luogo e sulla luce convergono sull’idea centrale. I due rami a destra descrivono l’ordine degli scatti e la stampa.

![Cinque schede collegate su Canvas per organizzare una serie di fotografie notturne](gallery/canvas-it.png)

**10 / Locandina della mostra.** La copertina di *Terra · Dopo il buio* ha un globo lime su fondo scuro. Il titolo ha un livello di testo dedicato, così puoi cambiarlo senza ridisegnare il globo.

![Studio creativo con la locandina di Terra, un elenco di 50 livelli e i comandi del testo](gallery/studio-it.png)

[Studio creativo](../README.it.md#studio-creativo) · [Torna alla galleria](#terra--eden-carbon-in-10-schermate) · [EDEN Carbon](../README.it.md)

# Chat, profili e modelli locali

[English](CHAT-AND-PROFILES.md) · [Primi passi](FIRST-STEPS.it.md)

## Dove sono i miei modelli?

Se Glimmer manca in **Model Hub → Installati**, controlla il profilo prima di scaricarlo di nuovo. Ogni profilo ha i suoi modelli, le sue chat e i suoi progetti.

1. Premi **Apri profilo personale** se disponibile, oppure **Cambia profilo → Apri** accanto al profilo desiderato. Se manca, assicurati che sia chiuso e scegli **Cerca profili esistenti → Cerca e registra**.
2. Controlla **Installati** nella sua finestra. Con **Cambia profilo → Usa all’avvio** imposti il profilo per il prossimo avvio dall’icona EDEN Carbon o dall’eseguibile. I collegamenti personali aprono sempre il proprio profilo.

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

**Disco** — Se il modello è in uso, libera prima la memoria. In **Model Hub → Installati** seleziona il file, controlla nome e dimensioni, poi conferma **Elimina dal PC**. Elimini solo la copia di EDEN. Le chat e gli originali importati restano disponibili. Svuotare la cronologia dei download conserva i file.

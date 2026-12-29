![EDEN Carbon. La tua IA sul tuo PC.](docs/art/eden-carbon-it.svg)

**[Compila per Windows](docs/BUILD.md)** · [Cronologia delle versioni](CHANGELOG.md#cronologia-delle-versioni) · [English](README.md) · [Licenza](LICENSE)

[Primi passi](docs/FIRST-STEPS.it.md) · [Guida ai comandi](docs/HUD.md#italiano) · [Chat, profili e memoria](docs/CHAT-AND-PROFILES.it.md) · [Voce e visione](docs/VOICE-AND-VISION.it.md) · [Primo progetto](docs/START.it.md) · [Domande frequenti](docs/FAQ.md) · [Contribuire](CONTRIBUTING.md) · [Sicurezza](SECURITY.md) · [Privacy](PRIVACY.md)

EDEN Carbon riunisce modelli, agenti e strumenti per i progetti su Windows. Puoi [trasformare una nota in un piano di lavoro](docs/AUTOMATIONS.md#dalla-riunione-al-piano-di-lavoro), chattare in locale, collegare un’API o generare immagini e brevi video con ComfyUI.

> **[Scarica l’anteprima 0.5.16 per Windows x64](https://github.com/edencarbon/eden-carbon/releases/download/v0.5.16/EDEN-Carbon-Setup-0.5.16-x64.exe)** · [Novità e SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16)
>
> **Installer di prova senza firma digitale.** Windows potrebbe mostrare un avviso. [Verifica il file prima di eseguirlo](docs/FAQ.md#verifica-del-download) e fai una copia dei progetti. I modelli si scaricano separatamente dopo averne controllato le licenze.

[Novità della 0.5.16](CHANGELOG.md#versione-0516) · [Comandi e scorciatoie](docs/HUD.md#italiano) · [Primi passi](docs/FIRST-STEPS.it.md)

## Prima chat

1. Dopo l’installazione cerca **EDEN Carbon** in Start. Al primo avvio la lingua iniziale è l’inglese. Scegli la bandiera con il nome della lingua. Sono disponibili inglese, italiano, spagnolo, francese e tedesco. Alcune viste avanzate e alcuni errori sono ancora in italiano.
2. In **Model Hub** importa un GGUF che puoi usare. Puoi anche cercare nel catalogo pubblico, controllare autore, file, licenza, dimensioni e compatibilità e confermare il download. I modelli non sono inclusi.
3. Seleziona un modello locale e invia un messaggio. Per interrompere la risposta usa il pulsante nella chat. **Ctrl+Maiusc+X** arresta i lavori attivi. Per riprendere usa il comando dedicato.
4. Salva una risposta come nota e aprila in **Biblioteca**. Puoi correggere il testo, cercarlo e collegarlo con `[[Titolo nota]]`. Ogni progetto mantiene le proprie conversazioni, note e impostazioni.

**Ctrl+K** cerca comandi, chat, progetti e modelli nel profilo in uso. Seleziona un modello per aprire i dettagli senza avviarlo. **Ctrl+,** apre le impostazioni. Usa **Ctrl e rotellina**, **Ctrl++** e **Ctrl+−** per cambiare lo zoom, **Ctrl+0** per ripristinarlo. Puoi trascinare i bordi o usare i controlli in alto. **F11** attiva o disattiva lo schermo intero ed **Esc** permette di uscirne dopo aver chiuso eventuali finestre di dialogo. Al primo avvio puoi scegliere fra 12 temi, compreso quello che segue Windows. Per cambiare tema o mettere in pausa l’onda della Home, apri **Impostazioni → Generali → Aspetto**. **F1** apre l’aiuto anche durante la configurazione iniziale.

## Apri gli strumenti dalla chat

Scegli il compito **Chat** e scrivi una sola richiesta senza allegati o riferimenti. EDEN riconosce le frasi più comuni in italiano, inglese, spagnolo, francese e tedesco. Prima di premere **Invio** controlla se compare **Azione locale**.

| Prova a scrivere | Cosa succede dopo Invio |
| --- | --- |
| «Mostrami i modelli» | Si apre **Model Hub → Installati** anche se non hai selezionato un modello. |
| «Avvia NOCA» | Si aprono i controlli locali. Se NOCA è pronto, scegli **Sì, avvia** oppure **No**. Se manca la configurazione puoi prima esaminare cosa installare. |
| «Apri gli schermi NOCA» | Si apre l’elenco dei desktop virtuali. Decidi separatamente cosa avviare, vedere o controllare. |

EDEN interpreta queste frasi sul PC. Se volevi rivolgere la frase al modello, scegli **Invia come testo** prima di premere Invio.

Per altre domande su EDEN il modello può suggerire uno dei [41 strumenti integrati](src/assistant/actions.json). Controlla la proposta prima di accettarla. Il modello può sbagliare strumento o rispondere solo con del testo. Restano valide le normali verifiche e conferme.

Con il campo del messaggio vuoto, apri **Strumenti della chat → Azioni di EDEN nella chat** per disattivare la funzione nella finestra corrente. Se usi un servizio collegato, [controlla l’anteprima](PRIVACY.md#sintesi-in-italiano). Quando è inclusa, la guida agli strumenti occupa spazio nel contesto e può aumentare il costo dell’API.

## Motori e componenti

- Il pacchetto di prova include llama.cpp per CPU e il modulo Vulkan. Il caricamento dipende da RAM, memoria video, driver e compatibilità. Inizia con un modello testuale piccolo e un contesto breve.
- In **Motori e GPU** misura le prestazioni sul tuo PC. Mantieni modello, contesto e richiesta uguali tra le prove. Il consiglio vale per il carico misurato. CUDA è facoltativo e richiede hardware e driver adatti.
- Da **Impostazioni → Motori e componenti** puoi spegnere **Monitoraggio GPU**. Restano visibili i dati di CPU e memoria. Il rilevamento dei motori e i benchmark possono ancora interrogare la scheda.
- In **Chat** digita `/componenti` per aprire **[Componenti](docs/DOWNLOADS.md#download-in-italiano)**. Cerca lo strumento e apri **Dettagli** per controllare fonte, dimensioni e licenza. Usa **Scarica e configura** per gli strumenti compatibili oppure **Importa cartella** se hai già i file. Per Basalt scegli **Gestito da EDEN** o **Solo ZIP**. Strata usa il proprio installer per Windows.
- Con l’**[assistente locale](docs/local-assistant.it.md)** puoi caricare un modello Basalt verificato all’apertura di un progetto, confrontare più ruoli e fare domande su una foto o un breve video. La visione locale può anche descrivere un’area o trovare i controlli dell’interfaccia.
- In **Connessioni** puoi verificare un servizio locale compatibile come Basalt, Strata o Ollama. La presenza nel catalogo non garantisce il supporto di un formato. Per la chat online puoi scegliere Anthropic, OpenAI, Google Gemini, OpenRouter o Azure OpenAI. Il riepilogo ti mostra il testo prima di inviarlo. Il salvataggio della chiave in Windows è facoltativo. [Guida](docs/START.it.md#prova-un-altro-strumento)
- **Connessioni → Utilizzo API** mostra le richieste per servizio e modello nel progetto attivo. Separa i token comunicati dal fornitore dalle stime e segnala i conteggi mancanti. Funziona anche in modalità Solo locale. Per gli importi effettivi controlla il tuo account presso il fornitore.
- In **Chat** digita [`/noca aiuto`](docs/NOCA-CONTROLS.md#comandi-e-schermi-noca) oppure `/noca help` e premi **Invio**. Scegli un esempio, modificalo e premi di nuovo **Invio** per aprire i controlli. Prova `/noca stato` per verificare la sessione. Per avviare un servizio o chiedere un piano serve un altro passaggio.
- L’integrazione sperimentale con **[NVIDIA NOCA](docs/NOCA.md)** può proporre un piano con un modello Basalt gestito da EDEN. Decidi tu quali passaggi eseguire. La configurazione richiede WSL2, una distribuzione Linux dedicata, Docker, OpenShell e accesso a Internet. In **Componenti → NVIDIA NOCA** puoi scegliere separatamente i desktop Linux e l’agente NVIDIA. Entrambe le opzioni sono inizialmente disattivate. Gli agenti non vedono né controllano i desktop Windows o Linux.

## Da una bozza al report

| Obiettivo | Dove andare | Cosa puoi controllare |
| --- | --- | --- |
| Trasformare un obiettivo in un piano | [Coordina](docs/COORDINATOR.it.md) | Scrivi `/coordina` seguito dall’obiettivo. Rivedi i passaggi o scegli un agente. Ritrovi i risultati in **Attività del progetto**. |
| Ritrovare un modello scaricato | [Model Hub → Installati](docs/MODELS.md#modelli-locali) | Verifica il profilo e premi **Controlla i file locali**. Per un file completo ancora da registrare scegli **Verifica e recupera**. |
| Cancellare le voci dei download | [Download → Cronologia](docs/DOWNLOADS.md#download-in-italiano) | Rimuovi una voce, filtra i risultati o scegli **Svuota cronologia**. I file e i modelli restano sul PC. |
| Chiedere una risposta a un agente | [Agenti → Profili](docs/AGENTS-GUIDE.md#il-tuo-primo-agente-locale) | Controlla il modello, premi **Assegna** accanto a un ruolo e descrivi il risultato che vuoi ottenere. |
| Confrontare più risposte alla stessa domanda | [Agenti → Squadra parallela](docs/local-assistant.it.md#confronta-più-ruoli) | Controlla le istruzioni di ogni ruolo. Tutti usano lo stesso modello Basalt e rispondono separatamente. |
| Lavorare su più monitor | [Schermi](docs/DESKTOP.md#schermi-in-italiano) | Con `/noca pc` scegli lo schermo, passa a un’app o affianca due finestre. Conferma ogni operazione. |
| Usare un desktop Linux temporaneo | [Comandi e schermi NOCA](docs/NOCA-CONTROLS.md#comandi-e-schermi-noca) | In Chat scrivi `/noca schermi 2`. Avvio, visualizzazione e controllo si scelgono separatamente. Perdi i file temporanei quando fermi il desktop o NOCA oppure chiudi EDEN. Ferma i desktop prima di cambiare progetto. |
| Parlare con un modello locale | [Chat → Detta o Chiamata](docs/VOICE-AND-VISION.it.md) | Detta una bozza modificabile o ascolta le risposte durante una chiamata con GGUF locale o Basalt gestito da EDEN. |
| Descrivere un’immagine o trovare icone | [Chat → +](docs/VOICE-AND-VISION.it.md) | Rivedi un’immagine sul PC. Puoi aggiungere la descrizione o l’elenco dei rilevamenti a una bozza. |
| Estrarre testo da una schermata | [Assistente desktop](docs/DESKTOP.md) | Ritaglia e oscura i dati privati prima della lettura OCR. Seleziona le righe per la bozza. |
| Trovare una fonte | Ricerca web | Controlla la richiesta prima dell’invio. Scegli una fonte e salvala con il report. |
| Ripetere una procedura | Studio nodi | Collega nota, modello e destinazione. Verifica il grafo e leggi l’anteprima. |
| Suddividere il lavoro tra più agenti | [Agenti → Squadra](docs/DELEGATION.md) | Assegna i profili locali, scegli quali risultati condividere e conferma un incarico alla volta. |
| Riutilizzare istruzioni o collegare uno strumento | [Plugin e skill](docs/EXTENSIONS.md) | Importa un pacchetto dichiarativo, scrivi una skill o collega un server MCP. Controlla i permessi del progetto e ogni richiesta. |
| Inviare una domanda dal telefono | [EDEN Remote](docs/REMOTE.md) | La funzione sperimentale parte disattivata. Richiede rete privata e certificato HTTPS attendibile. Abbina il telefono e approva dal PC la domanda e la risposta separatamente. |

Puoi provare un plugin con [Unique lines](docs/extensions/unique-lines.json) e una breve lista. Le squadre locali funzionano anche senza NVIDIA NOCA.

## Confronti e backup

**Altro → Model Arena** confronta modelli locali, configurazioni dello stesso modello o servizi scelti esplicitamente. Controlla il testo comune prima di inviarlo. Ogni risposta viene generata separatamente. La modalità cieca nasconde i nomi nella vista di confronto fino a quando scegli di rivelarli. I voti e le risposte rimangono nel progetto. Puoi esportare richiesta, risposte, impostazioni e misure disponibili. I valori della memoria sono rilevati sull’intero PC.

**Altro → Backup** crea uno ZIP in chiaro con i progetti scelti e il manifest dei modelli. Occorre selezionare ogni GGUF da includere. EDEN verifica i dati e ripristina una copia offline separata, conservando il progetto esistente. Le chiavi di sessione e le connessioni sono escluse. Verifica eventuali dati personali nei testi e negli allegati. Conserva anche copie indipendenti di sorgenti, pacchetti scaricati e ambienti esterni.

## Dati e manutenzione

**Altro → Archiviazione** misura le dimensioni dei file di questo profilo EDEN. **Controlla duplicati** confronta gli allegati tramite SHA-256 senza cancellarli. Seleziona i pacchetti nella cache, verifica il riepilogo e conferma la rimozione. Il launcher controlla di nuovo i file e conserva componenti installati, download parziali, modelli e documenti. Per riparare i componenti potrebbe servire un nuovo download. Il calcolo esclude WSL e i backup esterni.

Il profilo standard usa `%LOCALAPPDATA%\local.eden.carbon\Dati`. Ogni profilo personale usa `%LOCALAPPDATA%\local.eden.carbon\Profili\<id>\Dati`. Con **Usa all’avvio** scegli quale aprire. I dati restano nella cartella originale.

Per una copia manuale di tutti i profili, chiudi ogni finestra di EDEN, attendi la chiusura dell’app e copia in un luogo sicuro l’intera cartella `%LOCALAPPDATA%\local.eden.carbon`, compresi i file nascosti. Conserva separatamente i file esterni, i modelli spostati su altri dischi e gli ambienti aggiuntivi. Lo ZIP dei progetti contiene solo i dati dei progetti selezionati. EDEN non cifra il database. Prima di collegare un servizio leggi la [guida a dati e rete](PRIVACY.md).

In **Impostazioni → Aggiornamenti** controlla le release pubblicate su GitHub. Se lo abiliti, il controllo all’avvio avviene al massimo una volta al giorno. La modalità offline lo blocca. L’avviso non installa programmi. Le modifiche ai sorgenti compaiono nell’app installata dopo una nuova compilazione e installazione. Dopo il primo controllo che restituisce il codice SHA-256, usa **Verifica il Setup scaricato** per confrontare la tua copia.

Per riparare chiudi EDEN e rilancia il setup nella stessa cartella. Per rimuovere l’app usa **Impostazioni → App** di Windows. Dati, modelli, componenti separati e distribuzione WSL vengono conservati.

## Sviluppo

Consulta le [istruzioni di compilazione](docs/BUILD.md) e le [licenze dei componenti](THIRD_PARTY_NOTICES.md). Sono ancora da completare le prove su Windows pulito, altri computer, servizi esterni e API a pagamento. Quando segnali un problema ometti chiavi, percorsi personali, conversazioni e file dei modelli.

Il codice originale di EDEN Carbon usa la [licenza MIT](LICENSE). I servizi, i modelli e i componenti esterni hanno condizioni proprie. EDEN Carbon è un progetto indipendente.

## Interfaccia e progetti

La finestra occupa tutta la larghezza anche riducendo lo zoom. In modalità Avanzata, **Download** mostra la velocità in tempo reale. Barre e linea riportano solo gli intervalli completi. La scala verticale è non lineare e resta fissa finché sono visibili le misure precedenti.

Fai clic destro sulla cartella oppure usa **Elimina spazio** accanto al nome. Dal **Cestino spazi** puoi ripristinare insieme i progetti attivi, quelli archiviati e quelli già nel cestino. Per eliminare tutto definitivamente digita il nome esatto mostrato. Prima concludi i lavori attivi. EDEN conserva i modelli condivisi, i backup e i file modificati manualmente.

Scegli **Essenziale** per la Home guidata, la chat e la scelta rapida dei modelli. Con **Avanzata** vedi parametri, grafici delle risorse, misure delle risposte e strumenti per gli agenti. Il selettore in alto cambia l’interfaccia mantenendo il modello, la conversazione, il progetto e le autorizzazioni. Puoi scegliere la modalità anche al primo avvio e nelle Impostazioni.

Apri **Spazi**, seleziona uno spazio e usa i pulsanti accanto al nome del progetto. **Archivia** lo nasconde dagli elenchi attivi. **Rimuovi progetto** lo sposta nel cestino dello spazio. **Ripristina** lo rende di nuovo disponibile. Per la cancellazione definitiva occorre scrivere il nome esatto. EDEN elimina i dati gestiti, le copie Markdown e gli allegati del progetto. Conserva file modificati o estranei, modelli condivisi e backup. File in uso o una procedura interrotta possono lasciare copie sul disco. La cancellazione non effettua una bonifica del disco. Concludi o interrompi i lavori attivi prima di archiviare o rimuovere.

Per salvare una copia su un altro disco apri **Altro → Backup**. Seleziona i progetti e, se necessario, i modelli gestiti. Conserva l’archivio in un luogo privato perché non è cifrato. EDEN verifica i dati e crea una copia separata offline al ripristino.

## Scambio con la Biblioteca

Apri **Biblioteca → Cartelle** per controllare una cartella Markdown o un vault Obsidian. Dopo la conferma EDEN verifica di nuovo i file e li copia in un progetto separato. Gli originali rimangono invariati. Il resoconto indica nomi adattati, collegamenti da controllare ed elementi esclusi. Puoi usare **Annulla importazione** subito oppure spostare la copia nel cestino in seguito. Controlla i contenuti prima di condividerli o di allegarli a una richiesta.

**Esporta cartella** crea una nuova cartella con le note Markdown attive, i file JSON Canvas e tutti gli allegati supportati. La copia è leggibile senza password. I nomi e i percorsi relativi vengono adattati. Plugin, script, cartelle nascoste, vecchie versioni, chat e impostazioni restano esclusi. Per un ripristino offline usa **Backup**. Controlla a mano i link con sintassi Markdown complessa.

Apri **Canvas** dalla Biblioteca per creare gruppi, collegare schede e inserire riferimenti alle note dello stesso progetto. Puoi annullare, ripetere e ripristinare versioni dalla barra degli strumenti. L’esportazione del singolo Canvas contiene i riferimenti, quella della cartella include anche le note corrispondenti.

## Studio creativo

Apri **Altro → Studio creativo** o cerca con Ctrl+K. Lavora su una copia e salva una versione prima di cambiare progetto.

- **Immagini** importa PNG, JPEG e WebP. Combina livelli, testo, disegno, maschere e regolazioni. Esporta nel formato originale o in altre dimensioni. Le immagini vengono convertite in sRGB e i metadati originali vengono rimossi.
- **Video e audio** richiede il componente FFmpeg verificato. Importa una clip, scegli i segmenti, regola velocità e suono ed esporta una copia MP4, WebM, GIF o WAV. Puoi salvare i sottotitoli SRT o WebVTT a parte. Conserva il file originale per ricollegarlo alla riapertura.
- **Genera** crea immagini e brevi video senza audio con [ComfyUI sul tuo PC](docs/GENERATION.md). Apri **Prima volta** per preparare il programma e i pesi. Puoi avviare da EDEN una copia portatile affidabile o collegare un servizio già in esecuzione. Controlla ogni richiesta prima di inviarla, poi salva il risultato o aprilo nell’editor. L’integrazione è sperimentale. Restano da verificare entrambe le procedure con i modelli completi.
- **3D** permette di comporre oggetti, modificare materiali, animare pose e importare modelli compatibili con le risorse incorporate. Esporta GLB, OBJ, STL, PNG, sequenze di PNG in ZIP o WebM muto quando disponibile. Alcune funzioni richiedono WebGL. I formati OBJ e STL conservano la geometria con limiti per materiali o animazioni.

Trascina un punto libero dell’intestazione per spostare la finestra. I pulsanti della finestra sono integrati nella stessa riga. Trovi guida offline, privacy e attribuzioni in **Impostazioni → Informazioni e licenze**.

# EDEN Carbon 0.5.17 · Guida rapida / Quick reference

[Italiano](#italiano) · [English](#english)

## Italiano

> [Anteprima pubblicata 0.5.16 per Windows x64 e SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16) · L’installer è senza firma digitale.

### Regola il modello

**Scegli modello → Carica** riprende le ultime impostazioni di avvio riuscite del file Basalt. Premi la freccia accanto al pulsante per scegliere il contesto in token e il ragionamento. Con **Esc** annulli la modifica. Cambiare la finestra caricata richiede di liberare il modello e avviarlo con i nuovi parametri.

Apri **Parametri** in alto a destra sulla Home. In **Informazioni sul modello** trovi la precisione, la taglia indicata dal nome e i dati disponibili sul contesto. Per cambiare il numero di parametri devi scegliere un altro modello.

Se il **Contesto** salvato supera il limite del modello selezionato, EDEN mostra il valore salvato e il massimo disponibile. Scegli un valore entro il limite prima di applicare le modifiche.

Puoi scegliere un preset, impostare il contesto, il limite della risposta e la temperatura. Se Basalt è collegato, puoi anche scegliere il livello di ragionamento supportato dal modello. **Applica** conferma le modifiche. Chiudendo la finestra senza applicarle mantieni i valori precedenti.

### Trova un controllo

Premi **Ctrl+K** o apri **Strumenti → Cerca strumenti**. Scrivi una voce della prima colonna senza `/`. Seleziona **Impostazioni** con **↑ ↓** e premi **Invio**. EDEN porta il cursore sul controllo mantenendo il valore attuale.

| Cerca | Cosa puoi fare |
|---|---|
| Tema | Esplora i 12 temi con le frecce. Applica con **Invio** o **Spazio**. |
| Colore in evidenza | Scegli fra 16 opzioni. **Del tema** recupera il colore originale. |
| Sfondo EDEN | Scegli **Interattivo** per l’onda di puntini, **Statico** per il logo fermo o **Spento** per il solo colore del tema. |
| Onda della Home | Metti in pausa o riprendi solo l’onda, lasciando invariate le animazioni dei menu. |
| Modalità interfaccia | **Essenziale** riduce i comandi sotto le risposte. **Avanzata** mostra i dati delle risposte locali e permette di delegare attività agli agenti. |
| Zoom interfaccia | Regola la scala. **Ctrl+0** torna al 100%. |
| Densità | Scegli **Normale** o **Compatta**. |
| Animazioni | **Come Windows** è la scelta predefinita. Con **Attive** vedi gli effetti in EDEN anche se Windows riduce il movimento. Con **Disattivate** i puntini restano fermi e menu e schede si aprono senza transizioni. |
| Area iniziale | Scegli la sezione da aprire all’avvio. |
| Lingua | Seleziona la lingua dell’interfaccia. |

**Ctrl+,** apre **Impostazioni**. In **Generali → Aspetto** puoi regolare **Animazioni** e **Sfondo EDEN** separatamente, senza modificare Windows. Per attivare l’onda scegli lo sfondo **Interattivo** e attiva le animazioni. Al passaggio del mouse i puntini si allontanano, poi tornano a formare il logo.

In **Impostazioni → Generali → Aspetto → Onda della Home** scegli **Metti in pausa l’onda** o **Riprendi l’onda**. Per arrivarci direttamente premi **Ctrl+K** e cerca `onda`. EDEN ricorda la scelta per il profilo e la applica alla Home e all’anteprima.

**Ripristina aspetto** annulla la pausa e riporta tema, colore, densità, zoom, animazioni e sfondo ai valori iniziali. Riapre barra ed elenco chat quando c’è spazio e nasconde i dettagli in entrambe le modalità.

### Navigazione e chat

- **Ctrl+K**, **Filtra le chat** e **Cronologia** trovano i titoli anche con parole in ordine diverso e senza accenti. Cerca `citta viaggio` per trovare “Viaggio in città”.
- **Copia codice** copia solo il blocco scelto nella risposta, con i rientri e le interruzioni di riga.
- Nel pannello **Conversazione**, **Inizio** e **Fine** portano in cima e in fondo ai messaggi caricati. Se scorri indietro mentre EDEN scrive, premi **Segui risposta** per tornare al testo in arrivo.
- **Ctrl+Maiusc+B** riduce o espande la barra. Da 1110 px la barra parte aperta. EDEN ricorda la scelta per profilo anche alla riapertura. Nelle finestre più strette o con la chat espansa, la stessa scorciatoia apre o chiude il menu temporaneo.
- **Ctrl+F** apre **Trova nella chat**. Puoi selezionare prima una frase. **F3** e **Maiusc+F3** scorrono i risultati. **Esc** chiude la ricerca e lascia proseguire la risposta.
- In **Chat**, **Ctrl+Maiusc+F** espande la conversazione o ripristina la vista. Con la chat espansa usa **Opzioni della chat (⋯) → Scegli modello**. **Mostra elenco chat** e **Nascondi elenco chat** regolano separatamente l’elenco del progetto.
- **F1** spiega il controllo o il comando selezionato. **Esc** chiude la ricerca. **F11** attiva o disattiva lo schermo intero.

**Modello.** In **Chat**, premi **Scegli modello** o il nome attuale. In **Sul PC** scegli una voce **GGUF · Chat locale**. Se appare la conferma, **Usa nella chat** scollega il servizio indicato. Se il modello manca, controlla il profilo e scegli **Apri Model Hub**. Selezionando un modello nei risultati di **Ctrl+K** apri la sua scheda in **Installati**.

### Ritrova il tuo lavoro

- **Chat espansa.** Apri **Opzioni della chat (⋯) → Cronologia**. **Bozze** filtra le chat con messaggi o allegati non inviati. Se due titoli sono identici, confronta posizione e data. Per vedere tutto, disattiva **Bozze** e cancella il testo della ricerca.
- **Model Hub.** Cerca il nome in **Installati**. In **Preferiti** e **Consigliati** puoi aprire una copia presente sul PC anche quando trovi il catalogo con lo stesso nome. Se manca un file, scegli **Controlla i file locali** e verifica il profilo attivo.
- **Download.** Filtra la cronologia per **Download parziali**. Se hai rimosso la voce, apri **File parziali da recuperare** nella coda. La rimozione dalla cronologia lascia i file sul PC. **Elimina file parziale** chiede conferma prima di cancellare la copia incompleta.
- **Spazi e Biblioteca.** Scegli **Mostra il progetto attivo** per tornare alla selezione di partenza. Se la nota aperta è fuori dal filtro, usa **Mostra in elenco** o **Mostra in archivio** per ritrovarla senza ricaricarla.

### Elimina o nascondi

- **Chat.** Cerca `elimina chat` con **Ctrl+K** e apri **Cronologia**. Premi il cestino accanto al titolo oppure, nella chat aperta, **Opzioni della chat (⋯) → Elimina chat**. Controlla titolo, progetto e ultima modifica prima di confermare. Messaggi e bozza vengono eliminati definitivamente. Note, file, registro delle attività e backup restano disponibili. Se appare **Apri chat**, segui la richiesta in corso e riprova al termine.
- **Agenti → Profili.** Per un agente personalizzato scegli **Elimina**, verifica nome e progetto e conferma con **Elimina agente**. EDEN elimina il profilo e le versioni e conserva lavori e risposte. Se l’agente è in uso, scegli il pulsante proposto fra **Apri lavori**, **Apri i piani salvati** e **Apri la squadra**. Per un agente integrato usa **Nascondi**. Per ripristinarlo scegli **Mostra nascosti → Mostra in elenco**.

## English

> [Published 0.5.16 Windows x64 preview and SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16) · The installer is unsigned.

### Adjust the model

**Choose a model → Load** reuses the last successful startup settings for the Basalt file. Select the arrow beside it to choose the context in tokens and the reasoning level. **Esc** cancels the edit. To change the loaded window, free the model and start it again with the new settings.

Open **Parameters** at the top right of Home. **Model information** shows the precision, nominal size from the model name and available context details. Choose another model to change the parameter count.

If the saved **Context** exceeds the selected model’s limit, EDEN shows the saved value and the available maximum. Choose a value within the limit before applying changes.

Choose a preset or adjust the context window, response limit and temperature. Once Basalt is connected, you can also select a thinking effort level supported by the model. **Apply** confirms your changes. Closing the window without applying them keeps the previous values.

### Find a control

Press **Ctrl+K** or open **Tools → Search tools**. Type an entry from the first column without a leading `/`. Select **Settings** with **↑ ↓** and press **Enter**. EDEN focuses the control and keeps its current value.

| Search for | What you can do |
|---|---|
| Theme | Browse 12 themes with the arrow keys. Press **Enter** or **Space** to apply one. |
| Accent color | Choose from 16 options. **Theme** restores the original accent. |
| EDEN background | Choose **Interactive** for a wave of dots, **Still** for a stationary logo or **Off** for the theme color alone. |
| Home wave | Pause or resume just the wave, keeping menu animations as you set them. |
| Interface mode | **Essential** shows fewer controls below replies. **Advanced** adds local response metrics and lets you delegate tasks to agents. |
| Interface zoom | Adjust the scale. **Ctrl+0** returns to 100%. |
| Density | Choose **Normal** or **Compact**. |
| Animations | **Use Windows setting** follows the system by default. **Enabled** enables effects in EDEN even when Windows reduces motion. **Disabled** stops the dots and disables brief transitions on menus and tabs. |
| Start page | Choose which section opens at startup. |
| Language | Select the interface language. |

**Ctrl+,** opens **Settings**. Under **General → Appearance**, adjust **Animations** and **EDEN background** separately without changing Windows settings. To enable the wave, select **Interactive** and turn on animations. Move the pointer over the logo to push the dots away. They return when the pointer leaves.

Under **Settings → General → Appearance → Home wave**, choose **Pause wave** or **Resume wave**. To jump there, press **Ctrl+K** and search for `Home wave`. EDEN remembers your choice for this profile and applies it to Home and the preview.

**Reset appearance** clears the pause and restores the default theme, accent, density, zoom, animations and background. It reopens the sidebar and chat list when there is room and hides chat details in both modes.

### Navigation and chat

- **Ctrl+K**, **Filter chats** and **History** find titles even with words in a different order and accents left out. Search for `cafe budget` to find “Budget for the café”.
- **Copy code** copies just the selected block in a reply, keeping the indentation and line breaks.
- With the **Conversation** pane focused, **Home** and **End** take you to the top and bottom of the loaded messages. If you scroll back while EDEN is writing, choose **Follow reply** to return to the incoming text.
- **Ctrl+Shift+B** collapses or expands the sidebar. At 1,110 px and wider it starts expanded. EDEN remembers your choice per profile when you reopen the app. In narrower windows or when chat is expanded, the same shortcut opens or closes the temporary menu.
- **Ctrl+F** opens **Find in chat**. You can select a phrase first. Use **F3** and **Shift+F3** to move through matches. **Esc** closes Find and lets the reply continue.
- In **Chat**, **Ctrl+Shift+F** expands the conversation or restores the previous view. In expanded chat, choose **Chat options (⋯) → Choose a model**. **Show chat list** and **Hide chat list** control the project’s chat list separately.
- **F1** explains the selected control or command. **Esc** closes search. **F11** toggles full screen.

**Model.** In **Chat**, click **Choose a model** or the current model name. Under **On this PC**, select a **GGUF · Local chat** entry. If prompted, **Use in chat** disconnects the service shown. If the model is missing, check your profile and select **Open Model Hub**. Selecting a model result in **Ctrl+K** opens its entry in **Installed**.

### Find your work

- **Expanded chat.** Choose **Chat options (⋯) → History**. **Drafts** narrows the list to chats with unsent messages or attachments. For identical titles, compare the position and date. To show every conversation, turn off **Drafts** and clear the search box.
- **Model Hub.** Search **Installed** by name. In **Favorites** and **Recommended**, you can open a file on your PC even when a catalog result has the same name. If a file is missing, choose **Check local files** and check the active profile.
- **Downloads.** Filter history by **Partial downloads**. If you removed an entry, open **Unfinished files** in the queue. Clearing history keeps files on your PC. **Delete partial file** asks before removing an incomplete copy.
- **Spaces and Library.** Choose **Show active project** to get back to the original selection. If your open note falls outside a filter, choose **Show in list** or **Show in archive** to find it without reloading it.

### Delete or hide

- **Chat.** Press **Ctrl+K**, search for `delete chat` and open **History**. Click the trash icon next to a title or use **Chat options (⋯) → Delete chat** in the open chat. Check the title, project and last edit before confirming. Messages and the draft are permanently deleted. Notes, files, activity records and backups are kept. If **Open chat** appears, use it to follow the current request and try again when it finishes.
- **Agents → Profiles.** For a custom agent, select **Delete**, check the name and project, then confirm with **Delete agent**. EDEN removes the profile and all its versions and keeps jobs and replies. If the agent is in use, follow the suggested link to **Open jobs**, **Open saved plans** or **Open team**. For a built-in agent, use **Hide**. To bring it back, choose **Show hidden agents → Show in list**.

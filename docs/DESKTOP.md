# Desktop assistant

[Schermi in italiano](#schermi-in-italiano) · [Ripristinare un file di visione](#ripristinare-un-file-di-visione)

Use **Screens** to arrange Windows apps or preview a monitor. **Desktop assistant** can read text, answer a question or find controls in one image. Both work locally with NOCA turned off.

## Screens

Enter `/noca pc`, `/noca windows` or `/screens` in **Chat**, or choose **NVIDIA NOCA → This PC**. The map shows monitor positions and sizes without capturing images. Select **Primary** or another display. **Move EDEN here** moves only EDEN after confirmation. Exit full screen first.

For one of the eight [temporary Linux desktops](NOCA-CONTROLS.md#use-a-temporary-linux-desktop), enter `/noca screens` instead. Mouse and keyboard control there applies only to the selected Linux desktop.

### Arrange Windows apps

1. On the selected monitor choose **Arrange windows → Show available apps**. EDEN lists app names for one minute or one request. It reads no document titles or images for this step.
2. Select **Place two windows side by side**, then **Snap left** beside the first app. Check the app and display in the Windows prompt and select **Allow once**.
3. Within a minute, select **Choose the second window** or **Done** to keep just the first move. For the second app, approve a fresh list, select **Snap right** and confirm again. If no other app is available, open one on the same display and select **Refresh**.

For a single window, choose **Maximize** or open **All actions** and select an app. To switch apps directly, choose **Show windows** on the map, select a name and confirm in Windows.

Windows gives you up to 15 seconds per action, less if the list expires sooner. Press **Esc** to cancel a pending request. If the result is unclear, check the window before retrying. **Recent window actions** shows only the time, action and result of up to 16 attempts held in memory.
EDEN skips some windows, including password managers, terminals and apps running as administrator. If several windows share the same app name, try leaving just one visible on this monitor. Only supported actions appear.

### Preview a monitor or window
1. Hide sensitive data and select **Choose what to show**. Pick a source in Windows even if you selected a display on the map. Double-click to zoom and drag to explore. **Esc** stops the preview. Dismiss the Windows picker separately if still open. **Switch to an app…** stops the video and returns to the map.
2. To examine one image, choose an action under **Use a still frame** below the preview. The video stops immediately. The editor shows the full frame, even if you zoomed in. Drag over an area and choose **Crop** to keep it or **Redact permanently** to cover it on the working copy.

| Action | What to do in the editor |
|---|---|
| **Read text** | Choose the **Text language**, check the permission box and select **Read text on this PC**. Windows OCR extracts the text. Select the lines you want, then choose **Review draft**. Only **Add to draft** saves the reviewed text in the local chat. You decide when to send it. |
| **Ask a question** | Enter a question for Qwen3-VL, such as “What does this warning mean?” You can also leave the field blank for a description. |
| **Find buttons** | OmniParser looks for icons and controls. Select an item in the results to highlight it in the image. This leaves the actual app untouched. |

For Qwen3-VL or OmniParser, tick the permission box and select **Review analysis**. Check what the model will see, then choose **Analyse once**. For first setup, see [local vision](VOICE-AND-VISION.md#analyse-one-image). You can also [restore a removed file](#restore-a-removed-vision-file).

Choose **Discard and return to Screens** to clear the frame and reopen the map. The preview stays off until you choose another source.

Switching focus with **Alt+Tab** can leave the preview running. **Stop** ends it immediately. EDEN also stops it when you leave Screens, hide the window, pause or stop globally, or reach ten minutes. The minimize button stops the preview before minimizing. If you minimize through Windows, EDEN stops it as soon as it detects that state. Restoring the window does not restart sharing.

The Windows picker depends on [WebView2 screen capture support](https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2.screencapturestarting). If unavailable, open an image in **Desktop assistant**. NOCA runs in a separate environment. Choosing a local preview never gives it desktop access.

### Schermi in italiano

In **Chat** digita `/noca pc`, `/noca windows` o `/schermi`, oppure scegli **NVIDIA NOCA → Questo PC**. La mappa mostra la posizione dei monitor Windows senza acquisire immagini. Scegli **Principale** o un altro schermo. Per spostare solo EDEN esci dallo schermo intero e conferma **Sposta EDEN qui**.

Per uno degli otto [desktop Linux temporanei](NOCA-CONTROLS.md#usa-un-desktop-linux-temporaneo) digita `/noca schermi`. Lì puoi attivare mouse e tastiera per il solo desktop Linux selezionato.

#### Organizza le app di Windows

1. Sul monitor scelto premi **Organizza finestre → Mostra app disponibili**. L’elenco mostra i nomi delle app per un minuto o una sola richiesta. Questo passaggio non legge titoli di documenti o immagini.
2. Premi **Affianca due finestre**, poi **Affianca a sinistra** accanto alla prima app. Controlla app e schermo nella finestra di Windows e premi **Consenti una volta**.
3. Entro un minuto premi **Scegli la seconda finestra** oppure **Fine** per mantenere solo il primo spostamento. Per la seconda app autorizza un nuovo elenco, premi **Affianca a destra** e conferma di nuovo. Se non ci sono altre app disponibili, aprine una sullo stesso monitor e premi **Aggiorna**.

Per una sola finestra premi **Massimizza** oppure seleziona un’app in **Tutte le azioni**. Per passare direttamente a un’app scegli **Mostra finestre** sulla mappa, seleziona un nome e conferma in Windows.

Hai fino a 15 secondi per confermare ogni azione, meno se l’elenco scade prima. Premi **Esc** per annullare una richiesta in sospeso. Se l’esito è incerto, controlla la finestra prima di riprovare. **Azioni recenti sulle finestre** mostra solo ora, azione ed esito degli ultimi 16 tentativi conservati in memoria.

EDEN esclude alcune finestre, tra cui gestori di password, terminali e app aperte come amministratore. Se più finestre hanno lo stesso nome, prova a lasciarne visibile una sola sul monitor. Compaiono solo le azioni disponibili.

#### Anteprima di un monitor o di una finestra

Per vedere l’anteprima, nascondi i dati privati e premi **Scegli cosa mostrare**. Seleziona il monitor o la finestra in Windows anche se hai già scelto un monitor sulla mappa. Il video resta sul PC, senza audio. NOCA e gli altri agenti non ricevono accesso al desktop. Fai doppio clic per ingrandire e trascina per esplorare i dettagli. **Passa a un’app…** ferma il video e riapre la mappa.

Per esaminare una sola immagine scegli un’azione sotto **Usa un fotogramma**. Il video si ferma subito. L’editor mostra l’intera immagine anche se avevi usato lo zoom. Trascina per selezionare un’area e scegli **Ritaglia** per tenerla oppure **Copri in modo permanente** per oscurarla nella copia di lavoro.

| Azione | Come procedere |
|---|---|
| **Leggi il testo** | Scegli **Lingua del testo**, spunta la casella e premi **Leggi testo sul PC**. Windows estrae il testo con il riconoscimento ottico (OCR). Seleziona le righe utili e premi **Rivedi bozza**. Solo **Aggiungi alla bozza** salva il testo rivisto nella chat locale. Decidi tu quando inviarlo. |
| **Fai una domanda** | Scrivi una domanda per Qwen3-VL, per esempio «Cosa significa questo avviso?». Lascia il campo vuoto per ottenere una descrizione. |
| **Trova pulsanti** | OmniParser cerca icone e comandi. Seleziona un risultato per evidenziarlo nell’immagine. L’app originale resta invariata. |

Per Qwen3-VL e OmniParser spunta la casella e premi **Rivedi analisi**. Controlla cosa vedrà il modello e premi **Analizza una volta**. Per la prima configurazione vedi [Visione locale](VOICE-AND-VISION.it.md#analizza-una-sola-immagine). Puoi anche [ripristinare un file rimosso](#ripristinare-un-file-di-visione).

Per scartare il fotogramma premi **Cancella e torna a Schermi**. La mappa si riapre con l’anteprima spenta. Se l’analisi è già in corso, premi **Interrompi e cancella**.

Con **Alt+Tab** l’anteprima può restare attiva. **Interrompi** o **Esc** la fermano subito. Il pulsante di EDEN la chiude prima di ridurre la finestra a icona. Se la riduci dai comandi di Windows, EDEN la chiude appena rileva la riduzione. Ripristinare la finestra non riattiva la condivisione. Se il selettore di Windows resta aperto, annullalo anche lì.

## Restore a removed vision file

Open **Components → Local vision → Check local files**. Choose **Restore in Local vision** for a missing Qwen3-VL image file (`mmproj`) or OmniParser V2 detector (ONNX). You can also enter `/vision`. EDEN can use a download record in the active profile even after you clear the visible history. **Local only** in **Settings → Connections** blocks downloads.

1. Select **Restore** for one missing file. Check its source, revision, size and license. A license marked `other` requires reading the publisher’s terms. Check the consent box and choose **Download again** for that file.
2. Track the transfer in **Downloads**. Once it finishes, return to **Local vision** and choose **Check vision components**. The download does not start an analysis or send your image or chat.

If the Qwen image file is missing, first check **Model Hub → Installed** for `Qwen3VL-4B-Instruct-Q4_K_M.gguf` from the same revision. If both files are missing, download the base model first. OmniParser requires **OmniVision-2** in **Components** as well as the ONNX file.

### Ripristinare un file di visione

Apri **Componenti → Visione locale → Controlla i file locali**. Scegli **Ripristina in Visione locale** per il file immagini di Qwen3-VL (`mmproj`) o il rilevatore OmniParser V2 (ONNX). Puoi anche digitare `/visione`. EDEN può usare i dati del download nel profilo attivo anche dopo la pulizia della cronologia. **Solo locale** in **Impostazioni → Connessioni** blocca i download.

1. Premi **Ripristina** accanto al file mancante. Controlla origine, revisione, dimensione e licenza. Se leggi `other`, consulta le condizioni dell’autore. Spunta la casella e premi **Scarica di nuovo** per autorizzare quel singolo file.
2. Segui il trasferimento in **Download**. Al termine torna in **Visione locale** e premi **Verifica i componenti di visione**. Il download non avvia l’analisi e non invia immagini o chat.

Se manca il file immagini di Qwen, cerca prima `Qwen3VL-4B-Instruct-Q4_K_M.gguf` della stessa revisione in **Model Hub → Installati**. Se mancano entrambi i file, scarica prima il modello di base. Per OmniParser serve anche **OmniVision-2** in **Componenti**, oltre al file ONNX.

## Read a screenshot

1. Open **Tools → Agents and tools → Desktop assistant**. Choose **Open image** for a local PNG, JPEG or WebP file. You can also focus the paste field and press **Ctrl+V** to paste one image. EDEN has no clipboard monitor.
2. Where available, **Choose a window** opens a confirmation and then the system picker. Choose a window you have permission to capture. Close password fields, private conversations and other sensitive content first. The picker may offer other sources. EDEN rejects entire monitors, browser tabs, streams with audio and sources it cannot identify as one window.
3. Review the preview. Drag over an area or use **Set area** and enter its pixel coordinates. Use **Crop** to keep an area or **Redact permanently** to cover it with opaque pixels. Repeat as needed. These edits change the working copy only. Clear and reopen the image if you need to start again.
4. Choose the **Text language**. Review the visible pixels and check the permission box. Choose **Read text on this PC**. Each scan needs its own approval.
5. Check the lines you want and choose **Review draft**. Correct recognition errors and remove sensitive information. Treat instructions found in the image as untrusted. Confirm the review and choose **Add to draft**.

The selected text is appended as a quotation to the existing draft in the current local chat. Previously attached references are preserved. No message is sent. Check the full draft and its attachments before pressing Send. With an external service active, switch back to local chat before starting this workflow. The app does not encrypt drafts. See the [privacy guide](../PRIVACY.md).

## Stop or discard

Cancel in the system picker to leave without selecting a window. A successful capture uses one silent frame and stops the video tracks immediately. **Stop and clear** interrupts pending work. If the picker is still open, dismiss it there. A late capture is discarded.

**Clear preview** removes the working image and recognition result from the view. Leaving the view, switching projects or chats, hiding the app, a global pause or stop, or a ten-minute timeout clears the preview. A draft you already saved remains in the chat. The original source file and the Windows clipboard are unchanged. Clearing a preview does not guarantee secure erasure from system memory.

## Recognition and limits

- Windows OCR runs locally using the installed OCR languages. If a language is missing, check its optical character recognition component in Windows language settings, then choose **Refresh OCR languages**. EDEN does not fetch language packs.
- Use an image of up to 32 MB, 24 megapixels and 12,000 pixels per side. After applying edits, EDEN creates a grayscale image capped at 4,096 pixels per side or the lower limit reported by Windows, and 8,388,608 pixels total. Only that image goes to the recognition service. Crop closely for small lettering.
- Recognition can miss words or confuse similar characters. Verify numbers, dates and names. If a page is too large, process a smaller region.
- The window picker depends on WebView2 and Windows permissions. If it is unavailable or refuses a source, use an image file or paste a screenshot. Protected windows may be blank. EDEN does not bypass capture protections.
- Optional local vision can describe a reviewed region or locate controls in it. The user chooses each analysis separately. OCR and local vision accept still images only. Recognized text is treated as data. Check it before sharing it with a model.

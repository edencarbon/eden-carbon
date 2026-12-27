# Desktop assistant

Desktop assistant works with one image at a time on your Windows PC. Windows can read text without a language model. Optional local models can answer questions about the image or locate controls. All three tools work independently of NOCA.

## Screens

Enter `/screens` in **Chat** or open **Home → Screens**. You can also choose **Screens** on the NVIDIA NOCA page or go through **Agents → Live View** or the desktop assistant. The map shows Windows monitor positions and sizes. It starts without sharing any pixels.

For a [temporary Linux desktop](NOCA-CONTROLS.md#use-a-temporary-linux-desktop), choose **NOCA virtual screens** or enter `/noca screens`. The control button there sends input only to the selected Linux desktop. The Windows preview below never forwards your clicks or keystrokes to an app.

1. Select a display on the map or in the list. **Move EDEN here** moves only the Carbon window after you confirm. Exit full screen first.
2. To switch apps, choose **Show windows**. Confirm that EDEN may show the eligible app names on that monitor for one minute. Click a name to bring that window forward and interact with it in Windows. Minimized, elevated and some protected or system windows are excluded. Refresh if an app moves. No keystrokes or clicks go to another application through the preview.
3. To view a screen or window, select **Choose what to show** and choose the source in the system picker. The picker makes the final selection independently of the display map. Hide sensitive data first. Use the zoom buttons or double-click and drag. Press **Esc** to stop. If Windows is still asking for a source, dismiss its picker too. **Switch to an app…** stops the preview and returns you to the map. Choose the app’s monitor and confirm **Show windows** before selecting the app.
4. To examine one image, choose an action under **Use a still frame** below the preview. The video stops immediately. The editor shows the full frame, even if you zoomed in. Drag over an area and choose **Crop** to keep it or **Redact permanently** to cover it on the working copy.

| Action | What to do in the editor |
|---|---|
| **Read text** | Choose the **Text language**, check the permission box and select **Read text on this PC**. Windows OCR extracts the text. Select the lines you want, then choose **Review draft**. Only **Add to draft** saves the reviewed text in the local chat. You decide when to send it. |
| **Ask a question** | Enter a question for Qwen3-VL, such as “What does this warning mean?” You can also leave the field blank for a description. |
| **Find buttons** | OmniParser looks for icons and controls. Select an item in the results to highlight it in the image. This leaves the actual app untouched. |

For Qwen3-VL or OmniParser, check the permission box and select **Review analysis**. Check exactly what the model will see, then choose **Analyse once**. If the tool is unavailable, check the [required files](#restore-a-removed-vision-file). EDEN waits for you to choose how to proceed.

Choose **Discard and return to Screens** to clear the frame and reopen the map. The preview stays off until you choose another source.

Switching focus with **Alt+Tab** can leave the preview running. **Stop** ends it immediately. EDEN also stops it when you leave Screens, hide the window, pause or stop globally, or reach ten minutes. The minimize button stops the preview before minimizing. If you minimize through Windows, EDEN stops it as soon as it detects that state. Restoring the window does not restart sharing.

The Windows picker depends on [WebView2 screen capture support](https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2.screencapturestarting). If unavailable, open an image in **Desktop assistant**. NOCA runs in a separate environment. Choosing a local preview never gives it desktop access.

### Schermi in italiano

In **Chat** scrivi `/schermi` oppure apri **Home → Schermi**. La mappa mostra la posizione dei monitor Windows senza acquisire immagini. Per spostare EDEN seleziona un altro monitor e conferma **Sposta EDEN qui**. Per usare un’app scegli il suo monitor e conferma **Mostra finestre**. Hai un minuto per selezionare un nome e portare la finestra in primo piano.

Per un [desktop Linux temporaneo](NOCA-CONTROLS.md#usa-un-desktop-linux-temporaneo) scegli **Schermi virtuali NOCA** o digita `/noca schermi`. Lì puoi attivare mouse e tastiera per il solo desktop Linux selezionato. L’anteprima di Windows descritta qui sotto non inoltra clic o tasti alle app.

Per vedere l’anteprima, nascondi i dati privati e premi **Scegli cosa mostrare**. Seleziona il monitor o la finestra in Windows anche se hai già scelto un monitor sulla mappa. Il video resta sul PC, senza audio. NOCA e gli altri agenti non ricevono accesso al desktop. Fai doppio clic per ingrandire e trascina per esplorare i dettagli. **Passa a un’app…** ferma il video e riapre la mappa.

Per esaminare una sola immagine scegli un’azione sotto **Usa un fotogramma**. Il video si ferma subito. L’editor mostra l’intera immagine anche se avevi usato lo zoom. Trascina per selezionare un’area e scegli **Ritaglia** per tenerla oppure **Copri in modo permanente** per oscurarla nella copia di lavoro.

| Azione | Come procedere |
|---|---|
| **Leggi il testo** | Scegli **Lingua del testo**, spunta la casella e premi **Leggi testo sul PC**. Windows estrae il testo con il riconoscimento ottico (OCR). Seleziona le righe utili e premi **Rivedi bozza**. Solo **Aggiungi alla bozza** salva il testo rivisto nella chat locale. Decidi tu quando inviarlo. |
| **Fai una domanda** | Scrivi una domanda per Qwen3-VL, per esempio «Cosa significa questo avviso?». Lascia il campo vuoto per ottenere una descrizione. |
| **Trova pulsanti** | OmniParser cerca icone e comandi. Seleziona un risultato per evidenziarlo nell’immagine. L’app originale resta invariata. |

Per Qwen3-VL e OmniParser spunta la casella e premi **Rivedi analisi**. Controlla cosa vedrà il modello e premi **Analizza una volta**. Se lo strumento non è disponibile, controlla i [file necessari](#ripristinare-un-file-di-visione).

Per scartare il fotogramma premi **Cancella e torna a Schermi**. La mappa si riapre con l’anteprima spenta. Se l’analisi è già in corso, premi **Interrompi e cancella**.

Con **Alt+Tab** l’anteprima può restare attiva. **Interrompi** o **Esc** la fermano subito. Il pulsante di EDEN la chiude prima di ridurre la finestra a icona. Se la riduci dai comandi di Windows, EDEN la chiude appena rileva la riduzione. Ripristinare la finestra non riattiva la condivisione. Se il selettore di Windows resta aperto, annullalo anche lì.

## Restore a removed vision file

Open **More → Desktop assistant → Local vision**. If your current profile still has the download record, **Restore** can retrieve the Qwen3-VL projector (mmproj) or the OmniParser V2 detector (ONNX) even after you clear the visible download history. You can check for both without opening an image. **Local only** in **Settings → Connections** blocks downloads.

1. Select **Restore** for one missing file. Check its source, revision, size and license. A license marked `other` requires reading the publisher’s terms. Check the consent box and choose **Download again** for that file.
2. Track the transfer in **Downloads**. Once it finishes, return to **Local vision** and choose **Check vision components**. The download does not start an analysis or send your image or chat.

Qwen needs `Qwen3VL-4B-Instruct-Q4_K_M.gguf` from the same revision. If the projector option is missing, check **My models** for the base file. OmniParser also needs the verified OmniVision-2 runtime in your profile. The detector download includes only the ONNX file.

### Ripristinare un file di visione

Apri **Altro → Assistente desktop → Visione locale**. Se il profilo attivo conserva i dati del download, puoi recuperare il proiettore Qwen3-VL (mmproj) o il rilevatore OmniParser V2 (ONNX) anche dopo aver svuotato la cronologia. Non serve aprire un’immagine. **Solo locale** in **Impostazioni → Connessioni** blocca i download.

1. Premi **Ripristina** accanto al file mancante. Controlla origine, revisione, dimensione e licenza. Se leggi `other`, consulta le condizioni dell’autore. Spunta la casella e premi **Scarica di nuovo** per autorizzare quel singolo file.
2. Segui il trasferimento in **Download**. Al termine torna in **Visione locale** e premi **Verifica i componenti di visione**. Il download non avvia l’analisi e non invia immagini o chat.

Per Qwen serve `Qwen3VL-4B-Instruct-Q4_K_M.gguf` della stessa revisione. Se manca il pulsante per il proiettore, controlla il modello di base in **I miei modelli**. Per OmniParser serve anche il runtime OmniVision-2 verificato nel profilo. Il download del rilevatore include solo il file ONNX.

## Read a screenshot

1. Open **More → Desktop assistant**. Choose **Open image** for a local PNG, JPEG or WebP file. You can also focus the paste field and press **Ctrl+V** to paste one image. EDEN has no clipboard monitor.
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

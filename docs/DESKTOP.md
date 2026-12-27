# Desktop assistant

Desktop assistant reads text from a single image on your Windows PC. It works independently of NOCA. You can use it without loading a language model.

## Screens

Open **Home → Screens**. You can also get there from **NVIDIA NOCA**, **Agents → Live View**, or the desktop assistant. The map shows monitor positions and sizes. It starts without sharing any pixels.

1. Select a display on the map or in the list. **Move EDEN here** moves only the Carbon window after you confirm. Exit full screen first.
2. To switch apps, choose **Show windows**. Confirm that EDEN may show the eligible app names on that monitor for one minute. Click a name to bring that window forward and interact with it in Windows. Minimized, elevated and some protected or system windows are excluded. Refresh if an app moves. No keystrokes or clicks go to another application through the preview.
3. To view a screen or window, select **Choose what to show** and choose the source in the system picker. The picker makes the final selection independently of the display map. Hide sensitive data first. Use the zoom buttons or double-click and drag. Press **Esc** to stop. If Windows is still asking for a source, dismiss its picker too. **Switch to an app…** stops the preview and returns you to the map. Choose the app’s monitor and confirm **Show windows** before selecting the app.
4. Choose **Use a still frame** to stop the silent preview and work on one image in memory. Crop or mask it before you approve OCR or local vision.

Switching focus with **Alt+Tab** can leave the preview running. **Stop** ends it immediately. EDEN also stops it when you leave Screens, hide the window, pause or stop globally, or reach ten minutes. The minimize button stops the preview before minimizing. If you minimize through Windows, EDEN stops it as soon as it detects that state. Restoring the window does not restart sharing.

The Windows picker depends on [WebView2 screen capture support](https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2.screencapturestarting). If unavailable, open an image in **Desktop assistant**. NOCA runs in a separate environment. Choosing a local preview never gives it desktop access.

### Schermi in italiano

Da **Home → Schermi** seleziona un monitor e premi **Sposta EDEN qui**. Con **Mostra finestre** autorizzi per un minuto la visualizzazione dei nomi delle app. Seleziona un’app per portarla in primo piano e usarla direttamente.

Per l’anteprima premi **Scegli cosa mostrare**. Nascondi i dati privati e scegli nel selettore di Windows il monitor o la finestra che vuoi vedere. La mappa da sola non acquisisce immagini. Usa lo zoom e trascina per esplorare i dettagli. Con **Esc** interrompi la visione. **Usa un fotogramma** chiude il video e apre una sola immagine da ritagliare o coprire. Puoi poi scegliere OCR, Qwen3-VL o OmniParser, se installati. La scelta dello schermo non autorizza NOCA a usare il computer.

Con **Alt+Tab** l’anteprima può restare attiva. **Interrompi** la ferma subito. Il pulsante di EDEN la chiude prima di ridurre la finestra a icona. Se la riduci dai comandi di Windows, EDEN la chiude appena rileva la riduzione. Ripristinare la finestra non riattiva la condivisione. Se il selettore di Windows resta aperto, annullalo anche lì.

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

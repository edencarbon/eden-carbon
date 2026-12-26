# Desktop assistant

Desktop assistant reads text from a single image on your Windows PC. It works independently of NOCA. You can use it without loading a language model.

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
- Optional local vision can describe a reviewed region or locate controls in it. The user chooses each analysis separately. There is no desktop control, continuous monitoring or remote session in this tool. It does not interpret recognized text as commands. Quoting text is a warning to the reader and model, and cannot guarantee how a model will respond if you send it later.

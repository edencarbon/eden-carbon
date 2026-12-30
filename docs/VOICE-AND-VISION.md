# Voice, vision and screens in EDEN Carbon 0.5.17

[Italiano](VOICE-AND-VISION.it.md) · [First steps](FIRST-STEPS.md) · [Chat and profiles](CHAT-AND-PROFILES.md)

> [Published 0.5.16 Windows x64 preview and SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16) · The installer is unsigned.

In **Chat**, type `/voice` for **Local voice**, `/vision` for an image or `/noca pc` for Windows. Press **Enter**. Opening a page leaves downloads, the microphone and screen capture off. To speak with a model, choose **Call** in Chat.

## Set up voice

Open **Chat → Dictate** or **Chat → Call** and check **Dictation language**. If the controls you need are available, skip setup. A call needs both speech recognition and a reading voice in the same language.

| If you need | What to choose |
| --- | --- |
| Speech recognition only | **Whisper Tiny · lightweight dictation** opens **Whisper · CPU x64**. Select **Download**, review the files and confirm. With a reading voice installed, you can use Tiny for calls too. |
| Recognition and a voice | **Whisper Turbo and Kokoro · full pack** opens **Components → Environments → Dictation and read-aloud**. Choose **Set up audio**, review the licences and space required, then **Download and set up**. The pack includes Whisper Large v3 Turbo and Kokoro 82M. |
| A German reading voice | Add a German voice in Windows speech settings or choose another language. Kokoro covers English, French, Italian and Spanish. |

Tiny takes about 87 MB to download, the full pack about 963 MB. EDEN reuses verified files. Already have the original packages? Use **Import folder** on the component card. Once all full-pack files are available, select **Set up audio → Verify and install**. Return to Chat when ready. Setup leaves the microphone off.

If Whisper Turbo is ready, choose **Open chat → Dictate**. Whisper Tiny is optional. If the engine is missing, choose **Check Whisper engine** to repair it. If you already downloaded the files in another profile, select **Switch profile** before downloading again.

**Test without recording.** Enter `/voice`. In **Devices and language**, match the dictation and reading languages. Enable **Local speech recognition** and **Read aloud**. Select **Allow session → Test without microphone**. Compare the sample phrase with the transcript. This test needs no chat model and plays no sound.

If you have Turbo and the shared engine is missing, choose **Check Whisper engine**. Review and approve the engine archive on its own. If a voice check fails, the warning stays visible across search filters. When a Python repair needs its original ZIP, EDEN shows the source and size for review first.

If Windows closed the app as an official download finished, open **Components → Check packages**. This option appears for eligible paused or failed packages, even after clearing their history. Choose **Check local copy** beside a file. EDEN verifies the complete file on disk without downloading or installing anything. Partial files and cleared history stay intact. In **Local only** mode you can also check an entry directly from **Downloads**.

**Missing a Windows language?** Choose the dictation language in **Local voice** even if it has no compatible engine yet. EDEN keeps that choice and shows the available setup options for it.

**Did the voice pack fail verification?** In Chat, choose **Check voice package**, then **Verify** in Components. EDEN excludes Whisper Turbo and Kokoro for the rest of this session or until a check succeeds. Working Windows engines and Whisper Tiny remain available. Checking the files leaves the microphone off.

## Dictate a draft or talk to the model

To hear a saved reply, select the **Read reply** speaker below the message. Check the text, choose the language and voice, then select **Start reading**. For long replies you can choose a section. Your microphone stays off and your draft stays intact. Choose **Stop**, then **Resume** to repeat the last phrase you heard, or **Start over** to replay the current section. Closing the reader with **Esc** clears the position. Playback never resumes automatically.

**Chat → Dictate → Start dictation** records one phrase of up to 30 seconds. Pause or select **Finish and transcribe**. Choose **Cancel** or press **Esc** to discard the current phrase. You can edit the draft before sending it.

**Local voice** also offers push-to-talk dictation. Type `/voice` in chat, enable **Local speech recognition** and choose **Allow session**.

- Press and hold **Hold to talk** with the mouse. With a keyboard, use **Tab** to focus the button and hold **Space** or **Enter**.
- Wait for **Microphone on**, speak and release to transcribe. Check the phrase in **Text to review**.
- Choose **Stop all** or press **Esc** to interrupt the current activity. **Revoke session** removes permission and clears the panel’s temporary text.
- Switching to another window stops reading even if EDEN stays visible on a second monitor. To hear the text again, return to **Local voice** and choose **Read text**.

**Chat → Call** sends each transcribed phrase automatically once you start the call.

1. In the main window, choose a local GGUF or EDEN-managed Basalt. If prompted, use **Choose a local model** or **Open Model Hub**. If you see **View recommendations**, check the [active profile](CHAT-AND-PROFILES.md) before downloading. If you disconnected Basalt, confirm the model you want to use in chat or select **Return to Basalt** when available.
2. Finish any pending request. Start with an empty draft and no attachments. Check the model, language and **Reading voice**, then choose **Allow and start call**. Calls use the default Windows audio devices.
3. Wait for **Microphone on** and speak for up to 30 seconds. Choose **Finish speaking** to finish earlier. To discard the phrase, choose **Mute microphone** during recording or **Discard phrase and mute** during transcription.
4. Once the phrase has been sent, choose **Keep mic off** to hear the reply without reopening the microphone. Otherwise EDEN resumes listening after the reply.
5. To interrupt playback, choose **Interrupt and speak** and wait for **Microphone on**. If you muted the microphone, **Stop reading** leaves it off. Choose **Unmute microphone** when you want to speak again.
6. Choose **End call** or press **Esc**. Leaving Chat, switching windows or changing audio devices also ends the call. Calls last up to 20 minutes.

While EDEN prepares a spoken reply, the model and context controls in Chat are temporarily disabled. You can always end the call. In full screen, the first **Esc** ends voice and leaves the window in full screen.

**Speed and volume** are available before a call and in the reply reader. EDEN remembers your chosen reading voice, speed and volume for that profile and language until you close the app. **Show captions for this call** displays the phrase being spoken and resets after each call.

If a caption is longer than the available space, press **Tab** to focus it and use the arrow keys to scroll. **End** moves to the last line.

When reading a generated answer in a call or the Voice panel, EDEN uses visible link labels and skips fenced code blocks. Long spoken replies end with a notice. The full answer stays in the chat. The saved reply reader lets you review the text and choose a section to play.

GGUF uses the chat context. Basalt receives only the latest phrase. EDEN keeps the text in Chat and discards the audio.

For longer or shorter spoken replies, change the response limit in **Chat** before starting the call. [Basalt uses the limits for its connection](FAQ.md#can-i-give-a-service-a-bigger-context-than-my-gguf). Your GGUF keeps its own limits. Both use the chat's remaining token budget.

**Out of tokens?** Try a new chat. Open **Settings → Chat and responses → Advanced settings**, lower **Response limit** and choose **Apply**.

## Analyse one image

In **Chat**, select **Attach file** (+). Choose a task, then select **Open image**. Crop the image or cover sensitive details before continuing. The image stays out of the conversation.

| Task | What happens next |
| --- | --- |
| **Read text from an image** | Choose **Text language**, tick the permission box and select **Read text on this PC**. Windows OCR extracts the text. Select the lines to keep. |
| **Describe the image** | Qwen3-VL can answer a question about the image. Tick the permission box and select **Review analysis → Analyse once**. |
| **Detect icons and indicators** | OmniParser locates controls in one image. Select **Review analysis → Analyse once** after checking the permission box. Selecting a result highlights it in the preview without clicking the app. |

In an idle local chat, select **Review draft** and check the text and destination. For OCR, tick the box confirming you removed sensitive details. For model results, finish within two minutes. Switching chats or starting another analysis cancels the offer. **Add to draft** saves the text without sending it.

**Missing an option?** Choose **Set up local vision** in Chat or open **Components → Local vision**. **Check local files** works offline and takes no screenshot.

- Qwen3-VL 4B needs the GGUF and its `mmproj` image file from the same revision. OmniParser V2 needs the ONNX detector and a separate runtime.
- **Qwen works in Chat but is missing in Vision?** After an interrupted download or after reimporting the exact GGUF you previously downloaded through EDEN, look for **Local chat · Not yet checked** under **Model Hub → Installed**. Select Qwen and choose **Check local files**. If **Verify and recover** appears, confirm the check. EDEN can finish registering the official copy on disk while keeping your chats and any cleared history intact. Then check the image file in **Local vision**.
- For new files, select **Review download**, read the licences, tick the consent box and choose **Download**. Check files again after the transfer or if the summary expires. For OmniParser, follow **Open OmniVision-2 in Components** if shown and confirm setup there.
- For a removed file, choose [Restore in Local vision](DESKTOP.md#restore-a-removed-vision-file). If both Qwen files are missing, recover the GGUF first. Reopen `/vision` and choose **Check vision components** after recovery.
- For a missing OCR language, install the language's OCR feature in Windows and select **Refresh OCR languages** in EDEN.

## Choose a screen

**Windows** · Enter `/noca pc` or `/noca windows`. In **Screens**, select **Primary** or another display. You can leave NOCA off.

- **Arrange windows → Show available apps** lists app names. Choose **Maximize** for one window or **Place two windows side by side** for two different apps on that display. Confirm the left app in Windows. Within one minute, select **Choose the second window**, approve a fresh list and confirm the right app separately. [Arrange Windows apps](DESKTOP.md#arrange-windows-apps)
- For a read-only preview, use **Choose what to show** and pick the window or screen in Windows. **Esc** stops the preview.

**Temporary Linux desktops** · [Set up NVIDIA NOCA](NOCA-CONTROLS.md#use-a-temporary-linux-desktop) under **Components → NVIDIA NOCA**. Check WSL2. If Windows requests a restart, save your work and restart when ready. Select **Prepare Linux desktops** during setup and start NOCA when prompted. Leave **Include the NVIDIA agent** off for manual control.

Enter `/noca screens 2` to select one of eight Linux desktops. If prompted, choose **Set up desktops** and review the download. Confirm **Start desktop 2**, then choose **View desktop 2**. The view starts read-only. **Enable control** lets you type and click inside it. **Esc** releases control. Agents cannot operate the desktop. Stopping it or closing EDEN discards its temporary files.

## Work offline and free space

With files installed, **Settings → Connections → Local only** lets you use local voice, calls, image analysis and Windows controls. Downloads, cloud services and starting NOCA require a connection.

- **Missing voice.** In **Components → Environments → Dictation and read-aloud**, **Partially installed** means the remaining voices still work. Choose **Restore audio files**, review the missing files and confirm. For Tiny, open **Whisper · CPU x64** instead.
- **Damaged voice engine.** If offered, choose **Repair voice engine → Restore missing file**. If asked, use **Import folder** for the listed archive first. If verification fails, use **Open folder** and keep a backup before moving anything. Choose **Refresh** to check again.
- **Memory.** Use `/unload` to choose a model to release from memory. Its file stays on disk.
- **Disk space.** In **Model Hub → Installed**, choose **Delete from PC** where available and confirm the name and size. Chats stay saved. Check **Supporting audio files** before deleting a file shared by Whisper Tiny and Turbo.
- **Downloads → History** lets you [remove a history entry](DOWNLOADS.md#follow-your-downloads) and keep the file.

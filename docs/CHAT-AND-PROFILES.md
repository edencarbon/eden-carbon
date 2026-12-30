# Chat, profiles and local models

EDEN Carbon 0.5.17 · [Italiano](CHAT-AND-PROFILES.it.md) · [First steps](FIRST-STEPS.md) · [Controls and shortcuts](HUD.md#english)

## Open EDEN without starting a model

When installing, you can select the optional **Light start shortcut in Start**. Open the regular EDEN Carbon shortcut once to finish setup. If your default profile is open, save your work and choose **Close EDEN Carbon** (× at the top right) in that window. Minimizing it keeps the profile in use. Then choose **EDEN Carbon (Light)** in Start.

Light start opens Home in your verified default profile. In the sidebar, choose **Light start** (feather icon) and then **Local models** to see your files. The app skips automatic model loading, periodic GPU readings and its automatic update check in this window. Your preferences stay unchanged. Actions you start can still use the GPU.

To keep the main display free, use `& ".\EDEN Carbon.exe" --light --require-secondary` in PowerShell from the application folder. This requires a usable second display. If the profile is already open or the display is unavailable, the command exits without activating another window. For light start on the regular display, use `& ".\EDEN Carbon.exe" --light`.

If you switch profiles from a light window, the new window keeps the same light settings and any requirement to stay on the second display. It opens the profile you chose. Your usual startup profile stays the same.

## Where are my models?

If Glimmer or a vision model is missing, check the profile before downloading again. Each profile has its own models, chats and projects.

1. In **Chat**, enter `/models` to open **Model Hub → Installed**. Check the profile name. Choose **Switch profile** to see **In this window** and the library count for that profile. Other profiles keep their contents private.
2. Choose **Open** beside the profile you used for the download, or use **Open personal profile** if offered. Check **Installed** in that profile’s window. Opening the profile leaves the startup choice unchanged.
3. To open that profile automatically next time, choose **Switch profile → Use at startup**. The **At startup** label marks the choice for the EDEN Carbon icon and the executable launched without arguments. Personal shortcuts keep their own targets.

Still missing a file? Reconnect the drive and choose **Check local files**. For a completed download, select **Verify and recover** if available. If you moved a Basalt or Strata file, open its entry and use **Choose local copy → Select and verify**.

## Find a personal profile

Select your profile avatar at the bottom of the sidebar, then **Switch profile**. If the sidebar is hidden, choose **Open navigation** at the top left. You can switch from a standard or personal profile. Restored copies stay separate.

- **Profile already open.** In a regular session, **Open** brings the existing window forward when available. With light start or a secondary display requirement, switch to that window yourself. To restart the profile, save your work and choose **Close EDEN Carbon** in that window.
- **Personal shortcut unavailable.** A shortcut with `--profile-id` requires an existing profile. If EDEN cannot verify it, startup stops without creating an empty profile. Check that the drive is connected and open **EDEN Carbon** from Start using the same Windows account.
- **Profile missing from the list.** Keep that profile’s window closed. From another profile choose **Profile avatar → Switch profile → Find existing profiles**, review the explanation and choose **Find and register**. EDEN checks closed profiles in its local `Profili` folder and registers those it recognizes. If your profile appears, choose **Open** and check **Model Hub → Installed**. To recover deleted data, use a backup.

## Which vision tool do I need?

Press **Ctrl+K** and search for **Local vision**. Check the profile name before downloading files.

- **Describe the image** uses Qwen3-VL. The GGUF model and image projector (`mmproj`) must come from the same revision.
- **Detect icons and indicators** uses OmniParser V2 to locate controls in screenshots. Install the OmniVision-2 CPU runtime from **Components** too.

## Make room for a conversation

In windows at least 1,110 px wide, the main sidebar is expanded by default in every section, including **Chat** and **Creative studio**. Use the top-left button or **Ctrl+Shift+B** to collapse or expand the sidebar. Your choice applies to all sections of this profile and stays in effect when you reopen EDEN.

At 820–1,109 px, the sidebar shows only icons. Below 820 px or with the chat expanded, it disappears. Choose **Open navigation** at the top left to see the menu. These temporary layouts preserve your sidebar preference.

At 1,080 px or wider, the button next to the conversation title switches between **Show chat list** and **Hide chat list**. EDEN remembers your choice for this profile. Opening **Details** leaves the list in place. The main sidebar and chat list have separate controls. **Reset appearance** opens both when the window is wide enough.

**Filter chats** searches this project’s titles. **All chats** opens history with the same search. If the list is hidden, choose **History**. When unsent messages or attachments exist, choose **Drafts** to see those conversations. To see all titles, turn off **Drafts** and select **Clear search** if the search box contains text. Conversations with identical titles also show their position, such as “2 of 3”.

Choose **Expand chat** or press **Ctrl+Shift+F** to hide the panels. Open **Chat options (⋯) → Choose a model** to change the chat model without leaving the expanded view. The same menu lets you find a passage, start a chat, open history or delete the current conversation. Repeat the shortcut or choose **Restore chat view** to bring the panels back.

To attach a reference while editing, choose **Chat tools → References**. Type a name, then press **Enter** or **Tab** to pick the highlighted item. **Esc** dismisses the filter and keeps the original message. You can also type **@** directly in the message.

Under **Settings → General → Appearance**, pick an **Accent color** for this profile. **Theme** restores the original color. For smaller controls, expand **Density and startup** and choose **Density → Compact**.

## If a draft does not save

Chat keeps the text and references together. If you see **Draft not saved**, you can switch chats and return in the same window. **Retry** saves the draft again without sending the message. **Copy** takes just the text. Keep a copy before closing or reloading EDEN, as the latest edits are only in memory.

The chat draft limit is 256,000 UTF-8 bytes. Some characters, such as emoji, take several bytes. If you see **Draft too long**, shorten the text until the warning clears. If the warning is about references, remove some of them. EDEN pauses sending until you resolve the issue.

## Read and export a long chat

Press **Ctrl+F** in chat or choose **Chat options (⋯) → Find in chat**. Select a phrase first to start at that occurrence. The search covers the text shown in loaded messages, including code and table cells. It skips draft text, buttons and hidden link destinations.

- Use **Enter** in the search field or **F3** anywhere in the chat to go forward. Hold **Shift** to go back. Type `cafe` to find “café”.
- Choose **Search earlier messages** to include another page. Reading earlier messages does not add them to the model’s context.
- Press **Esc** to close Find. A reply in progress continues. Choose **Follow reply** to return to the newest text.

To search across conversations, open **Search** in the project. Each chat has one result. **Go to matching message** takes you to the most recent matching message and highlights the passage when it appears in the displayed text. Choose the back arrow next to the chat title for **Back to results**. If the message is unavailable, **Search again** restores the query.

Use **Ctrl+K**, **Filter chats** or **History** to find a title with words in any order, even without accents. For example, `cafe budget` finds “Budget for the café”. The sidebar and history keep matching chats in date order.

Reopen the same profile, project and chat. EDEN shows the latest 200 messages first. Press **Tab** to focus the **Conversation** pane. **Home** takes you to the top of the loaded messages and **End** to the bottom. At the top, **Load earlier messages** shows up to 48 more at a time.

When you open an older search result, **Load messages in between** can appear between that passage and recent messages. Use it to fill in the gap, one page at a time.

Scroll up while EDEN is replying to keep your place as you read. Choose **Follow reply** to return to the incoming text. Once the reply finishes, the button changes to **Jump to the latest message**.

When you switch projects and come back during a reply, EDEN shows the text it has saved so far. You may see a brief pause while it fills in a gap. If you pause the job and restart it, the reply starts over.

To copy just one code block, choose **Copy code** on that block. **Copied** confirms that the code is on the clipboard, including indentation and line breaks. If the clipboard is unavailable, select the code and copy it manually.

To save a copy, wait for the reply to finish. Choose **Chat options (⋯) → Export chat**, then select a destination for the Markdown file. If the options are hidden, press **Ctrl+Shift+F** to restore the normal view.

EDEN retrieves earlier pages automatically. The file contains the title and message text in order and marks incomplete messages. It leaves out unsent drafts and attachment files. If the chat changes during retrieval, retry from the same chat. Above **16 MB** EDEN stops before saving. For a larger conversation, copy the passages you need. Keep exported files in a private folder.

## Delete a chat

If a request in that chat is still pending, wait for it to finish or stop it first. You can [export the chat](#read-and-export-a-long-chat) before deleting it.

- In the project’s chat list on the left, select the trash icon next to the conversation you want to delete.
- For the open conversation, choose **Chat options (⋯) → Delete chat**. If the menu is hidden, select **Restore chat view** or press **Ctrl+Shift+F** first.

Check the title, project and last edit. If a reply is in progress, choose **Open chat** to follow it. When it finishes, choose **Delete chat** again if you still want to remove the conversation.

Confirmation permanently deletes the conversation, messages and draft. Files, notes in **Library**, job history and existing backups are kept separately.

If you delete the active chat, EDEN opens the most recently updated conversation left in the project. If you delete the last one, EDEN opens a new, empty chat.

## What goes to the model?

For typed messages, the history choice applies to **one send**. It resets after sending. EDEN keeps the conversation on disk. A later request can include earlier text from the same chat, even after you switch models. Use **New chat** for a separate thread.

| Destination | Earlier messages |
|---|---|
| Built-in GGUF | **Use chat history** starts on. EDEN includes the most recent complete exchanges that fit the model’s context. |
| Basalt managed by EDEN | History starts on. In the local 0.5.17 development build, **Send** goes directly to the model on this PC. Check your draft, attachments and **Use chat history** first. Version 0.5.16 shows a preview. |
| Manually connected service, including Basalt | Automatic history is off. Review the message and attachments in the preview and confirm each send. |
| Cloud API | History starts off. **Include up to 8 earlier messages** adds up to four complete exchanges. Review the text, including any earlier local replies, before confirming. |

History uses completed questions and answers and leaves out old attachment files. Anything you attach explicitly goes with the current request even when history is off. A note supplies its text. An attached chat supplies up to eight recent exchanges from that project. To highlight a detail from far back, quote it in your message.

## Adjust context and thinking effort

Open **Parameters → Project settings → Advanced settings** in **Chat**. **Context** is the space shared by instructions, previous exchanges, the message, attachments and the reply. A smaller **Response limit** can leave room for more history. Basalt uses a conservative size estimate, so it may include fewer exchanges than a GGUF with the same context setting.

For managed Basalt, **Context per request** can use up to the window you chose when loading the model. **Response limit** caps the reply within that space. You can adjust both in Chat while the model stays loaded. To increase the loaded window, follow the [Mistral 5 Nano setup steps](MODELS.md#mistral-5-nano-mxfp4-on-windows) for that profile.

When supported by EDEN-managed Basalt, choose **Thinking effort** beside the message box, select an available level and choose **Apply**. **Low** favors speed. Higher levels can take longer. **Maximum** appears only on compatible models.

To locate the program, open **Components → Engines → Basalt → Show Basalt in File Explorer**. Manage downloaded models separately in **Model Hub → Installed**. If the engine check fails, follow the [Basalt verification steps](local-assistant.md#if-basalt-verification-fails).

## Use Windows from chat

Open **Tools** beside the message box and choose **Screens and activity → This PC · Windows**. You can also type “Show my open windows”, “Tile two windows” or “Open Notepad”. Select the windows and confirm the requested operation. Use **Live preview** to view the screen. **NOCA virtual screens** open separately. A model reply cannot issue arbitrary Windows commands.

## Free memory or disk space?

**Memory** — Send `/unload` or `/libera` alone in **Chat**. Under **Loaded models**, choose **Free VRAM** or **Free RAM** beside your model. Files, chats and automatic loading preferences stay intact.

EDEN can only unload models it started. If Basalt is busy, finish pending requests and disconnect other projects or NOCA sessions using it. Unload external models on their server. **Disconnect chat** only closes the connection.

**Returning to the conversation**

- If you chose **Disconnect chat** and the model is still in memory, type `/connections` in chat and choose **Basalt on this PC → Connect to chat**.
- To use a GGUF while Basalt is loaded, open **Loaded models** and choose **Free VRAM** next to Basalt. Your draft stays in chat. Select the GGUF or confirm its name on the first send.
- If you already freed the memory and want to restart the same model, choose **Return to Basalt** when available. Review the model and choose **Start and connect Basalt**. **Open chat** only opens the conversation. Starting a call also requires a model choice before EDEN asks for microphone access.

EDEN keeps a reminder for each project starting with the first Basalt connection made in 0.5.11 or later. It cannot identify a previous connection from an older version. The reminder survives closing the app or switching profiles. No transcript or service address is saved in the reminder.

**Disk space** — Unload the model first if it’s running. In **Model Hub → Installed**, select the file, check its name and size, then confirm **Delete from PC**. This removes EDEN’s copy. Imported originals and chats stay available. Clearing download history keeps the files.

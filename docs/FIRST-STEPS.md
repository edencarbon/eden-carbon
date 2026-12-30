# First steps in EDEN Carbon

[Italiano](FIRST-STEPS.it.md) · [Guided first project](START.md) · [Voice and vision](VOICE-AND-VISION.md) · [Controls and shortcuts](HUD.md#english)

> In the [0.5.16 preview](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16), use the sidebar to switch views. Press **Ctrl+K** to find a command by name.

## First launch

1. English is the default. Choose your language and theme, then select **Continue**.
2. Choose **Essential** for fewer controls below replies or **Advanced** to see response metrics and delegate tasks from chat. Your display name is optional.
3. Choose **Describe your goal** to start writing on Home. To set up a model first, use **Choose a model** or **Import GGUF**. **Skip for now** opens Home without starting any downloads.

At either step, press **F1** or choose **Help**. To look up a command, open the **Offline guide**. **Esc** closes the front dialog and returns you to the previous screen.

### Find your way around

- Under **Settings → General**, change your language, theme and accent color. Switch between **Essential** and **Advanced** at the top of the window or in the menu on narrow windows.
- **Sidebar**. Open **Chat**, **Spaces**, **Model Hub**, **Components** or **Downloads** on the left. At 1,110 px and wider, the sidebar is expanded by default in every section, including **Chat** and **Creative studio**. Use the top-left button or **Ctrl+Shift+B** to collapse or expand it. Each profile remembers your choice when you switch sections or reopen EDEN.
- **Open navigation**. In narrower windows, the sidebar shows only icons or disappears. The top-left button opens the menu. It also works when you expand the chat.
- **Tools** in the sidebar. Search by name or activity, such as *read the screen*. Find **Connections** under **Models and services**. The **Tools** button beside your message is for the current chat.
- **Tools → System**. Select a gauge to see its graph and details. For memory, EDEN shows how much you’re using out of the total and how much is left. A dash (—) means the reading is unavailable.
- **Ctrl+K**. Search for a model, command, chat or project. You can type multiple words in any order and leave out accents. Select a result with the arrow keys and press **Enter**. A model result opens its entry in **Installed**. **Esc** closes search.

### Adjust animations and the background

Open **Settings → General → Appearance**. You can also press **Ctrl+K**, search for `animations` or `EDEN background` and open the **Settings** result.

Under **Animations**, **Use Windows setting** follows your system preference by default. Choose **Enabled** to see effects in EDEN even when Windows reduces motion. This applies only to EDEN and leaves your Windows settings unchanged. **Disabled** stops the dots and disables the brief transitions on menus and tabs.

Under **EDEN background**, select **Interactive** with animations enabled to see the wave on Home and in the preview. Move the pointer over the logo to push the dots apart. They return to form the logo when the pointer leaves. Choose **Still** for a stationary logo or **Off** to show only the theme color.

To stop just the wave and keep menu animations, choose **Appearance → Home wave → Pause wave**. To find the control again, press **Ctrl+K**, search for `Home wave` and open **Settings**. Select **Resume wave** to turn it back on.

## Already have a model?

Open **Model Hub → Installed** and check the profile shown. Search for the model by name and select its entry. If **I already have a model** appears on Home, it also opens your library.

- **Text GGUF**. Choose **Use in chat** to switch from a connected service. **Open chat** opens the conversation with your existing selection. If Basalt is still loaded, choose **Loaded models → Free VRAM** next to Basalt. Check the GGUF name if EDEN asks you to **Confirm send**.
- **Basalt**. **Open Basalt setup for this model** opens **Connections** without starting the engine. Check your video memory and follow the steps below. If the model is already connected, select **Open chat**.

**Missing a model?** Clear the search and choose **All** if shown. **Vision** and **Local voice** group their own files. If you downloaded a model in another profile, select **Switch profile → Open** next to its name. **Use at startup** makes that profile the default. If it is missing, keep it closed and choose **Find existing profiles → Find and register**. [Find a personal profile](CHAT-AND-PROFILES.md#find-a-personal-profile)

In the right profile, reconnect any external drive and select **Check local files**.

- To register a completed download, choose **Verify and recover**.
- If you moved a Basalt or Strata file, open its entry and select **Choose local copy → Select and verify**. EDEN checks the file and saves a copy in this profile without downloading it again.
- For your own GGUF, use **Import GGUF → Import and use**. If the file was saved but the chat service is busy, wait for the request to finish and choose **Retry selection**. You can also find the copy under **Installed**.

## Your first model and chat

1. In **Model Hub → Recommended**, choose a text GGUF that fits your PC’s memory. Review the license and file size, then select **Download model** and confirm.
2. Follow progress under **Downloads**. After verification, open **Model Hub → Installed**, select the model and choose **Use in chat** if shown. The app includes the components needed for CPU chat with a GGUF.
3. On **Home**, select **Chat**, check the model below the text box and type *List three things to pack for a trip*. **New chat** opens a separate conversation with this text as a draft.
4. In **Chat**, press **Enter**. If a preview appears, review the destination and content before choosing **Confirm send**. **Shift+Enter** starts a new line.

To continue a conversation, select its title under **Recent activity** on Home. **Resume chat**, when shown, returns to the active chat. In **Chat**, use **All chats** in the project list or **History** when the list is hidden. The **Drafts** filter appears when a message or attachment is waiting to be sent.

**Ctrl+F** finds text in the current conversation. Press **F3** to go to the next match or **Esc** to close Find. **Ctrl+Shift+F** expands the chat or restores the previous layout. In expanded chat, use **Chat options (⋯)** to choose a model, open history or start a new conversation.

If a long request exceeds its limit, Home and Coordinate keep the full text in the field so you can shorten it. The counter on Home appears near the limit for the selected action. If Home warns that a draft is only in memory, copy it before reloading or closing EDEN.

To delete a conversation, select the trash icon next to its title in the project’s chat list. For the open chat, you can also choose **Chat options (⋯) → Delete chat**. Check the title in the confirmation dialog before you proceed. Notes saved separately and existing backups stay intact.

With a GGUF or EDEN-managed Basalt, **Use chat history** includes recent exchanges that fit in the context. Older messages remain in the conversation. [Chat, profiles and memory](CHAT-AND-PROFILES.md) · [Model guide](MODELS.md)

## Components and connections

Open **Components → All** and search for what you need, such as *CUDA*, *Basalt*, *Local vision* or *Dictation and read-aloud*. Open the entry and check requirements, download sizes and licenses before installing. Chat models are in **Model Hub**.

In the local 0.5.17 development build, ordinary chat messages go straight to Basalt managed by EDEN on this PC. Check the draft, attachments and history setting before pressing **Enter**. With a manual server or cloud API, review the preview and choose **Confirm send** for each message.

To use a service, open **Home → Connections**. If a connected service appears, select **Choose a service** to return to the list. Let active requests finish before disconnecting.

| To use | What to do |
| --- | --- |
| **Install Basalt** | On Windows x64 with NVIDIA Blackwell (Compute 12.0), choose **Managed by EDEN**. Review **Details** and choose **Download and set up**. If all files are already available, choose **Verify and install**. Continue with **Manage Basalt**. [Installation details](local-assistant.md#install-basalt) |
| **Basalt on this PC** | Choose a verified model and check available RAM and video memory. Select **Start and connect Basalt** or **Connect to chat** if the model is already loaded. With **Light start**, you start the model manually. Wait for the connection before switching chats. [If Basalt verification fails](local-assistant.md#if-basalt-verification-fails) |
| **Cloud API** | Choose the provider, enter your API key and review the terms. For Azure OpenAI, also enter **Azure resource name** and **Deployment name**. If you agree, choose **Check access** for Azure or **Load models** for other providers. Check the selected model and choose **Use in chat**. Review what will leave your PC before sending. Charges may apply. |
| **Manual server** | In **Components → Engines → Strata**, **Installer downloaded** means you have the Strata EXE. To install it, select **Verify and show installer** and open the file. In Strata, load a model and start the server. Return to **Connections → Manual server**, select Strata and enter the port and model ID. Select **Test connection**, review the address and request, then choose **Send test → Use in chat**. The server may forward the text or charge fees. |
| **MCP tools** | Choose **Add MCP server**. Enter the name and address of a trusted server that's already running. Choose **Review connection → Connect and list tools**. Enable only the tools you need. |

If **Local only** blocks a connection, open **Settings → Connections**. Turn it off only if you want to allow network access. [Connection details](CONNECTIONS.md) · [MCP](MCP.md)

## Speak instead of typing

- **Chat → Dictate** adds a phrase to your draft. Check it before sending.
- **Chat → Call** sends each phrase automatically to your local GGUF or EDEN-managed Basalt. Start with an empty draft and no attachments. **Esc** ends the call.

For offline calls, open **Components → Environments → Dictation and read-aloud → Set up audio**. This installs Whisper Large v3 Turbo for recognition and Kokoro for speech. German uses a Windows voice. **Whisper Tiny · lightweight dictation** is a smaller, optional download for dictation. Type `/voice` to check the setup without recording. [Voice setup and limits](VOICE-AND-VISION.md#set-up-voice)

For Windows voices, OCR languages, WebView2 or Visual C++ x64, see **Components → Required**. Windows manages the language features. If WebView2 or Visual C++ is missing, close EDEN and reopen the installer to approve the Microsoft download.

## Generate images and videos

On **Home**, select **Image** or **Video**, describe the scene and choose **Prepare image** or **Prepare video**. The description opens in the studio for review before generation.

- **First time** in **Creative studio → Generate** guides you through downloading and extracting ComfyUI and copying the required model files. Select **Start from EDEN**, then **Check ComfyUI** once the service is ready.
- If ComfyUI is running, choose **Service already running**. For a manual GPU start, expand **Windows package command · GPU** under **First time**, enter a valid port (1024–65535) and select **Copy command**. Run it in PowerShell from the `ComfyUI_windows_portable` folder.

ComfyUI runs as a separate process with its own network access. Review the destination and text before sending. Save any work you want to keep before leaving Studio.

## Assign a task

To prepare a plan, select **Automate** on Home, enter your goal and review the steps in **Automations** or the roles in your team. **Coordinate** helps you choose a path.

For a single task, open **Agents → Profiles**. Next to **Coordinator**, choose **Assign → Insert example**. Edit the goal, then choose one path.

- **GGUF**. Select the file under **Model**. Choose **Save draft** for later or **Run** to get a reply under **Agents → Jobs**. Your chat API stays connected.
- **Basalt managed by EDEN**. Use **Connect Basalt** if prompted. Choose **Review request → Confirm and run**. Find the result under **Agents → Profiles → Basalt replies**.

From the task, choose **Open Model Hub → Import GGUF → Import for agents** for a local file, or **Use for agents** after a download. This reopens the task for review. If you leave setup early, keep the same chat open and return to **Agents → Profiles → Resume task**. [Agents and teams](AGENTS-GUIDE.md)

### When would I use NVIDIA NOCA?

For a written plan or a temporary Linux desktop, check `/noca status` in **Chat**. Enter `/noca setup` or open **Components → NVIDIA NOCA** to check WSL2. If Windows asks for a restart, save your work and restart when ready. [NOCA setup](NOCA.md)

For a written plan, open **NVIDIA NOCA** in the sidebar and follow **Next step**. Once EDEN-managed Basalt is ready, select **Review connection**. Check the requested access before selecting **Connect and start NOCA**. In **Chat**, type `/noca plan List three checks for a sign-in form`, then choose **Review goal → Generate a plan**. You decide which steps to carry out.

For a Linux desktop, select **Prepare Linux desktops** during setup and start NOCA when prompted. Enter `/noca screens 2` to select desktop 2. Confirm **Start desktop 2**, then choose **View desktop 2**. The first view is read-only. Choose **Enable control** to interact, then press **Esc** to release control. Agents cannot see or use the desktop.

In Chat, `/noca screens 2 start` and `/noca screens 2 stop` open a confirmation card for desktop 2 only. Stopping the desktop or NOCA, changing projects or closing EDEN discards temporary desktop files. [NOCA commands and screens](NOCA-CONTROLS.md)

## View a screen or switch to an app

In **Chat**, enter `/noca pc` or `/screens` to see your Windows monitor map without capturing images. You can leave NOCA off. **Agents → Live View** shows the status of project jobs.

- Select another monitor and choose **Move EDEN here → Move EDEN**. Only EDEN’s window moves.
- To [arrange two apps](DESKTOP.md#arrange-windows-apps), select their monitor and choose **Arrange windows → Show available apps → Place two windows side by side**. Confirm the left app, then choose and confirm the right one. Use **Maximize** for a single window.
- To preview a source, hide private information and select **Choose what to show**. Pick a window or screen in the Windows picker, even if you already selected a monitor on the map. The preview stays on your PC without audio. Agents do not receive the video.
- To switch apps, select the monitor, choose **Show windows** and confirm that you want to open the list. Selecting a window immediately brings it to the foreground. **Switch to an app…** stops a preview and returns you to the map.
- Press **Stop** or **Esc** to close the preview. If the picker is still open, cancel it there too.

For one image, choose an action under **Use a still frame** during preview or type `/vision` to open a file. Windows OCR reads text, Qwen3-VL answers questions and OmniParser locates icons. Hide private details before you approve an analysis. [Set up local vision](VOICE-AND-VISION.md#analyse-one-image) · [Screens guide](DESKTOP.md#screens)

## Clear download history

Open **Downloads** in the sidebar. **Download queue** shows active and paused transfers. Select **History** when available to jump to previous entries.

If a download fails, open **Downloads** and select **Show errors** if the failures are not already listed. Check the reason and select **Retry**. For a paused transfer, select **Resume**. If the file is complete, use **Check local copy** when available.

Choose which entries to remove from history.

- For one entry, select **Remove from history**. If a partial file remains, select **Hide from history**. Select the same action again to confirm.
- For the visible entries only, search by name or apply a filter, then select **Clear matching entries** and confirm.
- For the entire list, select **Clear filters** if visible, then **Clear history** and confirm.

Clearing history keeps files and models on your PC. Active and paused downloads stay in the queue. Choose **Delete partial file** only if you want to discard the downloaded portion. [Details](DOWNLOADS.md)

To free memory, send `/unload` in **Chat** and choose **Free VRAM** or **Free RAM** next to the model. To free disk space, choose **Model Hub → Installed → Delete from PC**. [Check what is blocking deletion](MODELS.md#free-memory-or-delete-a-file) before confirming.

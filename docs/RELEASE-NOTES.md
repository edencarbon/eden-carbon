# EDEN Carbon 0.5.17 · Windows x64 development preview

## 0.5.17

[Windows x64 pre-release](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.17) · [Download the installer](https://github.com/edencarbon/eden-carbon/releases/download/v0.5.17/EDEN-Carbon-Setup-0.5.17-x64.exe) · [SHA256SUMS.txt](https://github.com/edencarbon/eden-carbon/releases/download/v0.5.17/SHA256SUMS.txt)

**The installer is unsigned.** Windows may warn that the publisher is unknown. [Verify the download](FAQ.md#where-is-the-windows-installer) and back up your projects before updating.

```text
a2b9a3a82b061cc039c03cb7fdd271a3e63cbb59b0e84616195054c4ab51bfc9  EDEN-Carbon-Setup-0.5.17-x64.exe
```

### Load a model

- In **Home** or **Chat → Choose a model**, press **Load** to reuse the last successful Basalt settings for that file in this profile. Use the arrow beside it to choose the context and reasoning first. **Esc** discards your changes. The model stays loaded between messages. In **System resources**, the GGUF arrow edits the project's context and reply limit.
- Mistral 5 Nano on [Basalt 0.12.0](https://github.com/jesdga95/basalt/releases/tag/v0.12.0) uses one slot. The first manual launch defaults to **100,000 tokens**. Larger presets include **128K**, **256K**, **512K** and **1M** (1,048,576 tokens). **Components** verifies the new runtime separately from older versions. See [Models](MODELS.md) for setup and memory requirements.
- **Project settings** shows how much room is available for input and for the reply. A request above the loaded window can be prepared for the next launch. EDEN waits for you to free the current model and start it again.
- The hybrid launcher sizes its Windows memory limit from free RAM and commit and gives the engine more room to reuse earlier turns. Some experts can still be read from the SSD during generation.

### Chat and navigation

- **Enter** sends ordinary messages directly to the local Basalt instance that EDEN started and connected to this project. Check the draft, selected references and chat history before sending. Manual servers, including Basalt started outside EDEN, and cloud APIs still require you to review the preview and confirm each send.
- Chat distinguishes waiting time from the seconds spent reasoning when the engine reports a separate reasoning stream. Saved replies keep the duration without storing the reasoning text. **Reply details** shows reported counts of reused input tokens and reasoning tokens when available.
- The sidebar, active section and page now animate together. The reduced motion preference still applies.

## 0.5.16

[Download 0.5.16 and check the SHA-256](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.16). The Windows installer is unsigned and Windows may show a warning. [Verify the download](FAQ.md#where-is-the-windows-installer) and back up your work before updating. This preview includes the changes listed for 0.5.12 through 0.5.15.

### Search and reading

- Press **Ctrl+F** in chat, choose **Chat options → Find in chat** or search for the command with **Ctrl+K**. The first match follows a selected phrase. Type without accents to find words such as “café”. Use **F3** and **Shift+F3** to keep moving through matches while editing a draft.
- **Search earlier messages** adds a page of history. A match in a reply stays in view as more text arrives and the answer becomes formatted Markdown. **Esc** closes Find without interrupting the reply.
- A project search hit jumps to the phrase inside the matching message when that text is visible. **Back to results** restores the search. If the message is unavailable, **Search again** restores the query.
- Returning to a project during a reply preserves the saved text. EDEN joins overlapping fragments once and keeps each retry separate.

### Drafts, model selection and idle work

- **Chat options → Choose a model** works in expanded chat. The GGUF picker shows whether a model is selected, in memory or in use. These are separate states from a Basalt model waiting to start.
- **Chat tools → References** filters choices separately from the message. The search term stays out of the draft. Commands and delayed attachment previews respect the current conversation.
- If a chat draft cannot be saved, EDEN keeps the text and references together in the current window. **Copy** takes just the text. Shorten an oversized draft or choose **Retry** after a write error. Keep a copy before reloading or closing the window.
- Home and Coordinate keep oversized pasted text editable. Home shows how much fits and retains a temporary copy in this window if session storage is unavailable. Copy a temporary draft before reloading or closing the app.
- The secondary particle ribbon stops redrawing after the pointer settles. Components suspends passive polling while idle in the background and refreshes once on return.

See [Chat, profiles and memory](CHAT-AND-PROFILES.md) and the [quick reference](HUD.md#english) for keyboard controls.

## 0.5.15

### Home, search and chat

- At either setup step, choose **Help** or press **F1** for guidance. Home and chat controls adapt to narrow windows. In **Tools → System**, select a gauge to see its graph and details. A dash marks an unavailable reading.
- The wave control moved off Home. Open **Settings → General → Appearance → Home wave** or search for `Home wave` with **Ctrl+K**. Pausing the wave keeps menu animations as you set them. See the [quick reference](HUD.md#english).
- **Ctrl+K** accepts several words in any order and ignores accents. For example, `cafe budget` finds a chat titled “Budget for the café”.
- Each code block in a reply has its own **Copy code** button. It keeps line breaks and indentation and leaves out the surrounding explanation.
- Scroll up while EDEN is writing to keep your place, then choose **Follow reply** to see the latest text. With the **Conversation** pane focused, **Home** and **End** jump to the top and bottom of the loaded messages.
- Confirmation buttons stay in view when a suggestion arrives while you type. Your draft keeps the focus. **Esc** can interrupt a reply once the chat opens.
- Local GGUF chat uses shorter instructions for tool suggestions. The same 41 actions are available and still require your confirmation.
- **Parameters** shows the context limit of the selected model. If the saved value exceeds the limit, you can compare the two before choosing a new value.

### Basalt verification

During [Basalt startup](local-assistant.md#connect-a-model), EDEN shows the current phase and elapsed time through engine verification, model file verification, loading and connection. The model file progress bar measures actual bytes read. A failed manual launch preserves the previously approved auto-start settings.

Home shows which model Basalt tried to start, even when chat uses a different model. If the engine check fails, choose **Open Components**, select **Managed by EDEN** under Basalt and choose **Verify**. EDEN offers **Repair temporary files** only when all original engine files pass verification and the only extra files are recognized Python cache files.

**Move and verify** sets those files aside and checks the engine again. The operation keeps all files, downloads nothing and leaves the engine stopped. Follow the [Basalt recovery steps](local-assistant.md#if-basalt-verification-fails) to start it again.

## 0.5.14

### Home and navigation

- The wave on Home now moves while you work. Move the pointer across the dots to separate them, then watch them return to the EDEN logo. Hover at the right edge to pause or resume with a single click.
- The sidebar keeps the same icon positions as you hide and restore its labels. Pages, dialogs and menus fade into place. Compatible WebView2 versions also animate dropdown lists.
- In **Settings → General → Appearance**, choose **Use Windows setting**, **Enabled** or **Disabled**. This affects EDEN alone. The interactive, still and off background options stay separate.

### Project settings and Basalt

- Open **Parameters** on Home to choose a preset, adjust context size, response length and temperature, or change thinking effort on a compatible Basalt connection. Expand **Model information** to see available file details and the nominal parameter count from the model name.
- EDEN checks the latest service state after an interrupted request. Known launch failures now distinguish memory, GPU temperature, unavailable sensors, file verification and connection issues. An idle failed launch no longer offers to stop a process that has already ended.

## 0.5.13

### A consistent workspace

- Keep names or just icons in the sidebar with one choice per profile. Chat, Spaces, Studio and the other views now respect the same choice. A narrow window temporarily uses a menu. The chat list remembers its own visibility and stays in place when you open Details.
- Choose from 12 theme options and 16 accent options in **Settings → General → Appearance**. The EDEN dot pattern responds to the pointer, can remain still or can be switched off. Windows reduced motion takes precedence.
- Press **Ctrl+K** or open **Tools** and search for the theme, accent color, background, interface mode, zoom, language, density, animations or start page. Enter focuses the selected control without changing the setting.
- Home brings the selected Basalt model, its availability and the start action together. Selecting a model does not start inference. A disconnected conversation shows a single reconnect action for a known Basalt package.
- If a personal shortcut points to a missing profile, startup stops before creating an empty library. Launch EDEN Carbon from Start to [recover an existing profile](CHAT-AND-PROFILES.md).
- Keyboard focus returns to a nearby conversation after deletion. In full screen, Escape clears a chat filter or a suggestion before leaving full screen.

### Organize conversations and agents

- See the [interface guide](HUD.md#english) or the [guida in italiano](HUD.md#italiano) for shortcuts and controls.
- In expanded chat, choose **Chat options (⋯) → History → Drafts** to find unsent messages and attachments. Chats with the same title show their position and date.

- Search across all 30 destinations in **Tools**. The four categories stay compact when the filter is empty. Press **F1** on a command to read its guide.
- **All chats** keeps your title filter. Delete a conversation from its row, History or the chat options menu. Check the project and last edit before confirming. You can reopen a busy chat to follow its reply. Removing the last chat opens an empty one.
- Deletion removes the local conversation, draft and messages. Independent notes, files, job records including task titles, and existing backups remain. The API usage summary counts remaining messages.
- If a custom agent is in use, follow the link to Jobs, Saved plans or Team to review what needs it. Return to Profiles to remove the agent when ready. Built-in roles can be hidden from the profile list and restored without changing workflows.

### Other changes

- A global download pause also pauses individual retries. You can still cancel a download.
- Favorites prioritizes an installed model when an online listing has the same name.

- A draft whose agent has been removed now asks you to pick a replacement before resuming the assignment. Completed assignments keep their original history.
- Arena records the selected GGUF seed and Basalt reasoning setting. The activity views keep model details hidden during a blind round.
- The voice setup distinguishes unreadable inventories from missing files. Studio can retry an FFmpeg check without losing a draft.
- These local changes are awaiting functional validation. The verification record for 0.5.11 does not certify 0.5.13.

## 0.5.12

### Find what you need

- Use the top-left button to expand or collapse the sidebar. Both interface modes keep the same destinations. Change the theme, accent color or interface mode in **Settings → General**.
- Start a chat, plan a task or describe an image or video on Home. **Tools** in the sidebar opens the full directory. Press **Ctrl+K** to find a command, model, project or chat from any page.
- **Model Hub → Installed** groups downloaded files by purpose and shows the active profile. Switch profiles from the library when a model is stored elsewhere. **Components** groups the software needed for each activity.
- **Downloads** separates progress from history. Clearing history keeps installed files. **Free VRAM** stops a loaded model and keeps its files on disk.
- **System** places the chart next to the process list. Select a metric to switch the chart. Use **Engines and GPU** for engine selection, or **Windows requirements** for setup.
- Switching from the generator to another editor now asks before discarding an unfinished draft. Opening the preview in its editor still transfers the result directly.

[First steps](FIRST-STEPS.md) · [Primi passi](FIRST-STEPS.it.md)

### Continue your chat

- Search within your project to open a matching message, including older exchanges beyond the recent chat window. The chat highlights the result. Loading more history for reading does not expand the data sent to a model.
- Collapse the chat list or open the wide view for more room. Choose **Details** to see project information.

- Reopen a local conversation. Built-in GGUF and managed Basalt use recent complete exchanges that fit the current request. The Basalt preview shows which messages will be included.
- Select **Thinking effort** in project settings for a connected managed Basalt model. Local text conversations no longer stop at a cumulative token count. External services and multi-step work keep their separate limits.
- Open **This PC** from chat to list apps, arrange windows or request Notepad. Windows actions require your approval. [Chat guide](CHAT-AND-PROFILES.md) · [Guida alla chat](CHAT-AND-PROFILES.it.md)

### Run Mistral 5 Nano on one Blackwell card

Choose a compatible Basalt v2 MXFP4 package in **Model Hub → Installed**. The **GPU + RAM** label means that EDEN recognized the expert layout. The launcher checks free video memory and usable system memory separately. The model stays outside the installer.

- This profile uses 8,192 tokens, one request at a time and the built-in three-token draft head. The shorter window avoids a known issue with long prompts in the pinned Basalt 0.11.0 runtime. Other Basalt models retain their existing settings.
- Choose **High** or **Low** at startup. For a demanding chat request, select **Maximum** in the project settings.
- Choose **Open NOCA** to return to the local connection screen with your draft intact. Review access before starting the bridge. Opening the panel grants no desktop access.
- Release the model to return GPU and RAM resources. The file stays in your library.

[Model guide](MODELS.md) · [Guida in italiano](local-assistant.it.md) · [NOCA](NOCA.md)

## 0.5.11

### Start with your own library

The normal Start shortcut follows **Use at startup**. Checking profiles also refreshes the links to personal libraries. If the list looks empty, check the profile shown in **Model Hub → Installed** before downloading anything again. The optional [Light shortcut](CHAT-AND-PROFILES.md) opens that profile without automatically starting a model. Use `--light --require-secondary` to keep the main display free.

### Open tools from Chat

Try “Show me my models” in the **Chat** task with no attachments or references. When **Local action** appears, press **Enter** to open Installed without sending the message to a model. Choose **Send as text** to ask the model instead. EDEN recognizes [direct requests](../README.md#open-tools-from-chat) in English, Italian, Spanish, French and German.

For relevant questions, a model can suggest one of 41 built-in tools. It can also miss your intent or reply in plain text. Review each suggestion and decide whether to proceed. A suggestion grants no general access to your computer. Starting or stopping NOCA requires confirmation, and other tools keep their own review steps.

Use **Chat tools → EDEN actions in chat** to turn this feature off for the current window. When a connected service would receive the tool guide, EDEN includes it in the [request preview](../PRIVACY.md#chat-actions-and-model-suggestions). Those extra tokens use context and can increase API costs.

### Talk, listen and check an image

1. Open **Components** to review optional Whisper Turbo and Kokoro downloads. Model weights are downloaded separately from the installer.
2. In [Chat](VOICE-AND-VISION.md), dictate a draft or start a local call with a GGUF model or EDEN-managed Basalt. Mute the microphone, show captions or end the call with **Esc**. **Read reply** can play an earlier answer without microphone access.
3. For image analysis, check Qwen3-VL and OmniParser under **Components**. Choose **+** in Chat, review the result and add it as a quote. If installation was interrupted after a transfer finished, check the local files first.

This preview fixes blank Whisper transcripts and a startup error with the French Kokoro voice. A call can recover a completed response after a missed update without submitting another request. A reply containing only symbols keeps the conversation open.

### Turn a goal into a draft

Open [Coordinate](COORDINATOR.md) from Home or Agents, or type `/coordinate` followed by a goal in Chat. Review a proposed sequence, ask A01 for a plan, send a draft to Creative Studio or set up a parallel Basalt team. The suggestions run locally. The destination keeps its own review and approval steps. Open **Project activity** for progress and results.

### Choose where NOCA works

If Docker Desktop shows a WSL integration error for an EDEN distribution, see [the NOCA troubleshooting guide](NOCA.md#docker-desktop-reports-a-wsl-integration-error).

Type `/noca pc` to review a supported Windows window action before allowing it. Type `/noca screens 2` to select the second Linux desktop. Starting it, viewing it and taking control are separate choices. See [NOCA controls](NOCA-CONTROLS.md).

### Generate a clip and keep the draft

In [Generate](GENERATION.md), check the ComfyUI model folder first. EDEN can select missing files from its existing copies and asks before copying. Return to the video while FFmpeg finishes installing. **Save WebM** becomes available after setup. If you select an editor tab with a draft, preview or job in progress, you can cancel the switch.

### Resume safely and check updates

- When you reconnect Basalt with this version, EDEN remembers the last package per project. After releasing it you can reopen the same package or explicitly switch to the local GGUF. Your draft survives a busy engine. API and service limits stay separate from the GGUF configuration.
- Freeing memory keeps the installed files. Clearing download history hides entries. **Delete from PC** checks for a read-only file and keeps the model registered if deletion fails.
- **Settings → Updates → Verify downloaded installer** compares a selected file with the SHA-256 checksum for the displayed release. This works from a cached check. The file stays on this PC and remains closed. The installer is unsigned.

[Guida in italiano](VOICE-AND-VISION.it.md) · [Cronologia in italiano](../CHANGELOG.md#cronologia-delle-versioni)

## 0.5.10

- Pick [a startup profile](CHAT-AND-PROFILES.md) to open the right model library from the Start menu. Missing vision files have their own repair links.
- Use the project sidebar to filter chats. **Ctrl+Shift+F** expands the conversation without interrupting the draft. Five optional accent colors are available in Settings.
- Enter `/unload` to free memory. **Delete from PC** in Model Hub is a separate, confirmed operation that removes the local copy managed by EDEN. Clearing download history keeps the file.
- Opening the same profile again brings its existing window forward. If a custom startup profile becomes unavailable, EDEN warns you before you choose a new one.

## 0.5.9

Start with the short walkthrough in [English](FIRST-STEPS.md) or [Italian](FIRST-STEPS.it.md).

- In **Chat**, enter [`/noca help`](NOCA-CONTROLS.md). Pick an example, edit it and press **Enter** to open its controls. EDEN keeps commands local. Starting a service or requesting a plan takes a separate action.
- **[Components](DOWNLOADS.md)** can download, verify and install Python, PyTorch and FFmpeg. Use **Import folder** for existing files. Under **CUDA**, choose **Detect devices** to check your GPU.
- **Components → Basalt** shows the space needed for downloads and extraction. Choose **Managed by EDEN** for local setup or **ZIP only** for a separate server.
- In **Components → NVIDIA NOCA**, choose whether to prepare Linux desktops or include the NVIDIA agent. Both options start unchecked. Setup needs WSL2 and internet access.
- Open `/noca screens` to manage up to eight temporary Linux desktops in Docker. Use `/screens` for Windows monitors. Agents have no desktop access.
- **Pause all** leaves Linux desktops running but revokes viewing and control. Stopping a desktop discards its files. Stop active desktops before switching projects. Stopping NOCA or closing EDEN discards all temporary desktop files.
- Short file IDs distinguish [GGUF models with the same name](MODELS.md) in **Installed**, the chat model picker and **Ctrl+K**. Reimporting identical content keeps the original entry.
- If you have the OmniParser V2 detector but lack the OmniVision-2 CPU runtime, **Local vision** and the model library now link directly to its setup in **Components**.
- In **Creative studio → Generate**, review and start a trusted copy of [ComfyUI Windows Portable](GENERATION.md) or connect to a running service. Returning from Components keeps your video draft.

## 0.5.8

- Select **Downloads to review** to see failed downloads, the reason and the amount saved on the PC. The active bandwidth limit appears next to **Limits**. EDEN distinguishes a retry from a full restart when a source cannot resume the transfer.
- When EDEN is launched in secondary-display-only mode, switching profiles keeps other work in the foreground. An existing window stays where it is. Ordinary shortcuts retain their usual startup behavior.

- Home puts models, connections, agents and screens together. Advanced settings and hardware readings follow the project tools. Maximizing a Carbon window keeps it visible.
- Press **Ctrl+K** and type the name of a downloaded model to open its details. Search runs in the current profile and does not start a service or send a request to the online catalog.
- Check the [model library](MODELS.md) and switch registered profiles. The library separates GGUF chat models from Basalt and vision tools and lets you verify known downloads before recovering a missing entry.
- Clear individual entries or your completed [download history](DOWNLOADS.md) while keeping installed files and ongoing transfers.
- Recover a removed Qwen image projector or OmniParser detector in **Local vision** when the current profile has a matching download record. Review each file before downloading it again.
- **Generate** offers a first-time guide for image and video models, plus a connection check for people who already run ComfyUI. The Windows guide can copy the launch command with your chosen port.
- **Components** separates the Strata installer from the running server. EDEN verifies the installer before revealing it in File Explorer.
- **Agents → Parallel team** shares one managed Basalt model across roles and requires no GGUF. Choosing a GGUF for a local job leaves the existing chat connection in place.
- If you open Model Hub from **Assign**, return to **Agents → Profiles → Resume task** in the same chat. EDEN keeps the unfinished text and project references in memory.
- In **NVIDIA NOCA**, follow **Next step** to install a missing environment. A personal profile can request temporary use of the default profile’s environment with separate consent. Restored copies cannot borrow it.
- Open [Screens](DESKTOP.md) to choose a monitor, move Carbon, switch to a visible application or preview a window. Switching to an app or sending one frame to the local crop and masking editor stops the preview. Agents do not get your live feed.
- The [agent guide](AGENTS-GUIDE.md) explains when to use one role, a parallel team, a workflow or NVIDIA NOCA.
- The [MCP guide](MCP.md) covers reviewed connections. Local note recall uses the optional E5 CPU model. Voice input still requires review before text can reach chat.

## Local assistant

- Start a [local assistant](local-assistant.md) with a verified Basalt installation. Choose automatic loading for the current project, stop the process, or reconnect a chat without loading the model again.
- Ask about a local image or a short silent sample from an MP4. Review the file and question for each request. The source path stays on your PC.
- Compare several roles in **Parallel team** with individual prompts, reply limits and a shared process. Completed replies remain visible if the team is interrupted.
- Use [local vision](DESKTOP.md) to describe an image or locate interface controls. The optional components run on the CPU.
- Connect a managed Windows model to the dedicated [NOCA](NOCA.md) router. Review a proposed task plan or run three independent capability checks. Planning generates text without operating the desktop.
- Select the Graphite theme in Settings.

## 0.5.4

- Set a [shared token budget](TEAMS.md#set-a-shared-token-budget) for a local team. See which tokens are still available and raise the limit without restarting paused work.
- Use the keyboard to reach long lists of projects and chats in a narrow window. The selected search result stays in view as you move through the list.
- Compare service times against a reference run. Only matching measurements count toward the recommendation. Ties are shown without picking a winner.
- Review a graphics device before switching. If the device list or the current connection changes, EDEN asks for a fresh selection.
- Keep pause, cancellation and recovery events with the affected job, including after a restart.

## 0.5.3

- Narrow the Library to a project tag, including tags from simple Markdown front matter. The tag browser loads on request. [Using the Library](START.md)
- Follow separate [Basalt and Strata setup guides](CONNECTIONS.md#set-up-a-local-service) and check a compatible local endpoint before using it. Hardware suggestions remain estimates.
- Browse [Chat and Arena token usage](CONNECTIONS.md#review-token-usage) separately or together. Blind comparisons stay hidden until revealed. Check provider request limits before starting a comparison.
- Open connection controls with [local shortcuts](CONNECTIONS.md#shortcuts-and-provider-references). Pin a chat draft to the current session and model to prevent accidental rerouting.
- Keep the certificate key for [remote access](REMOTE.md) in memory for the active session on Windows. Older installations may still have imported keys in Windows storage.

## 0.5.2

- See [API usage by model and provider](CONNECTIONS.md#review-token-usage) from the current project's chat history. Compare reported and estimated tokens, including interrupted requests, even in Local only mode.
- Turn off [periodic GPU monitoring](FAQ.md#can-i-pause-gpu-monitoring) without losing CPU or memory readings. A startup option pauses monitoring for a single session.
- Position isolated profiles before showing their first window. Optional secondary-display checks verify the installer in a fresh profile without opening a model.

## 0.5.1

- Connect optional text chat to Google Gemini, OpenRouter or Azure OpenAI alongside Anthropic and OpenAI. Filter long catalogs, preview the outgoing text and keep failed exchanges out of attached history. [Provider setup](CONNECTIONS.md)
- Keep API keys in the session or explicitly save a verified key in Windows Credential Manager. Reuse, replacement and removal each require a choice. The app keeps the credential out of workspace backups.

- Check a local model before you download it. Model Hub uses a 4,096-token starting point. System shows available RAM and commit headroom for your actual selection, and drops the assessment if readings stop.
- Filter variants by the name or tags of the repository. External formats and auxiliary files no longer inherit a GGUF context length. Changing memory readings leaves an explicit file selection intact.
- **Engines and GPU** ties recommendations to the selected model, context, thread count and connected devices. A trial of one device remains a measurement.

## 0.5.0

- Check available RAM and Windows commit space immediately before loading a local model. Additional checks run during loading and streaming. The app can stop its own local server under memory pressure.

- When a local conversation fills at least three quarters of its context window, review selected excerpts, read the original messages and edit a draft for a new conversation. Sending remains a separate action. You can turn excerpts off per chat.
- Recover the text of a failed or stopped local request into an empty draft. Review the text and reselect any attachments before sending.
- Open ComfyUI package preparation directly in **Generate**. The startup guide follows the selected port when you switch to Components. Changing the selected files or transfer status requires a new review.
- Preview how renaming a note would affect links. Copy a stable reference, browse older versions in pages and restore a revision to the editor before saving it. Folder export reports unresolved links and disambiguates files with matching names.
- Keep separate note drafts for the current session. Search the graph index even when only part of the graph fits on screen.
- [Use another local drive](START.md#use-another-local-drive) for verified GGUF copies. Keep the originals for recovery. Switch back before using a previous version with this profile.
- Review a [daily activity summary](AUTOMATIONS.md#daily-summary) on demand or opt in for a specific project. You can make a report from its counts without a model or network access.
- The desktop assistant requires you to approve the reviewed text again if the connection or chat title changes.
- [Review a node workflow](START.md#review-a-local-workflow) before it runs. The preview shows the local model, selected revisions, instructions, destination and token estimate. Review expires after five minutes. Approve the result separately to save it.

## Also available

- Start on **Home** with a goal. Choose Chat, Automate, Image or Video. [Automations](AUTOMATIONS.md) can read a note, pass work through up to eight local agents and save the result as a new note. You can ask a local model for a plan and review it before starting.
- Assign work to [local teams](TEAMS.md), review a prompt before queuing it and hand individual results to the next agent. Plans can be versioned and restored without replaying tasks.
- Review a screenshot in [Desktop assistant](DESKTOP.md), hide private details and extract text using Windows OCR. The recognized text goes to a draft after your approval.
- In [Creative studio](../README.md#creative-studio), edit images, arrange video or audio and animate 3D objects. The experimental [Generate connection](GENERATION.md) requires ComfyUI and separate model files. EDEN can download the Windows archive after you review its size and source. Extract it yourself before starting it. Both recipes still need validation with the full models.
- Try [EDEN Remote](REMOTE.md) on a private network. The host starts disabled. A trusted HTTPS certificate and PC approvals are required. Windows may retain the imported key. A live pairing on a physical device still needs verification.
- Open an image, video or automation draft directly from Chat with `/image`, `/video` or `/automate`. Review text from Chat or an agent before passing it to a plugin or an MCP tool. Selecting the destination leaves execution up to you.
- Review the estimated token budget before sending to a connected model. Over-limit requests keep your draft, and reply details distinguish estimates from usage reported by the service. Switching models while a service request is active requires stopping or completing it first.
- Automatic update checks now wait 24 hours between attempts even when GitHub is unavailable. You can still check manually.
- Return to a plan after choosing a local model. Return to a generation prompt after setting up a component. Editable fields stay in memory while you prepare the prerequisites. Review permissions again before running the task.
- Follow the [NOCA setup guide](NOCA.md). Dates show previous results. Check marks show what has been verified since the current session started.
- Use the integrated window controls, switch between Essential and Advanced and find views with **Ctrl+K**. The first launch opens in English and offers five languages.

## 0.3.1

This is a local unsigned test build. Do not distribute this installer as a stable release.

- Keep completed transfer intervals in place through new peaks. Zoom out on wide displays without empty side bars.
- Right-click to move a whole space to Deleted spaces. Restore it with the original project states or confirm permanent deletion separately.
- Preview and copy Markdown or Obsidian folders into separate projects, review skipped items and export to a fresh folder. Supported attachments also round-trip through backup.
- Build project canvases with cards, groups, note references, manual connections, revision history and Markdown or JSON Canvas exchange.
- Switch between Essential and Advanced without losing your current chat or draft. The mode selector is available at setup and in the main window.
- Archive, restore or remove projects. Permanent deletion is separate and requires the exact project name. Manually edited files and shared models are kept.
- Compare configurations in Model Arena. Export ratings as JSON or Markdown. Back up selected projects to an unencrypted archive and restore them in a separate offline workspace.
- Choose a language and theme, resize and zoom the workspace and adjust CPU use.
- Import or download a compatible GGUF after reviewing its source and license. Use local streaming chat, stop generation, save notes, and organize projects.
- Compare CPU, Vulkan and optional CUDA on your own hardware. Configure compatible local services and optional per-session API connectors.
- Install optional components and set up NVIDIA NOCA in its own WSL2 environment. The launcher recognizes an existing installation, checks the gateway and agent, and suspends the sandbox when you stop NOCA.
- Check GitHub releases manually or enable periodic checks at startup.

Weights, GPU drivers, API credits, Linux distributions and optional component packages are not bundled. Shut down EDEN before repair. Uninstall keeps user data. Read the installed privacy guide and notices. No code-signing certificate or full clean-machine validation is included. NOCA environment setup, cold restarts and sandbox routing passed on one machine. Local visual analysis, tool checks and a text plan passed with synthetic inputs on one machine. Other hardware, external runtimes and control of a separate target remain unverified.

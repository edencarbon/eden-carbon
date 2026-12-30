![EDEN Carbon. Local AI for Windows.](docs/art/eden-carbon.svg)

<p align="center">Chat offline, compare models and turn replies into notes and workflows.</p>

<p align="center">
  <a href="https://github.com/edencarbon/eden-carbon/releases/download/v0.5.17/EDEN-Carbon-Setup-0.5.17-x64.exe"><img src="docs/art/download.svg" width="270" alt="Download EDEN Carbon 0.5.17 for Windows x64"></a>
</p>

<p align="center"><a href="https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.17">0.5.17 · SHA-256</a> · <a href="docs/GALLERY.md">Gallery</a> · <a href="docs/FIRST-STEPS.md">Guide</a> · <a href="README.it.md">Italiano</a></p>

<p align="center"><strong>Unsigned preview.</strong> <a href="docs/FAQ.md#where-is-the-windows-installer">Verify the file</a> and back up before updating. Models are separate.</p>

![EDEN Carbon chat showing a three-shot plan for a lighthouse at blue hour, thinking time and an unsent follow-up](docs/gallery/chat-en.png)

*Terra · Blue hour.* Sample chat, timing and token counts. [See the Python example](docs/gallery/code-en.png).

## Explore EDEN Carbon

<p align="center">
  <a href="docs/GALLERY.md#local-chat"><img src="docs/art/tour-chat.svg" width="49%" alt="01 · Local chat and Python"></a>
  <a href="docs/GALLERY.md#model-hub"><img src="docs/art/tour-hub.svg" width="49%" alt="02 · Home and Model Hub"></a><br>
  <a href="docs/GALLERY.md#context"><img src="docs/art/tour-context.svg" width="49%" alt="03 · Loading a model and choosing context"></a>
  <a href="docs/GALLERY.md#arena"><img src="docs/art/tour-arena.svg" width="49%" alt="04 · Blind comparison in Arena"></a><br>
  <a href="docs/GALLERY.md#workflows"><img src="docs/art/tour-flows.svg" width="49%" alt="05 · Workflows in Node studio"></a>
  <a href="docs/GALLERY.md#studio"><img src="docs/art/tour-studio.svg" width="49%" alt="06 · Canvas and Creative studio"></a>
</p>

**[All 10 screenshots](docs/GALLERY.md)** · [Chat and memory](docs/CHAT-AND-PROFILES.md) · [Voice and vision](docs/VOICE-AND-VISION.md) · [Keyboard shortcuts](docs/HUD.md#english)

## What’s new in 0.5.17

- **Choose context at launch.** Click **Load** to reuse the last successful Basalt settings. Open the arrow to change tokens and reasoning. [See the difference between the loaded window and the model maximum](docs/GALLERY.md#context).
- **Send in one step.** Ordinary messages go straight to Basalt when EDEN manages it locally. Manual servers and cloud APIs still ask you to review each message.
- **See where time goes.** Read the thinking time beside the answer. Open reply details to check how much of the prompt the model reused, when available.

[Full changes](CHANGELOG.md#0517) · [First project](docs/START.md) · [FAQ](docs/FAQ.md) · [Build on Windows](docs/BUILD.md) · [Privacy](PRIVACY.md) · [License](LICENSE)

<details>
<summary><strong>Find your starting point</strong></summary>

- **[Automate a task](docs/AUTOMATIONS.md)** with a worked example. Extract deadlines, check assignments and save an action plan.
- **[Start a conversation](#start-a-conversation)** with a model you already have or select one in Model Hub.
- **[Open tools from Chat](#open-tools-from-chat)** by typing “Show me my models” or “Start NOCA”.
- **[Choose a runtime](#choose-a-runtime)** by comparing the same workload on the devices available to you.
- **[Compare models](#comparisons-and-backups)** with a blind test in Model Arena. Reveal the model names when you have a preference.
- **[Bring your notes](#library-exchange)** into a separate project, review the imported copy and export a Markdown folder.
- **[Plan a team](docs/TEAMS.md)** to hand research to one local agent and editing to another. Review exactly what each receives.
- **[Find files you already downloaded](docs/MODELS.md)** by checking installed models and the active profile. Clearing the [download history](docs/DOWNLOADS.md) keeps the files.
- **[View a screen](docs/DESKTOP.md)** by choosing a source in Windows. Move EDEN between monitors, switch to an app, or review one frame locally.
- **[Open Creative studio](#creative-studio)** to turn a prompt into an image or short clip, edit a file or arrange a 3D scene.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Version history](CHANGELOG.md#version-history)

</details>

<details>
<summary><strong>How local chat works</strong></summary>

![The React interface runs in a Tauri window. The Rust service manages llama.cpp for the local GGUF model and SQLite for project data.](docs/art/local-path.svg)

When you send a message to a local GGUF model, the [Rust service](src-tauri/src/jobs.rs) queues your prompt and passes it to a [local llama.cpp process](src-tauri/src/runtime.rs). The reply appears as it is generated. SQLite stores conversation history and project settings on your PC.

EDEN does not encrypt the workspace. Review the [data and network guide](PRIVACY.md) before connecting an external service or sharing an export.

</details>

## Start a conversation

1. Launch **EDEN Carbon** from Start after installing the Windows preview. The first screen defaults to English. Choose English, Italiano, Español, Français or Deutsch. Some diagnostics can appear in the system language.
2. Open **Model Hub**. Import a compatible GGUF that you are allowed to use, or search the public catalog, review the exact file, license, size and compatibility, then confirm the download. Model weights are separate. Check the source and its terms before use.
3. Pick the local model. Send a short message. Stop generation from Chat or use **Ctrl+Shift+X** to stop active work. A global stop can be resumed from the controls.
4. Save a reply as a note. Open **Library** to edit Markdown, search and create links such as `[[Project outline]]`. Projects have separate conversations, notes and settings.

**Ctrl+K** finds commands, chats, projects and models in the current profile. Select a model to open its details without starting it. **Ctrl+,** opens settings. **Ctrl++**, **Ctrl+−** and **Ctrl+0** adjust or reset zoom. You can also use Ctrl and the mouse wheel, drag the window edges or use the window controls. **F11** toggles full screen. **Esc** exits full screen when no other overlay is active. Choose from 12 themes at first launch, including an option that follows Windows. To change themes or pause the Home wave, open **Settings → General → Appearance**. **F1** opens help even during setup.

## Open tools from Chat

Select the **Chat** task and type a single request without attachments or references. EDEN recognizes common phrases in English, Italian, Spanish, French and German. Look for **Local action** before pressing **Enter**.

| Try typing | What happens when you press Enter |
| --- | --- |
| “Show me my models” | Opens **Model Hub → Installed**, even with no model selected. |
| “Start NOCA” | Shows the local controls. If NOCA is ready to start, choose **Yes, start** or **No**. If setup is missing, review the installation first. |
| “Open NOCA screens” | Opens the virtual desktop list. Choose separately what to start, view or control. |

EDEN handles these phrases locally. Choose **Send as text** before submitting if you meant to ask the model instead.

For other questions about EDEN, the model may suggest one of [41 built-in tools](src/assistant/actions.json). Check the suggestion before accepting. A model can pick the wrong tool or answer in plain text. EDEN keeps each tool’s usual checks and confirmation steps.

With the message box empty, use **Chat tools → EDEN actions in chat** to turn this feature off for the current window. With a manual server or cloud API, [review the tool guide in the preview](PRIVACY.md#chat-actions-and-model-suggestions). When included, it uses context and may add to your API bill.

## Choose a runtime

- The test package includes llama.cpp for CPU and the Vulkan backend. Available RAM, graphics memory, drivers and model support determine what will load. Start with a small text model and a short context.
- **Engines and GPU** can compare supported devices with the same model. Keep the model, context and prompt fixed when comparing. The recommendation comes from local measurements. It is specific to the workload. CUDA is optional and requires compatible hardware and drivers. Never install a driver on the basis of a model name alone.
- Enter `/components` in **Chat** to open **[Components](docs/DOWNLOADS.md)**. Search for a tool and open **Details** to review its source, size and license. Use **Download and set up** for supported tools or **Import folder** for files you already have. For Basalt, choose **Managed by EDEN** or **ZIP only**. Strata uses its own Windows installer.
- **[Local assistant](docs/local-assistant.md)** can start a verified Basalt model for one project, compare independent roles on one instance and answer questions about an image or short video. Optional local vision can describe a reviewed region or locate interface controls. In 0.5.17, **Send** goes straight to the EDEN-managed Basalt model on your PC. Check the draft, attachments and history setting first.
- **[Connections](docs/CONNECTIONS.md)** supports compatible local endpoints such as Basalt, Strata and Ollama. For optional hosted text chat, choose Anthropic, OpenAI, Google Gemini, OpenRouter or Azure OpenAI. Keep a key in the session or explicitly save it in Windows. Manual servers and cloud APIs require a preview and confirmation for each chat message. The provider may charge for use.
- **[API usage](docs/CONNECTIONS.md#review-token-usage)** shows project totals by model and provider. Review reported tokens, estimates and gaps in the saved history while offline. Press **Ctrl+K** and type *API usage* to open it.
- In **Chat**, enter [`/noca help`](docs/NOCA-CONTROLS.md) and press **Enter**. Pick an example, edit it and press **Enter** again to open its controls. Try `/noca status` to check the session. Starting a service or requesting a plan requires another action.
- The experimental **[NVIDIA NOCA](docs/NOCA.md)** integration can draft a plan with a Basalt model managed by EDEN. You decide which steps to carry out. Setup needs WSL2, a dedicated Linux distribution, Docker, OpenShell and internet access. In **Components → NVIDIA NOCA**, Linux desktops and the NVIDIA agent are separate options. Both start unchecked. Agents cannot see or control your Windows or Linux desktops.

## From a first draft to a report

| Goal | Open | What you control |
| --- | --- | --- |
| Turn a goal into a plan | [Coordinate](docs/COORDINATOR.md) | Enter `/coordinate` and your goal. Review the steps or choose an agent. Reopen the results under **Project activity**. |
| Find a downloaded model | [My models](docs/MODELS.md) | Check the profile and local files. Recover a verified download or pick it for the right task. |
| Clear past downloads | [Downloads](docs/DOWNLOADS.md) | Remove a record, a filtered selection or the whole history while keeping the files. |
| Ask one local agent | [Agents → Profiles](docs/AGENTS-GUIDE.md) | Check the model, select **Assign** beside a role and describe the result you want. |
| Compare several answers to one question | [Agents → Parallel team](docs/local-assistant.md#compare-answers-from-several-roles) | Review each role’s instructions. All roles share one managed Basalt model and reply separately. |
| Work across monitors | [Screens](docs/DESKTOP.md#screens) | Type `/noca pc` to pick a display, bring an app forward or place two windows side by side. Confirm each operation. |
| Use a temporary Linux desktop | [NOCA commands and screens](docs/NOCA-CONTROLS.md) | Enter `/noca screens 2` in Chat. Start, view and control the desktop separately. Stopping the desktop or NOCA or closing EDEN discards temporary files. Stop desktops before changing projects. |
| Talk to a local model | [Chat → Dictate or Call](docs/VOICE-AND-VISION.md) | Dictate an editable draft or start a conversation with spoken answers. Calls use local GGUF or EDEN-managed Basalt. |
| Describe an image or identify icons | [Chat → +](docs/VOICE-AND-VISION.md) | Review one picture on your PC. Add a description or list of detections to a draft if you choose. |
| Read text from a screenshot | [Desktop assistant](docs/DESKTOP.md) | Crop and redact the image before Windows OCR reads it. Review which lines go into the draft. |
| Find a reference | Web search | Check the query before it leaves the PC. Pick a source and save it with a report. |
| Repeat a sequence of steps | Node studio | Wire a note, model and output together. Validate the graph and review the proposed run. |
| Split a task between local agents | [Agents → Team](docs/TEAMS.md) | Assign a local profile. Share just the finished results it needs. Review and start each assignment separately. |
| Reuse instructions or connect a tool | [Plugins & skills](docs/EXTENSIONS.md) | Import a declarative package, write a skill or connect an MCP server. Review permissions per project and each tool request. |
| Send a question from a phone | [EDEN Remote](docs/REMOTE.md) | This experimental feature starts off. It needs a private network and a trusted HTTPS certificate. Pair manually and approve the prompt and the response separately on the PC. |

Try the [Unique lines example](docs/extensions/unique-lines.json) with a short list before importing other extensions. Local teams work independently of the optional NVIDIA NOCA environment.

## Comparisons and backups

Use **More → Model Arena** to compare local models, different settings of the same model or explicitly selected service endpoints. Review the shared text before sending. Responses run sequentially. Blind mode hides the names in the comparison view until you reveal them. Your ratings and results stay in the project. Exports include prompts, replies, model settings and available measurements. System memory readings are snapshots of the whole computer.

**More → Backup** creates an unencrypted ZIP for selected projects. The model manifest is included. Each GGUF requires an explicit selection. EDEN checks the stored data, restores into a separate offline workspace and never replaces an existing project. Session keys and service connections are excluded. Review text and attachments for sensitive content. Keep independent copies of source files, downloaded packages and external environments.

## Data and updates

**More → Storage** shows local file sizes in this EDEN profile. Use **Check duplicates** to compare known attachments by SHA-256 without deleting them. Select cached installers, review verified sizes, then confirm removal. The launcher checks the files again and keeps installed components, incomplete downloads, models and working files. Repair may require a new download. External backups and WSL are outside this calculation.

The standard workspace lives in `%LOCALAPPDATA%\local.eden.carbon\Dati`. Personal workspaces live in `%LOCALAPPDATA%\local.eden.carbon\Profili\<id>\Dati`. **Use at startup** changes which profile opens. Your data stays in its original folder.

For a manual backup of all profiles, close every EDEN window, wait for the app to exit, then copy the entire `%LOCALAPPDATA%\local.eden.carbon` folder to a secure location. Include hidden files. Back up referenced files, models moved to other drives and external environments separately. A project ZIP covers only the selected project content. EDEN does not encrypt the database. Read the [privacy and network guide](PRIVACY.md) before connecting services.

Use **Settings → Updates** for a manual check against this repository's public GitHub releases. Optional startup checks run at most once per day. Offline mode suppresses contact. A notice never runs an installer. A source change or Git commit does not update an installed copy. Once a release check supplies the checksum, use **Verify downloaded installer** to compare your local copy.

To repair the test installation, close EDEN and run the matching setup in the existing directory. To remove the application use Windows **Settings → Apps**. Removing the application keeps workspace data, models and separately managed components. It does not unregister a WSL distribution.

## Build and verification

Follow the [Windows build guide](docs/BUILD.md) and review [third-party notices](THIRD_PARTY_NOTICES.md). The project is in active development. Validation is incomplete on fresh Windows installations, optional external runtimes, live paid APIs and additional hardware. Report issues without keys, personal paths, chat content or model files.

Original EDEN Carbon code is under the [MIT license](LICENSE). Third-party software, model licenses and service terms are independent. This is an independent project. No vendor sponsorship or endorsement is implied.

## Interface and projects

The window fills the available width at every zoom level. Under **Downloads** in Advanced mode, the live rate updates during a transfer. Bars and the line show only complete intervals. The vertical scale is nonlinear and stays fixed while past readings are visible.

Right-click a space or use **Delete space** next to its name. **Deleted spaces** lets you restore the entire space with its active, archived and removed projects intact. Permanent deletion requires the exact name shown. Complete any active work first. EDEN keeps shared models, backups and manually changed files.

Choose **Essential** for a guided home screen, a focused chat and simplified model selection. Choose **Advanced** for model parameters, resource graphs, per-reply measurements and agent tools. The switch in the top bar changes the interface without changing the model, project, conversation or access permissions. You can also choose a mode during initial setup and under Settings.

Open **Spaces**, select a space and use the controls beside the project name. Archive hides a project from normal lists. Remove moves it to that space's trash. Select **Restore** to use it again. A separate permanent delete asks for the exact project name and removes its managed records, Markdown copies and attachments. Edited or unrelated files, shared models and existing backups remain. An interrupted or locked file removal can leave files on disk. A deletion does not securely erase the disk. Stop or finish active jobs before archiving or removing a project.

To preserve work on another drive, choose **More → Backup**, check the projects and optionally include managed local models. The archive is unencrypted. Keep it private. EDEN verifies the archive and restores a separate offline copy. Your current workspace stays in place.

## Library exchange

Open **Library → Folders** to preview a local Markdown folder or Obsidian vault. EDEN creates a separate project after confirmation. It checks files again when copying and keeps the originals unchanged. The report shows renamed files, unresolved links and skipped items. Use **Undo import** immediately or move the copied project to the trash later. Check imported content before sharing it or including it in a request.

**Export folder** creates a fresh directory with active Markdown notes, JSON Canvas files and all supported attachments. This is a readable, unencrypted copy. Names and relative links are adjusted. Plugins, scripts, hidden folders, old versions, chats and settings are outside this exchange. Use **Backup** for a separate offline restore. Review links manually for complex Markdown syntax.

Open **Canvas** from the library to create groups, link cards and reference notes in the same project. Undo, redo and restore older revisions from the toolbar. A single Canvas export contains references, while the folder export includes the corresponding notes.

## Creative studio

Open **More → Creative studio** or search with Ctrl+K. Work on a copy and save a version before changing projects.

- **Images** imports PNG, JPEG and WebP. Combine layers, text, drawing, masks and adjustments. Export at the original or another size. Files are converted to sRGB and original metadata is stripped.
- **Video and audio** needs the verified FFmpeg component. Import one source, choose sections, adjust speed or sound and export a new MP4, WebM, GIF or WAV. You can export timed SRT or WebVTT subtitles separately. Keep the original file to relink when you reopen the project.
- **3D** lets you arrange objects, edit materials, animate poses and import compatible self-contained models. Export GLB, OBJ, STL, PNG, a sequence of PNGs in ZIP or a silent WebM when available. Hardware 3D support depends on WebGL and the device. OBJ and STL retain geometry with limited material or animation support.
- **Generate** creates images and short, silent videos with [ComfyUI on your PC](docs/GENERATION.md). Open **First time** to prepare the program and model files. You can start a trusted portable copy from EDEN or connect to a service you already run. Review each prompt before sending it, then save the result or open it in the editor. This integration is experimental. We still need to verify both recipes with their full model files.

Drag the free area of the header to move the window. Window controls, including minimize and maximize, are part of the header. See **Settings → About and licenses** for the offline guide, privacy information and packaged attributions.

# Your local assistant

[Italiano](local-assistant.it.md) · [Getting started](START.md) · [Connections](CONNECTIONS.md)

Open the project you want to use. Managing Basalt from EDEN requires a verified engine and a compatible model in the current profile. Both are optional downloads. You can also use [local GGUF chat](START.md) with project memory or connect a [manual service](CONNECTIONS.md).

## Install Basalt

The local EDEN Carbon 0.5.17 development build requires **Basalt 0.12.0**. Earlier versions stay in their own folders. Install the new engine from **Components**. Your model files stay in the current profile.

The managed engine requires Windows x64 and an NVIDIA Blackwell GPU with Compute 12.0. EDEN checks the hardware when you start the engine.

1. Open **Components → Engines → Basalt**. Keep **Managed by EDEN** selected for chat, agents and NOCA.
2. Open **Details** to review the size, source, license and SHA-256 hash of all **19 archives**. The group includes CUDA and FFmpeg libraries. Drivers and model weights are separate. If you already have the original files, select **Import folder**.
3. Choose **Download and set up**. This authorizes one operation that downloads missing files, verifies the full set and installs Basalt in the current profile. If all the files are present, choose **Verify and install** instead. The engine stays off. You can visit other pages in the same project and chat while setup runs. **Stop** interrupts setup and keeps completed files.
4. Choose **Manage Basalt**. If the model list is empty, choose **Find Basalt models** with network access enabled. Review the model and its license before downloading.

**Already installed?** Choose **Verify** even if you deleted the archives. Once the engine passes verification, you can open **Manage Basalt**. **ZIP only** retrieves the standalone archive for an external server. A manually connected server is available for chat only.

## If Basalt verification fails

If you see **Model to start** on Home, it identifies the model selected for Basalt. Chat may have a different model selected. If the error concerns the model file, check **Model Hub → Installed** in the current profile. For an engine verification error, follow these steps.

1. Choose **Open Components** or go to **Components → Engines → Basalt**. Select **Managed by EDEN** and choose **Verify**.
2. **Repair temporary files** appears only if all original engine files pass verification and the only extra files are recognized Python cache files (`.pyc`). If the option is missing, check the verification message and the engine folder.
3. With Basalt stopped, choose **Repair temporary files → Move and verify**. EDEN moves those files to a separate folder under `Componenti`, then rechecks the engine. The folder name starts with `Basalt-cache-`. EDEN keeps all files, downloads nothing and leaves your models unchanged.
4. If verification succeeds, choose **Manage Basalt**. Check the project and model, then select **Start and connect Basalt**. The repair leaves the engine stopped.

If EDEN reports an incomplete installation, select **Open Components folder** and move the `Basalt-0.12.0` folder and `Basalt-0.12.0.manifest.json` file to a safe location if present. Select **Refresh** and review the installation again. Leave older versions in place.

## Connect a model

1. Open **Tools → Models and services → Connections → Basalt on this PC** and select a model. You can also select a file in **Model Hub → Installed** and choose **Open Basalt setup for this model**. Expand **Reasoning and startup settings** to review the context length, parallel requests and reasoning level.
   - For [Mistral 5 Nano MXFP4](MODELS.md#mistral-5-nano-mxfp4-on-windows), open **Memory and model details** and check available RAM and VRAM. The **GPU + RAM** profile handles one request at a time. Choose the context before loading. The manual default is **100,000 tokens**. The largest preset is **1M** (1,048,576 tokens). Chat can use a smaller context per request while the model stays loaded.
2. Select **Start and connect Basalt**. EDEN verifies the runtime and model and checks memory and GPU temperature. Keep this project open until the status changes to **Chat connected**. If memory is low, close unused apps and refresh Basalt status. For models with adjustable settings, you can also reduce the context length or parallel requests.
   - During startup, EDEN shows elapsed time and the current phase. The four phases are **Checking the engine**, **Checking the model file**, **Loading the model** and **Waiting for a connection**.
   - Only the model file check shows a progress bar. It compares actual bytes read with the file size. Once the bar fills, Basalt still needs to load the model and connect.
3. Choose **Open chat**. Try “Give me two ways to organize my study notes.” Check the draft and attachments before pressing **Enter**. In the local 0.5.17 build, ordinary chat messages go straight to the connected EDEN-managed model. **Use chat history** includes recent exchanges that fit the context. Turn it off for one send if you want to omit them. Manual servers and cloud APIs still require a preview and confirmation.
4. To reuse this setup, return to **Connections → Basalt on this PC**. Under **Autostart and more actions**, turn on **Load the model when EDEN opens to this project**. It uses GPU memory on launch. The option starts off, applies to the selected project and turns off if automatic loading fails. Restored copies never load automatically.

If a manual launch fails and you see **Auto-start uses the previous settings**, EDEN has kept the settings you already approved. To replace them, load the model with the options you want and turn auto-start back on.

**Disconnect chat** keeps the process loaded. To [free memory](MODELS.md#free-memory-or-delete-a-file) when requests finish, enter `/unload` in Chat and choose **Free VRAM** beside Basalt. **Stop Basalt** interrupts active requests. When you switch models, the same action is labeled **Stop tasks too**. Turn off automatic loading separately to keep the model unloaded at the next launch.

## Search your project notes

Save a note with some text in **Tools → Notes and research → Library**. Open **Chat → Memory** with a local GGUF or Basalt managed by EDEN. With Basalt connected, you can also open **Memory** beside the shared goal in **Agents → Parallel team**. Enter a question and choose **Search notes**. Keyword search works without any downloads.

Search covers active notes and reports in the current project. It skips archived and excluded items. Open a note and choose **Exclude from memory** to leave it out of searches or **Include in memory** to bring it back.

To find related ideas even in another language, you can use **Multilingual E5 Small · Q8_0**. E5 runs on the CPU and stores a numerical index of note passages on your PC.

1. Under **Memory → Semantic index**, choose **Download**. E5 is also available under **Components → Environments**. With **Local only** enabled, choose **Import folder** and select the folder containing `multilingual-e5-small-q8_0.gguf`. EDEN copies and verifies the file.
2. Return to **Semantic index**. Set **Keep new entries for** to 7, 30 or 90 days, or choose **Until deleted**. Select **Create local index**. You can choose **Stop** and then **Resume indexing**. If you edit a note, index it again to find it by meaning.
3. Leave **Include similar meanings** checked and repeat the search. If the engine is busy, clear this option to search by keyword alone.

With either type of search, read the passages and choose **Add to draft**. For a team, choose a role or **Entire team**, then **Add to context**. Review the text before sending.

To clear this project’s index, choose **Semantic index → Delete index** and confirm. Notes, reports and any passages you already copied stay in place.

## Dictate a question

Open **Tools → Agents and tools → Local voice**, choose dictation or read-aloud, and allow the session. Choose a microphone and headphones. If a device disconnects, reconnect it or pick another device. Windows may ask for permission separately.

Start dictation, stop, and correct the text. When using a local GGUF or a Basalt model started by EDEN, select **Send to local chat**. Check the text, chat and model before confirming. Basalt receives only the reviewed text. Audio, attachments and prior messages stay out of this request. If you switch services, review it again. For external services, use the regular chat composer.

Switching windows during capture discards the recording in progress. **Revoke session** stops playback, closes the microphone and clears the voice draft. Messages already sent stay in chat.

## Ask about a photo or short clip

In a connected chat, select **Photo or video**. Choose a JPEG or PNG of up to 8 MiB or an MP4 of up to 16 MiB, 10 seconds and 1920 × 1080 pixels in either orientation. Video requires verified FFmpeg in **Components** and a model that can read video.

Review the selection, enter a question and approve one analysis. For a clip, try “What changed between the first and last frame?” The model sees the question and a processed image or up to two frames per second, without audio or chat history. Very brief events may be missed. Copy the answer before leaving the view. This action does not save a chat message or generate a new clip. See [Generation](GENERATION.md) to create media.

## Read a screen region

Open **Tools → Agents and tools → Desktop assistant** and follow the [capture and redaction guide](DESKTOP.md). Use Windows OCR for text. For a model analysis, choose **Local vision** and check the components.

- **Describe the image** uses the local vision model and its matching projector. Ask about a specific region.
- **Detect icons and indicators** returns candidate boxes for interface controls. Check the boxes against the picture. The detector can miss or duplicate controls.

The optional vision tools run on the CPU. Review the visible pixels and the question, then approve one analysis. These tools do not click anything or watch other windows.

## Compare answers from several roles

For [one reply](AGENTS-GUIDE.md), choose **Agents → Profiles → Assign** beside a role. To compare several answers, connect Basalt through EDEN and open **Agents → Parallel team**. The team shares one model. Each role receives a separate request. NOCA is optional.

1. Write a **Shared goal**. Choose **All roles** for the six built-in roles or select a smaller group. Edit the instructions as needed.
2. Open **Sessions and reply limits**. Set **At once** to the number of roles that can work together. You can use six roles even with fewer available sessions. The project budget must cover every request and its reply limit.
3. Select **Review requests**. Expand each role to see exactly what it will receive. Roles cannot read your files or chat history. Choose **Edit** or **Confirm and start team**.

Find completed replies under **Recent runs**. Pausing or switching chats interrupts unfinished work. You can reopen a run to compare results or save a report.

## Plan a task with NOCA

Select **NVIDIA NOCA** in the sidebar. Once chat is connected, you can also choose **Open NOCA** in **Connections → Basalt on this PC**. Follow **Next step** to prepare the [dedicated Linux environment](NOCA.md) and start a Basalt model in EDEN if needed. Choose **Review connection** and check the model.

Only a personal profile without its own installation can request the default environment. Restored copies cannot borrow it. If you see **Use the default profile’s NOCA environment for this session**, check it only if you want to reserve that environment. To create your own instead, choose **Cancel** and open **Components → NVIDIA NOCA**.

To proceed with the connection, choose **Connect and start NOCA**. If the environment is missing, enter `/noca setup` in **Chat** and review the setup button. Setup opens a manual session. Finish any work in temporary Linux desktops, then select **Stop NOCA** before reviewing the Basalt connection again.

Choose **Enter a goal** or type `/noca plan` in **Chat**. Enter a short request, then select **Review goal → Generate a plan**. You decide which steps to carry out. The model cannot see or control your desktop. The optional model checks use synthetic data. **Stop NOCA** releases the environment, discards [temporary Linux desktop](NOCA-CONTROLS.md#use-a-temporary-linux-desktop) files and leaves the Windows model running.

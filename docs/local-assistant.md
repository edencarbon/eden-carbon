# Your local assistant

[Italiano](local-assistant.it.md) · [Getting started](START.md) · [Connections](CONNECTIONS.md)

Open the project you want to use. Managing Basalt from EDEN requires a verified Basalt runtime and a compatible model in the current profile. The installer contains neither package. If **Manage Basalt** is absent, you can use [local GGUF chat](START.md) with project memory or connect a [manual service](CONNECTIONS.md). A manual endpoint alone does not enable Basalt controls.

## Connect a model

1. On **Home**, choose **Manage Basalt**. Select a model, context length, number of parallel requests and reasoning level. Leave room in video memory for the desktop and any other applications.
2. Select **Start and connect Basalt**. EDEN verifies the runtime and model and checks memory and GPU temperature. Keep this project open until the status changes to **Chat connected**. If the check fails, close unused GPU workloads or lower the context length or concurrency.
3. Choose **Open chat**. Try “Give me two ways to organize my study notes.” Review the exact text before sending. You can include up to eight completed messages. The preview shows what the model receives.
4. To reuse this setup, turn on **Load the model when EDEN opens to this project** in **Manage Basalt**. It uses GPU memory on launch. The option starts off, applies to the selected project, and clears if the launch settings change or automatic loading fails. Restored copies never load automatically.

**Disconnect chat** keeps the process loaded. **Stop Basalt** frees it and interrupts its active requests. Turn off automatic loading separately to keep the model unloaded at the next launch.

## Search your project notes

Save a note with some text in the **Library**. Open **Chat → Memory** with a local GGUF or Basalt managed by EDEN. With Basalt connected, you can also open **Memory** beside the shared goal in **Agents → Parallel team**. Enter a question and choose **Search notes**. Keyword search works without any downloads.

Search covers active notes and reports in the current project. It skips archived and excluded items. Open a note and choose **Exclude from memory** to leave it out of searches or **Include in memory** to bring it back.

To find related ideas even in another language, you can use **Multilingual E5 Small · Q8_0**. E5 runs on the CPU and stores a numerical index of note passages on your PC.

1. Under **Memory → Semantic index**, choose **Download**. E5 is also available under **Components → Environments**. With **Local only** enabled, choose **Import folder** and select the folder containing `multilingual-e5-small-q8_0.gguf`. EDEN copies and verifies the file.
2. Return to **Semantic index**. Set **Keep new entries for** to 7, 30 or 90 days, or choose **Until deleted**. Select **Create local index**. You can choose **Stop** and then **Resume indexing**. If you edit a note, index it again to find it by meaning.
3. Leave **Include similar meanings** checked and repeat the search. If the engine is busy, clear this option to search by keyword alone.

With either type of search, read the passages and choose **Add to draft**. For a team, choose a role or **Entire team**, then **Add to context**. Review the text before sending.

To clear this project’s index, choose **Semantic index → Delete index** and confirm. Notes, reports and any passages you already copied stay in place.

## Dictate a question

Open **Local voice**, choose dictation or read-aloud, and allow the session. Choose a microphone and headphones. If a device disconnects, reconnect it or pick another device. Windows may ask for permission separately.

Start dictation, stop, and correct the text. When using a local GGUF or a Basalt model started by EDEN, select **Send to local chat**. Check the text, chat and model before confirming. Basalt receives only the reviewed text. Audio, attachments and prior messages stay out of this request. If you switch services, review it again. For external services, use the regular chat composer.

Switching windows during capture discards the recording in progress. **Revoke session** stops playback, closes the microphone and clears the voice draft. Messages already sent stay in chat.

## Ask about a photo or short clip

In a connected chat, select **Photo or video**. Choose a JPEG or PNG of up to 8 MiB or an MP4 of up to 16 MiB, 10 seconds and 1920 × 1080 pixels in either orientation. Video requires verified FFmpeg in **Components** and a model that can read video.

Review the selection, enter a question and approve one analysis. For a clip, try “What changed between the first and last frame?” The model sees the question and a processed image or up to two frames per second, without audio or chat history. Very brief events may be missed. Copy the answer before leaving the view. This action does not save a chat message or generate a new clip. See [Generation](GENERATION.md) to create media.

## Read a screen region

Open **More → Desktop assistant** and follow the [capture and redaction guide](DESKTOP.md). Use Windows OCR for text. For a model analysis, choose **Local vision** and check the components.

- **Describe the image** uses the local vision model and its matching projector. Ask about a specific region.
- **Detect icons and indicators** returns candidate boxes for interface controls. Check the boxes against the picture. The detector can miss or duplicate controls.

The optional vision tools run on the CPU. Review the visible pixels and the question, then approve one analysis. These tools do not click anything or watch other windows.

## Compare answers from several roles

Open **Agents → Parallel team** with Basalt connected. Set one goal, then edit each role and its instructions. Choose how many can work simultaneously. One process shares the model weights, while each role receives its own prompt. The project budget must cover all prompts and reply limits.

Review the requests before starting. Roles cannot read your files or chat history. Pausing or changing chat interrupts unfinished work. Completed responses remain in the project. Open a previous run to review the individual results or save a report.

## Plan a task with NOCA

The [optional NVIDIA NOCA environment](NOCA.md) is separate. With its dedicated Linux environment ready, open **Components → NVIDIA NOCA → Basalt for NOCA**. Review the connection and choose **Connect and start NOCA**. If the environment belongs to another profile, review the temporary exclusive access first.

Open **Plan a task with NOCA**, type a short goal, choose **Review goal** and confirm. Read the resulting text before taking action. This operation creates a plan only. The optional model checks use synthetic data. **Stop NOCA** releases the temporary connection. You can continue using the Windows model.

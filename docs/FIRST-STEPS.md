# First steps in EDEN Carbon

[Italiano](FIRST-STEPS.it.md) · [Guided first project](START.md)

English is the default. Choose your language and theme, then select **Continue**. Choose **Essential → Skip for now** to open Home. You can change the language and interface mode in **Settings**. Press **Ctrl+K** to search by name for a section such as **Local vision** or a model installed in your current profile.

## Already have a model?

On Home, choose **My models** or **I already have a model**. In **Model Hub → Installed**, search by name, for example `Glimmer`, and select a result.

- **Text GGUF**. Select **Use in chat**, or **Open chat** if already selected. Switching to GGUF chat disconnects the project's chat service.
- **Basalt**. **Open Basalt setup for this model** opens **Connections** without starting the engine. Check your video memory and follow the steps below. If the model is already connected, select **Open chat**.

**Missing a model?** Only files in the active profile appear here. Choose **Switch profile**, then **Open** next to the profile you used for the download. If that profile is missing too, keep it closed and choose **Find existing profiles → Find and register**.

In the right profile, reconnect any external drive and select **Check local files**.

- To register a completed download, choose **Verify and recover**.
- If you moved a Basalt or Strata file, open its entry and select **Choose local copy → Select and verify**. EDEN checks the file and saves a copy in this profile without downloading it again.
- For your own GGUF, use **Import GGUF → Import and use**. If the file was saved but the chat service is busy, wait for the request to finish and choose **Retry selection**. You can also find the copy under **Installed**.

To download your first model, open **Model Hub → Recommended**. Select a model, check its license and memory estimate, then choose **Download model** and confirm. Find it in **My models** after verification. [Model guide](MODELS.md)

## What would you like to connect?

Open **Home → Connections** and choose one option.

| To use | What to do |
| --- | --- |
| **Install Basalt** | On Windows x64 with NVIDIA Blackwell (Compute 12.0), choose **Managed by EDEN**. Review **Details** and choose **Download and set up**. If all files are already available, choose **Verify and install**. Continue with **Manage Basalt**. [Installation details](local-assistant.md#install-basalt) |
| **Basalt on this PC** | Choose a verified model and check video memory. Select **Start and connect Basalt** or **Connect to chat** if running. |
| **API keys** | Choose the provider, enter your API key and review the terms. If you agree, choose **Load models**, select a model and choose **Use in chat**. Check what will leave your PC before sending. Charges may apply. |
| **Local services** | In **Components → Engines**, **Installer downloaded** means you have the Strata EXE. To install it, select **Verify and show installer** and open the file. In Strata, load a model and start the server. In EDEN, enter the port and model ID, then choose **Test connection → Send test → Use in chat**. |
| **MCP tools** | Choose **Add MCP server**. Enter the name and address of a trusted server that's already running. Choose **Review connection → Connect and list tools**. Enable only the tools you need. |

If **Local only** blocks a connection, open **Settings → Connections**. Turn it off only if you want to allow network access. [Connection details](CONNECTIONS.md) · [MCP](MCP.md)

To try a chat, check the model name in **Chat**, type *List three things to pack for a trip* and press **Enter**. If a preview appears, check the destination before selecting **Confirm send**.

## Generate images and videos

Open **Creative studio → Generate → First time** and follow the steps for ComfyUI and its model files. Under **Windows package command · GPU**, a valid port (1024–65535) lets you use **Copy command**. To start ComfyUI, run the command in PowerShell from the `ComfyUI_windows_portable` folder. Then select **Check ComfyUI**.

## Assign a task

Open **Home → Agents → Profiles**. Next to **Coordinator**, choose **Assign → Insert example**. Edit the goal, then choose one path.

- **GGUF**. Select the file under **Model**. Choose **Save draft** for later or **Run** to get a reply under **Agents → Jobs**. Your chat API stays connected.
- **Basalt managed by EDEN**. Use **Connect Basalt** if prompted. Choose **Review request → Confirm and run**. Find the result under **Agents → Profiles → Basalt replies**.

From the task, choose **Open Model Hub → Import GGUF → Import for agents** for a local file, or **Use for agents** after a download. This reopens the task for review. If you leave setup early, keep the same chat open and return to **Agents → Profiles → Resume task**. [Agents and teams](AGENTS-GUIDE.md)

### When would I use NVIDIA NOCA?

Enter `/noca status` in **Chat** to check the session. For setup, enter `/noca setup` or open **Components → NVIDIA NOCA**. If Windows needs a change, review the request before approving it. [NOCA setup](NOCA.md)

For a written plan, open **Agents → Profiles → NVIDIA NOCA** and follow **Next step** to connect managed Basalt. In **Chat**, type `/noca plan List three checks for a sign-in form`, then choose **Review goal → Generate a plan**. You decide which steps to carry out.

For a temporary Linux desktop, enter `/noca screens 2`. After the first setup, choose **Start desktop 2 → View desktop 2 → Enable control**. **Esc** releases control. Agents cannot see or use the desktop.

In Chat, `/noca screens 2 start` and `/noca screens 2 stop` open a confirmation card for desktop 2 only. Stopping the desktop or NOCA, changing projects or closing EDEN discards temporary desktop files. [NOCA commands and screens](NOCA-CONTROLS.md)

## View a screen or switch to an app

Use `/screens` in **Chat** or open **Home → Screens** to see the Windows monitor map without capturing images. You can leave NOCA off. **Agents → Live View** shows the status of project jobs.

- Select another monitor and confirm **Move EDEN here** to move only EDEN.
- To preview a source, hide private information and select **Choose what to show**. Pick a window or screen in the Windows picker, even if you already selected a monitor on the map. The preview stays on your PC without audio. Agents do not receive the video.
- To use an app in Windows, choose its monitor on the map and confirm **Show windows**. You have one minute to select an app. During a preview, **Switch to an app…** stops the video and returns you to the map.
- Press **Stop** or **Esc** to close the preview. If the picker is still open, cancel it there too.

To work with one image, look under **Use a still frame** while the preview is running. Choose **Read text** for Windows OCR, **Ask a question** for Qwen3-VL or **Find buttons** for OmniParser. Choosing an option stops the video. Crop the image or hide private details before you approve the local analysis. **Discard and return to Screens** clears the image and leaves the preview off. [Screens guide](DESKTOP.md#screens)

## Clear download history

Open **Downloads** and scroll to **History**, below **Download queue**. You can also select **Download history** at the bottom of the window when it appears. If the list is empty, the shortcut reads **Open downloads**.

If a download fails, select **Downloads to review** at the bottom of the window or open **Downloads → Show errors**. Check the reason and select **Retry**. For a paused transfer, select **Resume**. If the file is complete, use **Check local copy** when available.

Choose which entries to remove from history.

- For one entry, select **Remove** or, if a partial file remains, **Hide**. Confirm with **Remove from history**.
- For the visible entries only, search by name or apply a filter, then select **Clear matching entries** and confirm.
- For the entire list, select **Clear filters** if visible, then **Clear history** and confirm.

Clearing history keeps files and models on your PC. Active and paused downloads stay in the queue. Choose **Delete partial file** only if you want to discard the downloaded portion. [Details](DOWNLOADS.md)

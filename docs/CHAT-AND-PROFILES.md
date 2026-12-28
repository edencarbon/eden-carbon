# Chat, profiles and local models

[Italiano](CHAT-AND-PROFILES.it.md) · [First steps](FIRST-STEPS.md)

## Open EDEN without starting a model

When installing, you can select the optional **Light start shortcut in Start**. Open the regular EDEN Carbon shortcut once to finish setup. Close the profile before opening **EDEN Carbon (Light)** in Start.

Light start opens Home in your verified default profile. Select the feather in the footer and **Local models** to see your files. The app skips automatic model loading, periodic GPU readings and its automatic update check in this window. Your preferences stay unchanged. Actions you start can still use the GPU.

To keep the main display free, use `& ".\EDEN Carbon.exe" --light --require-secondary` in PowerShell from the application folder. This requires a usable second display. If the profile is already open or the display is unavailable, the command exits without activating another window. For light start on the regular display, use `& ".\EDEN Carbon.exe" --light`.

If you switch profiles from a light window, the new window keeps the same light settings and any requirement to stay on the second display. It opens the profile you chose. Your usual startup profile stays the same.

## Where are my models?

Type `/models` in **Chat** to open **Model Hub → Installed**. If Glimmer is missing, check the profile before downloading again. Each profile has its own models, chats and projects.

1. Choose **Open personal profile** if offered, or **Switch profile → Open** beside the profile you used. If that profile is missing, make sure it’s closed and choose **Find existing profiles → Find and register**.
2. Check **Installed** in that window. To keep using this profile, choose **Switch profile → Use at startup**. The EDEN Carbon icon and executable will open it next time. Personal shortcuts still open their own profiles.

When the current profile has no selectable model, check **Choose model** in either interface for a shortcut to a registered profile. If the Basalt list is empty, choose **My models** when available to open **Installed**. In **Components → Local vision**, check the profile name before you review any Qwen3-VL or OmniParser downloads. A registered profile may still need files. Opening it does not change your startup profile.

Still missing a file? Reconnect the drive and choose **Check local files**. For a completed download, select **Verify and recover** if available. If you moved a Basalt or Strata file, open its entry and use **Choose local copy → Select and verify**.

## Which vision tool do I need?

Press **Ctrl+K** and search for **Local vision**.

- **Describe the image** uses Qwen3-VL. The GGUF model and image projector (`mmproj`) must come from the same revision.
- **Detect icons and indicators** uses OmniParser V2 to locate controls in screenshots. Install the OmniVision-2 CPU runtime from **Components** too.

## Make room for a conversation

In the **Chat** sidebar, use **Filter chats** to search the current project by title. Open **All chats** for the full list, or **History** in narrow windows.

Choose **Expand chat** or press **Ctrl+Shift+F** to hide panels and options. Repeat the shortcut or choose **Restore chat view** to bring them back.

Under **Settings → General → Appearance**, pick an **Accent color** for this profile. **Theme** restores the original color. **Density → Compact** makes controls smaller.

## Free memory or disk space?

**Memory** — Send `/unload` or `/libera` alone in **Chat**. Under **Loaded models**, choose **Free VRAM** or **Free RAM** beside your model. Files, chats and automatic loading preferences stay intact.

EDEN can only unload models it started. If Basalt is busy, finish pending requests and disconnect other projects or NOCA sessions using it. Unload external models on their server. **Disconnect chat** only closes the connection.

**Returning to the conversation**

- If you chose **Disconnect chat** and the model is still in memory, type `/connections` in chat and choose **Basalt on this PC → Connect to chat**.
- To use a GGUF while Basalt is loaded, open **Loaded models** and choose **Free VRAM** next to Basalt. Your draft stays in chat. Select the GGUF or confirm its name on the first send.
- If you already freed the memory and want to restart the same model, choose **Return to Basalt** when available. Review the model and choose **Start and connect Basalt**. **Open chat** only opens the conversation. Starting a call also requires a model choice before EDEN asks for microphone access.

EDEN keeps a reminder for each project starting with the first Basalt connection made in 0.5.11 or later. It cannot identify a previous connection from an older version. The reminder survives closing the app or switching profiles. No transcript or service address is saved in the reminder.

**Disk space** — Unload the model first if it’s running. In **Model Hub → Installed**, select the file, check its name and size, then confirm **Delete from PC**. This removes EDEN’s copy. Imported originals and chats stay available. Clearing download history keeps the files.

# Chat, profiles and local models

[Italiano](CHAT-AND-PROFILES.it.md) · [First steps](FIRST-STEPS.md)

## Where are my models?

If Glimmer is missing from **Model Hub → Installed**, check the profile before downloading again. Each profile has its own models, chats and projects.

1. Choose **Open personal profile** if offered, or **Switch profile → Open** beside the profile you used. If that profile is missing, make sure it’s closed and choose **Find existing profiles → Find and register**.
2. Check **Installed** in that window. To keep using this profile, choose **Switch profile → Use at startup**. The EDEN Carbon icon and executable will open it next time. Personal shortcuts still open their own profiles.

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

**Disk space** — Unload the model first if it’s running. In **Model Hub → Installed**, select the file, check its name and size, then confirm **Delete from PC**. This removes EDEN’s copy. Imported originals and chats stay available. Clearing download history keeps the files.

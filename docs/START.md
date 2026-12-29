# Your first project in EDEN Carbon

Start with [one agent](AGENTS-GUIDE.md) or [a screen preview](DESKTOP.md#screens). You can do both without setting up NVIDIA NOCA.

[Italiano](START.it.md) · [Windows setup](BUILD.md) · [Local model library](MODELS.md) · [Download history](DOWNLOADS.md) · [FAQ](FAQ.md)

**Already downloaded a model?** Open **Model Hub → Installed**. If a model is missing, choose **Profile** at the bottom of the sidebar, then **Switch profile → Open** beside the profile you used. EDEN shows that profile’s window without starting any models. Your current window and its work stay open. The regular Windows shortcut and a personal shortcut can point to separate libraries.

English is the default. Choose a language and theme, select **Continue**, then try **Essential** mode.

In windows at least 1,110 px wide, the sidebar is expanded by default everywhere, including **Chat** and **Creative studio**. Use the top-left button to **Collapse sidebar** or **Expand sidebar**. Your profile remembers the choice across sections and when you reopen EDEN. In a narrower window or with the chat expanded, choose **Open navigation** at the top left to see the menu.

Select **Tools** in the sidebar to browse by section or search for a tool. Press **Ctrl+K** to search by name for a section such as **Local vision** or a model installed in your current profile. **Ctrl+,** opens **Settings**.

You can choose **Describe your goal** before installing a model. Try *Turn my notes into a checklist* and inspect an automation plan. A local model is required to run it. From Chat, type `/image a greenhouse at sunrise` or `/video a paper boat on a lake` and press Enter to open an editable generation prompt. Attachments stay in the chat. [Generation setup](GENERATION.md)

When an automation needs a local model, open **Model Hub** from the plan. **Use in plan** keeps your chat API connected. If you need a component for an image or a video, use the return button after visiting **Components** or **Downloads**. EDEN keeps the editable draft in memory during setup. Confirm the settings again when you return.

## Start a local chat

Open **Model Hub** in the sidebar.

- To download a model, try **Recommended → Qwen2.5 0.5B Instruct**. Review the source, license and memory estimate. Choose **Download model** and confirm. After verification, select **Downloads → Use in chat**.
- **Import GGUF** lets you pick a compatible text model you already have. Select **Import and use**.

Check the model name in **Chat**, type this and press **Enter**.

> The hall opens at 9 on Friday. The demo starts at 10. Nobody is assigned to reception. Which task needs an owner?

The installed model runs on your PC. **Settings → Data and privacy → Local only** keeps this chat working while blocking downloads, API connections and some local services, including ComfyUI. [Data and network guide](../PRIVACY.md)

If a local reply fails or you stop it, choose **Edit request** on the last question. Check the original text, then select **Use text only**. This fills an empty draft. You can shorten a long request and choose which files to attach again before sending. Any existing draft takes priority.

## Check what fits before loading

The estimate in **Model Hub** assumes a new GGUF load with 4,096 tokens. Once you choose a local model, open **Tools → System**, select **System** and check **Windows memory** for your selected context. Compare the estimate with **both** available RAM and commit headroom. Keep each above the estimate. If either is low, close unused apps, lower **Context** in **Settings → Chat and responses → Advanced settings** or choose a smaller model. GPU memory appears separately.

To compare compatible devices, open **Tools → Models and services → Engines and GPU → Comparison**. The result belongs to that model and configuration. Changing either may require a new comparison. A model can still use more memory than estimated.

## Turn the same facts into a checklist

1. In **Tools → Notes and research → Library → New note**, paste the first three sentences above. Title it *Friday*. Choose **Save**, then **Automate**.
2. Enter *Make a checklist in time order. Flag unassigned tasks.* Check **Source note** and edit the **Analysis and report** steps. Only the first agent gets the full note. Later steps receive the preceding result.
3. Choose **Review plan**, check the steps, approve the plan and select **Run once**. In **Recent runs**, check that reception is still unassigned.

You can also enter a goal in **Home → Automate**, choose **Build a plan** and select a note there. [Save a separate report or reuse a routine](AUTOMATIONS.md)

## Pick up where you left off

After a local reply uses at least 75% of the context window, **Local summary** lets you inspect selected passages and open the original messages. Select **Open as draft** to edit the excerpts before copying them into a new conversation. The old chat remains available. Review the recipient and text before sending. **Turn off for this chat** disables the feature for that conversation.

To [delete a chat](CHAT-AND-PROFILES.md#delete-a-chat), select the trash icon next to its title in the project’s chat list or choose **Chat options (⋯) → Delete chat** in the open conversation. Check the title before confirming. Notes saved separately and existing backups stay intact.

In **Library**, unsaved notes stay separate when you switch notes or follow a reference. These drafts last for the current session. Save before closing the app. **Version history → Restore as draft** lets you review an older title and text. Save to make a new revision. When a new title would change where links point, EDEN previews the affected sources, including archived notes. To keep a link attached to the same note, copy its stable link and paste it into the source note before renaming.

## Find notes by topic

Put a short header at the top of a Markdown note, then save it.

```markdown
---
tags: [design, project/launch]
---

Review the draft before Friday.
```

In **Library** choose **Tags** and select **project/launch**. Type *Friday* to search within that group. You can combine a tag with Favorites, switch to Reports or clear the tag without closing your draft. Archived notes use title search only. The toolbar search and the Library list have separate result limits.

EDEN checks saved note revisions in small batches when you open Tags. Cancel at any time and refresh after editing a header. A simple list with one item per line under `tags:` also works. The reader handles up to 32 tags of 64 characters within the first 8 KiB. It leaves unsupported metadata untouched. A tag does not grant an agent access to the note.

## Review a local workflow

Open **Tools → Agents and tools → Node studio**. Pick a text workflow and connect a local model. Use **Simulation** to inspect the route without sending a request. Some nodes are available only in the simulation. The editor lists them before you run anything.

1. Select the notes or text files to use. For example, ask the model to list the decisions in a meeting note. Choose a Markdown report if you want to keep the sources with the answer.
2. Select **Review run**. Check the project, model, destination, input, source versions, instructions and token limits. The input count is an estimate. The local engine counts the actual tokens when it processes the request.
3. Confirm once within five minutes. If a source or setting changes, review the run again. A queued task also checks the sources when its turn arrives.
4. Read the result before saving it. That second approval creates a new note or chat in your project. A report keeps the request and response as quoted text. Its source links point to the notes you selected, even when two notes share a name.

## Use another local drive

Open **Tools → System → Storage → Second model folder**. Unload the model and finish any running jobs or transfers. Choose a folder, check the list of GGUF files and the required space, then confirm **Copy and verify**. EDEN uses the second folder only after checking every copy. The originals stay in place, so this operation needs extra disk space. Later downloads still go to the original folder.

Use **Switch back to originals** before removing a copied model or opening that profile with an older build. This works even if the second disk is unavailable, provided the originals still pass verification. After a return or interruption, **Forget reference** leaves complete and partial copies on disk.

## Try another tool

- In **Tools → Models and services → Connections → Cloud API**, choose Anthropic, OpenAI, Google Gemini, OpenRouter or Azure OpenAI. Enter an authorized key. **Load models** sends the key to your provider. For Azure, enter the resource and deployment, then select **Check access**. Choose **Use in chat** and review each message before **Confirm send**. Charges may apply. [Connection guide](CONNECTIONS.md)
- The chat budget is measured in tokens. EDEN estimates how much room to reserve for the message, references and reply. If it exceeds your budget or context window, you can still edit the draft. Response details distinguish estimates from the counts reported by the provider. Check your provider account for actual charges.
- In **Creative studio → Generate**, choose **Image** or **Video**. Select **First time** to [prepare ComfyUI and the model files](GENERATION.md). Start ComfyUI yourself, then choose **Check ComfyUI**. If it’s already running, select **Service already running** to go straight to the check. Generation is experimental.
- In **Tools → Agents and tools → Plugins & skills**, install and enable [Unique lines](EXTENSIONS.md) to remove duplicates. **Skills** prepare editable drafts. For **MCP**, connect a trusted server, enable a tool and select **Review call**. Tools can change data.

**Stuck?** Check **Model Hub → Installed**. If paused, select **Resume queue**. Missing note? Check the project and save any edits.

## Update EDEN and find your projects

**Settings → Updates → Check now** checks published GitHub releases. Reopening EDEN won’t install an update automatically.

1. Save your changes. For a backup, press **Ctrl+K**, search for **Backup**, select your projects and choose **Estimate size → Save ZIP backup**. Store the ZIP securely because it is unencrypted.
2. Close all EDEN windows. Using the same Windows account, run the new installer and keep the existing installation folder. EDEN stores your profiles separately.
3. Open **EDEN Carbon** from Start. The regular shortcut follows **Use at startup**. If you haven't chosen a profile, EDEN opens the standard one. If EDEN cannot verify the saved choice, it shows a warning and tries to open the standard profile. [Light start](CHAT-AND-PROFILES.md#open-eden-without-starting-a-model) and shortcuts with `--profile-id` stop if the requested profile is unavailable.
4. If the library looks empty, check the profile name in **Model Hub → Installed** before downloading anything again. Choose **Profile → Switch profile → Open** beside the profile you used. If it’s missing, follow the steps to [find a personal profile](CHAT-AND-PROFILES.md#find-a-personal-profile). When you see your projects and models, select **Use at startup** in the profile list.

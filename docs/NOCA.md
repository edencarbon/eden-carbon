# NVIDIA NOCA on Windows

**Experimental · Windows x64** · [Chat commands and screens](NOCA-CONTROLS.md) · [Guida in italiano](NOCA-CONTROLS.md#comandi-e-schermi-noca)

EDEN runs [NVIDIA-Labs Open Computer Agent (NOCA)](https://github.com/NVIDIA/NOCA/releases/tag/v0.0.2) services in a dedicated Linux environment. With a Basalt model managed by EDEN, you can review a goal and request a written plan. You decide which steps to carry out. NOCA cannot see or control the desktop.

**For a written plan or a Linux desktop, skip Download agent.** That separate download of several gigabytes is for the optional sandbox connection test. The three model tests are also optional and use synthetic inputs.

**Working on your Windows PC?** Skip Linux setup. Open **This PC** or type `/noca pc` to [arrange windows or preview a monitor](DESKTOP.md#screens). You select the apps and confirm each change in Windows. **Local vision** opens the [image tools in Components](VOICE-AND-VISION.md#analyse-one-image). Neither shortcut gives the agent access to Windows.

You can also use [one agent](AGENTS-GUIDE.md), [several roles sharing a model](local-assistant.md#compare-answers-from-several-roles) or [automations](AUTOMATIONS.md) without NOCA.

Enter `/noca status` in **Chat** to check the session without starting it. Enter `/noca help` to choose an example and edit it in the chat box. For the full page, enter `/noca` or select **NVIDIA NOCA** in the sidebar. Follow **Next step**. If the environment is already installed, you can go straight to [Basalt for NOCA](#basalt-for-noca-on-windows) or [a temporary desktop](NOCA-CONTROLS.md#use-a-temporary-linux-desktop).

## Prepare the workspace

Setup requires internet access. **Local only** allows package imports but blocks NOCA setup, startup and connection checks. To allow network access, open **Settings → Connections** and turn off **Local only**. Press **Ctrl+K** and search for **NVIDIA NOCA** to return.

1. **Check Windows.** Open **Components → NVIDIA NOCA**. EDEN checks for Windows Subsystem for Linux (WSL), Virtual Machine Platform and the hypervisor. If offered, **Install WSL** and **Enable Virtual Machine Platform** request administrator approval for PC-wide changes. If prompted, save your work, restart Windows and select **Check Windows**. See [Microsoft’s WSL requirements](https://learn.microsoft.com/en-us/windows/wsl/install).
2. **Review the files.** Open **Packages and repair → Details** for the [package versions](../src-tauri/components.json). Ubuntu 24.04.5, NOCA 0.0.2 and Cosign 3.1.3 total about 544 MB. Allow several more gigabytes for Linux and its services. If you already have the packages, choose **Import folder**.
3. **Choose optional downloads.** Both options start unchecked in **Components**. **Prepare Linux desktops** builds the shared desktop image and leaves the desktops off. **Include the NVIDIA agent** is needed only for a separate connection test. See [download sizes and sources](DOWNLOADS.md). You can add either later.
4. **Set up Linux.** Choose **Download and set up NOCA** or **Set up NOCA** if the files are ready. EDEN checks sizes and SHA-256 hashes, creates its own Ubuntu distribution in WSL2 and starts OpenShell 0.1.4. In **Chat**, `/noca setup` offers the base installation.
5. **Choose what to do next.** To use Linux desktops or [test a separate Linux service](#models-in-linux), leave the manual session open. For a written plan, finish any temporary desktop work and select **Manage NOCA → Stop NOCA**. This keeps the installed environment. Complete the [managed Basalt installation](local-assistant.md#install-basalt) for this profile. The ZIP alone or an external server cannot enable planning.

### Docker Desktop reports a WSL integration error

If the warning names an `EDEN-NOCA-…` distribution, you can choose **Skip EDEN-NOCA-… WSL distro** for that distribution alone. NOCA uses its own Docker Engine inside WSL. This warning concerns Docker Desktop integration. Check **NOCA session** in EDEN for the actual session status.

If the warning returns, open [Docker Desktop settings](https://docs.docker.com/desktop/settings-and-maintenance/settings/#resources) and go to **Resources → WSL Integration**. Turn off integration only for the exact `EDEN-NOCA-…` name in the warning. If that distribution is the WSL default, also check the option for integrating the default distribution. You can leave the other distributions and the WSL default unchanged. You do not need to send diagnostics.

## Temporary desktops

Enter `/noca screens` or choose **Components → NVIDIA NOCA → Optional virtual desktops → Check availability**. The first setup needs a separate download for the shared desktop image. Follow [Start, view and control a Linux desktop](NOCA-CONTROLS.md#use-a-temporary-linux-desktop).

After setup, `/noca screens 3` selects desktop 3. For a single desktop, `/noca screens 3 start` and `/noca screens 3 stop` open confirmation cards in Chat. Review the number before confirming. These commands do not start a preview or grant keyboard and mouse control.

EDEN runs up to eight temporary Linux desktops alongside NOCA. Each uses a Docker container sharing the WSL kernel. The desktops have no network connection or Windows drive mounts. You choose when to view a desktop and when to control it. The model and agents receive no desktop access.

**Temporary files are lost** when you stop a desktop, stop NOCA, change projects or close EDEN. Hiding previews only stops viewing.

## Choose how NOCA reaches a model

Choose **Basalt for NOCA** to write plans with a Windows model managed by EDEN. **Models in Linux** checks a service you run separately inside Ubuntu. A successful manual check leaves planning disabled.

### Basalt for NOCA on Windows

1. If your model is already running, skip to step 2. Otherwise choose **Manage Basalt**. In **Connections → Basalt on this PC**, choose a compatible model and select **Start and connect Basalt**. If the list is empty, choose **Find Basalt models** and review a compatible download first. Press **Ctrl+K**, search for **NVIDIA NOCA** and select **Refresh**. Opening the NOCA page does not load a model.
2. If a manual Linux session is open, finish any desktop work and select **Stop NOCA**. Under **Next step**, select **View connection**, then **Review connection**. Check the Windows loopback port and the model ID. Both NOCA roles use this model.

   A personal profile without its own installation may offer **Use the default profile’s NOCA environment for this session**. Select it only if you want to reserve that environment until you stop NOCA. EDEN checks availability after you confirm. The profiles keep separate databases. The default profile and restored copies cannot borrow an environment.

   To create your own instead, choose **Cancel** and open **Components → NVIDIA NOCA**. For an existing installation, look under **Packages and repair**.

3. Choose **Connect and start NOCA**. EDEN checks the local model catalog, opens the dedicated Linux session and starts a temporary NOCA router on port `8090`. The gateway may access the network. The optional agent stays stopped, even if you installed it earlier. The Basalt credential stays in Windows. The private bridge accepts an approved text plan or synthetic checks. It does not expose a general Windows model endpoint to the LAN.
4. Proceed to **Plan a task with NOCA** for a text plan or **Model capabilities** to test the model. Each requires a separate review. Connecting alone does not run inference. To release the environment or return to manual routes, choose **Stop NOCA**. The Windows model remains running until you stop it separately.

### Models in Linux

If the session is stopped, choose **Installation and maintenance → Start NOCA** on the NOCA page or **Components → NVIDIA NOCA → Start NOCA**. Open **Manual Linux setup** on the NOCA page. Finish your work on any temporary Linux desktops and stop them before running the manual checks. You can leave the shared desktop image installed.

**Models in Linux** requires a separate OpenAI-compatible Chat Completions service. Start it separately and check that Ubuntu can reach it at `http://127.0.0.1` on your chosen port. EDEN keeps your chat keys and conversations out of this setup. A service listening only on Windows localhost may be unreachable under [WSL’s default networking](https://learn.microsoft.com/en-us/windows/wsl/networking).

Enter the **Local port** (`1024–65535`, default `8081`). Ports `8080` and `8090` are reserved. Enter the exact model IDs for `noca/planning` and `noca/general`. Both models must support tool calls. `noca/general` must also accept images. One model can fill both roles. See [NVIDIA’s routing guide](https://docs.nvidia.com/noca/docs/docs/inference).

| Choose | What it establishes |
| --- | --- |
| **Save and start router** | Saves both IDs and the port, then starts the router on `8090`. |
| **Check model IDs** | Looks for both saved IDs in `/v1/models` without sending an API key. |
| **Test connection** | Uses a built-in reply to check sandbox-to-router connectivity. |

**Latest checks** shows the last successful dates. A check mark applies to the current session only. **WSL session open** tells you that the Linux session is available. For manual routing, save the configuration and check the IDs again after restarting. Verify the agent for the separate **Test connection** check. The ID and sandbox checks run without inference. The fixed reply can succeed even when a model service is unavailable.

### Optional isolated agent

Only **Test connection** needs the isolated agent. You can skip this section for written plans, model tests and Linux desktops. A borrowed environment leaves the standard profile’s agent stopped. To run this check, use the profile that owns the environment. Finish your work on any temporary Linux desktops and stop them first.

**If the agent is already installed**, open **Latest checks → Resume agent** and confirm. This works with either a managed Basalt connection or a manual session. EDEN looks for the existing image and sandbox without downloading or installing anything. Starting NOCA again leaves the agent stopped until you choose to resume it.

**If the agent is missing or cannot resume**, use a manual session. If connected to Basalt, choose **Stop NOCA** first. Open **Components → NVIDIA NOCA**, choose **Start NOCA** if needed, and find **Optional isolated agent**.

Review and confirm **Download agent** separately. The image takes several gigabytes. NOCA checks the pinned NVIDIA image signature with Cosign when creating the `eden-carbon` sandbox. If the agent is installed, use **Check agent** instead. If registry access or verification fails, stop and check [NVIDIA’s requirements](https://docs.nvidia.com/noca/docs/docs/managed).

Once the agent and router are ready, choose **Test connection** under **Latest checks**. Resuming the agent does not run this test. If you used a manual session and want to return to planning, stop that session and review the Basalt connection again.

## Plan a task with NOCA

With the temporary Basalt connection active, choose **Enter a goal** or type `/noca plan` followed by your goal in **Chat**. The planning panel uses the NOCA router's `noca/planning` alias. The model receives no desktop observations and has no access to tools. You can request a plan without running the three model tests.

1. Enter a short goal, up to 1,024 UTF-8 bytes. For example, ask how to tell whether a setup screen is readable or which results to record in a comparison. Leave out passwords, credentials and confidential data.
2. Select **Review goal**. Check the exact text, instructions, local Windows endpoint and Linux router. Your goal and the reply pass through the temporary NOCA router in WSL. If you borrowed the default profile’s dedicated environment, this is where the router runs. EDEN attaches no saved messages, images, files or project notes.
3. Choose **Generate a plan** within two minutes. This authorizes one text request, with up to 768 output tokens. The model has 22 seconds within a 30-second overall limit. If the reply reaches the token limit, the page marks the plan as incomplete.
4. Review the proposed steps and expected results yourself. The model has performed no checks. **Stop planning** cancels the request, although the local service may finish work it already received. If the connection closes during cancellation, stop NOCA and review a new connection before retrying.

EDEN displays the result as plain text in the current view. It does not create an agent task, send a chat, start a routine or save a note. **Clear text and plan** removes the text from the view. The service and router have their own memory and logging behavior.

## Test model capabilities

After the model IDs are verified, choose **Review three tests**. Check the destinations and requests before selecting **Run three tests**. The review expires after two minutes. Linux tests contact the selected service directly. Managed Basalt tests pass through the temporary NOCA router and a private bridge to the reviewed Windows model. Use a trusted service. The service may log or forward requests or charge fees.

- Each role receives a random code to return as the exact argument of a simulated function call. EDEN never executes that function.
- The general role also receives a generated image of four colored squares and must identify them in order. EDEN uses no screenshots, chat or notes.
- For direct Linux requests, EDEN asks for up to 64, 64 and 8 output tokens, respectively (136 total). For the managed Basalt route it allows 192 per request (576 total) to give the model room to finish structured output. Requests run one at a time with a 30-second limit each and a 90-second total limit. Inference may use GPU and system memory. Wait for other jobs to finish first.
- You can interrupt a running test. A service may still finish a request it has already received. A timeout, an invalid reply or a lost connection skips any remaining checks.

Only the outcomes of these examples are retained in session memory. A rejected request may indicate an unsupported format. An unexpected answer indicates a mismatch with the expected argument or image. Check the model and its active template before retrying. Even three correct answers establish only that the service handled these examples. No desktop task is authorized.

## Stop, restart and data

In Chat, enter “Stop NOCA” or `/noca stop` and choose **Yes, stop**. Choose **No** to leave the session running. This closes the temporary desktops, suspends the sandbox, stops the router and gateway, and ends EDEN’s WSL session. Confirm **NOCA session** reads **Stopped**. **Pause all** leaves NOCA running. **Stop all**, enabling **Local only** and closing EDEN also request shutdown. If **Shutdown unconfirmed** appears, use **Stop NOCA** again and refresh the status. If the warning persists, avoid creating another instance.

To restart manual routes, choose **Start NOCA**, then **Save and start router** and **Check model IDs**. For managed Basalt, review the connection again. Resume the agent separately only if you want to test the sandbox connection.

Ubuntu runs its own Docker Engine, systemd, D-Bus and credential store. EDEN disables Windows drive automounting and executable integration there. Docker Desktop and GPU drivers stay unchanged. Linux services may access the network. The workspace, manually saved model IDs and port, and dates of successful setup and routing checks persist across stops. Temporary Basalt routes and test outcomes expire with the session. Uninstalling EDEN leaves the distribution registered. See [Privacy](../PRIVACY.md).

**Earlier checks on one Windows PC** covered setup, restart, sandbox routing and shutdown. The model ID check used a local test service. A separate Glimmer trial through the managed bridge handled synthetic tool requests and a generated image with increased output limits. Results vary by model and server configuration. Those checks did not cover chat controls or temporary desktops.

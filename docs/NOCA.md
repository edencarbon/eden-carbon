# NVIDIA NOCA on Windows

**Experimental · Windows x64**

EDEN prepares a Linux sandbox for [NVIDIA-Labs Open Computer Agent (NOCA)](https://github.com/NVIDIA/NOCA/releases/tag/v0.0.2). With a Basalt model managed by EDEN, you can review a goal and request a written plan. You decide which steps to carry out. NOCA cannot see or control the desktop. The three optional model tests use synthetic inputs.

You can skip NOCA for [one agent](AGENTS-GUIDE.md), [several roles sharing a model](local-assistant.md#compare-answers-from-several-roles), [automations](AUTOMATIONS.md) or a [screen preview](DESKTOP.md#screens).

Open **Agents → Profiles → NVIDIA NOCA** or search with **Ctrl+K**. Follow **Next step**. Checking status does not start a session. If you see **View connection**, skip to [Basalt for NOCA](#basalt-for-noca-on-windows).

## Prepare the workspace

Setup requires internet access. **Local only** allows package imports but blocks setup, startup and connection checks.

1. **Check Windows.** EDEN checks for Windows Subsystem for Linux (WSL), Virtual Machine Platform and the hypervisor. If offered, **Install WSL** and **Enable Virtual Machine Platform** request administrator approval for PC-wide changes. If prompted, save your work, restart Windows and select **Refresh**. See [Microsoft’s WSL requirements](https://learn.microsoft.com/en-us/windows/wsl/install).
2. **Dedicated environment.** Review [package versions](../src-tauri/components.json) in **Details**. Ubuntu 24.04.5, NOCA 0.0.2 and Cosign 3.1.3 total about 544 MB. Choose **Download** or **Import folder**. EDEN checks file sizes and SHA-256 hashes. After **Files verified**, choose **Set up NOCA**. EDEN creates its own Ubuntu distribution in WSL2 and starts OpenShell 0.1.4.
3. **Isolated agent.** Allow several more gigabytes for Linux and containers. Confirm **Download agent** separately. NOCA checks the pinned NVIDIA image signature with Cosign when creating the `eden-carbon` sandbox. If registry access or verification fails, stop and check [NVIDIA’s requirements](https://docs.nvidia.com/noca/docs/docs/managed).

## Choose how NOCA reaches a model

Choose **Basalt for NOCA** for a Windows model managed by EDEN, or **Models in Linux** for a service you run separately inside Ubuntu. The optional model tests below work independently of the sandbox connection check.

### Basalt for NOCA on Windows

1. Use **Manage Basalt** to start a model in EDEN. Return here and select **Refresh**. A managed Basalt installation, an authenticated local process and an existing EDEN Ubuntu environment are required. No model will load just by opening this page.
2. If a manual Linux session is open, select **Stop NOCA**. Select **Review connection**. Check the Windows loopback port and the model ID. Both NOCA roles use this model.

   A personal profile without its own installation may offer **Use the default profile’s NOCA environment for this session**. Select it only if you want to reserve that environment until you stop NOCA. EDEN checks availability after you confirm. The profiles keep separate databases. The default profile and restored copies cannot borrow an environment.

   To create your own instead, choose **Cancel** and open **Installation and maintenance**. If EDEN reports a missing or incomplete environment, choose **View setup**.

3. Choose **Connect and start NOCA**. EDEN checks the local model catalog, opens the dedicated Linux session and starts a temporary NOCA router on port `8090`. The gateway may access the network and resume an installed sandbox. The Basalt credential stays in Windows. The private bridge accepts an approved text plan or synthetic checks. It does not expose a general Windows model endpoint to the LAN.
4. Proceed to **Plan a task with NOCA** for a text plan or **Model capabilities** to test the model. Each requires a separate review. Connecting alone does not run inference. To release the environment or return to manual routes, choose **Stop NOCA**. The Windows model remains running until you stop it separately.

### Models in Linux

**Models in Linux** requires a separate OpenAI-compatible Chat Completions service. Start it separately and check that Ubuntu can reach it at `http://127.0.0.1` on your chosen port. EDEN keeps your chat keys and conversations out of this setup. A service listening only on Windows localhost may be unreachable under [WSL’s default networking](https://learn.microsoft.com/en-us/windows/wsl/networking).

Enter the **Local port** (`1024–65535`, default `8081`). Ports `8080` and `8090` are reserved. Enter the exact model IDs for `noca/planning` and `noca/general`. Both models must support tool calls. `noca/general` must also accept images. One model can fill both roles. See [NVIDIA’s routing guide](https://docs.nvidia.com/noca/docs/docs/inference).

| Choose | What it establishes |
| --- | --- |
| **Save and start router** | Saves both IDs and the port, then starts the router on `8090`. |
| **Check model IDs** | Looks for both saved IDs in `/v1/models` without sending an API key. |
| **Test connection** | Uses a built-in reply to check sandbox-to-router connectivity. |

**Latest checks** shows the last successful dates. A check mark applies to the current session only. **WSL session open** tells you that the Linux session is available. For manual routing, save the configuration and check the IDs again after restarting. Verify the agent for the separate **Test connection** check. The ID and sandbox checks run without inference. The fixed reply can succeed even when a model service is unavailable.

## Plan a task with NOCA

The planning panel appears while the temporary Basalt connection is active. It uses the NOCA router's `noca/planning` alias. The model receives no desktop observations and has no access to tools. You can request a plan without running the three model tests.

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

**Stop NOCA** suspends the sandbox, stops the router and gateway, and ends EDEN’s WSL session. Confirm **NOCA session** reads **Stopped**. **Pause all** leaves NOCA running. **Stop all**, enabling **Local only** and closing EDEN also request shutdown. If **Shutdown unconfirmed** appears, use **Stop NOCA** again and refresh the status. If the warning persists, avoid creating another instance. For manual routes, choose **Start NOCA**, verify the sandbox, then **Save and start router**. Repeat both checks. For managed Basalt, review the connection again.

Ubuntu runs its own Docker Engine, systemd, D-Bus and credential store. EDEN disables Windows drive automounting and executable integration there. Docker Desktop and GPU drivers stay unchanged. Linux services may access the network. The workspace, manually saved model IDs and port, and dates of successful setup and routing checks persist across stops. Temporary Basalt routes and test outcomes expire with the session. Uninstalling EDEN leaves the distribution registered. See [Privacy](../PRIVACY.md).

**Tested on one Windows PC.** Setup, restart, sandbox routing and shutdown passed. The model ID check used a local test service. A separate Glimmer trial through the managed bridge handled synthetic tool requests and a generated image with increased output limits. Results vary by model and server configuration. Desktop control is unavailable.

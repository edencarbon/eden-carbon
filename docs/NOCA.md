# NVIDIA NOCA on Windows

**Experimental · Windows x64**

EDEN prepares a Linux sandbox for [NVIDIA-Labs Open Computer Agent (NOCA)](https://github.com/NVIDIA/NOCA/releases/tag/v0.0.2) and checks routing. This integration cannot control a desktop. For local chat, [teams](TEAMS.md) or [automations](AUTOMATIONS.md), skip this setup.

Open **Components → NVIDIA NOCA** or search with **Ctrl+K**. Viewing status does not start the environment.

## Prepare the workspace

Setup requires internet access. **Local only** allows package imports but blocks setup, startup and connection checks.

1. **Check Windows.** EDEN checks for Windows Subsystem for Linux (WSL), Virtual Machine Platform and the hypervisor. If offered, **Install WSL** and **Enable Virtual Machine Platform** request administrator approval for PC-wide changes. If prompted, save your work, restart Windows and select **Refresh**. See [Microsoft’s WSL requirements](https://learn.microsoft.com/en-us/windows/wsl/install).
2. **Dedicated environment.** Review [package versions](../src-tauri/components.json) in **Details**. Ubuntu 24.04.5, NOCA 0.0.2 and Cosign 3.1.3 total about 544 MB. Choose **Download** or **Import folder**. EDEN checks file sizes and SHA-256 hashes. After **Files verified**, choose **Set up NOCA**. EDEN creates its own Ubuntu distribution in WSL2 and starts OpenShell 0.1.4.
3. **Isolated agent.** Allow several more gigabytes for Linux and containers. Confirm **Download agent** separately. NOCA checks the pinned NVIDIA image signature with Cosign when creating the `eden-carbon` sandbox. If registry access or verification fails, stop and check [NVIDIA’s requirements](https://docs.nvidia.com/noca/docs/docs/managed).

## Connect a model service

**Models in Linux** requires a separate OpenAI-compatible Chat Completions service. Start it separately and check that Ubuntu can reach it at `http://127.0.0.1` on your chosen port. EDEN keeps your chat keys and conversations out of this setup. A service listening only on Windows localhost may be unreachable under [WSL’s default networking](https://learn.microsoft.com/en-us/windows/wsl/networking).

Enter the **Local port** (`1024–65535`, default `8081`). Ports `8080` and `8090` are reserved. Enter the exact model IDs for `noca/planning` and `noca/general`. Both models must support tool calls. `noca/general` must also accept images. One model can fill both roles. See [NVIDIA’s routing guide](https://docs.nvidia.com/noca/docs/docs/inference).

| Choose | What it establishes |
| --- | --- |
| **Save and start router** | Saves both IDs and the port, then starts the router on `8090`. |
| **Check model IDs** | Looks for both saved IDs in `/v1/models` without sending an API key. |
| **Test connection** | Uses a built-in reply to check sandbox-to-router connectivity. |

**Latest checks** shows the last successful dates. A check mark applies to the current session only. **WSL session open** tells you that the Linux session is available. You still need to verify the agent, save the router configuration and run the checks after each restart. Neither check runs inference. The router test can pass even if the model service is unavailable.

## Stop, restart and data

**Stop NOCA** suspends the sandbox, stops the router and gateway, and ends EDEN’s WSL session. Confirm **NOCA session** reads **Stopped**. **Pause all** leaves NOCA running. **Stop all**, enabling **Local only** and closing EDEN also request shutdown. If **Shutdown unconfirmed** appears, use **Stop NOCA** again and refresh the status. If the warning persists, avoid creating another instance. To resume, choose **Start NOCA**, verify the sandbox, then **Save and start router**. Repeat both checks.

Ubuntu runs its own Docker Engine, systemd, D-Bus and credential store. EDEN disables Windows drive automounting and executable integration there. Docker Desktop and GPU drivers stay unchanged. Linux services may access the network. The workspace, model IDs, port and check history persist across stops. Uninstalling EDEN leaves the distribution registered. See [Privacy](../PRIVACY.md).

**Tested on one Windows PC.** Setup, restart, sandbox routing and shutdown passed. The model ID check used a local test service. Real vision inference, tool calls and authorized desktop targets remain unverified.

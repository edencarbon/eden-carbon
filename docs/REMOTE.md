# EDEN Remote

Open **Tools → System → EDEN Remote** on the PC to connect a phone or another computer on your private network. The host starts off and never renews automatically. You need a trusted HTTPS certificate and permission to use the network. The feature is experimental and needs validation on your device.

## Before you start

- Use the PC’s private IPv4 address. Supported address ranges start with `10.`, `172.16.` through `172.31.`, or `192.168.`. The default `127.0.0.1` is for testing on the same PC. The suggested port is `8443`.
- Have a dedicated password-protected PFX or P12 file up to 1 MiB. Its certificate must be valid for the chosen IP address and already trusted by the device. EDEN uses the password for startup and does not save it or copy the PFX. The Windows importer requests a temporary in-memory key. EDEN Remote requires an unambiguous supported identity and does not fall back to storing the key.
- Leave EDEN Remote off on untrusted networks. EDEN does not change Windows Firewall, router settings or certificate trust. If the device displays a certificate warning, stop and check the certificate and address with the person who manages the network.

## Connect

1. On the PC, open the intended project. In **EDEN Remote**, enter the PC address and port, then select **Set up HTTPS**. Review the address and key-retention notice, enter the certificate password and choose the certificate through the Windows picker. The host runs for up to 60 minutes.
2. On the phone, enter the exact HTTPS address shown on the PC. You can choose English, Italian, Spanish, French or German. No EDEN account is required.
3. On the PC, select **Create one-time code**. Enter the code on the phone within three minutes. Keep it private. Choose a device nickname and only the permissions you need. The phone hides the code when you leave the tab. When you return, it checks with your PC before showing the session again.
4. On the PC, select **Compare**. Verify that all twelve characters match the phone. Nicknames are supplied by the requester. Decline any unexpected or mismatched request.
5. On the PC, select which requested permissions to grant. A connected session lasts for up to 30 minutes and ends when the host stops. Up to four devices can connect.

## Permissions

| Permission | Available on the phone | Decisions on the PC |
| --- | --- | --- |
| Task counts | Running and queued totals for the active project and the paused flag | Choose whether to share totals |
| Local chat requests | Submit a new question and read the answer if shared | Approve the exact question, select an installed GGUF model and review the completed answer separately before sharing |
| Queue requests | Propose pausing or resuming one agent and see the outcome | Choose an eligible local agent in the project and confirm that action |

Each device can have one request in progress. A chat request creates a new local chat saved on the PC with no previous messages, personal instructions, attachments or tools. The PC may keep the chat even if the answer is withheld or the device disconnects. The phone cannot browse projects, previous messages, prompts from other devices, local files or model names.

## Stop access

Select **Disconnect** on the phone or **Revoke access** next to its name on the PC. If the phone is offline, revoke its session on the PC. A new code is required after reloading the mobile page. If delivery is uncertain, check the PC before submitting again.

**Stop host** ends all sessions. The host can stay active while you use other pages. Switching projects, pausing or stopping activity globally, enabling local-only mode, locking the vault or exiting the app also ends access. Check the local queue separately for any approved task already submitted.

The access log on the PC records event type, time and the peer address. It excludes pairing codes, session credentials, prompts and replies.

## Local test coverage

The opt-in test `remote::transport::loopback::https_two_devices` uses the real Rust listener, HTTP handlers and session state. Two HTTPS clients have independent permissions. It checks pairing, review on the PC, delivery of a synthetic reply, revocation, disconnect and shutdown. It uses in-memory SQLite and a queue with no worker. The test TLS helper uses an ephemeral identity and Node on loopback. The Windows probes below cover the production TLS path. Physical phones, the native file picker and access over a private network still require separate checks.

On Windows, set `EDEN_TEST_REMOTE_NODE` to the absolute path of a trusted local `node.exe` for one command. With the build environment loaded, run `cargo test --manifest-path src-tauri/Cargo.toml --release --locked --offline --bin eden-carbon remote::transport::loopback::https_two_devices -- --ignored --exact --test-threads=1`. Expect one passing test. Keep the session unlocked and use a disposable test account. The test does not add trusted certificates or firewall rules.

For the native transport set `EDEN_TEST_REMOTE_CNG=1` for the individual command. Replace the test name above with `remote::transport::loopback::windows::rustls_cng_in_memory_identity` to check a synthetic PFX and invalid inputs without opening a socket. Then run `remote::transport::loopback::windows::rustls_cng_two_devices` to exercise a production HTTPS worker with two loopback clients, including rejection of cleartext and an untrusted leaf. Each test creates a short-lived Windows key in memory. Node acts only as the test client for the second probe. The host uses [Windows PFX import](https://learn.microsoft.com/en-us/windows/win32/api/wincrypt/nf-wincrypt-pfximportcertstore), [CNG signing](https://docs.rs/rustls-cng/0.8.0/rustls_cng/) and [Rustls](https://docs.rs/rustls/0.23.49/rustls/server/struct.ServerConfig.html).

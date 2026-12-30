# Choose where a message goes

EDEN Carbon starts with local chat. You can connect one service at a time for the current project. **Settings → Data and privacy → Local only** blocks outbound connections. An existing local GGUF can still run through the built-in engine. A cloud service never takes over a failed local request.

When [Basalt managed by EDEN](local-assistant.md#connect-a-model) is connected in the local 0.5.17 development build, pressing **Enter** or choosing **Send** delivers your chat message directly to the model on this PC. Check the model, draft, attachments and **Use chat history** first. With a manual server, including Basalt on the same PC, or a cloud API, review the preview and choose **Confirm send** for each message.

## First connection

1. Open your project and choose **Tools → Models and services → Connections → Cloud API**. For a server you started yourself, such as Ollama, Basalt or Strata, choose **Manual server**.
2. Select your provider and verify the host under the provider’s name. For Azure, enter the short resource name and the exact deployment name supplied by your administrator. For example, `studio-example` maps to `studio-example.openai.azure.com`. Entering a URL, a custom domain or an IP address is unsupported.
3. Enter an API key in the password field. A consumer chat login or subscription cannot replace an API credential. Confirm that you have permission to use this account and select **Load models**, or **Check access** for Azure. Only the catalog request goes out at this step.
4. Choose a text model and select **Use in chat**. The first message you approve tests generation and may incur charges.
5. Review the destination, model, instructions, text and token estimate in the preview. Prior messages are opt-in. Cancel to edit the draft or remove references. Confirm only if the preview matches what you intend to share.

## Set up a local service

Open **Home → Connections → Manual server**, then choose the engine. A completed file download, a running server and a successful text test are separate steps. When switching providers, check the project and confirm disconnection before testing the next service.

- For [Basalt on Windows x64](https://raw.githubusercontent.com/jesdga95/basalt/v0.12.0/README.md), check the GPU, driver, Visual C++ runtime, cuBLAS and server environment against the instructions for your version. Extract the archive and run the supplier's diagnostic before starting the server.
- For [Strata](https://raw.githubusercontent.com/Niko1221/Strata/v0.2.41/README.md), choose the matching hardware setup. The guide links to the Strata file filter and an editable example for finding Muse-Glimmer GGUF variants. Check the exact model and quantization in the engine before downloading anything. The example runs no search until you confirm it.

Load the model in the chosen program, start its loopback server and copy the model identifier and port into EDEN. Review the test request. A successful response confirms the endpoint can answer that request. It does not identify the GPU, measure speed or verify every model feature. Downloaded GGUF files have a **Show file** action that follows the active library copy after a verified relocation.

## Shortcuts and provider references

Type one command on its own in Home or Chat, then press Enter. The same names work in Ctrl+K.

| Shortcut | What opens |
| --- | --- |
| `/api` | Provider selection and the dedicated key field |
| `/connections` or `/connessioni` | Local and online connections |
| `/usage`, `/costs` or `/costi` | The current project's token report |
| `/offline` | Confirmation before switching the profile to Local only |

Never paste a key into a prompt, even after a command. Use the key field inside Connections. Chat and Home reject extra command arguments. A path such as `/api/docs` remains ordinary text.

In Chat, select **@provider** to pin the active connection and model to this draft. Without an active service, it opens Connections. If the session ends or the model changes, remove the old reference before choosing a new one. The pin stays out of the prompt. Pinning a provider leaves the confirmation rules for that connection unchanged.

## What EDEN sends

| Provider | Exact host or resource | Catalog | Text response |
| --- | --- | --- | --- |
| [Anthropic](https://platform.claude.com/docs/en/api/messages/create) | `api.anthropic.com` | `GET /v1/models` | Messages |
| [OpenAI](https://platform.openai.com/docs/api-reference/responses/create) | `api.openai.com` | `GET /v1/models` | Responses with storage disabled in the request |
| [Google Gemini](https://ai.google.dev/api/generate-content) | `generativelanguage.googleapis.com` | [Models](https://ai.google.dev/api/models) under `/v1beta/models` | GenerateContent stream with text parts |
| [OpenRouter](https://openrouter.ai/docs/api_reference/models) | `openrouter.ai` | `GET /api/v1/models/user` | [Chat Completions](https://openrouter.ai/docs/api/reference/streaming) |
| [Azure OpenAI](https://learn.microsoft.com/en-us/rest/api/microsoft-foundry/azureopenai/responses) | `{resource}.openai.azure.com` | [Models](https://learn.microsoft.com/en-us/rest/api/microsoft-foundry/azureopenai/models) under `/openai/v1/models` | Responses with the deployment name as model |

These adapters support text chat. A service may advertise other features. EDEN omits unsupported interface options. Attachments are shared as reviewed text excerpts. Provider-specific authentication stays in HTTP headers. EDEN refuses redirects and does not retry failed generations automatically.

**OpenRouter** passes the request to a provider for the chosen model. EDEN uses named models and requests supported parameters, disabled fallback and the [provider data-collection restriction](https://openrouter.ai/docs/guides/routing/provider-selection). Availability can be narrower than the provider catalog. Check the service terms before sharing data.

**Azure OpenAI** checks access to the catalog. A successful check alone cannot confirm that a deployment exists or supports Responses. This version supports API keys and public Azure resource hosts. It does not configure identity-based access, create deployments or alter Azure resources.

## Control access

- **Disconnect service** ends the active session. Closing the app also ends it. Session credentials are the default.
- After catalog verification, **Save key in Windows** stores the key separately in [Windows Credential Manager](https://learn.microsoft.com/en-us/windows/win32/api/wincred/ns-wincred-credentialw). The entry applies to the current Windows user on this PC and the selected EDEN profile, project, provider and host. Azure scopes the key to its resource. To use it again, select **Use the key saved for this project** and confirm the connection.
- To rotate, disconnect, leave the saved-key option unchecked, enter your new key and verify the catalog. Then select **Replace saved key** and confirm. Revoke the old key with the provider.
- **Remove key from Windows** removes the saved entry. Disconnect any open session separately. Remove saved entries before deleting a project or uninstalling. Orphaned generic credentials in Windows start with `EDEN Carbon/API/v1/`. The identifier hides project and account names. More details in [Privacy](../PRIVACY.md).

## Review token usage

Open **Home → Connections → API usage**. Choose today, the last seven or thirty calendar days, or all available history. Periods start at midnight UTC and include today. Filter by provider, then expand a model to see the breakdown. Select **Refresh** after a reply finishes.

Choose Chat, Arena or both. The view uses saved reply metadata and Arena job results for this project, including interrupted requests when EDEN can identify the provider. Reveal the models in a blind comparison to include their usage. It works in Local only mode without a key or a request to the service. Reported tokens come from the provider. EDEN shows estimated tokens separately and adds both counts for the local budget. Uncounted requests have no usable total. An empty detail means the service did not report it. A reported zero is shown as zero. Check how many replies contributed to each subtotal. Cached prompt and reasoning details may already be included in the totals.

Use the provider's account page for actual charges. This view cannot include deleted records, activity outside EDEN or failures without cloud metadata. A partial summary indicates incomplete or inconsistent records, grouped models or a scan limit. EDEN examines up to 50,000 finished replies and comparison results and 24 MiB of metadata, with 16 KiB per record and 250 individual model groups. Choose a shorter period to narrow the scan.

## Limits and verification

EDEN reserves a conservative estimate against the chat's token budget. A rejected HTTP request and an accepted stream that stops early are accounted for separately. Provider counts and estimates can differ. The chat limit is measured in tokens. The provider controls billing and cancellation. Stopping local receipt may leave work in progress at the service.

Protocol tests use isolated catalogs, in-memory responses and synthetic credentials. They exercise split UTF-8 data, terminal events, error handling, token accounting and consent. An opt-in Windows test used a random, session-only synthetic entry to verify the native Credential Manager adapter, including rotation and cleanup. Live account access, pricing, deployment availability and a real account credential round trip remain to be verified. No hosted provider is required for local chat.

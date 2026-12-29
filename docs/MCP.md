# Connect an MCP server

Open **Tools → Agents and tools → Plugins & skills → MCP** in the project that should use the server. You need a trusted server already listening on a Streamable HTTP endpoint. EDEN does not start the server.

1. Enter a short name and its exact endpoint. For example, a local test server might use `http://127.0.0.1:8123/mcp`. Local connections require an explicit port of 1024 or higher on `127.0.0.1`, `localhost` or `[::1]`. Public services require an HTTPS domain. Keep credentials, queries and fragments out of the URL.
2. Keep **Guided connection** selected unless you already know the server's protocol. Review the destination, methods and client identity. **Connect and list tools** requests the catalogue, up to eight pages. Your project notes, files and messages are outside this request.
3. If the server requires the older handshake, EDEN can offer a second review. Check the URL again. Only a separate confirmation starts `initialize`, `notifications/initialized` and `tools/list`. Cancel to stop here. A server-specific Bearer token is optional for public HTTPS connections. Re-enter it for a second attempt.
4. Choose one tool and select **Enable tool**. Check the arguments and any mirrored HTTP headers in the preview. **Send once** authorizes just that call. Servers can modify data, forward it or charge for the request. Stopping the wait cannot undo a server action.
5. Check the returned text before copying or reusing it. **Disconnect** clears the local session, credentials and grants. Reconnecting requests the catalogue again and starts with all tools disabled.

## Choosing the protocol

| Choice | First request | Next step |
| --- | --- | --- |
| Guided connection | `tools/list` using 2026-07-28 | A compatible first HTTP 400 response may open a fresh 2025 review. |
| Streamable HTTP · 2026-07-28 | `tools/list` | Stop on a rejected request. |
| Streamable HTTP · 2025-11-25 | `initialize` | Accept 2025-11-25, 2025-06-18 or 2025-03-26. |

A compatibility prompt indicates a possible protocol mismatch. The same HTTP status may also mean an incorrect path or an incompatible service. EDEN offers this prompt only after an empty HTTP 400 response or a small JSON-RPC error with a recognized legacy-compatible code. A modern protocol error, authorization failure, redirect, failed page or tool call never triggers a protocol switch. If you know the server requires an older handshake, you can select the 2025 option directly.

An approval expires after two minutes. Sessions are held in memory per project. Offline mode, a global stop or application exit revokes local access. Revocation sends no additional network request. A remote server controls the lifetime of its own state. EDEN supports text and structured object output, and a bounded subset of tool input schemas. This panel has no stdio process launcher, deprecated HTTP+SSE endpoint discovery, interactive OAuth flow or automatic response to server requests.

Protocol details are in the [2026 transport binding](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), [version negotiation](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning) and [2025 session rules](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).

## Optional developer interoperability check

The ordinary Rust MCP tests use a small in-memory client and synthetic loopback fixtures. The optional `mcp::tests::guided::official_sdk` check uses one separately provisioned [official TypeScript SDK v1 server](https://ts.sdk.modelcontextprotocol.io/). This maintenance line implements the older handshake. The fixture checks the first rejection, a new approval, version and session handling, a revoked grant, a fresh grant, one read-only echo, and local disconnect. It needs no model, app window, account or real credential.

Use Windows x64, a current Node.js 22 or later, and a trusted test harness built locally following [the build guide](BUILD.md). You can identify the exact Rust test executable from `cargo test --manifest-path src-tauri/Cargo.toml --locked --offline --no-run` once the usual build prerequisites and caches are available. Choose the newly built `eden_carbon-<hash>.exe` printed by Cargo under `debug/deps` or `debug/build/eden-carbon/<hash>/out`. If you built it with `--release`, use the corresponding directory under `release`. Do not select the desktop executable or another binary.

From the repository root, set `$testBinary` to the absolute path of that harness. Use a fresh, private QA folder and a trusted, already populated offline npm cache. The commands below make a separate package so normal project dependencies remain unchanged.

```powershell
$ErrorActionPreference = 'Stop'
$qa = Join-Path (Get-Location) '.local/qa/mcp-sdk-1323'
if (Test-Path -LiteralPath $qa) { throw 'Use a fresh QA checkout or the retained fixture lockfile.' }
New-Item -ItemType Directory -Path $qa | Out-Null
Copy-Item -LiteralPath 'tests/mcp-sdk-interop.mjs' -Destination $qa
Set-Content -LiteralPath (Join-Path $qa 'package.json') -Value '{"private":true,"type":"module"}' -Encoding ascii
Push-Location $qa
try {
    npm install --offline --ignore-scripts --no-audit --no-fund --save-exact '@modelcontextprotocol/sdk@1.32.3' 'zod@4.3.6'
    if ($LASTEXITCODE -ne 0) { throw 'Fixture cache incomplete.' }
    node .\mcp-sdk-interop.mjs --run $testBinary
    if ($LASTEXITCODE -ne 0) { throw 'Interop check failed.' }
} finally {
    Pop-Location
}
```

Keep the generated QA lockfile locally for exact transitive dependency reuse with `npm ci --offline --ignore-scripts --no-audit --no-fund`. Repeat the last Node command from the same directory. The harness binds a random port and path on `127.0.0.1`, launches one explicitly chosen test process with a 30-second limit and closes the fixture on exit. Passing it demonstrates that exchange with the pinned SDK. It does not check public HTTPS, other servers or OAuth.

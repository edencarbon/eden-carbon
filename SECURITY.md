# Reporting a security issue

EDEN Carbon is a source-only development preview. There is no public binary release or signed installer. Identify the affected source commit so a maintainer can review the same code. A local package or checksum does not establish who built it.

## Contact a maintainer privately

If a bug could expose data, bypass a permission check or allow an unintended action, keep the details out of public issues, discussions and pull requests.

1. Open this repository’s **Security** tab. If **Report a vulnerability** is available, use [GitHub’s private reporting form](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately).
2. If the form is unavailable and public issues are open, ask only **“How can I contact a maintainer privately about a security concern?”** Leave out the affected feature, version, impact, files and reproduction steps.
3. Wait for a maintainer to confirm a private contact method before sharing details. If neither route is available, keep the report private until a contact method is published.

## What to include privately

- Source commit, Windows version, relevant component versions and whether optional connections were enabled.
- What the user approved, what happened instead and which data or action was affected.
- Minimal steps using an isolated test project with invented content. Explain any prerequisites without sharing keys or access to a service.
- Any temporary mitigation you found, and whether you reproduced the problem on the current source.

Leave out credentials, pairing codes, model files, private conversations, project exports, memory dumps and unedited logs. If a secret was exposed, revoke it with its issuer. Avoid testing against another person's account or data.

## Boundaries worth reviewing

The app does not encrypt its workspace or backup archives. Project separation organizes work inside a Windows account. A local service can store or forward requests according to its own configuration. Read the [data and network guide](PRIVACY.md) before sharing inputs or exports.

For ordinary setup or usability problems, see the [FAQ](docs/FAQ.md) and [contribution guide](CONTRIBUTING.md).
